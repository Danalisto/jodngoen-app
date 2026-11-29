import { UserProfile } from '../types/finance';
import {
  AppThemeId,
  DevicePlatform,
  DevicePreferences,
  PinLockScope,
  SyncableAppState,
  SyncProviderMode,
  WriteAheadDraft,
} from '../types/sync';
import { generateId, getTodayISO } from '../utils/format';
import { createInitialStreakState } from '../engines/streakNudgeEngine';

const VALID_THEME_IDS: ReadonlySet<AppThemeId> = new Set([
  'minimal',
  'matcha',
  'sakura',
  'sky_soda',
  'butter',
  'lavender',
]);

const VALID_SYNC_MODES: ReadonlySet<SyncProviderMode> = new Set([
  'managed_cloud',
  'google_drive',
  'apps_script',
  'local_only',
]);

export const STORAGE_KEYS = {
  STATE: 'jodngoen_state_v2',
  DEVICE_PREFS: 'jodngoen_device_prefs_v2',
  WAL_DRAFT: 'jodngoen_wal_draft_v2',
  DEMO_INIT: 'jodngoen_demo_init_v2',
  LAST_SYNCED: 'jodngoen_last_synced_v2',
  LEGACY_TX: 'jodngoen_transactions_v1',
  LEGACY_SETTINGS: 'jodngoen_settings_v1',
};

/** Hard quota guard: strip any Base64 string > 30KB before localStorage/cloud JSON */
export const MAX_INLINE_BASE64_BYTES = 30 * 1024;
/** Inline thumbnails must stay strictly <= 16KB */
export const MAX_THUMBNAIL_BYTES = 16 * 1024;
/** Coalesced debounced writer window */
export const LOCAL_WRITE_DEBOUNCE_MS = 250;

export function createDefaultUserProfile(onboardingCompleted = false): UserProfile {
  return {
    name: '',
    lifeStage: 'salaried',
    currency: 'THB',
    primaryIncomeTitle: 'เงินเดือน',
    primaryMonthlyIncome: 26500,
    paydayRule: 'end_of_month',
    paydayDay: 25,
    primaryIncomes: [],
    financialStatusMood: 'comfortable',
    primaryGoals: [],
    trackingStartMode: 'full_current_month',
    envelopesEnabled: false, // Auto-Pilot default ON (category envelopes optional)
    emailDigest: {
      email: '',
      enabled: false,
      frequency: 'weekly',
      frequencies: ['weekly'],
      preferredHourLocal: 21,
    },
    variableIncomeTags: ['โบนัส', 'งานเสริม/OT'],
    monthlySavingsTarget: 5000,
    onboardingCompleted,
    tourCompleted: true,
    updatedAt: new Date().toISOString(),
  };
}

export function detectDevicePlatform(): { platform: DevicePlatform; defaultName: string } {
  if (typeof navigator === 'undefined') {
    return { platform: 'Web', defaultName: 'Web Browser' };
  }
  const ua = navigator.userAgent || '';
  const maxTouch = navigator.maxTouchPoints || 0;

  if (/iPhone/i.test(ua)) {
    return { platform: 'iPhone', defaultName: 'iPhone ของฉัน' };
  }
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1)) {
    return { platform: 'iPad', defaultName: 'iPad ของฉัน' };
  }
  if (/Macintosh|Mac OS X/i.test(ua)) {
    return { platform: 'MacBook', defaultName: 'MacBook ของฉัน' };
  }
  if (/Android/i.test(ua)) {
    return { platform: 'iPhone', defaultName: 'มือถือของฉัน' };
  }
  return { platform: 'Web', defaultName: 'คอมพิวเตอร์ของฉัน' };
}

export function estimateDataUrlBytes(str: string): number {
  const commaIdx = str.indexOf(',');
  const base64Part = commaIdx >= 0 ? str.slice(commaIdx + 1) : str;
  return Math.ceil((base64Part.length * 3) / 4);
}

