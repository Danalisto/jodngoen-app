import {
  CategoryConfig,
  InstallmentPlan,
  MonthlyNote,
  PaymentCard,
  PlannedExpense,
  PresetItem,
  RecurringRule,
  SavingsGoal,
  StreakState,
  Transaction,
  UserProfile,
} from './finance';

export type DevicePlatform = 'iPhone' | 'iPad' | 'MacBook' | 'Web';

export type SyncProviderMode =
  | 'managed_cloud'
  | 'google_drive'
  | 'apps_script'
  | 'local_only';

export type AppThemeId =
  | 'minimal'
  | 'matcha'
  | 'sakura'
  | 'sky_soda'
  | 'butter'
  | 'lavender';

export type PinLockScope = 'sensitive_only' | 'app_launch_and_sensitive';

export type UserRole = 'user' | 'admin';

export type AccountStatus = 'active' | 'pending_deletion' | 'deleted';

export interface AccountDeletionInfo {
  status: AccountStatus;
  deletedBy?: 'self' | 'admin';
  reason?: string;
  requestedAt?: string;
  scheduledDeleteAt?: string;
  deletedAt?: string;
  appealedAt?: string;
  appealMessage?: string;
  restoredAt?: string;
  restoredBy?: string;
}

export type AuthProviderKind = 'username_password' | 'email_otp' | 'google' | 'phone';

export interface AuthUserSession {
  authenticated: boolean;
  immutableUserId: string;
  username: string;
  displayName: string;
  email?: string;
  phoneNumber?: string;
  authProvider: AuthProviderKind;
  linkedProviders: AuthProviderKind[];
  role: UserRole;
  hasPassword?: boolean;
  accountDeletion?: AccountDeletionInfo;
  managedBackendReady: boolean;
  createdAt?: string;
}

export interface AdminUserTelemetryRow {
  immutableUserId: string;
  username: string;
  displayName: string;
  authProvider: string;
  role: UserRole;
  lastDevice?: string;
  lastSyncAt?: string;
  syncCount: number;
  txCount: number;
  chunkCount: number;
  emailDigestEnabled: boolean;
  accountDeletion?: AccountDeletionInfo;
}

export interface AdminAuditEventRow {
  id: string;
  timestamp: string;
  immutableUserId: string;
  username?: string;
  action: string;
  status: 'ok' | 'error';
  rttMs?: number;
  detail?: string;
}

export interface AdminHourlyFlowPoint {
  label: string;
  syncSuccess: number;
  syncError: number;
  activeUsers: number;
  avgRttMs: number;
}

export interface AdminTelemetrySummary {
  totalUsers: number;
  activeTodayUsers: number;
  active7dUsers: number;
  totalSyncSuccess: number;
  totalSyncError: number;
  avgLatencyMs: number;
  totalPayloadKB: number;
  backendMode: 'master_sheet_hmac' | 'server_local_vault';
  hourlyFlow: AdminHourlyFlowPoint[];
  users: AdminUserTelemetryRow[];
  recentAudit: AdminAuditEventRow[];
}

/**
 * Isolated Device-Local Preferences (NEVER overwritten by incoming cloud pulls).
 * NOTE: OAuth access tokens, E2EE passphrases, and raw PINs are NEVER stored here.
 */
export interface DevicePreferences {
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  syncMode: SyncProviderMode;
  scriptUrl: string;
  autoSyncEnabled: boolean;
  heartbeatSec: number;
  darkMode: boolean;
  /** Cute & Cozy Theme Studio selection */
  themeId?: AppThemeId;
  /** Show 0ms Capture-First quick launch modal on app open/refresh once onboarding is completed */
  instantCaptureOnOpen?: boolean;
  /** Phase 12: Client-side PBKDF2-SHA256 PIN Lock & Privacy Blur settings (NEVER stores plaintext PIN) */
  pinEnabled?: boolean;
  pinHash?: string;
  pinSalt?: string;
  pinLength?: 4 | 6;
  pinScope?: PinLockScope;
  autoMaskAmounts?: boolean;
  /** Optional Zero-Knowledge E2EE toggle (AES-256-GCM + PBKDF2) */
  e2eeEnabled: boolean;
  /** When E2EE is ON, whether to keep Google Sheets mirror encrypted-only (false) or still write readable summary rows (true) */
  e2eeMirrorPlaintextSheet: boolean;
  /** Non-sensitive Google Workspace metadata for auto-discovery across sessions */
  googleUserEmail?: string;
  googleUserName?: string;
  googleVaultFileId?: string;
  googleSpreadsheetId?: string;
  googleSpreadsheetUrl?: string;
  googleSlipsFolderId?: string;
  /** Tracks which managed account owns the local state to prevent cross-account mixing */
  ownerImmutableUserId?: string;
}

