import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CategoryConfig,
  EmailDigestConfig,
  FinancialStatusMood,
  InstallmentPlan,
  LifeStage,
  PaydayRule,
  PaymentCard,
  PlannedExpense,
  PresetItem,
  PrimaryIncomeSource,
  ReceiptAttachment,
  RecurringAmountMode,
  RecurringFrequency,
  RecurringRule,
  SavingsGoal,
  StreakState,
  ToastMessage,
  TrackingStartMode,
  Transaction,
  UserProfile,
} from '../types/finance';
import {
  AppThemeId,
  AuditLogEntry,
  AuthUserSession,
  DevicePreferences,
  GoogleWorkspaceSession,
  MagicPairingPayload,
  MediaOutboxItem,
  PinLockScope,
  SyncableAppState,
  SyncTelemetry,
  WriteAheadDraft,
} from '../types/sync';
import {
  createDemoCards,
  createDemoInstallments,
  createDemoPlannedExpenses,
  createDemoRecurringRules,
  createDemoSavingsGoals,
  createDemoTransactions,
  DEFAULT_CATEGORIES,
  DEFAULT_PRESETS,
} from '../data/demoData';
import {
  generateId,
  getCurrentYearMonth,
  getTodayISO,
  roundSatang,
  shiftYearMonth,
} from '../utils/format';
import {
  createDefaultUserProfile,
  DebouncedStateWriter,
  DEFAULT_SAVED_FRIENDS,
  loadDevicePreferences,
  loadLocalState,
  loadWalDraft,
  saveDevicePreferences,
  STORAGE_KEYS,
  writeWalDraft,
} from '../services/localPersistence';
import {
  isValidAppsScriptUrl,
  LocalFirstSyncEngine,
  pingAppsScript,
  resolveActiveSyncTransport,
} from '../services/syncEngine';
import { MAX_AUDIT_LOG_ENTRIES, reconcileStates } from '../services/reconciler';
import {
  clearAllMediaStorage,
  deleteMediaBlob,
  listMediaOutbox,
  removeMediaOutboxByBlobKey,
} from '../services/idbStorage';
import {
  initGoogleWorkspaceAuth,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from '../services/googleWorkspaceSync';
import {
  buildCfoVaultFile,
  decodePairingInput,
  hashPinPBKDF2,
  parseCfoVaultFile,
  verifyPinPBKDF2,
} from '../services/cryptoVault';
import {
  buildTransactionFromRecurring,
  resolveMultiMonthSchedule,
} from '../engines/recurringEngine';
import { getReceivablePaidAmount, getReceivableRemainingAmount } from '../engines/splitEngine';
import {
  buildInstallmentMonthTransaction,
  isInstallmentPaidInMonth,
} from '../engines/cardsInstallmentsEngine';
import {
  createInitialStreakState,
  evaluateStreakStatus,
  generateMicroRewardMessage,
  MAX_FREEZE_SHIELDS,
} from '../engines/streakNudgeEngine';

function computeNextStreakState(
  prevStreak: StreakState | undefined,
  prevTransactions: Transaction[],
  nextTransactions: Transaction[],
  patch: {
    loggedDates?: string[];
    noSpendDates?: string[];
    usedFreezeDates?: string[];
    freezeShieldsOverride?: number;
  },
  now: string
): StreakState {
  const safePrev = prevStreak ?? createInitialStreakState(now);
  const beforeEval = evaluateStreakStatus(safePrev, prevTransactions);

  const candidate: StreakState = {
    loggedDates: patch.loggedDates ?? safePrev.loggedDates,
    noSpendDates: patch.noSpendDates ?? safePrev.noSpendDates,
    usedFreezeDates: patch.usedFreezeDates ?? safePrev.usedFreezeDates,
    freezeShields:
      typeof patch.freezeShieldsOverride === 'number'
        ? Math.max(0, Math.min(MAX_FREEZE_SHIELDS, patch.freezeShieldsOverride))
        : safePrev.freezeShields,
    longestStreak: safePrev.longestStreak ?? 0,
    updatedAt: now,
  };

  const afterEval = evaluateStreakStatus(candidate, nextTransactions);
  const prevMilestones = Math.floor(beforeEval.currentStreak / 7);
  const nextMilestones = Math.floor(afterEval.currentStreak / 7);
  const milestoneBonus = nextMilestones > prevMilestones ? nextMilestones - prevMilestones : 0;

  return {
    ...candidate,
    usedFreezeDates: Array.from(
      new Set([...(candidate.usedFreezeDates ?? []), ...(afterEval.usedFreezeDates ?? [])])
    ).sort(),
    longestStreak: Math.max(
      safePrev.longestStreak ?? 0,
      afterEval.longestStreak,
      afterEval.currentStreak
    ),
    freezeShields: Math.max(
      0,
      Math.min(MAX_FREEZE_SHIELDS, candidate.freezeShields + milestoneBonus)
    ),
    updatedAt: now,
  };
}
import {
  fetchAuthSession,
  saveEmailDigestConfig as saveEmailDigestConfigApi,
} from '../services/authService';

export interface OnboardingDepositAccountInput {
  id: string;
  nickname: string;
  bankName?: string;
  type: 'bank_account' | 'debit_wallet' | 'cash';
  openingBalance: number;
}

export interface OnboardingBillInput {
  id?: string;
  title: string;
  amount: number;
  category: string;
  dayOfMonth: number;
  frequency?: RecurringFrequency;
  intervalMonths?: number;
  lastPaidYearMonth?: string;
  amountMode?: RecurringAmountMode;
  sinkingFundEnabled?: boolean;
  alreadyPaidThisMonth?: boolean;
  paymentMethodId?: string;
}

export interface OnboardingCardInput {
  name: string;
  creditLimit: number;
  statementCloseDay: number;
  paymentDueDay: number;
}

export interface OnboardingInstallmentInput {
  title: string;
  monthlyInstallment: number;
  totalMonths: number;
  paidMonths: number;
  cardName?: string;
}

export interface OnboardingPayload {
  name: string;
  lifeStage: LifeStage;
  financialStatusMood?: FinancialStatusMood;
  primaryGoals?: string[];
  trackingStartMode?: TrackingStartMode;
  scheduledStartYearMonth?: string;
  midMonthCatchupBalance?: number;
  primaryIncomeTitle: string;
  primaryMonthlyIncome: number;
  primaryIncomes?: PrimaryIncomeSource[];
  paydayRule: PaydayRule;
  paydayDay?: number;
  variableIncomeTags: string[];
  variableIncomeThisMonth?: number;
  fixedBills: OnboardingBillInput[];
  envelopeBudgets: Record<string, number>;
  envelopesEnabled?: boolean;
  monthlySavingsTarget: number;
  seedCurrentMonthIncome: boolean;
  openCloudSyncAfter: boolean;
  depositAccounts?: OnboardingDepositAccountInput[];
  cards?: OnboardingCardInput[];
  installments?: OnboardingInstallmentInput[];
  themeId?: AppThemeId;
}

function createInitialState(prefs: DevicePreferences): SyncableAppState {
  const existing = loadLocalState();
  if (existing) {
    const hasDemoTxs = existing.transactions.some((t) => t.isDemo);
    const shouldSeedDemoCards =
      hasDemoTxs &&
      existing.cards.length === 0 &&
      !Object.keys(existing.deletedEntityIds ?? {}).some((id) => id.startsWith('demo_card_'));
    const shouldSeedDemoInstallments =
      hasDemoTxs &&
      existing.installments.length === 0 &&
      !Object.keys(existing.deletedEntityIds ?? {}).some((id) => id.startsWith('demo_ins_'));
    const shouldSeedDemoGoals =
      hasDemoTxs &&
      existing.savingsGoals.length === 0 &&
      !Object.keys(existing.deletedEntityIds ?? {}).some((id) => id.startsWith('demo_goal_'));
    const shouldSeedDemoPlans =
      hasDemoTxs &&
      existing.plannedExpenses.length === 0 &&
      !Object.keys(existing.deletedEntityIds ?? {}).some((id) => id.startsWith('demo_plan_'));

    return {
      ...existing,
      schemaVersion: Math.max(existing.schemaVersion || 7, 7),
      categories:
        existing.categories.length > 0 ? existing.categories : DEFAULT_CATEGORIES,
      presets: existing.presets.length > 0 ? existing.presets : DEFAULT_PRESETS,
      cards: shouldSeedDemoCards ? createDemoCards() : existing.cards,
      installments: shouldSeedDemoInstallments
        ? createDemoInstallments()
        : existing.installments,
      savingsGoals: shouldSeedDemoGoals
        ? createDemoSavingsGoals()
        : existing.savingsGoals,
      plannedExpenses: shouldSeedDemoPlans
        ? createDemoPlannedExpenses(getCurrentYearMonth())
        : existing.plannedExpenses,
      streak: existing.streak ?? createInitialStreakState(),
      deletedFriendNames: existing.deletedFriendNames ?? {},
    };
  }

  const now = new Date().toISOString();
  const initialized = localStorage.getItem(STORAGE_KEYS.DEMO_INIT);
  const currentYM = getCurrentYearMonth();
  const transactions = initialized
    ? []
    : createDemoTransactions(currentYM);
  const recurringRules = initialized ? [] : createDemoRecurringRules();
  const cards = initialized ? [] : createDemoCards();
  const installments = initialized ? [] : createDemoInstallments();
  const savingsGoals = initialized ? [] : createDemoSavingsGoals();
  const plannedExpenses = initialized ? [] : createDemoPlannedExpenses(currentYM);

  if (!initialized) {
    try {
      localStorage.setItem(STORAGE_KEYS.DEMO_INIT, '1');
    } catch {
      // Ignore
    }
  }

  return {
    schemaVersion: 7,
    stateUpdatedAt: now,
    userProfile: createDefaultUserProfile(false),
    transactions,
    categories: DEFAULT_CATEGORIES,
    categoriesUpdatedAt: now,
    presets: DEFAULT_PRESETS,
    presetsUpdatedAt: now,
    monthlyNotes: {},
    recurringRules,
    savedFriends: [...DEFAULT_SAVED_FRIENDS],
    deletedFriendNames: {},
    cards,
    installments,
    savingsGoals,
    plannedExpenses,
    streak: createInitialStreakState(),
    deletedTransactionIds: {},
    deletedEntityIds: {},
    connectedDevices: {
      [prefs.deviceId]: {
        deviceId: prefs.deviceId,
        deviceName: prefs.deviceName,
        platform: prefs.platform,
        lastSeenAt: now,
      },
    },
    auditLog: [
      {
        id: generateId('aud'),
        timestamp: now,
        deviceId: prefs.deviceId,
        deviceName: prefs.deviceName,
        action: 'INIT_LOCAL_DB',
        detail: `เริ่มต้นฐานข้อมูล Local-First (${transactions.length} รายการ)`,
        synced: false,
      },
    ],
  };
}

export function useFinanceStore() {
  const [devicePrefs, setDevicePrefs] = useState<DevicePreferences>(loadDevicePreferences);
  const [state, setState] = useState<SyncableAppState>(() =>
    createInitialState(loadDevicePreferences())
  );
  const [walDraft, setWalDraft] = useState<WriteAheadDraft>(loadWalDraft);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [mediaOutboxItems, setMediaOutboxItems] = useState<MediaOutboxItem[]>([]);
  const [googleSession, setGoogleSession] = useState<GoogleWorkspaceSession>({
    signedIn: false,
    hasAccessToken: false,
    email: null,
    displayName: null,
    photoURL: null,
  });
  const [isGoogleConnecting, setIsGoogleConnecting] = useState(false);
  // Phase 11-12: Managed Cloud Auth Session & Privacy Blur
  const [authSession, setAuthSessionState] = useState<AuthUserSession | null>(null);
  const [authSessionChecked, setAuthSessionChecked] = useState(false);
  const [canClaimInitialAdmin, setCanClaimInitialAdmin] = useState(false);
  const [pendingAccountSwitch, setPendingAccountSwitch] = useState<{
    incomingSession: AuthUserSession;
    previousOwnerId: string;
  } | null>(null);
  const [isPrivacyBlurred, setIsPrivacyBlurred] = useState<boolean>(() =>
    Boolean(loadDevicePreferences().autoMaskAmounts)
  );
  // Strictly in-memory E2EE passphrase (NEVER persisted in localStorage)
  const [e2eePassphrase, setE2eePassphrase] = useState<string | null>(null);
  const [pendingPairing, setPendingPairing] = useState<MagicPairingPayload | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const prefsRef = useRef(devicePrefs);
  prefsRef.current = devicePrefs;
  const e2eePassphraseRef = useRef<string | null>(e2eePassphrase);
  e2eePassphraseRef.current = e2eePassphrase;
  const previousE2EEPassphraseRef = useRef<string | null>(null);
  const authSessionRef = useRef<AuthUserSession | null>(authSession);
  authSessionRef.current = authSession;
  const versionRef = useRef(0);

  const writerRef = useRef<DebouncedStateWriter | null>(null);
  const engineRef = useRef<LocalFirstSyncEngine | null>(null);

  const [telemetry, setTelemetry] = useState<SyncTelemetry>(() => ({
    phase: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle',
    activeMode: devicePrefs.syncMode,
    isSyncInFlight: false,
    isDirty: false,
    dirtyVersion: 0,
    lastSyncedAt: null,
    lastRttMs: null,
    lastChunkCount: 1,
    lastPayloadChars: 0,
    tombstoneCount: 0,
    pendingAuditCount: 0,
    mediaOutboxCount: 0,
    idleGateCountdownSec: 0,
    isUserEditing: false,
    e2eeActive: Boolean(devicePrefs.e2eeEnabled),
    e2eeUnlocked: !devicePrefs.e2eeEnabled,
    googleConnected: false,
  }));

  const refreshMediaOutboxList = useCallback(async () => {
    const items = await listMediaOutbox();
    setMediaOutboxItems(items);
  }, []);

  const showToast = useCallback(
    (
      message: string,
      options?: { type?: 'success' | 'error' | 'info'; undoAction?: () => void }
    ) => {
      const id = generateId('toast');
      setToasts((prev) => [
        ...prev.slice(-2),
        {
          id,
          message,
          type: options?.type ?? 'success',
          undoAction: options?.undoAction,
        },
      ]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, options?.undoAction ? 5500 : 3400);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (devicePrefs.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.dataset.theme = devicePrefs.themeId || 'minimal';
  }, [devicePrefs.darkMode, devicePrefs.themeId]);

  useEffect(() => {
    const writer = new DebouncedStateWriter({
      onQuotaError: (msg) => {
        showToast(msg, { type: 'error' });
      },
    });
    writerRef.current = writer;
    writer.schedule(stateRef.current, versionRef.current);

    const engine = new LocalFirstSyncEngine({
      getState: () => stateRef.current,
      getPrefs: () => prefsRef.current,
      getE2EEPassphrase: () => e2eePassphraseRef.current,
      getPreviousE2EEPassphrase: () => previousE2EEPassphraseRef.current,
      clearPreviousE2EEPassphrase: () => {
        previousE2EEPassphraseRef.current = null;
      },
      isManagedAuthenticated: () => Boolean(authSessionRef.current?.authenticated),
      updateDevicePrefsSilent: (patch) => {
        setDevicePrefs((prev) => {
          const next = { ...prev, ...patch };
          prefsRef.current = next;
          saveDevicePreferences(next);
          return next;
        });
      },
      applyReconciledState: (reconciled) => {
        versionRef.current += 1;
        stateRef.current = reconciled;
        setState(reconciled);
        writer.schedule(reconciled, versionRef.current);
        void refreshMediaOutboxList();
      },
      patchTransactionDriveLink: (txId, attachmentId, driveFileId, driveFileUrl) => {
        const now = new Date().toISOString();
        setState((prev) => {
          const nextTxs = prev.transactions.map((tx) => {
            if (tx.id !== txId || !tx.attachment) return tx;
            if (tx.attachment.id !== attachmentId && tx.attachment.driveFileId) return tx;
            return {
              ...tx,
              updatedAt: now,
              attachment: {
                ...tx.attachment,
                driveFileId,
                driveFileUrl,
                uploadStatus: 'uploaded' as const,
                updatedAt: now,
              },
            };
          });
          const nextState: SyncableAppState = {
            ...prev,
            stateUpdatedAt: now,
            transactions: nextTxs,
            auditLog: [
              {
                id: generateId('aud'),
                timestamp: now,
                deviceId: prefsRef.current.deviceId,
                deviceName: prefsRef.current.deviceName,
                action: 'UPLOAD_FILE',
                detail: `อัปโหลดสลิปขึ้น Google Drive (${driveFileId.slice(0, 8)}…)`,
                synced: false,
              },
              ...prev.auditLog,
            ].slice(0, MAX_AUDIT_LOG_ENTRIES),
          };
          versionRef.current += 1;
          stateRef.current = nextState;
          writer.schedule(nextState, versionRef.current);
          return nextState;
        });
        void refreshMediaOutboxList();
      },
      onTelemetryChange: (nextTel) => {
        setTelemetry(nextTel);
      },
    });

    engineRef.current = engine;
    setTelemetry(engine.getTelemetry());
    void refreshMediaOutboxList();

    return () => {
      engine.dispose();
      writer.dispose();
    };
  }, [refreshMediaOutboxList, showToast]);

  const refreshAuthSession = useCallback(async () => {
    try {
      const { session, canClaimInitialAdmin: claimable } = await fetchAuthSession();
      authSessionRef.current = session;
      setAuthSessionState(session);
      setCanClaimInitialAdmin(claimable);
      void engineRef.current?.refreshMetrics();
      return session;
    } finally {
      setAuthSessionChecked(true);
    }
  }, []);

  const setAuthSession = useCallback(
    (session: AuthUserSession | null, triggerSync = true) => {
      authSessionRef.current = session;
      setAuthSessionState(session);
      if (session?.authenticated) {
        const incomingUid = session.immutableUserId;
        const previousOwnerId = prefsRef.current.ownerImmutableUserId;
        const hasRealLocalData = stateRef.current.transactions.some((t) => !t.isDemo);

        if (
          incomingUid &&
          previousOwnerId &&
          previousOwnerId !== incomingUid &&
          hasRealLocalData
        ) {
          setPendingAccountSwitch({
            incomingSession: session,
            previousOwnerId,
          });
          void engineRef.current?.refreshMetrics();
          return;
        }

        // If logging in on a brand-new device that hasn't completed onboarding yet,
        // strip initial local demo items FIRST so demo data never pollutes the user's cloud account!
        if (!stateRef.current.userProfile.onboardingCompleted && !hasRealLocalData) {
          const cleanInitial: SyncableAppState = {
            ...stateRef.current,
            transactions: [],
            recurringRules: [],
            cards: [],
            installments: [],
            savingsGoals: [],
            plannedExpenses: [],
            userProfile: {
              ...stateRef.current.userProfile,
              name: session.displayName || stateRef.current.userProfile.name,
              updatedAt: '1970-01-01T00:00:00.000Z',
            },
          };
          stateRef.current = cleanInitial;
          setState(cleanInitial);
        }

        setDevicePrefs((prev) => {
          const next: DevicePreferences = {
            ...prev,
            syncMode: prev.syncMode === 'local_only' ? 'managed_cloud' : prev.syncMode,
            ownerImmutableUserId: incomingUid || prev.ownerImmutableUserId,
          };
          prefsRef.current = next;
          saveDevicePreferences(next);
          return next;
        });
        if (triggerSync) {
          window.setTimeout(() => {
            void engineRef.current?.syncNow('auth_login').then(() => {
              // If user signed in from a 2nd device and pulled existing records (or chose to sign in instead of onboarding),
              // ensure onboardingCompleted is unlocked if they already have cloud data!
              const cur = stateRef.current;
              const hasPulledAnyData =
                cur.userProfile.onboardingCompleted ||
                cur.transactions.length > 0 ||
                cur.cards.length > 0 ||
                cur.recurringRules.length > 0;
              if (hasPulledAnyData && !cur.userProfile.onboardingCompleted) {
                const nowIso = new Date().toISOString();
                const unlocked: SyncableAppState = {
                  ...cur,
                  userProfile: {
                    ...cur.userProfile,
                    name: cur.userProfile.name || session.displayName || session.username,
                    onboardingCompleted: true,
                    updatedAt: nowIso,
                  },
                  stateUpdatedAt: nowIso,
                };
                stateRef.current = unlocked;
                setState(unlocked);
                writerRef.current?.schedule(unlocked, Date.now());
              }
            });
          }, 200);
        }
      }
      void engineRef.current?.refreshMetrics();
    },
    []
  );

  const dismissAccountSwitch = useCallback(() => {
    setPendingAccountSwitch(null);
  }, []);

  const resolveAccountSwitch = useCallback(
    (mode: 'replace' | 'merge') => {
      const pending = pendingAccountSwitch;
      if (!pending) return;
      const incomingUid = pending.incomingSession.immutableUserId;
      setPendingAccountSwitch(null);

      if (mode === 'replace') {
        const now = new Date().toISOString();
        const freshState: SyncableAppState = {
          ...stateRef.current,
          transactions: [],
          deletedTransactionIds: {},
          recurringRules: [],
          cards: [],
          installments: [],
          savingsGoals: [],
          plannedExpenses: [],
          deletedEntityIds: {},
          monthlyNotes: {},
          streak: createInitialStreakState(now),
          userProfile: {
            ...stateRef.current.userProfile,
            onboardingCompleted: true,
            updatedAt: now,
          },
          stateUpdatedAt: now,
        };
        stateRef.current = freshState;
        setState(freshState);
        writerRef.current?.schedule(freshState, Date.now());
        writerRef.current?.flushNow();
      }

      setDevicePrefs((prev) => {
        const next: DevicePreferences = {
          ...prev,
          syncMode: prev.syncMode === 'local_only' ? 'managed_cloud' : prev.syncMode,
          ownerImmutableUserId: incomingUid || prev.ownerImmutableUserId,
        };
        prefsRef.current = next;
        saveDevicePreferences(next);
        return next;
      });

      window.setTimeout(() => {
        void engineRef.current?.syncNow('auth_login');
      }, 250);
      showToast(
        mode === 'replace'
          ? 'ล้างข้อมูลเก่าในเครื่องและกำลังดึงข้อมูลบัญชีใหม่'
          : 'รวมข้อมูลในเครื่องเข้ากับบัญชีใหม่แล้ว',
        { type: 'success' }
      );
    },
    [pendingAccountSwitch, showToast]
  );

  // Hydrate Managed Cloud Auth session on mount
  useEffect(() => {
    void refreshAuthSession();
  }, [refreshAuthSession]);

  // Listen to Firebase Auth state for 1-Click Google Drive & Sheets Sync
  useEffect(() => {
    const unsubscribe = initGoogleWorkspaceAuth((session) => {
      setGoogleSession(session);
      void engineRef.current?.refreshMetrics();
    });
    return () => unsubscribe();
  }, []);

  // Detect Magic QR Device Pairing URL fragment (#pair=...) strictly client-side and wipe hash immediately
  useEffect(() => {
    const inspectHash = () => {
      if (typeof window === 'undefined') return;
      const hash = window.location.hash || '';
      if (!hash.includes('pair=')) return;
      const decoded = decodePairingInput(hash);
      try {
        window.history.replaceState(
          null,
          document.title,
          window.location.pathname + window.location.search
        );
      } catch {
        // Ignore history restrictions in sandboxed iframe
      }
      if (decoded) {
        setPendingPairing(decoded);
      }
    };
    inspectHash();
    window.addEventListener('hashchange', inspectHash);
    return () => window.removeEventListener('hashchange', inspectHash);
  }, []);

  const commitMutation = useCallback(
    (
      updater: (prev: SyncableAppState, now: string, prefs: DevicePreferences) => SyncableAppState,
      auditAction?: string,
      auditDetail?: string
    ) => {
      const now = new Date().toISOString();
      const prefs = prefsRef.current;

      setState((prev) => {
        let next = updater(prev, now, prefs);
        if (auditAction) {
          const entry: AuditLogEntry = {
            id: generateId('aud'),
            timestamp: now,
            deviceId: prefs.deviceId,
            deviceName: prefs.deviceName,
            action: auditAction,
            detail: auditDetail,
            synced: false,
          };
          next = {
            ...next,
            auditLog: [entry, ...next.auditLog].slice(0, MAX_AUDIT_LOG_ENTRIES),
          };
        }
        next = {
          ...next,
          stateUpdatedAt: now,
          connectedDevices: {
            ...next.connectedDevices,
            [prefs.deviceId]: {
              deviceId: prefs.deviceId,
              deviceName: prefs.deviceName,
              platform: prefs.platform,
              lastSeenAt: now,
              lastRttMs: next.connectedDevices[prefs.deviceId]?.lastRttMs,
            },
          },
        };

        versionRef.current += 1;
        stateRef.current = next;
        writerRef.current?.schedule(next, versionRef.current);
        return next;
      });

      window.setTimeout(() => {
        engineRef.current?.notifyLocalMutation();
        void refreshMediaOutboxList();
      }, 0);
    },
    [refreshMediaOutboxList]
  );

  const updateWalDraft = useCallback((patch: Partial<WriteAheadDraft>) => {
    const next = writeWalDraft(patch);
    setWalDraft(next);
  }, []);

  const setUserEditing = useCallback((editing: boolean) => {
    engineRef.current?.setUserEditing(editing);
  }, []);

  const updateDevicePrefs = useCallback(
    (patch: Partial<DevicePreferences>) => {
      setDevicePrefs((prev) => {
        const next = { ...prev, ...patch };
        prefsRef.current = next;
        saveDevicePreferences(next);
        return next;
      });
      if (patch.heartbeatSec !== undefined || patch.autoSyncEnabled !== undefined) {
        window.setTimeout(() => engineRef.current?.restartHeartbeat(), 0);
      }
      if (patch.deviceName !== undefined || patch.platform !== undefined) {
        commitMutation(
          (prev, now, prefs) => ({
            ...prev,
            connectedDevices: {
              ...prev.connectedDevices,
              [prefs.deviceId]: {
                ...prev.connectedDevices[prefs.deviceId],
                deviceId: prefs.deviceId,
                deviceName: patch.deviceName ?? prefs.deviceName,
                platform: patch.platform ?? prefs.platform,
                lastSeenAt: now,
              },
            },
          }),
          'UPDATE_DEVICE_NAME',
          patch.deviceName
        );
      }
    },
    [commitMutation]
  );

  const toggleDarkMode = useCallback(() => {
    updateDevicePrefs({ darkMode: !prefsRef.current.darkMode });
  }, [updateDevicePrefs]);

  // Update UserProfile (LWW)
  const updateUserProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          userProfile: {
            ...prev.userProfile,
            ...patch,
            updatedAt: now,
          },
        }),
        'UPDATE_PROFILE',
        patch.name
          ? `อัปเดตโปรไฟล์ (${patch.name})`
          : patch.monthlySavingsTarget !== undefined
            ? `ตั้งเป้ายอดล็อกเงินเก็บ ฿${patch.monthlySavingsTarget.toLocaleString('th-TH')}`
            : undefined
      );
    },
    [commitMutation]
  );

  // Complete Smart Personal CFO Onboarding 2.0 (supports first-run clean demo purge AND revisit merge)
  const completeOnboarding = useCallback(
    (payload: OnboardingPayload, activeYearMonth: string, isRevisit = false) => {
      if (payload.themeId) {
        updateDevicePrefs({ themeId: payload.themeId });
      }

      commitMutation(
        (prev, now, prefs) => {
          const resolvedIncomes: PrimaryIncomeSource[] =
            payload.primaryIncomes && payload.primaryIncomes.length > 0
              ? payload.primaryIncomes.filter((inc) => inc.amount > 0)
              : payload.primaryMonthlyIncome > 0
                ? [
                    {
                      id: generateId('inc'),
                      title: payload.primaryIncomeTitle.trim() || 'เงินเดือน',
                      amount: roundSatang(payload.primaryMonthlyIncome),
                      paydayRule: payload.paydayRule,
                      paydayDay: payload.paydayDay,
                    },
                  ]
                : [];

          const totalPrimaryIncome = roundSatang(
            resolvedIncomes.reduce((s, inc) => s + inc.amount, 0)
          );
          const leadIncome = resolvedIncomes[0];
          const trackingMode: TrackingStartMode = payload.trackingStartMode || 'full_current_month';

          const nextProfile: UserProfile = {
            ...prev.userProfile,
            name: payload.name.trim() || 'คุณ',
            lifeStage: payload.lifeStage,
            currency: 'THB',
            primaryIncomeTitle:
              leadIncome?.title || payload.primaryIncomeTitle.trim() || 'เงินเดือน',
            primaryMonthlyIncome: totalPrimaryIncome || payload.primaryMonthlyIncome,
            primaryIncomes: resolvedIncomes,
            paydayRule: leadIncome?.paydayRule || payload.paydayRule,
            paydayDay: leadIncome?.paydayDay ?? payload.paydayDay,
            variableIncomeTags: payload.variableIncomeTags,
            financialStatusMood: payload.financialStatusMood ?? prev.userProfile.financialStatusMood,
            primaryGoals: payload.primaryGoals ?? prev.userProfile.primaryGoals,
            trackingStartMode: trackingMode,
            scheduledStartYearMonth:
              trackingMode === 'start_next_month'
                ? payload.scheduledStartYearMonth
                : undefined,
            midMonthCatchupBalance:
              trackingMode === 'mid_month_catchup'
                ? roundSatang(payload.midMonthCatchupBalance || 0)
                : undefined,
            midMonthCatchupYearMonth:
              trackingMode === 'mid_month_catchup' ? activeYearMonth : undefined,
            envelopesEnabled:
              typeof payload.envelopesEnabled === 'boolean'
                ? payload.envelopesEnabled
                : false,
            monthlySavingsTarget: roundSatang(payload.monthlySavingsTarget),
            onboardingCompleted: true,
            tourCompleted: isRevisit ? prev.userProfile.tourCompleted : false,
            updatedAt: now,
          };

          const nextCategories = prev.categories.map((cat) => {
            const customBudget = payload.envelopeBudgets[cat.id];
            if (typeof customBudget === 'number') {
              return { ...cat, budget: customBudget, updatedAt: now };
            }
            return cat;
          });

          const nextDeletedTx = { ...prev.deletedTransactionIds };
          const nextDeletedEntities = { ...prev.deletedEntityIds };

          const isDemoEntity = (id: string, isDemoFlag?: boolean) =>
            Boolean(isDemoFlag || id.startsWith('demo_'));

          // First-time onboarding strictly purges ALL demo records across every collection with tombstones
          let baseTransactions = prev.transactions;
          let baseRecurring = prev.recurringRules;
          let baseCards = prev.cards;
          let baseInstallments = prev.installments;
          let baseGoals = prev.savingsGoals;
          let basePlanned = prev.plannedExpenses;

          if (!isRevisit) {
            baseTransactions = prev.transactions.filter((t) => {
              if (isDemoEntity(t.id, t.isDemo)) {
                nextDeletedTx[t.id] = now;
                return false;
              }
              return true;
            });
            baseRecurring = prev.recurringRules.filter((r) => {
              if (isDemoEntity(r.id, r.isDemo)) {
                nextDeletedEntities[r.id] = now;
                return false;
              }
              return true;
            });
            baseCards = prev.cards.filter((c) => {
              if (isDemoEntity(c.id)) {
                nextDeletedEntities[c.id] = now;
                return false;
              }
              return true;
            });
            baseInstallments = prev.installments.filter((i) => {
              if (isDemoEntity(i.id)) {
                nextDeletedEntities[i.id] = now;
                return false;
              }
              return true;
            });
            baseGoals = prev.savingsGoals.filter((g) => {
              if (isDemoEntity(g.id)) {
                nextDeletedEntities[g.id] = now;
                return false;
              }
              return true;
            });
            basePlanned = prev.plannedExpenses.filter((p) => {
              if (isDemoEntity(p.id)) {
                nextDeletedEntities[p.id] = now;
                return false;
              }
              return true;
            });
          }

          // Deposit / Bank / Wallet / Cash accounts with starting carry-forward balances ("ยอดยกมา")
          const accountThemes: PaymentCard['colorTheme'][] = [
            'emerald',
            'ocean',
            'violet',
            'titanium',
            'rose_gold',
            'obsidian',
          ];
          const accountHexes = ['#059669', '#0284c7', '#6d28d9', '#475569', '#be123c', '#18181b'];
          const todayAnchorISO = getTodayISO();

          const validDepositInputs = (payload.depositAccounts || []).filter((a) =>
            a.nickname.trim()
          );
          const createdDepositAccounts: PaymentCard[] = validDepositInputs.map((acc, idx) => ({
            id: acc.id || generateId('acc'),
            nickname: acc.nickname.trim(),
            bankName: acc.bankName?.trim() || undefined,
            type: acc.type || 'bank_account',
            colorTheme: accountThemes[idx % accountThemes.length],
            color: accountHexes[idx % accountHexes.length],
            openingBalance: roundSatang(Math.max(0, Number(acc.openingBalance) || 0)),
            openingBalanceDate: todayAnchorISO,
            creditLimit: 0,
            cutoffDay: 1,
            dueDay: 1,
            updatedAt: now,
          }));

          const totalDepositOpeningBalance = roundSatang(
            createdDepositAccounts.reduce((s, a) => s + (a.openingBalance ?? 0), 0)
          );
          const hasCarryoverAccounts = !isRevisit && createdDepositAccounts.length > 0 && totalDepositOpeningBalance > 0;
          const defaultDepositAccountId = createdDepositAccounts[0]?.id;

          const createdIncomeRules: RecurringRule[] = [];
          const mutableBaseRecurring = [...baseRecurring];
          const existingRuleIndex = new Map<string, number>();
          mutableBaseRecurring.forEach((r, idx) => {
            existingRuleIndex.set(`${r.type}:${r.title.trim().toLowerCase()}`, idx);
          });

          resolvedIncomes.forEach((inc) => {
            const cleanTitle = inc.title.trim() || 'เงินเดือน';
            const key = `income:${cleanTitle.toLowerCase()}`;
            const ruleDay =
              inc.paydayRule === 'start_of_month'
                ? 1
                : inc.paydayRule === 'mid_of_month'
                  ? 15
                  : inc.paydayRule === 'specific_day'
                    ? inc.paydayDay || 25
                    : 28;
            const timingType: RecurringRule['timingType'] =
              inc.paydayRule === 'start_of_month'
                ? 'start_of_month'
                : inc.paydayRule === 'end_of_month'
                  ? 'end_of_month'
                  : 'specific_day';
            const linkedAccId = inc.targetAccountId || defaultDepositAccountId;
            const alreadyReceivedInCarryover =
              hasCarryoverAccounts && inc.receivedThisMonth !== false;
            const existingIdx = existingRuleIndex.get(key);
            if (isRevisit && existingIdx !== undefined) {
              mutableBaseRecurring[existingIdx] = {
                ...mutableBaseRecurring[existingIdx],
                title: cleanTitle,
                incomeKind: inc.paydayRule === 'flexible_unknown' ? 'variable' : 'fixed',
                amount: roundSatang(inc.amount),
                dayOfMonth: ruleDay,
                timingRule: inc.paydayRule,
                timingType,
                paymentMethodId: linkedAccId ?? mutableBaseRecurring[existingIdx].paymentMethodId,
                active: true,
                updatedAt: now,
              };
            } else if (!existingRuleIndex.has(key)) {
              const rule: RecurringRule = {
                id: generateId('rec'),
                title: cleanTitle,
                type: 'income',
                incomeKind: inc.paydayRule === 'flexible_unknown' ? 'variable' : 'fixed',
                frequency: 'monthly',
                amount: roundSatang(inc.amount),
                category: 'income',
                dayOfMonth: ruleDay,
                timingRule: inc.paydayRule,
                timingType,
                paymentMethodId: linkedAccId,
                monthlyOverrides: alreadyReceivedInCarryover
                  ? {
                      [activeYearMonth]: {
                        alreadyPaidBeforeCarryover: true,
                        updatedAt: now,
                      },
                    }
                  : undefined,
                active: true,
                isDemo: false,
                updatedAt: now,
              };
              createdIncomeRules.push(rule);
              existingRuleIndex.set(key, -1);
            }
          });

          const createdBillRules: RecurringRule[] = [];
          payload.fixedBills.forEach((bill) => {
            if (!bill.title.trim() || bill.amount <= 0) return;
            const cleanTitle = bill.title.trim();
            const key = `expense:${cleanTitle.toLowerCase()}`;
            const freq = bill.frequency || 'monthly';
            const intervalMonths =
              freq === 'every_n_months' ? Math.max(2, bill.intervalMonths || 2) : undefined;
            const sched =
              freq === 'every_n_months'
                ? resolveMultiMonthSchedule(
                    {
                      frequency: freq,
                      intervalMonths,
                      lastPaidYearMonth: bill.lastPaidYearMonth,
                    },
                    activeYearMonth
                  )
                : null;
            const linkedBillMethodId = bill.paymentMethodId || defaultDepositAccountId;
            const existingIdx = existingRuleIndex.get(key);
            if (isRevisit && existingIdx !== undefined) {
              mutableBaseRecurring[existingIdx] = {
                ...mutableBaseRecurring[existingIdx],
                title: cleanTitle,
                frequency: freq,
                intervalMonths,
                lastPaidYearMonth: bill.lastPaidYearMonth ?? mutableBaseRecurring[existingIdx].lastPaidYearMonth,
                nextDueYearMonth: sched?.nextDueYM ?? mutableBaseRecurring[existingIdx].nextDueYearMonth,
                amountMode: bill.amountMode || 'fixed',
                sinkingFundEnabled:
                  bill.sinkingFundEnabled ?? (freq === 'annual' || freq === 'every_n_months'),
                amount: roundSatang(bill.amount),
                category: bill.category || 'essentials',
                dayOfMonth: Math.min(31, Math.max(1, bill.dayOfMonth || 1)),
                paymentMethodId: linkedBillMethodId ?? mutableBaseRecurring[existingIdx].paymentMethodId,
                active: true,
                updatedAt: now,
              };
            } else if (!existingRuleIndex.has(key)) {
              createdBillRules.push({
                id: generateId('rec'),
                title: cleanTitle,
                type: 'expense',
                frequency: freq,
                intervalMonths,
                lastPaidYearMonth: bill.lastPaidYearMonth,
                nextDueYearMonth: sched?.nextDueYM,
                amountMode: bill.amountMode || 'fixed',
                sinkingFundEnabled:
                  bill.sinkingFundEnabled ?? (freq === 'annual' || freq === 'every_n_months'),
                amount: roundSatang(bill.amount),
                category: bill.category || 'essentials',
                dayOfMonth: Math.min(31, Math.max(1, bill.dayOfMonth || 1)),
                timingType: 'specific_day',
                paymentMethodId: linkedBillMethodId,
                monthlyOverrides: bill.alreadyPaidThisMonth
                  ? {
                      [activeYearMonth]: {
                        alreadyPaidBeforeCarryover: true,
                        updatedAt: now,
                      },
                    }
                  : undefined,
                active: true,
                isDemo: false,
                updatedAt: now,
              });
              existingRuleIndex.set(key, -1);
            }
          });

          const nextRecurring = isRevisit
            ? [...mutableBaseRecurring, ...createdIncomeRules, ...createdBillRules]
            : [...createdIncomeRules, ...createdBillRules, ...mutableBaseRecurring];

          // Optional Step 4: Credit Cards & Active Installments
          const cardThemes: PaymentCard['colorTheme'][] = [
            'obsidian',
            'ocean',
            'violet',
            'rose_gold',
          ];
          const createdCreditCards: PaymentCard[] = (payload.cards || [])
            .filter((c) => c.name.trim())
            .map((c, idx) => ({
              id: generateId('card'),
              nickname: c.name.trim(),
              type: 'credit_card',
              colorTheme: cardThemes[idx % cardThemes.length],
              color: ['#18181b', '#1d4ed8', '#7c3aed', '#be123c'][idx % 4],
              creditLimit: roundSatang(c.creditLimit || 30000),
              cutoffDay: Math.min(28, Math.max(1, c.statementCloseDay || 25)),
              dueDay: Math.min(28, Math.max(1, c.paymentDueDay || 10)),
              updatedAt: now,
            }));

          const createdCards: PaymentCard[] = [
            ...createdDepositAccounts,
            ...createdCreditCards,
          ];

          const cardByName = new Map(
            [...baseCards, ...createdCards].map((c) => [c.nickname.trim().toLowerCase(), c.id])
          );

          const createdInstallments: InstallmentPlan[] = (payload.installments || [])
            .filter((ins) => ins.title.trim() && ins.monthlyInstallment > 0 && ins.totalMonths > 0)
            .map((ins) => {
              const totalMonths = Math.max(1, Math.round(ins.totalMonths));
              const totalAmount = roundSatang(ins.monthlyInstallment * totalMonths);
              const matchedCardId =
                (ins.cardName && cardByName.get(ins.cardName.trim().toLowerCase())) ||
                createdCards[0]?.id ||
                baseCards[0]?.id;
              return {
                id: generateId('ins'),
                title: ins.title.trim(),
                kind: matchedCardId ? 'credit_card' : 'platform',
                cardId: matchedCardId,
                category: 'shopping',
                totalAmount,
                principalAmount: totalAmount,
                monthlyAmount: roundSatang(ins.monthlyInstallment),
                totalMonths,
                paidMonths: Math.min(Math.max(0, Math.round(ins.paidMonths || 0)), totalMonths),
                paidYearMonths: [],
                billingDay: 25,
                startDate: `${activeYearMonth}-01`,
                active: true,
                updatedAt: now,
              };
            });

          let nextTransactions = [...baseTransactions];

          // Seed initial transactions strictly linked via recurringSourceId + recurringYearMonth (ZERO 2x double-count!)
          if (!isRevisit && hasCarryoverAccounts) {
            // Seed monthly pool from actual carry-forward bank balances ("ยอดยกมา") WITHOUT setting paymentMethodId
            // so individual bank account currentBalance stays exact at openingBalance!
            nextTransactions = [
              {
                id: generateId('tx'),
                date: getTodayISO(),
                type: 'income',
                category: 'income',
                categoryId: 'income',
                title: 'ยอดยกมาจากบัญชีตั้งต้น',
                amount: totalDepositOpeningBalance,
                myShareAmount: totalDepositOpeningBalance,
                note: `รวมยอดเงินจริงจาก ${createdDepositAccounts.length} บัญชี ณ วันเริ่มใช้งาน`,
                updatedAt: now,
                createdByDeviceId: prefs.deviceId,
                isDemo: false,
              },
              ...nextTransactions,
            ];
          } else if (!isRevisit && trackingMode === 'mid_month_catchup') {
            const catchupAmt = roundSatang(payload.midMonthCatchupBalance || 0);
            if (catchupAmt > 0) {
              nextTransactions = [
                {
                  id: generateId('tx'),
                  date: getTodayISO(),
                  type: 'income',
                  category: 'income',
                  categoryId: 'income',
                  title: 'ยอดยกมาตั้งต้นกลางเดือน',
                  amount: catchupAmt,
                  myShareAmount: catchupAmt,
                  note: 'ยอดเงินคงเหลือจริงตั้งต้นระหว่างเดือน',
                  updatedAt: now,
                  createdByDeviceId: prefs.deviceId,
                  isDemo: false,
                },
                ...nextTransactions,
              ];
            }
          } else if (
            !isRevisit &&
            trackingMode === 'full_current_month' &&
            payload.seedCurrentMonthIncome
          ) {
            const seededIncomeTxs: Transaction[] = createdIncomeRules
              .filter((rule) => !rule.monthlyOverrides?.[activeYearMonth]?.alreadyPaidBeforeCarryover)
              .map((rule) => ({
                id: generateId('tx'),
                date: `${activeYearMonth}-${String(Math.min(28, rule.dayOfMonth || 1)).padStart(2, '0')}`,
                type: 'income',
                category: 'income',
                categoryId: 'income',
                title: rule.title,
                amount: rule.amount,
                myShareAmount: rule.amount,
                paymentMethodId: rule.paymentMethodId,
                recurringSourceId: rule.id,
                recurringYearMonth: activeYearMonth,
                note: 'บันทึกอัตโนมัติจากรายรับประจำ',
                updatedAt: now,
                createdByDeviceId: prefs.deviceId,
                isDemo: false,
              }));

            if (payload.variableIncomeThisMonth && payload.variableIncomeThisMonth > 0) {
              seededIncomeTxs.push({
                id: generateId('tx'),
                date: getTodayISO(),
                type: 'income',
                category: 'income',
                categoryId: 'income',
                title: payload.variableIncomeTags[0] || 'รายได้เสริมเดือนนี้',
                amount: roundSatang(payload.variableIncomeThisMonth),
                myShareAmount: roundSatang(payload.variableIncomeThisMonth),
                note: 'รายได้เสริมที่ระบุไว้ตอนตั้งค่าเริ่มต้น',
                updatedAt: now,
                createdByDeviceId: prefs.deviceId,
                isDemo: false,
              });
            }

            nextTransactions = [...seededIncomeTxs, ...nextTransactions];
          }

          return {
            ...prev,
            userProfile: nextProfile,
            categories: nextCategories,
            categoriesUpdatedAt: now,
            recurringRules: nextRecurring,
            cards: [...createdCards, ...baseCards],
            installments: [...createdInstallments, ...baseInstallments],
            savingsGoals: baseGoals,
            plannedExpenses: basePlanned,
            transactions: nextTransactions,
            deletedTransactionIds: nextDeletedTx,
            deletedEntityIds: nextDeletedEntities,
          };
        },
        'COMPLETE_ONBOARDING',
        `ตั้งค่าโปรไฟล์ 2.0 ${payload.name.trim() || 'ผู้ใช้'} (${payload.lifeStage})`
      );

      showToast(
        isRevisit
          ? 'อัปเดตโปรไฟล์และรายการประจำของคุณเรียบร้อยแล้วครับ'
          : `ยินดีต้อนรับคุณ${payload.name.trim() || ''}ครับ เลขาจัดเตรียมแผนการเงินส่วนตัวให้พร้อมแล้ว`,
        { type: 'success' }
      );
    },
    [commitMutation, showToast, updateDevicePrefs]
  );

  // Skip Wizard with pre-loaded Demo Data
  const skipOnboardingWithDemo = useCallback(
    (activeYearMonth: string) => {
      commitMutation(
        (prev, now) => {
          const hasAny = prev.transactions.length > 0;
          const nextTxs = hasAny
            ? prev.transactions
            : createDemoTransactions(activeYearMonth);
          const nextRecurring =
            prev.recurringRules.length > 0
              ? prev.recurringRules
              : createDemoRecurringRules();
          const nextCards =
            prev.cards.length > 0 ? prev.cards : createDemoCards();
          const nextInstallments =
            prev.installments.length > 0
              ? prev.installments
              : createDemoInstallments();
          const nextGoals =
            prev.savingsGoals.length > 0
              ? prev.savingsGoals
              : createDemoSavingsGoals();
          const nextPlanned =
            prev.plannedExpenses.length > 0
              ? prev.plannedExpenses
              : createDemoPlannedExpenses(activeYearMonth);
          return {
            ...prev,
            userProfile: {
              ...prev.userProfile,
              name: prev.userProfile.name || 'คุณบอส',
              onboardingCompleted: true,
              tourCompleted: false,
              updatedAt: now,
            },
            transactions: nextTxs,
            recurringRules: nextRecurring,
            cards: nextCards,
            installments: nextInstallments,
            savingsGoals: nextGoals,
            plannedExpenses: nextPlanned,
          };
        },
        'SKIP_ONBOARDING_DEMO',
        'เริ่มทดลองใช้ด้วยข้อมูลตัวอย่าง'
      );
      showToast('โหลดข้อมูลตัวอย่างเรียบร้อย ลองสำรวจแดชบอร์ดได้เลยครับ');
    },
    [commitMutation, showToast]
  );

  const addTransactions = useCallback(
    (
      entries: Array<Omit<Transaction, 'id' | 'updatedAt'> & { id?: string }>,
      options?: { silentToast?: boolean; toastLabel?: string; allowUndo?: boolean }
    ) => {
      if (entries.length === 0) return [];
      const now = new Date().toISOString();
      const devId = prefsRef.current.deviceId;

      const created: Transaction[] = entries.map((e) => ({
        ...e,
        id: e.id || generateId('tx'),
        categoryId: e.categoryId || e.category,
        myShareAmount:
          e.splitInfo?.myActualShare ?? e.myShareAmount ?? e.amount,
        // Single-source thumbnail in attachment.thumbnailDataUrl (never duplicate base64!)
        receiptThumb: undefined,
        updatedAt: now,
        createdByDeviceId: devId,
      }));

      const newFriendNames = created
        .flatMap((c) => c.splitInfo?.receivables.map((r) => r.personName.trim()) ?? [])
        .filter(Boolean);
      const todayIso = getTodayISO();

      commitMutation(
        (prev) => {
          const nextDeleted = { ...prev.deletedTransactionIds };
          created.forEach((c) => {
            delete nextDeleted[c.id];
          });
          const mergedFriends =
            newFriendNames.length > 0
              ? Array.from(new Set([...(prev.savedFriends ?? []), ...newFriendNames]))
              : prev.savedFriends;

          const nextTransactions = [...created, ...prev.transactions];
          const prevStreak = prev.streak ?? createInitialStreakState(now);
          const nextLoggedDates = prevStreak.loggedDates.includes(todayIso)
            ? prevStreak.loggedDates
            : [...prevStreak.loggedDates, todayIso].sort();
          const nextStreak = computeNextStreakState(
            prevStreak,
            prev.transactions,
            nextTransactions,
            { loggedDates: nextLoggedDates },
            now
          );

          return {
            ...prev,
            transactions: nextTransactions,
            savedFriends: mergedFriends,
            streak: nextStreak,
            deletedTransactionIds: nextDeleted,
          };
        },
        created.length === 1 ? 'ADD_TX' : 'BULK_ADD_TX',
        created.length === 1
          ? `${created[0].title} ฿${created[0].amount.toLocaleString('th-TH')}`
          : `เพิ่ม ${created.length} รายการ`
      );

      if (!options?.silentToast) {
        const createdIds = new Set(created.map((c) => c.id));
        const label =
          options?.toastLabel ??
          (created.length === 1
            ? `บันทึก "${created[0].title}" ฿${(created[0].myShareAmount ?? created[0].amount).toLocaleString('th-TH')} แล้ว`
            : `บันทึก ${created.length} รายการเรียบร้อยแล้ว`);

        showToast(label, {
          type: 'success',
          undoAction:
            options?.allowUndo !== false
              ? () => {
                  commitMutation(
                    (prev, undoNow) => {
                      const nextTombstones = { ...prev.deletedTransactionIds };
                      createdIds.forEach((id) => {
                        nextTombstones[id] = undoNow;
                      });
                      return {
                        ...prev,
                        transactions: prev.transactions.filter((t) => !createdIds.has(t.id)),
                        deletedTransactionIds: nextTombstones,
                      };
                    },
                    'UNDO_ADD_TX',
                    `ยกเลิก ${created.length} รายการ`
                  );
                  showToast('ยกเลิกการบันทึกรายการแล้ว', { type: 'info' });
                }
              : undefined,
        });
      }

      return created;
    },
    [commitMutation, showToast]
  );

  const updateTransaction = useCallback(
    (updated: Transaction) => {
      const existing = stateRef.current.transactions.find((t) => t.id === updated.id);
      const friendNames =
        updated.splitInfo?.receivables.map((r) => r.personName.trim()).filter(Boolean) ?? [];
      commitMutation(
        (prev, now) => {
          const isSpecialFlow =
            updated.type === 'receivable_settlement' || updated.type === 'card_bill_payment';
          const safeMyShare = isSpecialFlow
            ? 0
            : roundSatang(
                updated.splitInfo?.myActualShare ?? updated.myShareAmount ?? updated.amount
              );

          // If editing the amount of a single-bill receivable_settlement, sync delta back to source receivable
          const settlementDelta =
            existing &&
            existing.type === 'receivable_settlement' &&
            updated.type === 'receivable_settlement'
              ? roundSatang(updated.amount - existing.amount)
              : 0;
          const singleAlloc =
            existing?.settlementAllocations?.length === 1
              ? existing.settlementAllocations[0]
              : existing?.settlementTargetTxId && existing?.settlementReceivableId
                ? {
                    targetTxId: existing.settlementTargetTxId,
                    receivableId: existing.settlementReceivableId,
                    amount: existing.amount,
                  }
                : null;

          const nextTransactions = prev.transactions.map((t) => {
            if (t.id === updated.id) {
              const oldBlobKey = t.attachment?.localBlobKey;
              const newBlobKey = updated.attachment?.localBlobKey;
              if (oldBlobKey && oldBlobKey !== newBlobKey) {
                void deleteMediaBlob(oldBlobKey);
                void removeMediaOutboxByBlobKey(oldBlobKey);
              }
              const attachmentRemoved = Boolean(t.attachment && !updated.attachment);
              const splitRemoved = Boolean(t.splitInfo && !updated.splitInfo);
              return {
                ...updated,
                amount: roundSatang(updated.amount),
                categoryId: updated.category,
                myShareAmount: safeMyShare,
                settlementAllocations:
                  singleAlloc && settlementDelta !== 0
                    ? [
                        {
                          targetTxId: singleAlloc.targetTxId,
                          receivableId: singleAlloc.receivableId,
                          amount: roundSatang(updated.amount),
                        },
                      ]
                    : updated.settlementAllocations,
                receiptThumb: undefined,
                attachmentRemovedAt: attachmentRemoved
                  ? now
                  : updated.attachment
                    ? undefined
                    : updated.attachmentRemovedAt,
                splitRemovedAt: splitRemoved
                  ? now
                  : updated.splitInfo
                    ? undefined
                    : updated.splitRemovedAt,
                updatedAt: now,
                isDemo: false,
              };
            }

            if (
              singleAlloc &&
              settlementDelta !== 0 &&
              t.id === singleAlloc.targetTxId &&
              t.splitInfo?.receivables
            ) {
              return {
                ...t,
                updatedAt: now,
                splitInfo: {
                  ...t.splitInfo,
                  receivables: t.splitInfo.receivables.map((r) => {
                    if (r.id !== singleAlloc.receivableId) return r;
                    const nextPaid = roundSatang(
                      Math.min(r.amount, Math.max(0, getReceivablePaidAmount(r) + settlementDelta))
                    );
                    const nowSettled = nextPaid >= r.amount - 0.01;
                    return {
                      ...r,
                      paidAmount: nowSettled ? r.amount : nextPaid,
                      settled: nowSettled,
                      settledAt: nowSettled ? r.settledAt ?? now : undefined,
                    };
                  }),
                },
              };
            }

            return t;
          });

          return {
            ...prev,
            savedFriends:
              friendNames.length > 0
                ? Array.from(new Set([...(prev.savedFriends ?? []), ...friendNames]))
                : prev.savedFriends,
            transactions: nextTransactions,
          };
        },
        'EDIT_TX',
        `${updated.title} ฿${updated.amount.toLocaleString('th-TH')}`
      );
      showToast(`แก้ไข "${updated.title}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const attachReceiptToTransaction = useCallback(
    (txId: string, attachment: ReceiptAttachment) => {
      const existing = stateRef.current.transactions.find((t) => t.id === txId);
      if (
        existing?.attachment?.localBlobKey &&
        existing.attachment.localBlobKey !== attachment.localBlobKey
      ) {
        void deleteMediaBlob(existing.attachment.localBlobKey);
        void removeMediaOutboxByBlobKey(existing.attachment.localBlobKey);
      }
      commitMutation(
        (prev, now) => ({
          ...prev,
          transactions: prev.transactions.map((t) =>
            t.id === txId
              ? {
                  ...t,
                  attachment,
                  receiptThumb: undefined,
                  attachmentRemovedAt: undefined,
                  updatedAt: now,
                  isDemo: false,
                }
              : t
          ),
        }),
        'ATTACH_SLIP',
        `แนบสลิปรายการ ${txId.slice(-6)}`
      );
    },
    [commitMutation]
  );

  const deleteTransaction = useCallback(
    (txId: string) => {
      const target = stateRef.current.transactions.find((t) => t.id === txId);
      if (!target) return;

      // Capture rollback allocations for receivable_settlement
      const rollbackAllocations: Array<{
        targetTxId: string;
        receivableId: string;
        amount: number;
      }> =
        target.type === 'receivable_settlement'
          ? target.settlementAllocations && target.settlementAllocations.length > 0
            ? target.settlementAllocations
            : target.settlementTargetTxId && target.settlementReceivableId
              ? [
                  {
                    targetTxId: target.settlementTargetTxId,
                    receivableId: target.settlementReceivableId,
                    amount: target.amount,
                  },
                ]
              : []
          : [];

      const affectedCardPrevPaidKey =
        target.type === 'card_bill_payment' && target.paymentMethodId
          ? stateRef.current.cards.find((c) => c.id === target.paymentMethodId)?.lastPaidCycleKey
          : undefined;

      commitMutation(
        (prev, now) => {
          let remainingTxs = prev.transactions.filter((t) => t.id !== txId);

          // Roll back receivable paidAmount & settled status when deleting a settlement tx
          if (rollbackAllocations.length > 0) {
            const allocByTx = new Map<string, Array<{ receivableId: string; amount: number }>>();
            for (const alloc of rollbackAllocations) {
              const list = allocByTx.get(alloc.targetTxId) ?? [];
              list.push({ receivableId: alloc.receivableId, amount: alloc.amount });
              allocByTx.set(alloc.targetTxId, list);
            }

            remainingTxs = remainingTxs.map((tx) => {
              const allocs = allocByTx.get(tx.id);
              if (!allocs || !tx.splitInfo?.receivables) return tx;
              return {
                ...tx,
                updatedAt: now,
                splitInfo: {
                  ...tx.splitInfo,
                  receivables: tx.splitInfo.receivables.map((r) => {
                    const matched = allocs.filter((a) => a.receivableId === r.id);
                    if (matched.length === 0) return r;
                    const delta = matched.reduce((s, a) => roundSatang(s + a.amount), 0);
                    const nextPaid = roundSatang(Math.max(0, getReceivablePaidAmount(r) - delta));
                    const stillSettled = nextPaid >= r.amount - 0.01;
                    return {
                      ...r,
                      paidAmount: stillSettled ? r.amount : nextPaid,
                      settled: stillSettled,
                      settledAt: stillSettled ? r.settledAt : undefined,
                    };
                  }),
                },
              };
            });
          }

          // Reset card.lastPaidCycleKey if deleting the last card_bill_payment for that card & cycle
          let nextCards = prev.cards;
          if (
            target.type === 'card_bill_payment' &&
            target.paymentMethodId &&
            target.cardBillCycleKey
          ) {
            const hasOtherPaymentForCycle = remainingTxs.some(
              (t) =>
                t.type === 'card_bill_payment' &&
                t.paymentMethodId === target.paymentMethodId &&
                t.cardBillCycleKey === target.cardBillCycleKey
            );
            if (!hasOtherPaymentForCycle) {
              const latestRemainingCycleKey = remainingTxs
                .filter(
                  (t) =>
                    t.type === 'card_bill_payment' &&
                    t.paymentMethodId === target.paymentMethodId &&
                    t.cardBillCycleKey
                )
                .map((t) => t.cardBillCycleKey!)
                .sort()
                .pop();
              nextCards = prev.cards.map((c) =>
                c.id === target.paymentMethodId && c.lastPaidCycleKey === target.cardBillCycleKey
                  ? { ...c, lastPaidCycleKey: latestRemainingCycleKey, updatedAt: now }
                  : c
              );
            }
          }

          return {
            ...prev,
            transactions: remainingTxs,
            cards: nextCards,
            deletedTransactionIds: {
              ...prev.deletedTransactionIds,
              [txId]: now,
            },
          };
        },
        'DELETE_TX',
        `ลบ "${target.title}"`
      );

      // Garbage-collect orphaned receipt blob in IndexedDB & outbox after undo window expires
      const orphanBlobKey = target.attachment?.localBlobKey;
      let undone = false;
      if (orphanBlobKey) {
        window.setTimeout(() => {
          if (!undone) {
            void deleteMediaBlob(orphanBlobKey);
            void removeMediaOutboxByBlobKey(orphanBlobKey);
          }
        }, 6200);
      }

      showToast(`ลบ "${target.title}" แล้ว`, {
        type: 'info',
        undoAction: () => {
          undone = true;
          commitMutation(
            (prev, restoreNow) => {
              const nextTombstones = { ...prev.deletedTransactionIds };
              delete nextTombstones[txId];
              const restored: Transaction = {
                ...target,
                updatedAt: restoreNow,
              };

              let nextTransactions = prev.transactions;
              if (rollbackAllocations.length > 0) {
                const allocByTx = new Map<
                  string,
                  Array<{ receivableId: string; amount: number }>
                >();
                for (const alloc of rollbackAllocations) {
                  const list = allocByTx.get(alloc.targetTxId) ?? [];
                  list.push({ receivableId: alloc.receivableId, amount: alloc.amount });
                  allocByTx.set(alloc.targetTxId, list);
                }

                nextTransactions = nextTransactions.map((tx) => {
                  const allocs = allocByTx.get(tx.id);
                  if (!allocs || !tx.splitInfo?.receivables) return tx;
                  return {
                    ...tx,
                    updatedAt: restoreNow,
                    splitInfo: {
                      ...tx.splitInfo,
                      receivables: tx.splitInfo.receivables.map((r) => {
                        const matched = allocs.filter((a) => a.receivableId === r.id);
                        if (matched.length === 0) return r;
                        const delta = matched.reduce((s, a) => roundSatang(s + a.amount), 0);
                        const nextPaid = roundSatang(
                          Math.min(r.amount, getReceivablePaidAmount(r) + delta)
                        );
                        const nowSettled = nextPaid >= r.amount - 0.01;
                        return {
                          ...r,
                          paidAmount: nowSettled ? r.amount : nextPaid,
                          settled: nowSettled,
                          settledAt: nowSettled ? restoreNow : r.settledAt,
                        };
                      }),
                    },
                  };
                });
              }

              const nextCards =
                target.type === 'card_bill_payment' && target.paymentMethodId
                  ? prev.cards.map((c) =>
                      c.id === target.paymentMethodId
                        ? { ...c, lastPaidCycleKey: affectedCardPrevPaidKey, updatedAt: restoreNow }
                        : c
                    )
                  : prev.cards;

              return {
                ...prev,
                transactions: [restored, ...nextTransactions],
                cards: nextCards,
                deletedTransactionIds: nextTombstones,
              };
            },
            'RESTORE_TX',
            `กู้คืน "${target.title}"`
          );
          showToast(`กู้คืน "${target.title}" แล้ว`);
        },
      });
    },
    [commitMutation, showToast]
  );

  const updateCategories = useCallback(
    (nextCategories: CategoryConfig[]) => {
      commitMutation(
        (prev, now) => {
          const nextIds = new Set(nextCategories.map((c) => c.id));
          const nextDeleted = { ...prev.deletedEntityIds };
          prev.categories.forEach((oldCat) => {
            if (!nextIds.has(oldCat.id)) {
              nextDeleted[oldCat.id] = now;
            }
          });
          return {
            ...prev,
            categories: nextCategories.map((c, idx) => ({
              ...c,
              sortOrder: idx,
              updatedAt: now,
            })),
            categoriesUpdatedAt: now,
            deletedEntityIds: nextDeleted,
          };
        },
        'UPDATE_BUDGETS',
        `อัปเดตงบ/หมวดหมู่ (${nextCategories.length} หมวด)`
      );
    },
    [commitMutation]
  );

  const updatePresets = useCallback(
    (nextPresets: PresetItem[]) => {
      commitMutation(
        (prev, now) => {
          const nextIds = new Set(nextPresets.map((p) => p.id));
          const nextDeleted = { ...prev.deletedEntityIds };
          prev.presets.forEach((oldPreset) => {
            if (!nextIds.has(oldPreset.id)) {
              nextDeleted[oldPreset.id] = now;
            }
          });
          return {
            ...prev,
            presets: nextPresets.map((p) => ({ ...p, updatedAt: now })),
            presetsUpdatedAt: now,
            deletedEntityIds: nextDeleted,
          };
        },
        'UPDATE_PRESETS',
        `อัปเดตปุ่มลัด (${nextPresets.length} รายการ)`
      );
    },
    [commitMutation]
  );

  const updateMonthlyNote = useCallback(
    (yearMonth: string, content: string) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          monthlyNotes: {
            ...prev.monthlyNotes,
            [yearMonth]: {
              yearMonth,
              content,
              updatedAt: now,
            },
          },
        }),
        'UPDATE_NOTE',
        `บันทึกโน้ตเดือน ${yearMonth}`
      );
    },
    [commitMutation]
  );

  // =========================================================================
  // PHASE 2: SMART RECURRING ENGINE & BILL SPLIT RECEIVABLE MUTATIONS
  // =========================================================================

  const addRecurringRule = useCallback(
    (ruleInput: Omit<RecurringRule, 'id' | 'updatedAt'>) => {
      const id = generateId('rec');
      commitMutation(
        (prev, now) => {
          const nextRule: RecurringRule = {
            ...ruleInput,
            id,
            updatedAt: now,
          };
          const newFriends =
            ruleInput.splitTemplate?.participants.map((p) => p.personName.trim()).filter(Boolean) ??
            [];
          const mergedFriends = Array.from(
            new Set([...(prev.savedFriends ?? []), ...newFriends])
          );
          return {
            ...prev,
            recurringRules: [nextRule, ...prev.recurringRules],
            savedFriends: mergedFriends,
          };
        },
        'ADD_RECURRING',
        `เพิ่มรายการประจำ "${ruleInput.title}" ฿${ruleInput.amount.toLocaleString('th-TH')}`
      );
      showToast(`เพิ่มรายการประจำ "${ruleInput.title}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const updateRecurringRule = useCallback(
    (updated: RecurringRule) => {
      commitMutation(
        (prev, now) => {
          const newFriends =
            updated.splitTemplate?.participants.map((p) => p.personName.trim()).filter(Boolean) ??
            [];
          const mergedFriends = Array.from(
            new Set([...(prev.savedFriends ?? []), ...newFriends])
          );
          return {
            ...prev,
            recurringRules: prev.recurringRules.map((r) =>
              r.id === updated.id ? { ...updated, updatedAt: now } : r
            ),
            savedFriends: mergedFriends,
          };
        },
        'UPDATE_RECURRING',
        `อัปเดตรายการประจำ "${updated.title}"`
      );
      showToast(`อัปเดตรายการประจำ "${updated.title}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const toggleRecurringRule = useCallback(
    (ruleId: string) => {
      const target = stateRef.current.recurringRules.find((r) => r.id === ruleId);
      if (!target) return;
      const nextActive = !target.active;
      commitMutation(
        (prev, now) => ({
          ...prev,
          recurringRules: prev.recurringRules.map((r) =>
            r.id === ruleId ? { ...r, active: nextActive, updatedAt: now } : r
          ),
        }),
        'TOGGLE_RECURRING',
        `${nextActive ? 'เปิด' : 'ปิด'}ใช้งาน "${target.title}"`
      );
      showToast(`${nextActive ? 'เปิดใช้งาน' : 'ปิดชั่วคราว'} "${target.title}" แล้ว`, {
        type: 'info',
      });
    },
    [commitMutation, showToast]
  );

  const deleteRecurringRule = useCallback(
    (ruleId: string) => {
      const target = stateRef.current.recurringRules.find((r) => r.id === ruleId);
      if (!target) return;
      commitMutation(
        (prev, now) => ({
          ...prev,
          recurringRules: prev.recurringRules.filter((r) => r.id !== ruleId),
          deletedEntityIds: {
            ...prev.deletedEntityIds,
            [ruleId]: now,
          },
        }),
        'DELETE_RECURRING',
        `ลบรายการประจำ "${target.title}"`
      );
      showToast(`ลบรายการประจำ "${target.title}" แล้ว`, {
        type: 'info',
        undoAction: () => {
          commitMutation(
            (prev, restoreNow) => {
              const nextDeleted = { ...prev.deletedEntityIds };
              delete nextDeleted[ruleId];
              return {
                ...prev,
                recurringRules: [
                  { ...target, updatedAt: restoreNow },
                  ...prev.recurringRules,
                ],
                deletedEntityIds: nextDeleted,
              };
            },
            'RESTORE_RECURRING',
            `กู้คืนรายการประจำ "${target.title}"`
          );
        },
      });
    },
    [commitMutation, showToast]
  );

  const overrideRecurringMonth = useCallback(
    (
      ruleId: string,
      yearMonth: string,
      patch: {
        amount?: number;
        skipped?: boolean;
        alreadyPaidBeforeCarryover?: boolean;
        postponedToDate?: string;
        snoozedUntilDate?: string;
        note?: string;
      } | null
    ) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          recurringRules: prev.recurringRules.map((r) => {
            if (r.id !== ruleId) return r;
            const nextOverrides = { ...(r.monthlyOverrides ?? {}) };
            if (patch === null) {
              delete nextOverrides[yearMonth];
            } else {
              nextOverrides[yearMonth] = {
                ...nextOverrides[yearMonth],
                ...patch,
                updatedAt: now,
              };
            }
            return {
              ...r,
              monthlyOverrides: nextOverrides,
              updatedAt: now,
            };
          }),
        }),
        'OVERRIDE_RECURRING_MONTH',
        `ปรับรายการประจำเฉพาะเดือน ${yearMonth}`
      );
    },
    [commitMutation]
  );

  const postponeRecurringDueDate = useCallback(
    (ruleId: string, yearMonth: string, newDateISO: string) => {
      const rule = stateRef.current.recurringRules.find((r) => r.id === ruleId);
      if (!rule || !/^\d{4}-\d{2}-\d{2}$/.test(newDateISO)) return;
      overrideRecurringMonth(ruleId, yearMonth, {
        postponedToDate: newDateISO,
        snoozedUntilDate: undefined,
      });
      showToast(`เลื่อนวันแจ้งเตือน "${rule.title}" ไปวันที่ ${newDateISO} แล้ว`, {
        type: 'info',
      });
    },
    [overrideRecurringMonth, showToast]
  );

  const snoozeRecurringReminderTomorrow = useCallback(
    (ruleId: string, yearMonth: string) => {
      const rule = stateRef.current.recurringRules.find((r) => r.id === ruleId);
      if (!rule) return;
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowISO = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
      overrideRecurringMonth(ruleId, yearMonth, {
        snoozedUntilDate: tomorrowISO,
      });
      showToast(`จะถามซ้ำเรื่อง "${rule.title}" อีกครั้งในวันพรุ่งนี้`, {
        type: 'info',
      });
    },
    [overrideRecurringMonth, showToast]
  );

  const materializeRecurringItem = useCallback(
    (ruleId: string, yearMonth: string, customAmount?: number) => {
      const rule = stateRef.current.recurringRules.find((r) => r.id === ruleId);
      if (!rule) return;

      // Prevent duplicate materialization for recurringSourceId + YYYY-MM
      const alreadyExists = stateRef.current.transactions.some(
        (tx) =>
          tx.recurringSourceId === ruleId &&
          (tx.recurringYearMonth === yearMonth ||
            (!tx.recurringYearMonth && tx.date.startsWith(yearMonth)))
      );
      if (alreadyExists) {
        showToast(`"${rule.title}" บันทึกในเดือนนี้ไปแล้ว`, { type: 'info' });
        return;
      }

      const txDraft = buildTransactionFromRecurring(
        rule,
        yearMonth,
        stateRef.current.userProfile,
        customAmount
      );

      // Clear skipped flag if user confirms this month
      if (rule.monthlyOverrides?.[yearMonth]?.skipped) {
        overrideRecurringMonth(ruleId, yearMonth, { skipped: false });
      }

      // Auto-advance multi-month cycle schedule when paid
      if (rule.frequency === 'every_n_months') {
        const interval = Math.max(2, rule.intervalMonths || 2);
        const nextDue = shiftYearMonth(yearMonth, interval);
        commitMutation(
          (prev, now) => ({
            ...prev,
            recurringRules: prev.recurringRules.map((r) =>
              r.id === ruleId
                ? {
                    ...r,
                    lastPaidYearMonth: yearMonth,
                    nextDueYearMonth: nextDue,
                    updatedAt: now,
                  }
                : r
            ),
          }),
          'ADVANCE_RECURRING_CYCLE',
          `อัปเดตรอบถัดไปของ ${rule.title} เป็น ${nextDue}`
        );
      }

      addTransactions([txDraft], {
        toastLabel:
          rule.type === 'income'
            ? `บันทึกรับเงิน "${rule.title}" +฿${txDraft.amount.toLocaleString('th-TH')} แล้ว`
            : `บันทึกจ่าย "${rule.title}" ฿${(txDraft.myShareAmount ?? txDraft.amount).toLocaleString('th-TH')} แล้ว`,
      });
    },
    [addTransactions, commitMutation, overrideRecurringMonth, showToast]
  );

  const addSavedFriend = useCallback(
    (rawName: string) => {
      const name = rawName.trim();
      if (!name) return;
      commitMutation(
        (prev) => {
          const nextDeletedFriends = { ...(prev.deletedFriendNames ?? {}) };
          delete nextDeletedFriends[name.toLowerCase()];
          if ((prev.savedFriends ?? []).includes(name)) {
            return { ...prev, deletedFriendNames: nextDeletedFriends };
          }
          return {
            ...prev,
            savedFriends: [...(prev.savedFriends ?? []), name],
            deletedFriendNames: nextDeletedFriends,
          };
        },
        'ADD_FRIEND_CHIP',
        `เพิ่มชื่อเพื่อนหารบิล "${name}"`
      );
    },
    [commitMutation]
  );

  const removeSavedFriend = useCallback(
    (name: string) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          savedFriends: (prev.savedFriends ?? []).filter((f) => f !== name),
          deletedFriendNames: {
            ...(prev.deletedFriendNames ?? {}),
            [name.trim().toLowerCase()]: now,
          },
        }),
        'REMOVE_FRIEND_CHIP',
        `ลบชื่อเพื่อนหารบิล "${name}"`
      );
    },
    [commitMutation]
  );

  /**
   * Settle a single friend's receivable (full 1-click OR partial repayment).
   * Logs a `receivable_settlement` transaction restoring wallet cash WITHOUT inflating personal income.
   */
  const settleReceivable = useCallback(
    (transactionId: string, receivableId: string, payAmount?: number) => {
      const tx = stateRef.current.transactions.find((t) => t.id === transactionId);
      const rec = tx?.splitInfo?.receivables.find((r) => r.id === receivableId);
      if (!tx || !tx.splitInfo || !rec) return;

      const remaining = getReceivableRemainingAmount(rec);
      if (remaining <= 0) return;

      const appliedPayment =
        typeof payAmount === 'number' && payAmount > 0
          ? roundSatang(Math.min(remaining, payAmount))
          : remaining;

      const prevPaid = getReceivablePaidAmount(rec);
      const prevSettled = Boolean(rec.settled);
      const prevSettledAt = rec.settledAt;
      const nextPaid = roundSatang(Math.min(rec.amount, prevPaid + appliedPayment));
      const nowSettled = nextPaid >= rec.amount - 0.01;

      const settlementTxId = generateId('tx_settle');

      commitMutation(
        (prev, now, prefs) => {
          const settlementTx: Transaction = {
            id: settlementTxId,
            date: getTodayISO(),
            type: 'receivable_settlement',
            category: tx.category,
            categoryId: tx.category,
            title: `รับคืนค่า${tx.title} (${rec.personName})`,
            amount: appliedPayment,
            myShareAmount: 0,
            note: nowSettled
              ? `เคลียร์ยอดหารบิลครบแล้ว · ไม่นับเป็นรายรับส่วนตัว`
              : `รับคืนบางส่วน (เหลืออีก ฿${roundSatang(Math.max(0, rec.amount - nextPaid)).toLocaleString('th-TH')})`,
            settlementTargetTxId: tx.id,
            settlementReceivableId: rec.id,
            settlementPersonName: rec.personName,
            settlementAllocations: [
              {
                targetTxId: tx.id,
                receivableId: rec.id,
                amount: appliedPayment,
              },
            ],
            updatedAt: now,
            createdByDeviceId: prefs.deviceId,
          };

          const updatedTransactions = prev.transactions.map((item) => {
            if (item.id !== transactionId || !item.splitInfo) return item;
            return {
              ...item,
              updatedAt: now,
              splitInfo: {
                ...item.splitInfo,
                receivables: item.splitInfo.receivables.map((r) =>
                  r.id === receivableId
                    ? {
                        ...r,
                        paidAmount: nowSettled ? r.amount : nextPaid,
                        settled: nowSettled,
                        settledAt: nowSettled ? now : r.settledAt,
                      }
                    : r
                ),
              },
            };
          });

          return {
            ...prev,
            transactions: [settlementTx, ...updatedTransactions],
          };
        },
        'SETTLE_RECEIVABLE',
        `รับคืนจาก ${rec.personName} ฿${appliedPayment.toLocaleString('th-TH')}`
      );

      showToast(
        nowSettled
          ? `รับเงินคืนจาก ${rec.personName} ฿${appliedPayment.toLocaleString('th-TH')} ครบแล้ว`
          : `บันทึก ${rec.personName} คืนบางส่วน ฿${appliedPayment.toLocaleString('th-TH')} แล้ว`,
        {
          type: 'success',
          undoAction: () => {
            commitMutation(
              (prev, undoNow) => ({
                ...prev,
                transactions: prev.transactions
                  .filter((t) => t.id !== settlementTxId)
                  .map((item) => {
                    if (item.id !== transactionId || !item.splitInfo) return item;
                    return {
                      ...item,
                      updatedAt: undoNow,
                      splitInfo: {
                        ...item.splitInfo,
                        receivables: item.splitInfo.receivables.map((r) =>
                          r.id === receivableId
                            ? {
                                ...r,
                                paidAmount: prevPaid,
                                settled: prevSettled,
                                settledAt: prevSettledAt,
                              }
                            : r
                        ),
                      },
                    };
                  }),
                deletedTransactionIds: {
                  ...prev.deletedTransactionIds,
                  [settlementTxId]: undoNow,
                },
              }),
              'UNDO_SETTLE_RECEIVABLE',
              `ยกเลิกรับเงินคืนจาก ${rec.personName}`
            );
            showToast(`ยกเลิกการบันทึกรับเงินคืนจาก ${rec.personName} แล้ว`, { type: 'info' });
          },
        }
      );
    },
    [commitMutation, showToast]
  );

  /**
   * 1-Click settle ALL pending receivables for a single person.
   */
  const settleAllForPerson = useCallback(
    (personName: string) => {
      const normalized = personName.trim().toLowerCase();
      if (!normalized) return;

      let totalSettledNow = 0;
      const allocations: Array<{
        targetTxId: string;
        receivableId: string;
        amount: number;
        prevPaid: number;
        prevSettled: boolean;
        prevSettledAt?: string;
      }> = [];

      for (const tx of stateRef.current.transactions) {
        if (tx.type !== 'expense' || !tx.splitInfo?.receivables) continue;
        for (const r of tx.splitInfo.receivables) {
          if (r.personName.trim().toLowerCase() === normalized) {
            const rem = getReceivableRemainingAmount(r);
            if (rem > 0) {
              totalSettledNow = roundSatang(totalSettledNow + rem);
              allocations.push({
                targetTxId: tx.id,
                receivableId: r.id,
                amount: rem,
                prevPaid: getReceivablePaidAmount(r),
                prevSettled: Boolean(r.settled),
                prevSettledAt: r.settledAt,
              });
            }
          }
        }
      }

      if (totalSettledNow <= 0 || allocations.length === 0) return;

      const itemCount = allocations.length;
      const settlementTxId = generateId('tx_settle');

      commitMutation(
        (prev, now, prefs) => {
          const settlementTx: Transaction = {
            id: settlementTxId,
            date: getTodayISO(),
            type: 'receivable_settlement',
            category: 'food',
            categoryId: 'food',
            title: `รับเงินคืนรวมจาก ${personName} (${itemCount} รายการ)`,
            amount: totalSettledNow,
            myShareAmount: 0,
            note: 'เคลียร์ยอดหารบิลทั้งหมดของเพื่อน · คืนเงินเข้ากระเป๋าไม่นับเป็นรายรับส่วนตัว',
            settlementPersonName: personName,
            settlementAllocations: allocations.map(({ targetTxId, receivableId, amount }) => ({
              targetTxId,
              receivableId,
              amount,
            })),
            updatedAt: now,
            createdByDeviceId: prefs.deviceId,
          };

          const updatedTxs = prev.transactions.map((tx) => {
            if (tx.type !== 'expense' || !tx.splitInfo?.receivables) return tx;
            let touched = false;
            const nextRecs = tx.splitInfo.receivables.map((r) => {
              if (
                r.personName.trim().toLowerCase() === normalized &&
                getReceivableRemainingAmount(r) > 0
              ) {
                touched = true;
                return {
                  ...r,
                  paidAmount: r.amount,
                  settled: true,
                  settledAt: now,
                };
              }
              return r;
            });
            if (!touched) return tx;
            return {
              ...tx,
              updatedAt: now,
              splitInfo: {
                ...tx.splitInfo,
                receivables: nextRecs,
              },
            };
          });

          return {
            ...prev,
            transactions: [settlementTx, ...updatedTxs],
          };
        },
        'SETTLE_PERSON_ALL',
        `เคลียร์ยอดค้างทั้งหมดของ ${personName} ฿${totalSettledNow.toLocaleString('th-TH')}`
      );

      showToast(
        `เคลียร์ยอดคืนจาก ${personName} ครบทั้ง ${itemCount} รายการ (฿${totalSettledNow.toLocaleString('th-TH')}) แล้ว`,
        {
          type: 'success',
          undoAction: () => {
            const allocMap = new Map<string, typeof allocations>();
            for (const a of allocations) {
              const list = allocMap.get(a.targetTxId) ?? [];
              list.push(a);
              allocMap.set(a.targetTxId, list);
            }
            commitMutation(
              (prev, undoNow) => ({
                ...prev,
                transactions: prev.transactions
                  .filter((t) => t.id !== settlementTxId)
                  .map((tx) => {
                    const list = allocMap.get(tx.id);
                    if (!list || !tx.splitInfo?.receivables) return tx;
                    return {
                      ...tx,
                      updatedAt: undoNow,
                      splitInfo: {
                        ...tx.splitInfo,
                        receivables: tx.splitInfo.receivables.map((r) => {
                          const snap = list.find((a) => a.receivableId === r.id);
                          if (!snap) return r;
                          return {
                            ...r,
                            paidAmount: snap.prevPaid,
                            settled: snap.prevSettled,
                            settledAt: snap.prevSettledAt,
                          };
                        }),
                      },
                    };
                  }),
                deletedTransactionIds: {
                  ...prev.deletedTransactionIds,
                  [settlementTxId]: undoNow,
                },
              }),
              'UNDO_SETTLE_PERSON_ALL',
              `ยกเลิกการเคลียร์ยอดทั้งหมดของ ${personName}`
            );
            showToast(`ยกเลิกการเคลียร์ยอดของ ${personName} แล้ว`, { type: 'info' });
          },
        }
      );
    },
    [commitMutation, showToast]
  );

  // =========================================================================
  // PHASE 3: PRIVACY-FIRST CARD VAULT & COMPLETE INSTALLMENT ENGINE
  // =========================================================================

  const addCard = useCallback(
    (cardInput: Omit<PaymentCard, 'id' | 'updatedAt'>) => {
      const id = generateId('card');
      commitMutation(
        (prev, now) => ({
          ...prev,
          cards: [{ ...cardInput, id, updatedAt: now }, ...prev.cards],
        }),
        'ADD_CARD',
        `เพิ่มบัตร/บัญชี "${cardInput.nickname}"`
      );
      showToast(`เพิ่ม "${cardInput.nickname}" เข้าคลังบัตรแล้ว`);
      return id;
    },
    [commitMutation, showToast]
  );

  const updateCard = useCallback(
    (updated: PaymentCard) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          cards: prev.cards.map((c) =>
            c.id === updated.id ? { ...updated, updatedAt: now } : c
          ),
        }),
        'UPDATE_CARD',
        `แก้ไขบัตร "${updated.nickname}"`
      );
      showToast(`บันทึกการแก้ไข "${updated.nickname}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const deleteCard = useCallback(
    (cardId: string) => {
      const target = stateRef.current.cards.find((c) => c.id === cardId);
      if (!target) return;
      commitMutation(
        (prev, now) => ({
          ...prev,
          cards: prev.cards.filter((c) => c.id !== cardId),
          deletedEntityIds: {
            ...prev.deletedEntityIds,
            [cardId]: now,
          },
        }),
        'DELETE_CARD',
        `ลบบัตร "${target.nickname}"`
      );
      showToast(`ลบ "${target.nickname}" ออกจากคลังบัตรแล้ว`, {
        type: 'info',
        undoAction: () => {
          commitMutation(
            (prev, restoreNow) => {
              const nextDeleted = { ...prev.deletedEntityIds };
              delete nextDeleted[cardId];
              return {
                ...prev,
                cards: [{ ...target, updatedAt: restoreNow }, ...prev.cards],
                deletedEntityIds: nextDeleted,
              };
            },
            'RESTORE_CARD',
            `กู้คืนบัตร "${target.nickname}"`
          );
          showToast(`กู้คืน "${target.nickname}" แล้ว`);
        },
      });
    },
    [commitMutation, showToast]
  );

  /**
   * 1-Click Pay Credit Card Statement Bill in Full.
   * Logs a `card_bill_payment` record so category budgets are NOT double-counted,
   * marks `lastPaidCycleKey`, and restores True Available Credit immediately.
   */
  const payCardBillInFull = useCallback(
    (cardId: string, billAmount: number, cycleKey: string, cycleLabel: string) => {
      const card = stateRef.current.cards.find((c) => c.id === cardId);
      if (!card) return;
      const paymentTxId = generateId('tx_cardbill');
      const prevPaidKey = card.lastPaidCycleKey;

      commitMutation(
        (prev, now, prefs) => {
          const billTx: Transaction = {
            id: paymentTxId,
            date: getTodayISO(),
            type: 'card_bill_payment',
            category: 'essentials',
            categoryId: 'essentials',
            title: `ชำระบิลบัตร ${card.nickname} เต็มจำนวน`,
            amount: Math.max(0, billAmount),
            myShareAmount: 0,
            paymentMethodId: card.id,
            cardBillCycleKey: cycleKey,
            note: `รอบบิล ${cycleLabel} · คืนวงเงินบัตรแล้ว (ไม่นับซ้ำเป็นรายจ่ายหมวดหมู่)`,
            updatedAt: now,
            createdByDeviceId: prefs.deviceId,
          };
          return {
            ...prev,
            transactions: [billTx, ...prev.transactions],
            cards: prev.cards.map((c) =>
              c.id === cardId
                ? { ...c, lastPaidCycleKey: cycleKey, updatedAt: now }
                : c
            ),
          };
        },
        'PAY_CARD_BILL',
        `จ่ายบิลบัตร ${card.nickname} เต็มจำนวน ฿${billAmount.toLocaleString('th-TH')}`
      );

      showToast(
        `บันทึกจ่ายบิล "${card.nickname}" เต็มจำนวน ฿${billAmount.toLocaleString('th-TH')} แล้ว คืนวงเงินทันที`,
        {
          type: 'success',
          undoAction: () => {
            commitMutation(
              (prev, undoNow) => ({
                ...prev,
                transactions: prev.transactions.filter((t) => t.id !== paymentTxId),
                deletedTransactionIds: {
                  ...prev.deletedTransactionIds,
                  [paymentTxId]: undoNow,
                },
                cards: prev.cards.map((c) =>
                  c.id === cardId
                    ? { ...c, lastPaidCycleKey: prevPaidKey, updatedAt: undoNow }
                    : c
                ),
              }),
              'UNDO_PAY_CARD_BILL',
              `ยกเลิกการจ่ายบิลบัตร ${card.nickname}`
            );
            showToast('ยกเลิกการบันทึกจ่ายบิลบัตรแล้ว', { type: 'info' });
          },
        }
      );
    },
    [commitMutation, showToast]
  );

  const addInstallment = useCallback(
    (input: Omit<InstallmentPlan, 'id' | 'updatedAt'>) => {
      const id = generateId('ins');
      const newFriends =
        input.splitTemplate?.participants.map((p) => p.personName.trim()).filter(Boolean) ?? [];
      commitMutation(
        (prev, now) => ({
          ...prev,
          installments: [
            {
              ...input,
              id,
              isPaidOff: input.paidMonths >= input.totalMonths,
              updatedAt: now,
            },
            ...prev.installments,
          ],
          savedFriends:
            newFriends.length > 0
              ? Array.from(new Set([...(prev.savedFriends ?? []), ...newFriends]))
              : prev.savedFriends,
        }),
        'ADD_INSTALLMENT',
        `เพิ่มรายการผ่อน "${input.title}" (${input.paidMonths}/${input.totalMonths} งวด)`
      );
      showToast(`เพิ่มรายการผ่อน "${input.title}" แล้ว`);
      return id;
    },
    [commitMutation, showToast]
  );

  const updateInstallment = useCallback(
    (updated: InstallmentPlan) => {
      const newFriends =
        updated.splitTemplate?.participants.map((p) => p.personName.trim()).filter(Boolean) ?? [];
      commitMutation(
        (prev, now) => ({
          ...prev,
          installments: prev.installments.map((ins) =>
            ins.id === updated.id
              ? {
                  ...updated,
                  isPaidOff:
                    updated.isPaidOff || updated.paidMonths >= updated.totalMonths,
                  updatedAt: now,
                }
              : ins
          ),
          savedFriends:
            newFriends.length > 0
              ? Array.from(new Set([...(prev.savedFriends ?? []), ...newFriends]))
              : prev.savedFriends,
        }),
        'UPDATE_INSTALLMENT',
        `แก้ไขรายการผ่อน "${updated.title}"`
      );
      showToast(`อัปเดตรายการผ่อน "${updated.title}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const toggleInstallmentActive = useCallback(
    (installmentId: string) => {
      const target = stateRef.current.installments.find((i) => i.id === installmentId);
      if (!target) return;
      const nextActive = !target.active;
      commitMutation(
        (prev, now) => ({
          ...prev,
          installments: prev.installments.map((ins) =>
            ins.id === installmentId ? { ...ins, active: nextActive, updatedAt: now } : ins
          ),
        }),
        'TOGGLE_INSTALLMENT',
        `${nextActive ? 'เปิด' : 'ปิด'}หักผ่อนอัตโนมัติ "${target.title}"`
      );
      showToast(
        `${nextActive ? 'เปิด' : 'พัก'}การหักงวดอัตโนมัติ "${target.title}" แล้ว`,
        { type: 'info' }
      );
    },
    [commitMutation, showToast]
  );

  /**
   * Toggle paid status for a specific YYYY-MM on an installment plan.
   * When marking paid: increments paidMonths, adds YYYY-MM to paidYearMonths, and logs the monthly expense tx.
   * When unmarking: decrements paidMonths, removes YYYY-MM, and tombstones the monthly expense tx.
   */
  const toggleInstallmentPaidForMonth = useCallback(
    (installmentId: string, yearMonth: string) => {
      const plan = stateRef.current.installments.find((i) => i.id === installmentId);
      if (!plan) return;

      const alreadyPaid = isInstallmentPaidInMonth(
        plan,
        stateRef.current.transactions,
        yearMonth
      );

      if (alreadyPaid) {
        commitMutation(
          (prev, now) => {
            const matchingTxs = prev.transactions.filter(
              (tx) =>
                tx.installmentId === installmentId &&
                (tx.installmentYearMonth === yearMonth ||
                  (!tx.installmentYearMonth && tx.date.startsWith(yearMonth)))
            );
            const nextTombstones = { ...prev.deletedTransactionIds };
            matchingTxs.forEach((tx) => {
              nextTombstones[tx.id] = now;
            });
            const matchingIds = new Set(matchingTxs.map((t) => t.id));

            return {
              ...prev,
              transactions: prev.transactions.filter((t) => !matchingIds.has(t.id)),
              deletedTransactionIds: nextTombstones,
              installments: prev.installments.map((ins) => {
                if (ins.id !== installmentId) return ins;
                const nextPaidMonths = Math.max(0, ins.paidMonths - 1);
                return {
                  ...ins,
                  paidMonths: nextPaidMonths,
                  paidYearMonths: (ins.paidYearMonths ?? []).filter((ym) => ym !== yearMonth),
                  isPaidOff: nextPaidMonths >= ins.totalMonths,
                  paidOffAt: nextPaidMonths >= ins.totalMonths ? ins.paidOffAt : undefined,
                  updatedAt: now,
                };
              }),
            };
          },
          'UNMARK_INSTALLMENT_MONTH',
          `ยกเลิกงวดเดือน ${yearMonth} ของ "${plan.title}"`
        );
        showToast(`ยกเลิกการบันทึกงวดเดือนนี้ของ "${plan.title}" แล้ว`, { type: 'info' });
        return;
      }

      if (plan.isPaidOff || plan.paidMonths >= plan.totalMonths) {
        showToast(`"${plan.title}" ผ่อนครบทุกงวดแล้ว`, { type: 'info' });
        return;
      }

      const nextPaidMonthNum = Math.min(plan.totalMonths, plan.paidMonths + 1);
      const txDraft = buildInstallmentMonthTransaction(plan, yearMonth, nextPaidMonthNum);
      const txId = generateId('tx_ins');

      commitMutation(
        (prev, now, prefs) => {
          const createdTx: Transaction = {
            ...txDraft,
            id: txId,
            updatedAt: now,
            createdByDeviceId: prefs.deviceId,
          };
          return {
            ...prev,
            transactions: [createdTx, ...prev.transactions],
            installments: prev.installments.map((ins) => {
              if (ins.id !== installmentId) return ins;
              const paidList = Array.from(
                new Set([...(ins.paidYearMonths ?? []), yearMonth])
              );
              const done = nextPaidMonthNum >= ins.totalMonths;
              return {
                ...ins,
                paidMonths: nextPaidMonthNum,
                paidYearMonths: paidList,
                isPaidOff: done,
                paidOffAt: done ? now : ins.paidOffAt,
                updatedAt: now,
              };
            }),
          };
        },
        'PAY_INSTALLMENT_MONTH',
        `จ่ายค่างวด "${plan.title}" งวดที่ ${nextPaidMonthNum}/${plan.totalMonths}`
      );

      showToast(
        nextPaidMonthNum >= plan.totalMonths
          ? `ยินดีด้วย! ปิดงวดสุดท้ายของ "${plan.title}" ครบแล้ว`
          : `บันทึกจ่าย "${plan.title}" งวดที่ ${nextPaidMonthNum}/${plan.totalMonths} แล้ว`,
        { type: 'success' }
      );
    },
    [commitMutation, showToast]
  );

  /**
   * Early Payoff ("โปะปิดยอดก่อนกำหนด"):
   * Immediately settles remaining balance, frees locked card limit & future monthly cashflow.
   */
  const earlyPayoffInstallment = useCallback(
    (installmentId: string, customPayoffAmount?: number, logExpense = true) => {
      const plan = stateRef.current.installments.find((i) => i.id === installmentId);
      if (!plan) return;

      const remainingMonths = Math.max(0, plan.totalMonths - plan.paidMonths);
      const defaultRemaining = Math.round(remainingMonths * plan.monthlyAmount);
      const payoffAmount =
        typeof customPayoffAmount === 'number' && customPayoffAmount >= 0
          ? customPayoffAmount
          : defaultRemaining;

      const payoffTxId = generateId('tx_payoff');
      const prevSnapshot = { ...plan };

      commitMutation(
        (prev, now, prefs) => {
          const nextTxs =
            logExpense && payoffAmount > 0
              ? [
                  {
                    id: payoffTxId,
                    date: getTodayISO(),
                    type: 'expense' as const,
                    category: plan.category || 'lifestyle',
                    categoryId: plan.category || 'lifestyle',
                    title: `โปะปิดยอด ${plan.title}`,
                    amount: payoffAmount,
                    myShareAmount: plan.splitTemplate
                      ? roundSatang(
                          payoffAmount *
                            (plan.splitTemplate.myActualShare /
                              Math.max(1, plan.splitTemplate.totalBillAmount))
                        )
                      : roundSatang(payoffAmount),
                    // Do NOT set paymentMethodId: plan.cardId — early payoff is paid from cash/bank transfer
                    // so the card's locked installment credit limit is genuinely freed!
                    paymentMethodId: undefined,
                    note: `ปิดยอดก่อนกำหนด ${remainingMonths} งวดที่เหลือ · ปลดล็อกวงเงินและภาระรายเดือนแล้ว`,
                    installmentId: plan.id,
                    updatedAt: now,
                    createdByDeviceId: prefs.deviceId,
                  },
                  ...prev.transactions,
                ]
              : prev.transactions;

          return {
            ...prev,
            transactions: nextTxs,
            installments: prev.installments.map((ins) =>
              ins.id === installmentId
                ? {
                    ...ins,
                    paidMonths: ins.totalMonths,
                    isPaidOff: true,
                    paidOffAt: now,
                    active: false,
                    updatedAt: now,
                  }
                : ins
            ),
          };
        },
        'EARLY_PAYOFF_INSTALLMENT',
        `โปะปิดยอด "${plan.title}" ฿${payoffAmount.toLocaleString('th-TH')}`
      );

      showToast(
        `โปะปิดยอด "${plan.title}" เรียบร้อย! คืนวงเงินและเพิ่มเงินเหลือเดือนละ +฿${Math.round(plan.monthlyAmount).toLocaleString('th-TH')}`,
        {
          type: 'success',
          undoAction: () => {
            commitMutation(
              (prev, undoNow) => ({
                ...prev,
                transactions: prev.transactions.filter((t) => t.id !== payoffTxId),
                deletedTransactionIds:
                  logExpense && payoffAmount > 0
                    ? { ...prev.deletedTransactionIds, [payoffTxId]: undoNow }
                    : prev.deletedTransactionIds,
                installments: prev.installments.map((ins) =>
                  ins.id === installmentId ? { ...prevSnapshot, updatedAt: undoNow } : ins
                ),
              }),
              'UNDO_EARLY_PAYOFF',
              `ยกเลิกโปะปิดยอด "${plan.title}"`
            );
            showToast(`คืนสถานะรายการผ่อน "${plan.title}" แล้ว`, { type: 'info' });
          },
        }
      );
    },
    [commitMutation, showToast]
  );

  const deleteInstallment = useCallback(
    (installmentId: string) => {
      const target = stateRef.current.installments.find((i) => i.id === installmentId);
      if (!target) return;
      commitMutation(
        (prev, now) => ({
          ...prev,
          installments: prev.installments.filter((i) => i.id !== installmentId),
          deletedEntityIds: {
            ...prev.deletedEntityIds,
            [installmentId]: now,
          },
        }),
        'DELETE_INSTALLMENT',
        `ลบรายการผ่อน "${target.title}"`
      );
      showToast(`ลบรายการผ่อน "${target.title}" แล้ว`, {
        type: 'info',
        undoAction: () => {
          commitMutation(
            (prev, restoreNow) => {
              const nextDeleted = { ...prev.deletedEntityIds };
              delete nextDeleted[installmentId];
              return {
                ...prev,
                installments: [{ ...target, updatedAt: restoreNow }, ...prev.installments],
                deletedEntityIds: nextDeleted,
              };
            },
            'RESTORE_INSTALLMENT',
            `กู้คืนรายการผ่อน "${target.title}"`
          );
          showToast(`กู้คืนรายการผ่อน "${target.title}" แล้ว`);
        },
      });
    },
    [commitMutation, showToast]
  );

  // =========================================================================
  // PHASE 4: PROTECTED SAVINGS VAULT & FORWARD CASHFLOW WHAT-IF SIMULATOR
  // =========================================================================

  const setMonthSavingsOverride = useCallback(
    (yearMonth: string, amount: number | null) => {
      commitMutation(
        (prev, now) => {
          const nextOverrides = { ...(prev.userProfile.monthlySavingsOverrides ?? {}) };
          if (amount === null) {
            delete nextOverrides[yearMonth];
          } else {
            nextOverrides[yearMonth] = Math.max(0, Math.round(amount));
          }
          return {
            ...prev,
            userProfile: {
              ...prev.userProfile,
              monthlySavingsOverrides: nextOverrides,
              updatedAt: now,
            },
          };
        },
        'SET_MONTH_SAVINGS_TARGET',
        amount === null
          ? `คืนค่าเป้าเงินเก็บเดือน ${yearMonth} เป็นค่าเริ่มต้น`
          : `ตั้งเป้าเงินเก็บเฉพาะเดือน ${yearMonth} = ฿${Math.max(0, Math.round(amount)).toLocaleString('th-TH')}`
      );
      showToast(
        amount === null
          ? 'คืนค่าเป้าเงินเก็บเดือนนี้เป็นยอดเริ่มต้นแล้ว'
          : `ตั้งเป้าเงินเก็บเดือนนี้ที่ ฿${Math.max(0, Math.round(amount)).toLocaleString('th-TH')} แล้ว`
      );
    },
    [commitMutation, showToast]
  );

  const addSavingsGoal = useCallback(
    (input: Omit<SavingsGoal, 'id' | 'updatedAt'>) => {
      const id = generateId('goal');
      commitMutation(
        (prev, now) => ({
          ...prev,
          savingsGoals: [{ ...input, id, active: input.active ?? true, updatedAt: now }, ...prev.savingsGoals],
        }),
        'ADD_SAVINGS_GOAL',
        `เพิ่มกระปุกเงินเก็บ "${input.title}"`
      );
      showToast(`เพิ่มกระปุก "${input.title}" แล้ว`);
      return id;
    },
    [commitMutation, showToast]
  );

  const updateSavingsGoal = useCallback(
    (updated: SavingsGoal) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          savingsGoals: prev.savingsGoals.map((g) =>
            g.id === updated.id ? { ...updated, updatedAt: now } : g
          ),
        }),
        'UPDATE_SAVINGS_GOAL',
        `อัปเดตกระปุก "${updated.title}"`
      );
      showToast(`อัปเดตกระปุก "${updated.title}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const deleteSavingsGoal = useCallback(
    (goalId: string) => {
      const target = stateRef.current.savingsGoals.find((g) => g.id === goalId);
      if (!target) return;
      commitMutation(
        (prev, now) => ({
          ...prev,
          savingsGoals: prev.savingsGoals.filter((g) => g.id !== goalId),
          deletedEntityIds: {
            ...prev.deletedEntityIds,
            [goalId]: now,
          },
        }),
        'DELETE_SAVINGS_GOAL',
        `ลบกระปุก "${target.title}"`
      );
      showToast(`ลบกระปุก "${target.title}" แล้ว`, {
        type: 'info',
        undoAction: () => {
          commitMutation(
            (prev, restoreNow) => {
              const nextDeleted = { ...prev.deletedEntityIds };
              delete nextDeleted[goalId];
              return {
                ...prev,
                savingsGoals: [{ ...target, updatedAt: restoreNow }, ...prev.savingsGoals],
                deletedEntityIds: nextDeleted,
              };
            },
            'RESTORE_SAVINGS_GOAL',
            `กู้คืนกระปุก "${target.title}"`
          );
          showToast(`กู้คืนกระปุก "${target.title}" แล้ว`);
        },
      });
    },
    [commitMutation, showToast]
  );

  const addPlannedExpense = useCallback(
    (input: Omit<PlannedExpense, 'id' | 'updatedAt'>) => {
      const id = generateId('plan');
      commitMutation(
        (prev, now) => ({
          ...prev,
          plannedExpenses: [
            {
              ...input,
              id,
              type: input.type ?? 'expense',
              paymentMode: input.paymentMode ?? 'cash',
              enabled: input.enabled ?? true,
              completed: input.completed ?? false,
              updatedAt: now,
            },
            ...prev.plannedExpenses,
          ],
        }),
        'ADD_PLANNED_EVENT',
        `เพิ่มแผนอนาคต "${input.title}" ฿${input.amount.toLocaleString('th-TH')}`
      );
      showToast(`เพิ่มแผนอนาคต "${input.title}" แล้ว`);
      return id;
    },
    [commitMutation, showToast]
  );

  const updatePlannedExpense = useCallback(
    (updated: PlannedExpense) => {
      commitMutation(
        (prev, now) => ({
          ...prev,
          plannedExpenses: prev.plannedExpenses.map((p) =>
            p.id === updated.id ? { ...updated, updatedAt: now } : p
          ),
        }),
        'UPDATE_PLANNED_EVENT',
        `แก้ไขแผนอนาคต "${updated.title}"`
      );
      showToast(`บันทึกการแก้ไขแผน "${updated.title}" แล้ว`);
    },
    [commitMutation, showToast]
  );

  const togglePlannedExpenseEnabled = useCallback(
    (planId: string) => {
      const target = stateRef.current.plannedExpenses.find((p) => p.id === planId);
      if (!target) return;
      const nextEnabled = target.enabled === false ? true : false;
      commitMutation(
        (prev, now) => ({
          ...prev,
          plannedExpenses: prev.plannedExpenses.map((p) =>
            p.id === planId ? { ...p, enabled: nextEnabled, updatedAt: now } : p
          ),
        }),
        'TOGGLE_WHATIF_PLAN',
        `${nextEnabled ? 'เปิด' : 'ปิด'}จำลองแผน "${target.title}"`
      );
    },
    [commitMutation]
  );

  const togglePlannedExpensePaymentMode = useCallback(
    (planId: string, installmentMonths = 10) => {
      const target = stateRef.current.plannedExpenses.find((p) => p.id === planId);
      if (!target || target.type === 'income') return;
      const nextMode = target.paymentMode === 'installment' ? 'cash' : 'installment';
      const rememberedMonths =
        target.preferredInstallmentMonths && target.preferredInstallmentMonths > 1
          ? target.preferredInstallmentMonths
          : target.installmentMonths && target.installmentMonths > 1
            ? target.installmentMonths
            : installmentMonths;
      const nextMonths = nextMode === 'installment' ? Math.max(2, rememberedMonths) : 1;
      const nextPreferred =
        nextMode === 'installment'
          ? nextMonths
          : target.installmentMonths && target.installmentMonths > 1
            ? target.installmentMonths
            : target.preferredInstallmentMonths;

      commitMutation(
        (prev, now) => ({
          ...prev,
          plannedExpenses: prev.plannedExpenses.map((p) =>
            p.id === planId
              ? {
                  ...p,
                  paymentMode: nextMode,
                  installmentMonths: nextMonths,
                  preferredInstallmentMonths: nextPreferred,
                  updatedAt: now,
                }
              : p
          ),
        }),
        'TOGGLE_WHATIF_PAYMODE',
        `สลับวิธีจ่าย "${target.title}" เป็น ${nextMode === 'installment' ? `ผ่อน 0% ${nextMonths} เดือน` : 'จ่ายสดก้อนเดียว'}`
      );
      showToast(
        nextMode === 'installment'
          ? `จำลอง "${target.title}" แบบผ่อน 0% ${nextMonths} เดือน (เดือนละ ฿${Math.round(target.amount / nextMonths).toLocaleString('th-TH')})`
          : `จำลอง "${target.title}" แบบจ่ายสดก้อนเดียว ฿${target.amount.toLocaleString('th-TH')}`,
        { type: 'info' }
      );
    },
    [commitMutation, showToast]
  );

  const deletePlannedExpense = useCallback(
    (planId: string) => {
      const target = stateRef.current.plannedExpenses.find((p) => p.id === planId);
      if (!target) return;
      commitMutation(
        (prev, now) => ({
          ...prev,
          plannedExpenses: prev.plannedExpenses.filter((p) => p.id !== planId),
          deletedEntityIds: {
            ...prev.deletedEntityIds,
            [planId]: now,
          },
        }),
        'DELETE_PLANNED_EVENT',
        `ลบแผนอนาคต "${target.title}"`
      );
      showToast(`ลบแผน "${target.title}" แล้ว`, {
        type: 'info',
        undoAction: () => {
          commitMutation(
            (prev, restoreNow) => {
              const nextDeleted = { ...prev.deletedEntityIds };
              delete nextDeleted[planId];
              return {
                ...prev,
                plannedExpenses: [{ ...target, updatedAt: restoreNow }, ...prev.plannedExpenses],
                deletedEntityIds: nextDeleted,
              };
            },
            'RESTORE_PLANNED_EVENT',
            `กู้คืนแผนอนาคต "${target.title}"`
          );
          showToast(`กู้คืนแผน "${target.title}" แล้ว`);
        },
      });
    },
    [commitMutation, showToast]
  );

  const clearDemoData = useCallback(() => {
    const demoItems = stateRef.current.transactions.filter((t) => t.isDemo);
    if (demoItems.length === 0) return;

    commitMutation(
      (prev, now) => {
        const nextTombstones = { ...prev.deletedTransactionIds };
        demoItems.forEach((d) => {
          nextTombstones[d.id] = now;
        });
        return {
          ...prev,
          transactions: prev.transactions.filter((t) => !t.isDemo),
          deletedTransactionIds: nextTombstones,
        };
      },
      'CLEAR_DEMO',
      `ล้างข้อมูลตัวอย่าง ${demoItems.length} รายการ`
    );

    showToast(`ล้างข้อมูลตัวอย่าง ${demoItems.length} รายการแล้ว`, {
      type: 'info',
      undoAction: () => {
        commitMutation((prev, now) => {
          const nextTombstones = { ...prev.deletedTransactionIds };
          const restored = demoItems.map((d) => {
            delete nextTombstones[d.id];
            return { ...d, updatedAt: now };
          });
          return {
            ...prev,
            transactions: [...restored, ...prev.transactions],
            deletedTransactionIds: nextTombstones,
          };
        });
        showToast('นำข้อมูลตัวอย่างกลับมาแล้ว');
      },
    });
  }, [commitMutation, showToast]);

  const loadDemoData = useCallback(
    (yearMonth: string) => {
      const demo = createDemoTransactions(yearMonth);
      commitMutation(
        (prev, now) => {
          const existingIds = new Set(prev.transactions.map((t) => t.id));
          const nextTombstones = { ...prev.deletedTransactionIds };
          const toAdd = demo
            .filter((d) => !existingIds.has(d.id))
            .map((d) => {
              delete nextTombstones[d.id];
              return { ...d, updatedAt: now };
            });
          return {
            ...prev,
            transactions: [...toAdd, ...prev.transactions],
            cards: prev.cards.length > 0 ? prev.cards : createDemoCards(),
            installments:
              prev.installments.length > 0
                ? prev.installments
                : createDemoInstallments(),
            savingsGoals:
              prev.savingsGoals.length > 0
                ? prev.savingsGoals
                : createDemoSavingsGoals(),
            plannedExpenses:
              prev.plannedExpenses.length > 0
                ? prev.plannedExpenses
                : createDemoPlannedExpenses(yearMonth),
            deletedTransactionIds: nextTombstones,
          };
        },
        'LOAD_DEMO',
        `โหลดข้อมูลตัวอย่าง ${yearMonth}`
      );
      showToast('โหลดข้อมูลตัวอย่างเรียบร้อยแล้ว');
    },
    [commitMutation, showToast]
  );

  // =========================================================================
  // PHASE 8–12: STREAK 2.0, VARIABLE UTILITIES, AUTO-SUGGEST BUDGETS, PIN & EMAIL DIGEST
  // =========================================================================

  const markNoSpendDay = useCallback(
    (dateIso?: string) => {
      const targetDate = dateIso || getTodayISO();
      let added = false;
      commitMutation(
        (prev, now) => {
          const prevStreak = prev.streak ?? createInitialStreakState(now);
          const already = prevStreak.noSpendDates.includes(targetDate);
          if (already) return prev;
          added = true;
          const nextLogged = prevStreak.loggedDates.includes(targetDate)
            ? prevStreak.loggedDates
            : [...prevStreak.loggedDates, targetDate].sort();
          const nextNoSpend = [...prevStreak.noSpendDates, targetDate].sort();
          const nextStreak = computeNextStreakState(
            prevStreak,
            prev.transactions,
            prev.transactions,
            {
              loggedDates: nextLogged,
              noSpendDates: nextNoSpend,
            },
            now
          );
          return {
            ...prev,
            streak: nextStreak,
          };
        },
        'NO_SPEND_CHECKIN',
        `เช็กอินวันไม่ใช้เงิน (${targetDate})`
      );
      if (added) {
        const evaluated = evaluateStreakStatus(
          stateRef.current.streak,
          stateRef.current.transactions
        );
        const reward = generateMicroRewardMessage({
          safeToSpendToday: 0,
          lockedSavings: stateRef.current.userProfile.monthlySavingsTarget ?? 0,
          currentStreak: Math.max(1, evaluated.currentStreak),
          isNoSpendDay: true,
        });
        showToast(reward, { type: 'success' });
      } else {
        showToast('วันนี้เช็กอินวันไม่ใช้เงินไปแล้ว', { type: 'info' });
      }
    },
    [commitMutation, showToast]
  );

  const recoverYesterdayStreak = useCallback(() => {
    const currentShields = stateRef.current.streak?.freezeShields ?? 0;
    if (currentShields <= 0) {
      showToast('โล่กู้วันหมดแล้ว สะสมครบ 7 วันเพื่อรับโล่เพิ่ม', { type: 'info' });
      return;
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yIso = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

    commitMutation(
      (prev, now) => {
        const prevStreak = prev.streak ?? createInitialStreakState(now);
        if ((prevStreak.freezeShields ?? 0) <= 0) return prev;
        const nextLogged = prevStreak.loggedDates.includes(yIso)
          ? prevStreak.loggedDates
          : [...prevStreak.loggedDates, yIso].sort();
        const nextFreeze = prevStreak.usedFreezeDates.includes(yIso)
          ? prevStreak.usedFreezeDates
          : [...prevStreak.usedFreezeDates, yIso].sort();
        const nextStreak = computeNextStreakState(
          prevStreak,
          prev.transactions,
          prev.transactions,
          {
            loggedDates: nextLogged,
            usedFreezeDates: nextFreeze,
            freezeShieldsOverride: Math.max(0, (prevStreak.freezeShields ?? 0) - 1),
          },
          now
        );
        return {
          ...prev,
          streak: nextStreak,
        };
      },
      'RECOVER_STREAK',
      `กู้คืนสถิติเมื่อวาน (${yIso})`
    );
    showToast('ใช้โล่กู้สถิติเมื่อวานแล้ว', { type: 'success' });
  }, [commitMutation, showToast]);

  const recordVariableUtilityBill = useCallback(
    (ruleId: string, yearMonth: string, actualAmount: number) => {
      const cleanAmt = roundSatang(actualAmount);
      if (cleanAmt <= 0) return;
      const rule = stateRef.current.recurringRules.find((r) => r.id === ruleId);
      if (!rule) return;

      // Duplicate entry guard
      const alreadyExists = stateRef.current.transactions.some(
        (tx) =>
          tx.recurringSourceId === ruleId &&
          (tx.recurringYearMonth === yearMonth ||
            (!tx.recurringYearMonth && tx.date.startsWith(yearMonth)))
      );
      if (alreadyExists) {
        showToast(`"${rule.title}" บันทึกในเดือนนี้ไปแล้ว`, { type: 'info' });
        return;
      }

      const txDraft = buildTransactionFromRecurring(
        rule,
        yearMonth,
        stateRef.current.userProfile,
        cleanAmt
      );
      const delta = roundSatang(cleanAmt - rule.amount);
      const deltaLabel =
        delta === 0
          ? 'ตรงค่าเฉลี่ย'
          : delta > 0
            ? `มากกว่าเฉลี่ย ฿${delta.toLocaleString('th-TH')}`
            : `น้อยกว่าเฉลี่ย ฿${Math.abs(delta).toLocaleString('th-TH')}`;

      if (rule.frequency === 'every_n_months') {
        const interval = Math.max(2, rule.intervalMonths || 2);
        const nextDue = shiftYearMonth(yearMonth, interval);
        commitMutation(
          (prev, now) => ({
            ...prev,
            recurringRules: prev.recurringRules.map((r) =>
              r.id === ruleId
                ? {
                    ...r,
                    lastPaidYearMonth: yearMonth,
                    nextDueYearMonth: nextDue,
                    updatedAt: now,
                  }
                : r
            ),
          }),
          'ADVANCE_RECURRING_CYCLE',
          `อัปเดตรอบถัดไปของ ${rule.title} เป็น ${nextDue}`
        );
      }

      addTransactions([txDraft], {
        toastLabel: `บันทึกบิล "${rule.title}" ฿${cleanAmt.toLocaleString('th-TH')} (${deltaLabel})`,
      });
    },
    [addTransactions, commitMutation, showToast]
  );

  const autoSuggestCategoryBudgets = useCallback(() => {
    const txs = stateRef.current.transactions.filter(
      (t) => t.type === 'expense' && !t.isDemo
    );
    if (txs.length === 0) {
      showToast('ยังไม่มีประวัติรายจ่ายพอให้คำนวณ', {
        type: 'info',
      });
      return;
    }

    const monthsSeen = new Set(txs.map((t) => t.date.slice(0, 7)));
    const divisor = Math.max(1, Math.min(3, monthsSeen.size));
    const totals = new Map<string, number>();
    for (const tx of txs) {
      const share = roundSatang(tx.myShareAmount ?? tx.amount);
      totals.set(tx.category, roundSatang((totals.get(tx.category) || 0) + share));
    }

    commitMutation(
      (prev, now) => ({
        ...prev,
        categories: prev.categories.map((cat) => {
          const avg = (totals.get(cat.id) || 0) / divisor;
          if (avg <= 0) return cat;
          const rounded = Math.ceil((avg * 1.1) / 100) * 100;
          return { ...cat, budget: rounded, updatedAt: now };
        }),
        categoriesUpdatedAt: now,
      }),
      'AUTO_SUGGEST_BUDGETS',
      'คำนวณเพดานงบแนะนำจากประวัติการใช้จ่ายจริง'
    );
    showToast('คำนวณเพดานงบแนะนำจากประวัติการใช้จ่ายจริงแล้ว (+10% เผื่อไว้)', {
      type: 'success',
    });
  }, [commitMutation, showToast]);

  const configurePinLock = useCallback(
    async (pin: string, scope: PinLockScope, autoMaskAmounts: boolean) => {
      const clean = pin.replace(/\D/g, '');
      if (clean.length !== 4 && clean.length !== 6) {
        showToast('กรุณาตั้งรหัส PIN เป็นตัวเลข 4 หรือ 6 หลัก', { type: 'error' });
        return false;
      }
      const { hash, salt } = await hashPinPBKDF2(clean);
      updateDevicePrefs({
        pinEnabled: true,
        pinHash: hash,
        pinSalt: salt,
        pinLength: clean.length === 6 ? 6 : 4,
        pinScope: scope,
        autoMaskAmounts,
      });
      if (autoMaskAmounts) setIsPrivacyBlurred(true);
      showToast(`เปิดใช้งานล็อกรหัส PIN ${clean.length} หลักแล้ว`, {
        type: 'success',
      });
      return true;
    },
    [showToast, updateDevicePrefs]
  );

  const disablePinLock = useCallback(() => {
    updateDevicePrefs({
      pinEnabled: false,
      pinHash: undefined,
      pinSalt: undefined,
      autoMaskAmounts: false,
    });
    setIsPrivacyBlurred(false);
    showToast('ปิดการล็อกด้วยรหัส PIN แล้ว', { type: 'info' });
  }, [showToast, updateDevicePrefs]);

  const verifyPin = useCallback(async (pin: string): Promise<boolean> => {
    const prefs = prefsRef.current;
    if (!prefs.pinEnabled || !prefs.pinHash || !prefs.pinSalt) return true;
    return verifyPinPBKDF2(pin, prefs.pinHash, prefs.pinSalt);
  }, []);

  const updateEmailDigestConfig = useCallback(
    async (config: EmailDigestConfig) => {
      updateUserProfile({ emailDigest: config });
      if (authSessionRef.current?.authenticated) {
        try {
          await saveEmailDigestConfigApi(config);
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'บันทึกตั้งค่าอีเมลลงคลาวด์ไม่สำเร็จ',
            { type: 'error' }
          );
          return false;
        }
      }
      showToast(
        config.enabled
          ? `เปิดรับอีเมลสรุปอัตโนมัติไปที่ ${config.email} แล้ว`
          : 'ปิดการรับอีเมลสรุปอัตโนมัติแล้ว',
        { type: 'success' }
      );
      return true;
    },
    [showToast, updateUserProfile]
  );

  const clearAllLocalData = useCallback(() => {
    commitMutation(
      (prev, now) => {
        const nextTxTombstones = { ...prev.deletedTransactionIds };
        prev.transactions.forEach((t) => {
          nextTxTombstones[t.id] = now;
        });
        const nextEntityTombstones = { ...prev.deletedEntityIds };
        prev.recurringRules.forEach((r) => {
          nextEntityTombstones[r.id] = now;
        });
        prev.cards.forEach((c) => {
          nextEntityTombstones[c.id] = now;
        });
        prev.installments.forEach((i) => {
          nextEntityTombstones[i.id] = now;
        });
        prev.savingsGoals.forEach((g) => {
          nextEntityTombstones[g.id] = now;
        });
        prev.plannedExpenses.forEach((p) => {
          nextEntityTombstones[p.id] = now;
        });
        return {
          ...prev,
          transactions: [],
          recurringRules: [],
          cards: [],
          installments: [],
          savingsGoals: [],
          plannedExpenses: [],
          monthlyNotes: {},
          streak: createInitialStreakState(),
          deletedTransactionIds: nextTxTombstones,
          deletedEntityIds: nextEntityTombstones,
        };
      },
      'CLEAR_ALL',
      'ล้างข้อมูลทั้งหมดในเครื่อง'
    );
    void clearAllMediaStorage();
    void refreshMediaOutboxList();
    showToast('ล้างข้อมูลทั้งหมดและรูปสลิปในเครื่องแล้ว', { type: 'info' });
  }, [commitMutation, refreshMediaOutboxList, showToast]);

  const handleTestConnection = useCallback(
    async (urlOverride?: string) => {
      const url = (urlOverride ?? prefsRef.current.scriptUrl).trim();
      if (!isValidAppsScriptUrl(url)) {
        showToast('กรุณากรอก URL ของ Google Apps Script ที่ถูกต้อง (script.google.com)', {
          type: 'error',
        });
        return { ok: false, message: 'URL ไม่ถูกต้อง' };
      }

      try {
        const { response, rttMs } = await pingAppsScript(url, prefsRef.current);
        if (response.ok) {
          const msg = response.sheetName
            ? `เชื่อมต่อ "${response.sheetName}" + Drive (${response.driveFolderName ?? 'ExpenseTracker_Slips'}) สำเร็จ · ${rttMs}ms`
            : `เชื่อมต่อสำเร็จ · ${rttMs}ms`;
          showToast(msg, { type: 'success' });
          return { ok: true, message: msg, rttMs };
        }
        const err = response.error || 'เชื่อมต่อไม่สำเร็จ';
        showToast(err, { type: 'error' });
        return { ok: false, message: err, rttMs };
      } catch {
        const err = 'เชื่อมต่อไม่สำเร็จ ตรวจสอบการ Deploy Web App (Who has access: Anyone)';
        showToast(err, { type: 'error' });
        return { ok: false, message: err };
      }
    },
    [showToast]
  );

  const handleForceSync = useCallback(async () => {
    const res = await engineRef.current?.syncNow('manual');
    if (res) {
      showToast(res.message, { type: res.ok ? 'success' : 'error' });
      void refreshMediaOutboxList();
      return res.ok;
    }
    return false;
  }, [showToast, refreshMediaOutboxList]);

  // =========================================================================
  // PHASE 5: 1-Click Google Workspace Sync, AES-256-GCM E2EE, Magic QR & Vault
  // =========================================================================

  const connectGoogleWorkspace = useCallback(async () => {
    setIsGoogleConnecting(true);
    try {
      const { session } = await signInWithGoogleWorkspace();
      setGoogleSession(session);

      setDevicePrefs((prev) => {
        const next: DevicePreferences = {
          ...prev,
          syncMode: 'google_drive',
          googleUserEmail: session.email ?? prev.googleUserEmail,
          googleUserName: session.displayName ?? prev.googleUserName,
        };
        prefsRef.current = next;
        saveDevicePreferences(next);
        return next;
      });

      engineRef.current?.restartHeartbeat();
      await engineRef.current?.refreshMetrics();

      // Immediately discover existing vault/spreadsheet or create on first connect
      const syncRes = await engineRef.current?.syncNow('google_connect');
      if (syncRes) {
        showToast(syncRes.message, { type: syncRes.ok ? 'success' : 'error' });
      }
      return { ok: Boolean(syncRes?.ok), message: syncRes?.message ?? 'เชื่อมต่อ Google สำเร็จ' };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อบัญชี Google ได้ในขณะนี้';
      showToast(msg, { type: 'error' });
      return { ok: false, message: msg };
    } finally {
      setIsGoogleConnecting(false);
    }
  }, [showToast]);

  const disconnectGoogleWorkspace = useCallback(async () => {
    try {
      await signOutGoogleWorkspace();
    } catch {
      // Ignore signOut error
    }
    setGoogleSession({
      signedIn: false,
      hasAccessToken: false,
      email: null,
      displayName: null,
      photoURL: null,
    });
    setDevicePrefs((prev) => {
      const fallbackMode = isValidAppsScriptUrl(prev.scriptUrl)
        ? 'apps_script'
        : 'local_only';
      const next: DevicePreferences = {
        ...prev,
        syncMode: fallbackMode,
        googleUserEmail: undefined,
        googleUserName: undefined,
      };
      prefsRef.current = next;
      saveDevicePreferences(next);
      return next;
    });
    void engineRef.current?.refreshMetrics();
    showToast('ยกเลิกการเชื่อมต่อ Google Drive บนเครื่องนี้แล้ว (ข้อมูลในเครื่องยังอยู่ครบ)', {
      type: 'info',
    });
  }, [showToast]);

  const configureE2EE = useCallback(
    (enabled: boolean, passphrase: string, mirrorPlaintextSheet?: boolean) => {
      if (enabled && passphrase.trim().length < 4) {
        showToast('กรุณาตั้งรหัสผ่านอย่างน้อย 4 ตัวอักษร', { type: 'error' });
        return false;
      }

      const prevPass = e2eePassphraseRef.current;
      const nextPass = enabled ? passphrase.trim() : null;
      // Preserve old passphrase temporarily in memory for seamless key-rotation PULL -> re-encrypt PUSH
      if (prevPass && nextPass && prevPass !== nextPass) {
        previousE2EEPassphraseRef.current = prevPass;
      }
      e2eePassphraseRef.current = nextPass;
      setE2eePassphrase(nextPass);

      setDevicePrefs((prev) => {
        const next: DevicePreferences = {
          ...prev,
          e2eeEnabled: enabled,
          e2eeMirrorPlaintextSheet:
            typeof mirrorPlaintextSheet === 'boolean'
              ? mirrorPlaintextSheet
              : prev.e2eeMirrorPlaintextSheet,
        };
        prefsRef.current = next;
        saveDevicePreferences(next);
        return next;
      });

      void engineRef.current?.refreshMetrics();
      if (
        resolveActiveSyncTransport(
          prefsRef.current,
          Boolean(authSessionRef.current?.authenticated)
        ) !== 'none'
      ) {
        if (prevPass && nextPass && prevPass !== nextPass) {
          void engineRef.current?.syncNow('e2ee_rotate');
        } else {
          engineRef.current?.notifyLocalMutation();
        }
      }
      showToast(
        enabled
          ? prevPass && nextPass && prevPass !== nextPass
            ? 'เปลี่ยนรหัสผ่านคลาวด์แล้ว กำลังซิงก์ข้อมูลใหม่'
            : 'เปิดล็อกรหัสผ่านคลาวด์แล้ว'
          : 'ปิดล็อกรหัสผ่านคลาวด์แล้ว',
        { type: 'success' }
      );
      return true;
    },
    [showToast]
  );

  const unlockE2EE = useCallback(
    async (passphrase: string) => {
      const clean = passphrase.trim();
      if (clean.length < 4) {
        showToast('กรุณากรอกรหัสผ่านอย่างน้อย 4 ตัวอักษร', { type: 'error' });
        return false;
      }
      e2eePassphraseRef.current = clean;
      setE2eePassphrase(clean);
      await engineRef.current?.refreshMetrics();

      if (
        resolveActiveSyncTransport(
          prefsRef.current,
          Boolean(authSessionRef.current?.authenticated)
        ) !== 'none'
      ) {
        const res = await engineRef.current?.syncNow('manual');
        if (res) {
          showToast(res.message, { type: res.ok ? 'success' : 'error' });
          return res.ok;
        }
      }
      showToast('ปลดล็อกข้อมูลคลาวด์แล้ว');
      return true;
    },
    [showToast]
  );

  const lockE2EE = useCallback(() => {
    e2eePassphraseRef.current = null;
    setE2eePassphrase(null);
    void engineRef.current?.refreshMetrics();
    showToast('ล็อกข้อมูลคลาวด์แล้ว', { type: 'info' });
  }, [showToast]);

  const importPairingCode = useCallback(
    (rawInput: string) => {
      const decoded = decodePairingInput(rawInput);
      if (!decoded) {
        showToast('รหัสจับคู่ไม่ถูกต้อง กรุณาตรวจสอบลิงก์หรือรหัสอีกครั้ง', {
          type: 'error',
        });
        return false;
      }
      setPendingPairing(decoded);
      return true;
    },
    [showToast]
  );

  const applyPendingPairing = useCallback(async () => {
    if (!pendingPairing) return;
    const payload = pendingPairing;
    setPendingPairing(null);

    if (payload.e2eeEnabled && payload.e2eeKey) {
      e2eePassphraseRef.current = payload.e2eeKey;
      setE2eePassphrase(payload.e2eeKey);
    }

    setDevicePrefs((prev) => {
      const next: DevicePreferences = {
        ...prev,
        syncMode: payload.syncMode,
        scriptUrl: payload.scriptUrl ?? prev.scriptUrl,
        e2eeEnabled: Boolean(payload.e2eeEnabled),
        e2eeMirrorPlaintextSheet: Boolean(payload.e2eeMirrorPlaintextSheet),
        autoSyncEnabled: payload.autoSyncEnabled ?? prev.autoSyncEnabled,
        heartbeatSec: payload.heartbeatSec ?? prev.heartbeatSec,
      };
      prefsRef.current = next;
      saveDevicePreferences(next);
      return next;
    });

    engineRef.current?.restartHeartbeat();
    await engineRef.current?.refreshMetrics();

    if (payload.syncMode === 'apps_script' && payload.scriptUrl) {
      const res = await engineRef.current?.syncNow('manual');
      showToast(
        res?.ok
          ? `จับคู่จาก ${payload.sourceDeviceName || 'อุปกรณ์อื่น'} และซิงก์ข้อมูลสำเร็จ!`
          : `นำเข้าค่าจับคู่จาก ${payload.sourceDeviceName || 'อุปกรณ์อื่น'} แล้ว`,
        { type: res?.ok ? 'success' : 'info' }
      );
    } else if (payload.syncMode === 'google_drive') {
      showToast(
        `นำเข้าการตั้งค่า${payload.e2eeKey ? 'พร้อมรหัสผ่าน' : ''} จาก ${
          payload.sourceDeviceName || 'อุปกรณ์อื่น'
        } แล้ว กด "เชื่อมต่อด้วย Google" เพื่อดึงข้อมูลได้เลย`,
        { type: 'success' }
      );
    } else {
      showToast('นำเข้าการตั้งค่าอุปกรณ์เรียบร้อยแล้ว', { type: 'success' });
    }
  }, [pendingPairing, showToast]);

  const dismissPendingPairing = useCallback(() => {
    setPendingPairing(null);
  }, []);

  const exportEncryptedVaultFile = useCallback(
    async (useE2EE: boolean, overridePassphrase?: string) => {
      try {
        const pass = useE2EE
          ? (overridePassphrase?.trim() || e2eePassphraseRef.current || '')
          : undefined;
        if (useE2EE && (!pass || pass.length < 4)) {
          showToast('กรุณากรอกรหัสผ่านอย่างน้อย 4 ตัวอักษรเพื่อเข้ารหัสไฟล์สำรอง', {
            type: 'error',
          });
          return false;
        }

        const { fileName, jsonText, encrypted } = await buildCfoVaultFile(
          stateRef.current,
          prefsRef.current,
          pass
        );
        const file = new File([jsonText], fileName, { type: 'application/json' });

        // Prefer native Web Share API (AirDrop / iCloud Drive / Files) on iPhone/iPad/Mac Safari when available
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          try {
            await navigator.share({
              title: 'ไฟล์สำรองข้อมูล จดเงิน',
              text: encrypted
                ? 'ไฟล์สำรองข้อมูลบัญชีแบบเข้ารหัส (.cfo.json)'
                : 'ไฟล์สำรองข้อมูลบัญชี (.cfo.json)',
              files: [file],
            });
            showToast(
              encrypted
                ? 'แชร์ไฟล์สำรองแบบเข้ารหัส (.cfo.json) แล้ว'
                : 'แชร์ไฟล์สำรองข้อมูล (.cfo.json) แล้ว'
            );
            return true;
          } catch (shareErr) {
            if (shareErr instanceof Error && shareErr.name === 'AbortError') {
              return false;
            }
            // Fall through to standard file download
          }
        }

        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        showToast(
          encrypted
            ? `ดาวน์โหลดไฟล์สำรองแบบเข้ารหัส (${fileName}) แล้ว`
            : `ดาวน์โหลดไฟล์สำรอง (${fileName}) แล้ว`
        );
        return true;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'สร้างไฟล์สำรองข้อมูลไม่สำเร็จ',
          { type: 'error' }
        );
        return false;
      }
    },
    [showToast]
  );

  const importEncryptedVaultFile = useCallback(
    async (rawText: string, passphrase?: string) => {
      try {
        const result = await parseCfoVaultFile(
          rawText,
          passphrase?.trim() || e2eePassphraseRef.current || undefined
        );
        if (result.needsPassphrase) {
          return { ok: false, needsPassphrase: true, message: 'ไฟล์นี้ถูกเข้ารหัสอยู่ กรุณากรอกรหัสผ่าน' };
        }
        if (!result.state) {
          return { ok: false, message: 'ไม่พบข้อมูลบัญชีในไฟล์นี้' };
        }

        // Merge deterministically using Layer-3 CRDT Reconciler (never blind-overwrites!)
        const { mergedState, stats } = reconcileStates(
          stateRef.current,
          result.state,
          result.state.auditLog ?? []
        );

        const now = new Date().toISOString();
        const nextState: SyncableAppState = {
          ...mergedState,
          stateUpdatedAt: now,
          auditLog: [
            {
              id: generateId('aud'),
              timestamp: now,
              deviceId: prefsRef.current.deviceId,
              deviceName: prefsRef.current.deviceName,
              action: result.wasEncrypted ? 'IMPORT_E2EE_VAULT' : 'IMPORT_VAULT',
              detail: `ผสานไฟล์ .cfo.json สำเร็จ (${stats.totalTransactions} รายการ)`,
              synced: false,
            },
            ...mergedState.auditLog,
          ].slice(0, MAX_AUDIT_LOG_ENTRIES),
        };

        versionRef.current += 1;
        stateRef.current = nextState;
        setState(nextState);
        writerRef.current?.schedule(nextState, versionRef.current);
        engineRef.current?.notifyLocalMutation();

        showToast(
          `นำเข้าและรวมไฟล์${result.wasEncrypted ? 'แบบเข้ารหัส' : ''}สำเร็จ (${stats.totalTransactions} รายการ)`
        );
        return { ok: true, message: 'นำเข้าและผสานข้อมูลสำเร็จ' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'นำเข้าไฟล์ไม่สำเร็จ';
        showToast(msg, { type: 'error' });
        return { ok: false, message: msg };
      }
    },
    [showToast]
  );

  const hasDemoData = useMemo(
    () => state.transactions.some((t) => t.isDemo),
    [state.transactions]
  );

  const connectedDevicesList = useMemo(
    () =>
      Object.values(state.connectedDevices).sort((a, b) =>
        (b.lastSeenAt || '').localeCompare(a.lastSeenAt || '')
      ),
    [state.connectedDevices]
  );

  return {
    state,
    userProfile: state.userProfile,
    transactions: state.transactions,
    categories: state.categories,
    presets: state.presets,
    recurringRules: state.recurringRules,
    savedFriends: state.savedFriends ?? DEFAULT_SAVED_FRIENDS,
    cards: state.cards ?? [],
    installments: state.installments ?? [],
    savingsGoals: state.savingsGoals ?? [],
    plannedExpenses: state.plannedExpenses ?? [],
    streak: state.streak ?? createInitialStreakState(),
    monthlyNotes: state.monthlyNotes,
    auditLog: state.auditLog,
    connectedDevicesList,
    devicePrefs,
    walDraft,
    telemetry,
    mediaOutboxItems,
    googleSession,
    isGoogleConnecting,
    authSession,
    authSessionChecked,
    canClaimInitialAdmin,
    pendingAccountSwitch,
    resolveAccountSwitch,
    dismissAccountSwitch,
    refreshAuthSession,
    setAuthSession,
    isPrivacyBlurred,
    setIsPrivacyBlurred,
    e2eePassphrase,
    pendingPairing,
    hasDemoData,
    toasts,
    dismissToast,
    showToast,
    updateWalDraft,
    setUserEditing,
    updateDevicePrefs,
    toggleDarkMode,
    updateUserProfile,
    completeOnboarding,
    skipOnboardingWithDemo,
    addTransactions,
    updateTransaction,
    attachReceiptToTransaction,
    deleteTransaction,
    updateCategories,
    updatePresets,
    updateMonthlyNote,
    addRecurringRule,
    updateRecurringRule,
    toggleRecurringRule,
    deleteRecurringRule,
    overrideRecurringMonth,
    postponeRecurringDueDate,
    snoozeRecurringReminderTomorrow,
    materializeRecurringItem,
    recordVariableUtilityBill,
    autoSuggestCategoryBudgets,
    markNoSpendDay,
    recoverYesterdayStreak,
    configurePinLock,
    disablePinLock,
    verifyPin,
    updateEmailDigestConfig,
    addSavedFriend,
    removeSavedFriend,
    settleReceivable,
    settleAllForPerson,
    addCard,
    updateCard,
    deleteCard,
    payCardBillInFull,
    addInstallment,
    updateInstallment,
    toggleInstallmentActive,
    toggleInstallmentPaidForMonth,
    earlyPayoffInstallment,
    deleteInstallment,
    setMonthSavingsOverride,
    addSavingsGoal,
    updateSavingsGoal,
    deleteSavingsGoal,
    addPlannedExpense,
    updatePlannedExpense,
    togglePlannedExpenseEnabled,
    togglePlannedExpensePaymentMode,
    deletePlannedExpense,
    clearDemoData,
    loadDemoData,
    clearAllLocalData,
    handleTestConnection,
    handleForceSync,
    connectGoogleWorkspace,
    disconnectGoogleWorkspace,
    configureE2EE,
    unlockE2EE,
    lockE2EE,
    importPairingCode,
    applyPendingPairing,
    dismissPendingPairing,
    exportEncryptedVaultFile,
    importEncryptedVaultFile,
  };
}