/**
 * Estimate UTF-16 byte footprint in localStorage (each JS char = 2 bytes in UTF-16).
 */
export function estimateUtf16Bytes(str: string): number {
  return str.length * 2;
}

/**
 * Quota Protection Sanitizer (Phase 10 Hardened):
 * - Deduplicates legacy `receiptThumb` whenever `attachment.thumbnailDataUrl` exists (cuts storage in half!)
 * - Strips any Base64 payload exceeding 30KB (and trims oversized thumbnails > 16KB).
 */
export function sanitizeStateForQuota(state: SyncableAppState): SyncableAppState {
  let mutated = false;

  const cleanTransactions = state.transactions.map((tx) => {
    let nextTx = tx;

    // Migrate & deduplicate: never store the same Base64 thumbnail twice
    if (tx.receiptThumb && tx.attachment?.thumbnailDataUrl) {
      mutated = true;
      nextTx = { ...nextTx, receiptThumb: undefined };
    }

    if (nextTx.attachment?.thumbnailDataUrl) {
      const raw = nextTx.attachment.thumbnailDataUrl;
      const isDataUri = raw.startsWith('data:');
      const approxBytes = isDataUri ? estimateDataUrlBytes(raw) : raw.length;
      if (approxBytes > MAX_INLINE_BASE64_BYTES || (isDataUri && approxBytes > MAX_THUMBNAIL_BYTES)) {
        mutated = true;
        nextTx = {
          ...nextTx,
          attachment: {
            ...nextTx.attachment,
            thumbnailDataUrl: undefined,
          },
        };
      }
    }

    if (nextTx.receiptThumb && nextTx.receiptThumb.startsWith('data:')) {
      const bytes = estimateDataUrlBytes(nextTx.receiptThumb);
      if (bytes > MAX_THUMBNAIL_BYTES) {
        mutated = true;
        nextTx = { ...nextTx, receiptThumb: undefined };
      }
    }
    return nextTx;
  });

  if (!mutated) return state;
  return {
    ...state,
    transactions: cleanTransactions,
  };
}

