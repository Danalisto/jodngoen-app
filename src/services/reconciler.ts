import {
  BillSplitInfo,
  BillSplitReceivable,
  CategoryConfig,
  InstallmentPlan,
  MonthlyNote,
  PaymentCard,
  PlannedExpense,
  PresetItem,
  ReceiptAttachment,
  RecurringRule,
  SavingsGoal,
  StreakState,
  Transaction,
  UserProfile,
} from '../types/finance';
import {
  AuditLogEntry,
  ConnectedDeviceRecord,
  SyncableAppState,
} from '../types/sync';
import { createInitialStreakState, MAX_FREEZE_SHIELDS } from '../engines/streakNudgeEngine';

export const MAX_AUDIT_LOG_ENTRIES = 200;
const TOMBSTONE_RETENTION_DAYS = 90;

export interface ReconcileStats {
  totalTransactions: number;
  preservedDriveLinks: number;
  suppressedZombies: number;
  peerDevicesCount: number;
  auditEntriesCount: number;
}

export interface ReconcileResult {
  mergedState: SyncableAppState;
  changedFromLocal: boolean;
  stats: ReconcileStats;
}

/**
 * Prune tombstones older than 90 days so tombstone maps never grow unbounded.
 */
export function pruneOldTombstones(
  map: Record<string, string>,
  nowMs = Date.now(),
  retentionDays = TOMBSTONE_RETENTION_DAYS
): Record<string, string> {
  const cutoffMs = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const pruned: Record<string, string> = {};
  for (const [id, iso] of Object.entries(map)) {
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts) || ts >= cutoffMs) {
      pruned[id] = iso;
    }
  }
  return pruned;
}

function mergeAttachment(
  winner: ReceiptAttachment | undefined,
  loser: ReceiptAttachment | undefined,
  removedAt?: string
): { merged: ReceiptAttachment | undefined; preservedDriveLink: boolean } {
  if (!winner && !loser) return { merged: undefined, preservedDriveLink: false };

  // Respect explicit receipt removal tombstone (`attachmentRemovedAt`)
  if (removedAt) {
    const winnerStillValid = winner && (winner.updatedAt || '') > removedAt;
    const loserStillValid = loser && (loser.updatedAt || '') > removedAt;
    if (!winnerStillValid && !loserStillValid) {
      return { merged: undefined, preservedDriveLink: false };
    }
    if (winnerStillValid && !loserStillValid) {
      return { merged: winner, preservedDriveLink: false };
    }
    if (!winnerStillValid && loserStillValid) {
      return { merged: loser, preservedDriveLink: Boolean(loser?.driveFileId) };
    }
  }

  if (!winner) return { merged: loser, preservedDriveLink: Boolean(loser?.driveFileId) };
  if (!loser) return { merged: winner, preservedDriveLink: false };

  const preservedDriveLink = Boolean(!winner.driveFileId && loser.driveFileId);
  const driveFileId = winner.driveFileId || loser.driveFileId;
  const driveFileUrl = winner.driveFileUrl || loser.driveFileUrl;

  const uploadStatus: ReceiptAttachment['uploadStatus'] =
    driveFileId || winner.uploadStatus === 'uploaded' || loser.uploadStatus === 'uploaded'
      ? 'uploaded'
      : winner.uploadStatus;

  return {
    merged: {
      ...loser,
      ...winner,
      thumbnailDataUrl: winner.thumbnailDataUrl || loser.thumbnailDataUrl,
      localBlobKey: winner.localBlobKey || loser.localBlobKey,
      driveFileId,
      driveFileUrl,
      uploadStatus,
      updatedAt:
        (winner.updatedAt || '') >= (loser.updatedAt || '')
          ? winner.updatedAt
          : loser.updatedAt,
    },
    preservedDriveLink,
  };
}

/**
 * Merge SplitInfo & per-friend Receivables using Set-Union + monotonic max paidAmount,
 * while respecting explicit `splitRemovedAt` tombstones.
 */