export interface ConnectedDeviceRecord {
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  lastSeenAt: string;
  lastRttMs?: number;
  syncMode?: SyncProviderMode;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  deviceId: string;
  deviceName: string;
  action: string;
  detail?: string;
  rttMs?: number;
  /** False until successfully pushed to cloud Audit_Log */
  synced: boolean;
}

/**
 * Canonical Local-First State synced across devices via Managed Cloud, Google Drive appDataFolder, or State_Chunks.
 */
export interface SyncableAppState {
  schemaVersion: number;
  stateUpdatedAt: string;
  userProfile: UserProfile;
  transactions: Transaction[];
  categories: CategoryConfig[];
  categoriesUpdatedAt: string;
  presets: PresetItem[];
  presetsUpdatedAt: string;
  monthlyNotes: Record<string, MonthlyNote>;
  /** Extensible Personal CFO modules */
  recurringRules: RecurringRule[];
  savedFriends: string[];
  /** Tombstone Map for deleted saved friend names (normalized lowercase -> deletedAt ISO) */
  deletedFriendNames?: Record<string, string>;
  cards: PaymentCard[];
  installments: InstallmentPlan[];
  savingsGoals: SavingsGoal[];
  plannedExpenses: PlannedExpense[];
  /** Phase 9: Behavioral Streak 2.0 state (merged via CRDT Set-Union) */
  streak?: StreakState;
  /** Tombstone Map (Anti-Zombie Pattern): transactionId -> deletedAt ISO */
  deletedTransactionIds: Record<string, string>;
  /** Tombstone Map for categories, presets, and CFO entities: entityId -> deletedAt ISO */
  deletedEntityIds: Record<string, string>;
  /** CRDT G-Set Registry of participating devices */
  connectedDevices: Record<string, ConnectedDeviceRecord>;
  /** CRDT G-Set Append-only audit log (capped to latest 200 in memory/pull) */
  auditLog: AuditLogEntry[];
}

export interface MediaOutboxItem {
  id: string;
  transactionId: string;
  attachmentId: string;
  blobKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: 'pending' | 'uploading' | 'error';
  attempts: number;
  lastError?: string;
  createdAt: string;
}

/**
 * Write-Ahead Draft Buffer (WAL) for immediate crash/refresh resilience.
 */
export interface WriteAheadDraft {
  shorthandText: string;
  shorthandDate: string;
  inlineInput: string;
  /** Structured QuickAddModal form draft for mobile app-switch resilience */
  formTitle?: string;
  formAmount?: string;
  formCategory?: string;
  formNote?: string;
  monthlyNoteDrafts: Record<string, string>;
  updatedAt: string;
}

export type SyncPhase =
  | 'idle'
  | 'waiting_idle_gate'
  | 'pulling'
  | 'reconciling'
  | 'pushing'
  | 'uploading_media'
  | 'synced'
  | 'offline'
  | 'needs_e2ee_unlock'
  | 'error';

export interface SyncTelemetry {
  phase: SyncPhase;
  activeMode: SyncProviderMode;
  isSyncInFlight: boolean;
  isDirty: boolean;
  dirtyVersion: number;
  lastSyncedAt: string | null;
  lastRttMs: number | null;
  lastChunkCount: number;
  lastPayloadChars: number;
  tombstoneCount: number;
  pendingAuditCount: number;
  mediaOutboxCount: number;
  idleGateCountdownSec: number;
  isUserEditing: boolean;
  e2eeActive: boolean;
  e2eeUnlocked: boolean;
  googleConnected: boolean;
  managedAuthenticated?: boolean;
  errorMessage?: string;
}

export interface StateChunkRecord {
  chunk_index: number;
  payload_chunk: string;
  state_updated_at: string;
  total_chunks: number;
  updated_by_device: string;
}

export interface SyncProtocolResponse {
  ok: boolean;
  message?: string;
  error?: string;
  sheetName?: string;
  driveFolderName?: string;
  serverTime?: string;
  chunks?: StateChunkRecord[];
  auditLog?: AuditLogEntry[];
  chunkCount?: number;
  mirroredRows?: number;
  driveFileId?: string;
  driveFileUrl?: string;
}

/**
 * AES-256-GCM Zero-Knowledge Encrypted Payload Envelope
 */
export interface EncryptedEnvelope {
  __cfoE2EE: true;
  v: 1;
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ct: string; // base64 ciphertext + auth tag
  updatedAt?: string;
}

/**
 * Magic QR Device Pairing payload transferred strictly client-side via URL fragment (#pair=...).
 */
export interface MagicPairingPayload {
  v: 1;
  syncMode: SyncProviderMode;
  scriptUrl?: string;
  e2eeEnabled?: boolean;
  e2eeKey?: string;
  e2eeMirrorPlaintextSheet?: boolean;
  autoSyncEnabled?: boolean;
  heartbeatSec?: number;
  sourceDeviceName?: string;
  createdAt: string;
}

export interface GoogleWorkspaceSession {
  signedIn: boolean;
  hasAccessToken: boolean;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}