export function loadDevicePreferences(): DevicePreferences {
  const detected = detectDevicePlatform();
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;

  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DEVICE_PREFS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DevicePreferences>;
      const scriptUrl = parsed.scriptUrl ?? '';
      const rawMode = parsed.syncMode;
      const inferredMode: SyncProviderMode =
        rawMode && VALID_SYNC_MODES.has(rawMode)
          ? rawMode
          : parsed.googleVaultFileId || parsed.googleUserEmail
            ? 'google_drive'
            : scriptUrl.trim()
              ? 'apps_script'
              : 'local_only';

      const resolvedThemeId: AppThemeId =
        parsed.themeId && VALID_THEME_IDS.has(parsed.themeId) ? parsed.themeId : 'minimal';

      const pinScope: PinLockScope =
        parsed.pinScope === 'app_launch_and_sensitive'
          ? 'app_launch_and_sensitive'
          : 'sensitive_only';

      return {
        deviceId: parsed.deviceId || generateId('dev'),
        deviceName: parsed.deviceName || detected.defaultName,
        platform: parsed.platform || detected.platform,
        syncMode: inferredMode,
        scriptUrl,
        autoSyncEnabled: parsed.autoSyncEnabled ?? true,
        heartbeatSec:
          typeof parsed.heartbeatSec === 'number' && parsed.heartbeatSec >= 30
            ? parsed.heartbeatSec
            : 120,
        darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : Boolean(prefersDark),
        themeId: resolvedThemeId,
        instantCaptureOnOpen:
          typeof parsed.instantCaptureOnOpen === 'boolean' ? parsed.instantCaptureOnOpen : true,
        pinEnabled: Boolean(parsed.pinEnabled && parsed.pinHash && parsed.pinSalt),
        pinHash: parsed.pinHash,
        pinSalt: parsed.pinSalt,
        pinLength: parsed.pinLength === 6 ? 6 : 4,
        pinScope,
        autoMaskAmounts: Boolean(parsed.autoMaskAmounts),
        e2eeEnabled: Boolean(parsed.e2eeEnabled),
        e2eeMirrorPlaintextSheet: Boolean(parsed.e2eeMirrorPlaintextSheet),
        googleUserEmail: parsed.googleUserEmail,
        googleUserName: parsed.googleUserName,
        googleVaultFileId: parsed.googleVaultFileId,
        googleSpreadsheetId: parsed.googleSpreadsheetId,
        googleSpreadsheetUrl: parsed.googleSpreadsheetUrl,
        googleSlipsFolderId: parsed.googleSlipsFolderId,
        ownerImmutableUserId: parsed.ownerImmutableUserId,
      };
    }

    const legacyRaw = localStorage.getItem(STORAGE_KEYS.LEGACY_SETTINGS);
    const legacy = legacyRaw
      ? (JSON.parse(legacyRaw) as { scriptUrl?: string; darkMode?: boolean })
      : null;

    const legacyScript = legacy?.scriptUrl ?? '';
    const fresh: DevicePreferences = {
      deviceId: generateId('dev'),
      deviceName: detected.defaultName,
      platform: detected.platform,
      syncMode: legacyScript.trim() ? 'apps_script' : 'local_only',
      scriptUrl: legacyScript,
      autoSyncEnabled: true,
      heartbeatSec: 120,
      darkMode:
        typeof legacy?.darkMode === 'boolean' ? legacy.darkMode : Boolean(prefersDark),
      themeId: 'minimal',
      instantCaptureOnOpen: true,
      pinEnabled: false,
      pinScope: 'sensitive_only',
      autoMaskAmounts: false,
      e2eeEnabled: false,
      e2eeMirrorPlaintextSheet: false,
    };
    saveDevicePreferences(fresh);
    return fresh;
  } catch {
    return {
      deviceId: generateId('dev'),
      deviceName: detected.defaultName,
      platform: detected.platform,
      syncMode: 'local_only',
      scriptUrl: '',
      autoSyncEnabled: true,
      heartbeatSec: 120,
      darkMode: Boolean(prefersDark),
      themeId: 'minimal',
      instantCaptureOnOpen: true,
      pinEnabled: false,
      pinScope: 'sensitive_only',
      autoMaskAmounts: false,
      e2eeEnabled: false,
      e2eeMirrorPlaintextSheet: false,
    };
  }
}

export function saveDevicePreferences(prefs: DevicePreferences): void {
  try {
    localStorage.setItem(STORAGE_KEYS.DEVICE_PREFS, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

export function loadLastSyncedAt(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.LAST_SYNCED);
  } catch {
    return null;
  }
}

export function saveLastSyncedAt(iso: string | null): void {
  try {
    if (iso) localStorage.setItem(STORAGE_KEYS.LAST_SYNCED, iso);
    else localStorage.removeItem(STORAGE_KEYS.LAST_SYNCED);
  } catch {
    // Ignore
  }
}

const WAL_WRITE_DEBOUNCE_MS = 120;
let cachedWalDraft: WriteAheadDraft | null = null;
let pendingWalDraft: WriteAheadDraft | null = null;
let walFlushTimer: number | null = null;
let walUnloadBound = false;

function flushWalDraftNow(): void {
  if (walFlushTimer !== null) {
    window.clearTimeout(walFlushTimer);
    walFlushTimer = null;
  }
  if (!pendingWalDraft) return;
  try {
    localStorage.setItem(STORAGE_KEYS.WAL_DRAFT, JSON.stringify(pendingWalDraft));
  } catch {
    // Ignore storage quota errors
  }
  pendingWalDraft = null;
}

function ensureWalUnloadHook(): void {
  if (walUnloadBound || typeof window === 'undefined') return;
  walUnloadBound = true;
  window.addEventListener('beforeunload', flushWalDraftNow);
  window.addEventListener('pagehide', flushWalDraftNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushWalDraftNow();
    }
  });
}