function mergeSplitInfo(
  winner: BillSplitInfo | undefined,
  loser: BillSplitInfo | undefined,
  winnerUpdatedAt: string,
  loserUpdatedAt: string,
  splitRemovedAt?: string
): BillSplitInfo | undefined {
  if (!winner && !loser) return undefined;

  if (splitRemovedAt) {
    const winnerNewer = winner && winnerUpdatedAt > splitRemovedAt;
    const loserNewer = loser && loserUpdatedAt > splitRemovedAt;
    if (!winnerNewer && !loserNewer) return undefined;
    if (winnerNewer && !loserNewer) return winner;
    if (!winnerNewer && loserNewer) return loser;
  }

  if (!winner) return loser;
  if (!loser) return winner;

  const recById = new Map<string, BillSplitReceivable>();
  for (const r of loser.receivables ?? []) {
    if (r?.id) recById.set(r.id, r);
  }
  for (const r of winner.receivables ?? []) {
    if (!r?.id) continue;
    const prev = recById.get(r.id);
    if (!prev) {
      recById.set(r.id, r);
    } else {
      const winnerPaid = r.paidAmount ?? (r.settled ? r.amount : 0);
      const prevPaid = prev.paidAmount ?? (prev.settled ? prev.amount : 0);
      const maxPaid = Math.min(r.amount, Math.max(winnerPaid, prevPaid));
      const settled = maxPaid >= r.amount || r.settled || prev.settled;
      const settledAt = [r.settledAt || '', prev.settledAt || ''].sort().pop() || undefined;
      recById.set(r.id, {
        ...prev,
        ...r,
        paidAmount: maxPaid,
        settled,
        settledAt,
      });
    }
  }

  return {
    ...winner,
    receivables: Array.from(recById.values()),
  };
}

function mergeTombstoneMap(
  localMap: Record<string, string>,
  remoteMap: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = { ...localMap };
  for (const [id, remoteTs] of Object.entries(remoteMap)) {
    const localTs = merged[id];
    if (!localTs || remoteTs > localTs) {
      merged[id] = remoteTs;
    }
  }
  return pruneOldTombstones(merged);
}

/**
 * CRDT Set-Union merge for Behavioral Streak 2.0 state.
 */
function mergeStreakState(
  localStreak: StreakState | undefined,
  remoteStreak: StreakState | undefined
): StreakState {
  const a = localStreak ?? createInitialStreakState();
  const b = remoteStreak ?? createInitialStreakState();
  const loggedDates = Array.from(
    new Set([...(a.loggedDates ?? []), ...(b.loggedDates ?? [])])
  ).sort();
  const noSpendDates = Array.from(
    new Set([...(a.noSpendDates ?? []), ...(b.noSpendDates ?? [])])
  ).sort();
  const usedFreezeDates = Array.from(
    new Set([...(a.usedFreezeDates ?? []), ...(b.usedFreezeDates ?? [])])
  ).sort();
  const newer = (b.updatedAt || '') > (a.updatedAt || '') ? b : a;
  return {
    loggedDates,
    noSpendDates,
    usedFreezeDates,
    freezeShields: Math.max(0, Math.min(MAX_FREEZE_SHIELDS, newer.freezeShields ?? 1)),
    longestStreak: Math.max(a.longestStreak ?? 0, b.longestStreak ?? 0),
    updatedAt: newer.updatedAt || new Date().toISOString(),
  };
}

/**
 * Pure deterministic Hybrid Conflict Resolution Engine (Layer 3 — Phase 11 Hardened):
 * 1. Tombstone Union + 90-day pruning (Anti-Zombie Pattern)
 * 2. Entity Set-Union + Per-Record LWW for transactions (respecting attachmentRemovedAt & splitRemovedAt)
 * 3. LWW Register for userProfile & monthlyNotes
 * 4. Entity Set-Union + Per-Item LWW + Tombstone ALWAYS evaluated even when remoteList is empty (AUD-C10 fix!)
 * 5. CRDT Set-Union for StreakState, savedFriends (with deletedFriendNames tombstones), connectedDevices, auditLog
 */