export function loadWalDraft(): WriteAheadDraft {
  if (cachedWalDraft) return cachedWalDraft;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.WAL_DRAFT);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WriteAheadDraft>;
      cachedWalDraft = {
        shorthandText: parsed.shorthandText ?? '',
        shorthandDate: parsed.shorthandDate || getTodayISO(),
        inlineInput: parsed.inlineInput ?? '',
        formTitle: parsed.formTitle ?? '',
        formAmount: parsed.formAmount ?? '',
        formCategory: parsed.formCategory ?? '',
        formNote: parsed.formNote ?? '',
        monthlyNoteDrafts: parsed.monthlyNoteDrafts ?? {},
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
      return cachedWalDraft;
    }
  } catch {
    // Ignore
  }
  cachedWalDraft = {
    shorthandText: '',
    shorthandDate: getTodayISO(),
    inlineInput: '',
    formTitle: '',
    formAmount: '',
    formCategory: '',
    formNote: '',
    monthlyNoteDrafts: {},
    updatedAt: new Date().toISOString(),
  };
  return cachedWalDraft;
}

export function writeWalDraft(patch: Partial<WriteAheadDraft>): WriteAheadDraft {
  const current = loadWalDraft();
  const next: WriteAheadDraft = {
    ...current,
    ...patch,
    monthlyNoteDrafts: patch.monthlyNoteDrafts
      ? { ...current.monthlyNoteDrafts, ...patch.monthlyNoteDrafts }
      : current.monthlyNoteDrafts,
    updatedAt: new Date().toISOString(),
  };
  cachedWalDraft = next;
  pendingWalDraft = next;
  ensureWalUnloadHook();

  if (typeof window !== 'undefined') {
    if (walFlushTimer !== null) {
      window.clearTimeout(walFlushTimer);
    }
    walFlushTimer = window.setTimeout(() => {
      flushWalDraftNow();
    }, WAL_WRITE_DEBOUNCE_MS);
  } else {
    flushWalDraftNow();
  }
  return next;
}

export const DEFAULT_SAVED_FRIENDS = ['แฟน', 'รูมเมท', 'ภูมิ', 'เอ', 'บี'];

export function loadLocalState(): SyncableAppState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.STATE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SyncableAppState>;
      if (parsed && Array.isArray(parsed.transactions)) {
        const defaultProfile = createDefaultUserProfile(false);
        return {
          schemaVersion: Math.max(parsed.schemaVersion ?? 7, 7),
          stateUpdatedAt: parsed.stateUpdatedAt || new Date().toISOString(),
          userProfile: parsed.userProfile
            ? {
                ...defaultProfile,
                ...parsed.userProfile,
                emailDigest: {
                  ...defaultProfile.emailDigest!,
                  ...(parsed.userProfile.emailDigest ?? {}),
                },
              }
            : defaultProfile,
          transactions: parsed.transactions,
          categories: Array.isArray(parsed.categories) ? parsed.categories : [],
          categoriesUpdatedAt: parsed.categoriesUpdatedAt || new Date().toISOString(),
          presets: Array.isArray(parsed.presets) ? parsed.presets : [],
          presetsUpdatedAt: parsed.presetsUpdatedAt || new Date().toISOString(),
          monthlyNotes: parsed.monthlyNotes ?? {},
          recurringRules: Array.isArray(parsed.recurringRules) ? parsed.recurringRules : [],
          savedFriends: Array.isArray(parsed.savedFriends)
            ? parsed.savedFriends
            : [...DEFAULT_SAVED_FRIENDS],
          deletedFriendNames: parsed.deletedFriendNames ?? {},
          cards: Array.isArray(parsed.cards) ? parsed.cards : [],
          installments: Array.isArray(parsed.installments) ? parsed.installments : [],
          savingsGoals: Array.isArray(parsed.savingsGoals) ? parsed.savingsGoals : [],
          plannedExpenses: Array.isArray(parsed.plannedExpenses) ? parsed.plannedExpenses : [],
          streak: parsed.streak
            ? { ...createInitialStreakState(), ...parsed.streak }
            : createInitialStreakState(),
          deletedTransactionIds: parsed.deletedTransactionIds ?? {},
          deletedEntityIds: parsed.deletedEntityIds ?? {},
          connectedDevices: parsed.connectedDevices ?? {},
          auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog.slice(0, 200) : [],
        };
      }
    }
  } catch {
    // Fallback
  }
  return null;
}

export class DebouncedStateWriter {
  private timer: number | null = null;
  private pendingState: SyncableAppState | null = null;
  private pendingVersion = -1;
  private lastFlushedRef: SyncableAppState | null = null;
  private lastFlushedVersion = -1;
  private onQuotaError?: (message: string) => void;
  private lastQuotaToastAt = 0;
  private boundFlush: () => void;
  private boundVisibility: () => void;

  constructor(options?: { onQuotaError?: (message: string) => void }) {
    this.onQuotaError = options?.onQuotaError;
    this.boundFlush = () => this.flushNow();
    this.boundVisibility = () => {
      if (document.visibilityState === 'hidden') {
        this.flushNow();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.boundFlush);
      window.addEventListener('pagehide', this.boundFlush);
      document.addEventListener('visibilitychange', this.boundVisibility);
    }
  }

  schedule(state: SyncableAppState, version: number): void {
    if (state === this.lastFlushedRef && version === this.lastFlushedVersion) {
      return;
    }
    this.pendingState = state;
    this.pendingVersion = version;

    if (this.timer !== null) {
      window.clearTimeout(this.timer);
    }
    this.timer = window.setTimeout(() => {
      this.flushNow();
    }, LOCAL_WRITE_DEBOUNCE_MS);
  }

  private notifyQuotaWarning(msg: string): void {
    const now = Date.now();
    if (now - this.lastQuotaToastAt < 10_000) return;
    this.lastQuotaToastAt = now;
    this.onQuotaError?.(msg);
  }

  flushNow(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.pendingState) return;

    const candidateRef = this.pendingState;
    const candidateVersion = this.pendingVersion;
    const toWrite = sanitizeStateForQuota(candidateRef);
    const serialized = JSON.stringify(toWrite);

    try {
      localStorage.setItem(STORAGE_KEYS.STATE, serialized);
      // Phase 10 Fix: Update lastFlushedVersion ONLY AFTER localStorage.setItem succeeds!
      this.lastFlushedRef = candidateRef;
      this.lastFlushedVersion = candidateVersion;
      this.pendingState = null;
    } catch {
      // Retry with trimmed auditLog & stripped thumbnails if localStorage quota is nearly full
      try {
        const trimmed: SyncableAppState = {
          ...toWrite,
          auditLog: toWrite.auditLog.slice(0, 30),
        };
        localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(trimmed));
        this.lastFlushedRef = candidateRef;
        this.lastFlushedVersion = candidateVersion;
        this.pendingState = null;
        const sizeMB = (estimateUtf16Bytes(serialized) / (1024 * 1024)).toFixed(2);
        this.notifyQuotaWarning(
          `พื้นที่เก็บข้อมูลในเบราว์เซอร์ใกล้เต็ม (${sizeMB} MB) ระบบย่อประวัติอัตโนมัติ แนะนำซิงก์คลาวด์หรือส่งออกไฟล์สำรอง`
        );
      } catch {
        this.notifyQuotaWarning(
          'พื้นที่เก็บข้อมูลในเบราว์เซอร์เต็ม ไม่สามารถบันทึกเพิ่มได้ แนะนำซิงก์คลาวด์หรือส่งออกไฟล์สำรองแล้วล้างข้อมูลเก่าบางส่วน'
        );
      }
    }
  }

  dispose(): void {
    this.flushNow();
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.boundFlush);
      window.removeEventListener('pagehide', this.boundFlush);
      document.removeEventListener('visibilitychange', this.boundVisibility);
    }
  }
}