export function reconcileStates(
  local: SyncableAppState,
  remote: SyncableAppState | null,
  remoteAuditLog: AuditLogEntry[] = []
): ReconcileResult {
  if (!remote && remoteAuditLog.length === 0) {
    return {
      mergedState: local,
      changedFromLocal: false,
      stats: {
        totalTransactions: local.transactions.length,
        preservedDriveLinks: 0,
        suppressedZombies: 0,
        peerDevicesCount: Object.keys(local.connectedDevices).length,
        auditEntriesCount: local.auditLog.length,
      },
    };
  }

  const safeRemote: Partial<SyncableAppState> = remote ?? {};
  let preservedDriveLinks = 0;
  let suppressedZombies = 0;

  // 1. Merge Tombstones (with 90-day retention pruning)
  const mergedDeletedTxIds = mergeTombstoneMap(
    local.deletedTransactionIds ?? {},
    safeRemote.deletedTransactionIds ?? {}
  );
  const mergedDeletedEntityIds = mergeTombstoneMap(
    local.deletedEntityIds ?? {},
    safeRemote.deletedEntityIds ?? {}
  );
  const mergedDeletedFriendNames = mergeTombstoneMap(
    local.deletedFriendNames ?? {},
    safeRemote.deletedFriendNames ?? {}
  );

  // 2. Transactions: Entity Set-Union + Per-Record LWW + Tombstone Anti-Zombie Check
  const txById = new Map<string, Transaction>();
  const allCandidates: Transaction[] = [
    ...(local.transactions ?? []),
    ...(safeRemote.transactions ?? []),
  ];

  for (const candidate of allCandidates) {
    if (!candidate || !candidate.id) continue;
    const existing = txById.get(candidate.id);
    if (!existing) {
      txById.set(candidate.id, candidate);
    } else {
      const candidateWins = (candidate.updatedAt || '') > (existing.updatedAt || '');
      const winner = candidateWins ? candidate : existing;
      const loser = candidateWins ? existing : candidate;

      const latestAttachmentRemovedAt = [
        winner.attachmentRemovedAt || '',
        loser.attachmentRemovedAt || '',
      ]
        .sort()
        .pop() || undefined;

      const latestSplitRemovedAt = [
        winner.splitRemovedAt || '',
        loser.splitRemovedAt || '',
      ]
        .sort()
        .pop() || undefined;

      const { merged: mergedAttachment, preservedDriveLink } = mergeAttachment(
        winner.attachment,
        loser.attachment,
        latestAttachmentRemovedAt
      );
      if (preservedDriveLink) preservedDriveLinks += 1;

      const mergedSplit = mergeSplitInfo(
        winner.splitInfo,
        loser.splitInfo,
        winner.updatedAt || '',
        loser.updatedAt || '',
        latestSplitRemovedAt
      );

      txById.set(candidate.id, {
        ...winner,
        attachment: mergedAttachment,
        attachmentRemovedAt: latestAttachmentRemovedAt,
        receiptThumb: mergedAttachment ? undefined : winner.receiptThumb,
        splitInfo: mergedSplit,
        splitRemovedAt: latestSplitRemovedAt,
      });
    }
  }

  const finalTransactions: Transaction[] = [];
  for (const [id, tx] of txById.entries()) {
    const deletedAt = mergedDeletedTxIds[id];
    if (deletedAt) {
      if ((tx.updatedAt || '') <= deletedAt) {
        suppressedZombies += 1;
        continue;
      } else {
        delete mergedDeletedTxIds[id];
      }
    }
    finalTransactions.push(tx);
  }

  finalTransactions.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  // Generic Entity Set-Union + Per-Item LWW + Anti-Zombie Tombstone helper
  // AUD-C10 FIX: NEVER short-circuit when remoteList is empty — always apply mergedDeletedEntityIds!
  const mergeEntities = <T extends { id: string; updatedAt?: string }>(
    localList: T[],
    remoteList: T[] | undefined,
    localSectionTs: string,
    remoteSectionTs: string | undefined
  ): { items: T[]; updatedAt: string } => {
    const safeRemoteList = Array.isArray(remoteList) ? remoteList : [];
    const map = new Map<string, T>();
    const remoteNewerSection = (remoteSectionTs || '') > (localSectionTs || '');

    const primary = remoteNewerSection ? safeRemoteList : localList;
    const secondary = remoteNewerSection ? localList : safeRemoteList;

    for (const item of secondary) {
      if (item?.id) map.set(item.id, item);
    }
    for (const item of primary) {
      if (!item?.id) continue;
      const prev = map.get(item.id);
      if (!prev) {
        map.set(item.id, item);
      } else {
        const itemTs = item.updatedAt || (remoteNewerSection ? remoteSectionTs || '' : localSectionTs);
        const prevTs = prev.updatedAt || (remoteNewerSection ? localSectionTs : remoteSectionTs || '');
        if (itemTs >= prevTs) {
          map.set(item.id, item);
        }
      }
    }

    const filtered: T[] = [];
    for (const [id, item] of map.entries()) {
      const deletedAt = mergedDeletedEntityIds[id];
      const itemTs = item.updatedAt || localSectionTs;
      if (deletedAt && itemTs <= deletedAt) {
        suppressedZombies += 1;
        continue;
      }
      filtered.push(item);
    }

    return {
      items: filtered,
      updatedAt:
        (remoteSectionTs || '') > (localSectionTs || '')
          ? remoteSectionTs || localSectionTs
          : localSectionTs,
    };
  };

  // 3. UserProfile LWW Register (Onboarded remote profile ALWAYS wins over fresh un-onboarded device!)
  const remoteOnboarded = Boolean(safeRemote.userProfile?.onboardingCompleted);
  const localOnboarded = Boolean(local.userProfile?.onboardingCompleted);
  const remoteWinsProfile =
    Boolean(safeRemote.userProfile) &&
    ((remoteOnboarded && !localOnboarded) ||
      (!(!remoteOnboarded && localOnboarded) &&
        (safeRemote.userProfile!.updatedAt || '') > (local.userProfile.updatedAt || '')));

  const mergedProfile: UserProfile = remoteWinsProfile
    ? {
        ...local.userProfile,
        ...safeRemote.userProfile!,
        onboardingCompleted: Boolean(localOnboarded || remoteOnboarded),
        tourCompleted: Boolean(local.userProfile.tourCompleted || safeRemote.userProfile?.tourCompleted),
      }
    : {
        ...local.userProfile,
        onboardingCompleted: Boolean(localOnboarded || remoteOnboarded),
        tourCompleted: Boolean(local.userProfile.tourCompleted || safeRemote.userProfile?.tourCompleted),
      };

  // 4. Categories, Presets & Extensible Personal CFO Entities
  const mergedCategories = mergeEntities<CategoryConfig>(
    local.categories,
    safeRemote.categories,
    local.categoriesUpdatedAt,
    safeRemote.categoriesUpdatedAt
  );

  const mergedPresets = mergeEntities<PresetItem>(
    local.presets,
    safeRemote.presets,
    local.presetsUpdatedAt,
    safeRemote.presetsUpdatedAt
  );

  const mergedRecurring = mergeEntities<RecurringRule>(
    local.recurringRules ?? [],
    safeRemote.recurringRules,
    local.stateUpdatedAt,
    safeRemote.stateUpdatedAt
  ).items;

  const mergedCards = mergeEntities<PaymentCard>(
    local.cards ?? [],
    safeRemote.cards,
    local.stateUpdatedAt,
    safeRemote.stateUpdatedAt
  ).items;

  const mergedInstallments = mergeEntities<InstallmentPlan>(
    local.installments ?? [],
    safeRemote.installments,
    local.stateUpdatedAt,
    safeRemote.stateUpdatedAt
  ).items;

  const mergedGoals = mergeEntities<SavingsGoal>(
    local.savingsGoals ?? [],
    safeRemote.savingsGoals,
    local.stateUpdatedAt,
    safeRemote.stateUpdatedAt
  ).items;

  const mergedPlanned = mergeEntities<PlannedExpense>(
    local.plannedExpenses ?? [],
    safeRemote.plannedExpenses,
    local.stateUpdatedAt,
    safeRemote.stateUpdatedAt
  ).items;

  // 5. Monthly Notes: Per-month LWW Register
  const mergedMonthlyNotes: Record<string, MonthlyNote> = {
    ...(local.monthlyNotes ?? {}),
  };
  for (const [ym, remoteNote] of Object.entries(safeRemote.monthlyNotes ?? {})) {
    const localNote = mergedMonthlyNotes[ym];
    if (!localNote || (remoteNote.updatedAt || '') > (localNote.updatedAt || '')) {
      mergedMonthlyNotes[ym] = remoteNote;
    }
  }

  // 6. CRDT G-Set Union: Connected Devices
  const mergedDevices: Record<string, ConnectedDeviceRecord> = {
    ...(local.connectedDevices ?? {}),
  };
  for (const [devId, remoteDev] of Object.entries(safeRemote.connectedDevices ?? {})) {
    const localDev = mergedDevices[devId];
    if (!localDev || (remoteDev.lastSeenAt || '') >= (localDev.lastSeenAt || '')) {
      mergedDevices[devId] = {
        ...localDev,
        ...remoteDev,
      };
    }
  }

  // 7. CRDT G-Set Union: Append-Only Audit Log (capped to latest 200)
  const auditById = new Map<string, AuditLogEntry>();
  for (const entry of local.auditLog ?? []) {
    if (entry?.id) auditById.set(entry.id, entry);
  }
  const incomingAudits = [
    ...(safeRemote.auditLog ?? []),
    ...remoteAuditLog,
  ];
  for (const entry of incomingAudits) {
    if (!entry?.id) continue;
    const existing = auditById.get(entry.id);
    if (!existing) {
      auditById.set(entry.id, { ...entry, synced: true });
    } else if (!existing.synced) {
      auditById.set(entry.id, { ...existing, synced: true });
    }
  }

  const mergedAuditLog = Array.from(auditById.values())
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
    .slice(0, MAX_AUDIT_LOG_ENTRIES);

  const nextStateUpdatedAt =
    [local.stateUpdatedAt, safeRemote.stateUpdatedAt || ''].sort().pop() ||
    new Date().toISOString();

  // 8. Saved Friends Set-Union minus tombstoned friend names
  const mergedFriends = Array.from(
    new Set([
      ...(local.savedFriends ?? []),
      ...(safeRemote.savedFriends ?? []),
    ])
  ).filter((name) => {
    const norm = name.trim().toLowerCase();
    if (!norm) return false;
    return !mergedDeletedFriendNames[norm];
  });

  // 9. CRDT Set-Union: Behavioral Streak 2.0
  const mergedStreak = mergeStreakState(local.streak, safeRemote.streak);

  const mergedState: SyncableAppState = {
    schemaVersion: Math.max(local.schemaVersion || 7, safeRemote.schemaVersion || 7),
    stateUpdatedAt: nextStateUpdatedAt,
    userProfile: mergedProfile,
    transactions: finalTransactions,
    categories: mergedCategories.items,
    categoriesUpdatedAt: mergedCategories.updatedAt,
    presets: mergedPresets.items,
    presetsUpdatedAt: mergedPresets.updatedAt,
    monthlyNotes: mergedMonthlyNotes,
    recurringRules: mergedRecurring,
    savedFriends: mergedFriends,
    deletedFriendNames: mergedDeletedFriendNames,
    cards: mergedCards,
    installments: mergedInstallments,
    savingsGoals: mergedGoals,
    plannedExpenses: mergedPlanned,
    streak: mergedStreak,
    deletedTransactionIds: mergedDeletedTxIds,
    deletedEntityIds: mergedDeletedEntityIds,
    connectedDevices: mergedDevices,
    auditLog: mergedAuditLog,
  };

  const changedFromLocal =
    mergedState.transactions.length !== local.transactions.length ||
    mergedState.categories.length !== local.categories.length ||
    mergedState.presets.length !== local.presets.length ||
    mergedState.recurringRules.length !== (local.recurringRules?.length ?? 0) ||
    mergedState.savedFriends.length !== (local.savedFriends?.length ?? 0) ||
    mergedState.cards.length !== (local.cards?.length ?? 0) ||
    mergedState.installments.length !== (local.installments?.length ?? 0) ||
    mergedState.savingsGoals.length !== (local.savingsGoals?.length ?? 0) ||
    mergedState.plannedExpenses.length !== (local.plannedExpenses?.length ?? 0) ||
    mergedState.userProfile.updatedAt !== local.userProfile.updatedAt ||
    (mergedState.streak?.loggedDates.length ?? 0) !== (local.streak?.loggedDates.length ?? 0) ||
    (mergedState.streak?.noSpendDates.length ?? 0) !== (local.streak?.noSpendDates.length ?? 0) ||
    Object.keys(mergedState.deletedTransactionIds).length !==
      Object.keys(local.deletedTransactionIds).length ||
    Object.keys(mergedState.deletedEntityIds).length !==
      Object.keys(local.deletedEntityIds).length ||
    Object.keys(mergedState.connectedDevices).length !==
      Object.keys(local.connectedDevices).length ||
    mergedState.auditLog.length !== local.auditLog.length ||
    mergedState.stateUpdatedAt !== local.stateUpdatedAt ||
    preservedDriveLinks > 0 ||
    suppressedZombies > 0 ||
    mergedState.transactions.some((tx, i) => {
      const localTx = local.transactions[i];
      return (
        !localTx ||
        localTx.id !== tx.id ||
        localTx.updatedAt !== tx.updatedAt ||
        localTx.attachment?.driveFileId !== tx.attachment?.driveFileId
      );
    });

  return {
    mergedState,
    changedFromLocal,
    stats: {
      totalTransactions: finalTransactions.length,
      preservedDriveLinks,
      suppressedZombies,
      peerDevicesCount: Object.keys(mergedDevices).length,
      auditEntriesCount: mergedAuditLog.length,
    },
  };
}
