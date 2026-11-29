import {
  AuditLogEntry,
  DevicePreferences,
  StateChunkRecord,
  SyncableAppState,
  SyncProtocolResponse,
  SyncProviderMode,
  SyncTelemetry,
} from '../types/sync';
import { generateId } from '../utils/format';
import {
  decryptPayloadAESGCM,
  encryptPayloadAESGCM,
  isEncryptedEnvelope,
} from './cryptoVault';
import {
  getGoogleAccessToken,
  pullFromGoogleDriveVault,
  pushToGoogleDriveAndSheet,
  uploadReceiptBlobToGoogleDrive,
} from './googleWorkspaceSync';
import {
  countMediaOutbox,
  getMediaBlob,
  listMediaOutbox,
  removeMediaOutboxItem,
  updateMediaOutboxItem,
} from './idbStorage';
import {
  loadLastSyncedAt,
  loadLocalState,
  sanitizeStateForQuota,
  saveLastSyncedAt,
  STORAGE_KEYS,
} from './localPersistence';
import { blobToPureBase64 } from './mediaPipeline';
import { MAX_AUDIT_LOG_ENTRIES, reconcileStates } from './reconciler';

/** Stay safely under Google Sheets' 50,000 characters-per-cell limit */
export const MAX_CHUNK_CHARS = 45_000;
/** Coalescing Idle Gate window in milliseconds */
export const IDLE_GATE_MS = 5_000;
/** Maximum retry attempts for a single media outbox item before pausing retries */
export const MAX_OUTBOX_ATTEMPTS = 5;
/** Network request timeout for all sync transport calls */
export const SYNC_FETCH_TIMEOUT_MS = 20_000;

export type ActiveSyncTransport = 'managed_cloud' | 'google_drive' | 'apps_script' | 'none';

export function isValidAppsScriptUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname === 'script.google.com';
  } catch {
    return false;
  }
}

export function resolveActiveSyncTransport(
  prefs: DevicePreferences,
  isManagedAuthenticated = false
): ActiveSyncTransport {
  if (prefs.syncMode === 'managed_cloud' && isManagedAuthenticated) {
    return 'managed_cloud';
  }
  if (prefs.syncMode === 'google_drive' && getGoogleAccessToken()) {
    return 'google_drive';
  }
  if (prefs.syncMode === 'apps_script' && isValidAppsScriptUrl(prefs.scriptUrl)) {
    return 'apps_script';
  }
  if (prefs.syncMode !== 'local_only' && isManagedAuthenticated) {
    return 'managed_cloud';
  }
  if (prefs.syncMode !== 'local_only' && getGoogleAccessToken()) {
    return 'google_drive';
  }
  if (prefs.syncMode !== 'local_only' && isValidAppsScriptUrl(prefs.scriptUrl)) {
    return 'apps_script';
  }
  return 'none';
}

export function isCloudSyncConfigured(
  prefs: DevicePreferences,
  isManagedAuthenticated = false
): boolean {
  if (prefs.syncMode === 'managed_cloud') {
    return isManagedAuthenticated;
  }
  if (prefs.syncMode === 'google_drive') {
    return Boolean(getGoogleAccessToken() || prefs.googleUserEmail);
  }
  if (prefs.syncMode === 'apps_script') {
    return isValidAppsScriptUrl(prefs.scriptUrl);
  }
  return false;
}

/**
 * Shard serialized state JSON (or E2EE encrypted string) into <= 45,000-character chunks.
 * Guards UTF-16 High Surrogate pairs (0xD800–0xDBFF) at chunk boundary so Thai/emoji characters NEVER split in half.
 */
export function shardRawString(json: string): {
  chunks: string[];
  totalChars: number;
} {
  const chunks: string[] = [];
  let offset = 0;
  while (offset < json.length) {
    let end = Math.min(offset + MAX_CHUNK_CHARS, json.length);
    if (end < json.length) {
      const boundaryCode = json.charCodeAt(end - 1);
      if (boundaryCode >= 0xd800 && boundaryCode <= 0xdbff) {
        end -= 1;
      }
    }
    if (end <= offset) {
      end = Math.min(offset + MAX_CHUNK_CHARS, json.length);
    }
    chunks.push(json.slice(offset, end));
    offset = end;
  }
  if (chunks.length === 0) chunks.push('{}');
  return { chunks, totalChars: json.length };
}

export function shardStatePayload(state: SyncableAppState): {
  chunks: string[];
  totalChars: number;
} {
  const sanitized = sanitizeStateForQuota(state);
  const cloudSafe: SyncableAppState = {
    ...sanitized,
    transactions: sanitized.transactions.map(({ isDemo: _d, ...rest }) => rest),
    auditLog: sanitized.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES),
  };

  return shardRawString(JSON.stringify(cloudSafe));
}

/**
 * Reassemble ordered chunks from State_Chunks / Managed Cloud tab, transparently decrypting E2EE.
 * Supports smooth key rotation via optional previousPassphrase fallback.
 */
export async function reassembleStateChunks(
  chunkRecords: StateChunkRecord[] | undefined,
  e2eePassphrase: string | null,
  previousE2EEPassphrase?: string | null
): Promise<{ state: SyncableAppState | null; wasEncrypted: boolean }> {
  if (!Array.isArray(chunkRecords) || chunkRecords.length === 0) {
    return { state: null, wasEncrypted: false };
  }

  const sorted = chunkRecords
    .slice()
    .sort((a, b) => Number(a.chunk_index) - Number(b.chunk_index));

  const expectedTotal = Number(sorted[0]?.total_chunks || sorted.length);
  if (sorted.length < expectedTotal) {
    throw new Error(
      `ข้อมูล Chunk ไม่ครบ (${sorted.length}/${expectedTotal}) — ยกเลิกการผสานเพื่อความปลอดภัย`
    );
  }

  const combined = sorted.map((c) => String(c.payload_chunk ?? '')).join('');
  if (!combined.trim()) return { state: null, wasEncrypted: false };

  const parsed = JSON.parse(combined) as unknown;
  if (isEncryptedEnvelope(parsed)) {
    const candidates = [e2eePassphrase, previousE2EEPassphrase]
      .map((p) => p?.trim() || '')
      .filter((p) => p.length >= 4);

    if (candidates.length === 0) {
      throw new Error('E2EE_PASSPHRASE_REQUIRED');
    }

    let decrypted: string | null = null;
    let lastErr: unknown = null;
    for (const candidate of candidates) {
      try {
        decrypted = await decryptPayloadAESGCM(parsed, candidate);
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!decrypted) {
      throw lastErr instanceof Error
        ? lastErr
        : new Error('E2EE_PASSPHRASE_REQUIRED');
    }

    const decoded = JSON.parse(decrypted) as SyncableAppState;
    if (!decoded || !Array.isArray(decoded.transactions)) {
      throw new Error('โครงสร้างข้อมูล State_Chunks หลังถอดรหัสไม่ถูกต้อง');
    }
    return { state: decoded, wasEncrypted: true };
  }

  const state = parsed as SyncableAppState;
  if (!state || !Array.isArray(state.transactions)) {
    throw new Error('โครงสร้างข้อมูล State_Chunks ไม่ถูกต้อง');
  }
  return { state, wasEncrypted: false };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = SYNC_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('การเชื่อมต่อซิงก์หมดเวลา (20 วินาที) กรุณาลองใหม่อีกครั้ง');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * CORS-Free Transport for Personal Apps Script (with 20s timeout).
 */
async function postAppsScript(
  scriptUrl: string,
  action: 'PING' | 'PULL' | 'PUSH_STATE' | 'UPLOAD_FILE',
  payload: Record<string, unknown>
): Promise<{ response: SyncProtocolResponse; rttMs: number }> {
  const startedAt = performance.now();
  const res = await fetchWithTimeout(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload }),
    redirect: 'follow',
  });
  const rttMs = Math.max(1, Math.round(performance.now() - startedAt));
  const rawText = await res.text();

  try {
    const json = JSON.parse(rawText) as SyncProtocolResponse;
    return { response: json, rttMs };
  } catch {
    if (!res.ok) {
      return {
        response: { ok: false, error: `เซิร์ฟเวอร์ตอบกลับสถานะ HTTP ${res.status}` },
        rttMs,
      };
    }
    return {
      response: {
        ok: false,
        error: 'อ่านคำตอบ JSON ไม่ได้ — ตรวจสอบการ Deploy Web App (Who has access: Anyone)',
      },
      rttMs,
    };
  }
}

/**
 * Zero-Exposure Managed Cloud Transport via Express BFF (`/api/sync/*`).
 */
async function postManagedCloud(
  endpoint: '/api/sync/pull' | '/api/sync/push' | '/api/sync/upload-file',
  payload: Record<string, unknown>
): Promise<{ response: SyncProtocolResponse; rttMs: number }> {
  const startedAt = performance.now();
  const res = await fetchWithTimeout(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'JodNgoen-Client',
    },
    body: JSON.stringify(payload),
  });
  const rttMs = Math.max(1, Math.round(performance.now() - startedAt));
  const rawText = await res.text();
  try {
    const json = JSON.parse(rawText) as SyncProtocolResponse;
    return { response: json, rttMs };
  } catch {
    return {
      response: {
        ok: false,
        error: `เซิร์ฟเวอร์ซิงก์ตอบกลับผิดพลาด (HTTP ${res.status})`,
      },
      rttMs,
    };
  }
}

export async function pingAppsScript(
  scriptUrl: string,
  prefs: DevicePreferences
): Promise<{ response: SyncProtocolResponse; rttMs: number }> {
  return postAppsScript(scriptUrl, 'PING', {
    deviceId: prefs.deviceId,
    deviceName: prefs.deviceName,
    platform: prefs.platform,
  });
}

export interface SyncEngineCallbacks {
  getState: () => SyncableAppState;
  getPrefs: () => DevicePreferences;
  getE2EEPassphrase: () => string | null;
  getPreviousE2EEPassphrase?: () => string | null;
  clearPreviousE2EEPassphrase?: () => void;
  isManagedAuthenticated?: () => boolean;
  updateDevicePrefsSilent: (patch: Partial<DevicePreferences>) => void;
  applyReconciledState: (nextState: SyncableAppState) => void;
  patchTransactionDriveLink: (
    txId: string,
    attachmentId: string,
    driveFileId: string,
    driveFileUrl: string
  ) => void;
  onTelemetryChange: (telemetry: SyncTelemetry) => void;
}

/**
 * Unified Local-First Distributed Sync Engine:
 * - Supports Managed Cloud BFF (`/api/sync/*`), 1-Click Google Drive + Sheets, and Personal Apps Script
 * - Zero-Knowledge Client-Side E2EE (AES-256-GCM + PBKDF2-SHA256) with smooth passphrase rotation
 * - Strict Single-Flight Mutex + post-PUSH reconcile (`AUD-C09` fix: zero lost mid-flight mutations)
 * - Cross-tab `storage` listener for instant multi-tab sync within the same browser
 */
export class LocalFirstSyncEngine {
  private callbacks: SyncEngineCallbacks;
  private isSyncInFlight = false;
  private needsFollowUpPass = false;
  private isDirty = false;
  private dirtyVersion = 0;
  private isUserEditing = false;

  private idleGateTimer: number | null = null;
  private idleCountdownInterval: number | null = null;
  private idleGateDeadline = 0;
  private heartbeatTimer: number | null = null;
  private heartbeatDeferred = false;

  private telemetry: SyncTelemetry;
  private boundVisibility: () => void;
  private boundOnline: () => void;
  private boundOffline: () => void;
  private boundStorage: (e: StorageEvent) => void;

  constructor(callbacks: SyncEngineCallbacks) {
    this.callbacks = callbacks;

    const initial = callbacks.getState();
    const prefs = callbacks.getPrefs();
    const { chunks, totalChars } = shardStatePayload(initial);

    this.telemetry = {
      phase: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle',
      activeMode: prefs.syncMode,
      isSyncInFlight: false,
      isDirty: false,
      dirtyVersion: 0,
      lastSyncedAt: loadLastSyncedAt(),
      lastRttMs: null,
      lastChunkCount: chunks.length,
      lastPayloadChars: totalChars,
      tombstoneCount:
        Object.keys(initial.deletedTransactionIds).length +
        Object.keys(initial.deletedEntityIds).length,
      pendingAuditCount: initial.auditLog.filter((a) => !a.synced).length,
      mediaOutboxCount: 0,
      idleGateCountdownSec: 0,
      isUserEditing: false,
      e2eeActive: Boolean(prefs.e2eeEnabled),
      e2eeUnlocked: Boolean(!prefs.e2eeEnabled || callbacks.getE2EEPassphrase()),
      googleConnected: Boolean(getGoogleAccessToken()),
      managedAuthenticated: Boolean(callbacks.isManagedAuthenticated?.()),
    };

    this.boundVisibility = () => {
      if (document.visibilityState === 'visible') {
        const currentPrefs = this.callbacks.getPrefs();
        if (
          currentPrefs.autoSyncEnabled &&
          this.getActiveTransport(currentPrefs) !== 'none' &&
          navigator.onLine
        ) {
          void this.syncNow('visibility');
        }
      }
    };

    this.boundOnline = () => {
      this.updateTelemetry({ phase: 'idle', errorMessage: undefined });
      const currentPrefs = this.callbacks.getPrefs();
      if (
        currentPrefs.autoSyncEnabled &&
        this.getActiveTransport(currentPrefs) !== 'none'
      ) {
        void this.syncNow('online_recovery');
      }
    };

    this.boundOffline = () => {
      this.clearIdleGate();
      this.updateTelemetry({ phase: 'offline', idleGateCountdownSec: 0 });
    };

    // Instant cross-tab state reconciliation when user has multiple browser tabs open
    this.boundStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEYS.STATE || !e.newValue) return;
      try {
        const otherTabState = loadLocalState();
        if (!otherTabState) return;
        const currentLocal = this.callbacks.getState();
        if (otherTabState.stateUpdatedAt === currentLocal.stateUpdatedAt) return;
        const { mergedState } = reconcileStates(currentLocal, otherTabState);
        this.callbacks.applyReconciledState(mergedState);
      } catch {
        // Ignore malformed cross-tab payload
      }
    };

    if (typeof window !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundVisibility);
      window.addEventListener('online', this.boundOnline);
      window.addEventListener('offline', this.boundOffline);
      window.addEventListener('storage', this.boundStorage);
    }

    this.restartHeartbeat();
    void this.refreshMetrics();

    if (
      prefs.autoSyncEnabled &&
      this.getActiveTransport(prefs) !== 'none' &&
      typeof navigator !== 'undefined' &&
      navigator.onLine
    ) {
      window.setTimeout(() => {
        void this.syncNow('initial_load');
      }, 450);
    }
  }

  private getActiveTransport(prefs: DevicePreferences): ActiveSyncTransport {
    return resolveActiveSyncTransport(
      prefs,
      Boolean(this.callbacks.isManagedAuthenticated?.())
    );
  }

  public getTelemetry(): SyncTelemetry {
    return this.telemetry;
  }

  private updateTelemetry(patch: Partial<SyncTelemetry>): void {
    const prefs = this.callbacks.getPrefs();
    const pass = this.callbacks.getE2EEPassphrase();
    this.telemetry = {
      ...this.telemetry,
      activeMode: prefs.syncMode,
      e2eeActive: Boolean(prefs.e2eeEnabled),
      e2eeUnlocked: Boolean(!prefs.e2eeEnabled || (pass && pass.trim().length >= 4)),
      googleConnected: Boolean(getGoogleAccessToken()),
      managedAuthenticated: Boolean(this.callbacks.isManagedAuthenticated?.()),
      ...patch,
    };
    this.callbacks.onTelemetryChange(this.telemetry);
  }

  public async refreshMetrics(): Promise<void> {
    const state = this.callbacks.getState();
    const { chunks, totalChars } = shardStatePayload(state);
    const outboxCount = await countMediaOutbox();
    this.updateTelemetry({
      lastChunkCount: chunks.length,
      lastPayloadChars: totalChars,
      tombstoneCount:
        Object.keys(state.deletedTransactionIds).length +
        Object.keys(state.deletedEntityIds).length,
      pendingAuditCount: state.auditLog.filter((a) => !a.synced).length,
      mediaOutboxCount: outboxCount,
    });
  }

  public setUserEditing(editing: boolean): void {
    if (this.isUserEditing === editing) return;
    this.isUserEditing = editing;
    this.updateTelemetry({ isUserEditing: editing });

    if (!editing && this.heartbeatDeferred) {
      this.heartbeatDeferred = false;
      const prefs = this.callbacks.getPrefs();
      if (
        prefs.autoSyncEnabled &&
        this.getActiveTransport(prefs) !== 'none' &&
        navigator.onLine
      ) {
        void this.syncNow('heartbeat_resumed');
      }
    }
  }

  public notifyLocalMutation(): void {
    this.dirtyVersion += 1;
    this.isDirty = true;

    const state = this.callbacks.getState();
    const tombstoneCount =
      Object.keys(state.deletedTransactionIds).length +
      Object.keys(state.deletedEntityIds).length;
    const pendingAuditCount = state.auditLog.filter((a) => !a.synced).length;

    if (this.isSyncInFlight) {
      this.needsFollowUpPass = true;
      this.updateTelemetry({
        isDirty: true,
        dirtyVersion: this.dirtyVersion,
        tombstoneCount,
        pendingAuditCount,
      });
      return;
    }

    const prefs = this.callbacks.getPrefs();
    if (!navigator.onLine) {
      this.updateTelemetry({
        phase: 'offline',
        isDirty: true,
        dirtyVersion: this.dirtyVersion,
        tombstoneCount,
        pendingAuditCount,
      });
      return;
    }

    const transport = this.getActiveTransport(prefs);
    if (!prefs.autoSyncEnabled || transport === 'none') {
      this.updateTelemetry({
        isDirty: true,
        dirtyVersion: this.dirtyVersion,
        tombstoneCount,
        pendingAuditCount,
      });
      void this.refreshMetrics();
      return;
    }

    this.clearIdleGate();
    this.idleGateDeadline = Date.now() + IDLE_GATE_MS;

    this.updateTelemetry({
      phase: 'waiting_idle_gate',
      isDirty: true,
      dirtyVersion: this.dirtyVersion,
      idleGateCountdownSec: Math.ceil(IDLE_GATE_MS / 1000),
      tombstoneCount,
      pendingAuditCount,
      errorMessage: undefined,
    });

    this.idleCountdownInterval = window.setInterval(() => {
      const remSec = Math.max(0, Math.ceil((this.idleGateDeadline - Date.now()) / 1000));
      if (remSec !== this.telemetry.idleGateCountdownSec) {
        this.updateTelemetry({ idleGateCountdownSec: remSec });
      }
    }, 500);

    this.idleGateTimer = window.setTimeout(() => {
      this.clearIdleGate();
      void this.syncNow('idle_gate');
    }, IDLE_GATE_MS);
  }

  private clearIdleGate(): void {
    if (this.idleGateTimer !== null) {
      window.clearTimeout(this.idleGateTimer);
      this.idleGateTimer = null;
    }
    if (this.idleCountdownInterval !== null) {
      window.clearInterval(this.idleCountdownInterval);
      this.idleCountdownInterval = null;
    }
  }

  public restartHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    const prefs = this.callbacks.getPrefs();
    const intervalMs = Math.max(30, prefs.heartbeatSec || 120) * 1000;

    this.heartbeatTimer = window.setInterval(() => {
      const currentPrefs = this.callbacks.getPrefs();
      if (
        !currentPrefs.autoSyncEnabled ||
        this.getActiveTransport(currentPrefs) === 'none'
      ) {
        return;
      }
      if (!navigator.onLine || this.isSyncInFlight) return;
      if (this.isUserEditing) {
        this.heartbeatDeferred = true;
        return;
      }
      void this.syncNow('heartbeat');
    }, intervalMs);
  }

  private async flushMediaOutbox(
    transport: Exclude<ActiveSyncTransport, 'none'>,
    prefs: DevicePreferences
  ): Promise<boolean> {
    const items = await listMediaOutbox();
    const eligible = items.filter((it) => (it.attempts || 0) < MAX_OUTBOX_ATTEMPTS);
    if (eligible.length === 0) return false;

    this.updateTelemetry({ phase: 'uploading_media', mediaOutboxCount: items.length });
    let uploadedAny = false;

    for (const item of eligible) {
      const blob = await getMediaBlob(item.blobKey);
      if (!blob) {
        await removeMediaOutboxItem(item.id);
        continue;
      }

      try {
        await updateMediaOutboxItem({ ...item, status: 'uploading' });

        if (transport === 'google_drive') {
          const token = getGoogleAccessToken();
          if (!token) throw new Error('ยังไม่ได้เชื่อมต่อ Google');

          const uploaded = await uploadReceiptBlobToGoogleDrive(
            token,
            blob,
            item.fileName,
            item.mimeType,
            prefs.googleSlipsFolderId
          );
          if (uploaded.folderId && uploaded.folderId !== prefs.googleSlipsFolderId) {
            this.callbacks.updateDevicePrefsSilent({ googleSlipsFolderId: uploaded.folderId });
          }
          this.callbacks.patchTransactionDriveLink(
            item.transactionId,
            item.attachmentId,
            uploaded.driveFileId,
            uploaded.driveFileUrl
          );
          await removeMediaOutboxItem(item.id);
          uploadedAny = true;
        } else if (transport === 'managed_cloud') {
          const base64Data = await blobToPureBase64(blob);
          const { response } = await postManagedCloud('/api/sync/upload-file', {
            fileName: item.fileName,
            mimeType: item.mimeType,
            base64Data,
            transactionId: item.transactionId,
          });
          if (response.ok && response.driveFileId && response.driveFileUrl) {
            this.callbacks.patchTransactionDriveLink(
              item.transactionId,
              item.attachmentId,
              response.driveFileId,
              response.driveFileUrl
            );
            await removeMediaOutboxItem(item.id);
            uploadedAny = true;
          } else {
            await updateMediaOutboxItem({
              ...item,
              status: 'error',
              attempts: item.attempts + 1,
              lastError: response.error || 'อัปโหลดไฟล์ไม่สำเร็จ',
            });
          }
        } else {
          const base64Data = await blobToPureBase64(blob);
          const { response } = await postAppsScript(prefs.scriptUrl, 'UPLOAD_FILE', {
            fileName: item.fileName,
            mimeType: item.mimeType,
            base64Data,
            transactionId: item.transactionId,
            deviceId: prefs.deviceId,
            deviceName: prefs.deviceName,
          });

          if (response.ok && response.driveFileId && response.driveFileUrl) {
            this.callbacks.patchTransactionDriveLink(
              item.transactionId,
              item.attachmentId,
              response.driveFileId,
              response.driveFileUrl
            );
            await removeMediaOutboxItem(item.id);
            uploadedAny = true;
          } else {
            await updateMediaOutboxItem({
              ...item,
              status: 'error',
              attempts: item.attempts + 1,
              lastError: response.error || 'อัปโหลดไฟล์ไม่สำเร็จ',
            });
          }
        }
      } catch (err) {
        await updateMediaOutboxItem({
          ...item,
          status: 'error',
          attempts: item.attempts + 1,
          lastError: err instanceof Error ? err.message : 'เครือข่ายขัดข้อง',
        });
      }
    }

    const remaining = await countMediaOutbox();
    this.updateTelemetry({ mediaOutboxCount: remaining });
    return uploadedAny;
  }

  public async syncNow(reason = 'manual'): Promise<{ ok: boolean; message: string }> {
    const prefs = this.callbacks.getPrefs();
    const transport = this.getActiveTransport(prefs);

    if (transport === 'none') {
      if (prefs.syncMode === 'managed_cloud') {
        return {
          ok: false,
          message: 'กรุณาเข้าสู่ระบบก่อนเปิดซิงก์คลาวด์อัตโนมัติ',
        };
      }
      if (prefs.syncMode === 'google_drive') {
        return {
          ok: false,
          message: 'กรุณากด "เชื่อมต่อด้วย Google" เพื่อยืนยันสิทธิ์ซิงก์',
        };
      }
      return {
        ok: false,
        message: 'ยังไม่ได้ตั้งค่าโหมดซิงก์คลาวด์',
      };
    }

    const passphrase = this.callbacks.getE2EEPassphrase();
    const prevPassphrase = this.callbacks.getPreviousE2EEPassphrase?.() || null;

    if (prefs.e2eeEnabled && (!passphrase || passphrase.trim().length < 4)) {
      this.updateTelemetry({
        phase: 'needs_e2ee_unlock',
        errorMessage: 'กรุณาปลดล็อกรหัสผ่านเข้ารหัสก่อนซิงก์ข้อมูล',
      });
      return {
        ok: false,
        message: 'เปิดใช้งานการเข้ารหัสอยู่ กรุณากรอกรหัสผ่านปลดล็อกก่อนซิงก์',
      };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.updateTelemetry({ phase: 'offline' });
      return { ok: false, message: 'อุปกรณ์อยู่ในโหมดออฟไลน์ ข้อมูลปลอดภัยในเครื่องแล้ว' };
    }

    if (this.isSyncInFlight) {
      this.needsFollowUpPass = true;
      return { ok: true, message: 'กำลังซิงก์อยู่ และจัดคิวรอบถัดไปแล้ว' };
    }

    this.clearIdleGate();
    this.isSyncInFlight = true;
    const versionAtStart = this.dirtyVersion;

    this.updateTelemetry({
      phase: 'pulling',
      isSyncInFlight: true,
      idleGateCountdownSec: 0,
      errorMessage: undefined,
    });

    try {
      await this.flushMediaOutbox(transport, prefs);

      // PHASE 1: PULL
      let remoteState: SyncableAppState | null = null;
      let remoteAudit: AuditLogEntry[] = [];
      let pullRttMs = 0;
      let remoteWasEncrypted = false;

      if (transport === 'managed_cloud') {
        const pullRes = await postManagedCloud('/api/sync/pull', {
          deviceId: prefs.deviceId,
          deviceName: prefs.deviceName,
          platform: prefs.platform,
        });
        if (!pullRes.response.ok) {
          throw new Error(pullRes.response.error || 'ดึงข้อมูลจากคลาวด์จดเงินไม่สำเร็จ');
        }
        const assembled = await reassembleStateChunks(
          pullRes.response.chunks,
          passphrase,
          prevPassphrase
        );
        remoteState = assembled.state;
        remoteWasEncrypted = assembled.wasEncrypted;
        remoteAudit = Array.isArray(pullRes.response.auditLog) ? pullRes.response.auditLog : [];
        pullRttMs = pullRes.rttMs;
      } else if (transport === 'google_drive') {
        const token = getGoogleAccessToken();
        if (!token) {
          throw new Error('สิทธิ์ Google หมดอายุ กรุณากดเชื่อมต่อ Google อีกครั้ง');
        }
        const pulled = await pullFromGoogleDriveVault(token, prefs, passphrase || prevPassphrase);
        remoteState = pulled.remoteState;
        remoteAudit = pulled.remoteAudit;
        pullRttMs = pulled.rttMs;
        if (pulled.vaultFileId && pulled.vaultFileId !== prefs.googleVaultFileId) {
          this.callbacks.updateDevicePrefsSilent({ googleVaultFileId: pulled.vaultFileId });
        }
      } else {
        const pullRes = await postAppsScript(prefs.scriptUrl, 'PULL', {
          deviceId: prefs.deviceId,
          deviceName: prefs.deviceName,
          platform: prefs.platform,
          maxAuditRows: MAX_AUDIT_LOG_ENTRIES,
        });

        if (!pullRes.response.ok) {
          throw new Error(pullRes.response.error || 'ดึงข้อมูลจากคลาวด์ไม่สำเร็จ');
        }

        const assembled = await reassembleStateChunks(
          pullRes.response.chunks,
          passphrase,
          prevPassphrase
        );
        remoteState = assembled.state;
        remoteWasEncrypted = assembled.wasEncrypted;
        remoteAudit = Array.isArray(pullRes.response.auditLog)
          ? pullRes.response.auditLog
          : [];
        pullRttMs = pullRes.rttMs;
      }

      // If remote was encrypted and we decrypted it on a second device, auto-enable E2EE flag locally so we don't accidentally downgrade to plaintext!
      if (remoteWasEncrypted && !prefs.e2eeEnabled && passphrase) {
        this.callbacks.updateDevicePrefsSilent({ e2eeEnabled: true });
      }

      // PHASE 2: RECONCILE
      this.updateTelemetry({ phase: 'reconciling', lastRttMs: pullRttMs });

      const currentLocal = this.callbacks.getState();
      const { mergedState } = reconcileStates(currentLocal, remoteState, remoteAudit);

      const nowIso = new Date().toISOString();
      const activeModeForDevice: SyncProviderMode = transport;
      const updatedDevices = {
        ...mergedState.connectedDevices,
        [prefs.deviceId]: {
          deviceId: prefs.deviceId,
          deviceName: prefs.deviceName,
          platform: prefs.platform,
          lastSeenAt: nowIso,
          lastRttMs: pullRttMs,
          syncMode: activeModeForDevice,
        },
      };

      const unsyncedAudits = mergedState.auditLog.filter((a) => !a.synced);
      const shouldPush =
        this.isDirty ||
        !remoteState ||
        reason === 'manual' ||
        reason === 'google_connect' ||
        reason === 'auth_login' ||
        reason === 'e2ee_rotate' ||
        unsyncedAudits.length > 0 ||
        mergedState.transactions.length !== (remoteState?.transactions?.length ?? -1);

      let stateToCommit: SyncableAppState = {
        ...mergedState,
        connectedDevices: updatedDevices,
      };

      let finalRttMs = pullRttMs;

      if (shouldPush) {
        // PHASE 3: PUSH
        this.updateTelemetry({ phase: 'pushing' });

        const syncEventEntry: AuditLogEntry = {
          id: generateId('aud'),
          timestamp: nowIso,
          deviceId: prefs.deviceId,
          deviceName: prefs.deviceName,
          action:
            transport === 'managed_cloud'
              ? prefs.e2eeEnabled
                ? 'MANAGED_SYNC_E2EE'
                : 'MANAGED_CLOUD_SYNC'
              : transport === 'google_drive'
                ? prefs.e2eeEnabled
                  ? 'GOOGLE_SYNC_E2EE'
                  : 'GOOGLE_DRIVE_SYNC'
                : reason === 'manual'
                  ? 'MANUAL_SYNC'
                  : `SYNC_${reason.toUpperCase()}`,
          detail: `${stateToCommit.transactions.length} รายการ`,
          rttMs: pullRttMs,
          synced: false,
        };

        const batchToSendAudits = [syncEventEntry, ...unsyncedAudits];
        const nextAuditLog = [syncEventEntry, ...stateToCommit.auditLog].slice(
          0,
          MAX_AUDIT_LOG_ENTRIES
        );

        stateToCommit = {
          ...stateToCommit,
          stateUpdatedAt: nowIso,
          auditLog: nextAuditLog.map((a) => ({ ...a, synced: true })),
        };

        const effectivePrefs = this.callbacks.getPrefs();
        const useE2EE = Boolean((effectivePrefs.e2eeEnabled || remoteWasEncrypted) && passphrase?.trim());

        if (transport === 'managed_cloud') {
          const sanitized = sanitizeStateForQuota(stateToCommit);
          const cloudSafe: SyncableAppState = {
            ...sanitized,
            transactions: sanitized.transactions.map(({ isDemo: _d, ...rest }) => rest),
            auditLog: sanitized.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES),
          };
          let rawPayloadString = JSON.stringify(cloudSafe);
          if (useE2EE) {
            const envelope = await encryptPayloadAESGCM(rawPayloadString, passphrase!.trim());
            rawPayloadString = JSON.stringify(envelope);
          }
          const { chunks, totalChars } = shardRawString(rawPayloadString);
          const currentMonth = nowIso.slice(0, 7);
          const monthTxs = stateToCommit.transactions.filter((t) => t.date.startsWith(currentMonth));
          const monthIncome = monthTxs
            .filter((t) => t.type === 'income')
            .reduce((s, t) => s + t.amount, 0);
          const monthExpense = monthTxs
            .filter((t) => t.type === 'expense')
            .reduce((s, t) => s + (t.myShareAmount ?? t.amount), 0);

          const pushRes = await postManagedCloud('/api/sync/push', {
            deviceId: effectivePrefs.deviceId,
            deviceName: effectivePrefs.deviceName,
            stateUpdatedAt: stateToCommit.stateUpdatedAt,
            chunks,
            txCount: stateToCommit.transactions.length,
            digestSnapshot: {
              monthIncome,
              monthExpense,
              safeToSpendToday: Math.max(0, Math.round((monthIncome - monthExpense) / 15)),
              streakDays: stateToCommit.streak?.loggedDates?.length || 0,
            },
          });

          if (!pushRes.response.ok) {
            throw new Error(pushRes.response.error || 'บันทึกข้อมูลขึ้นคลาวด์จดเงินไม่สำเร็จ');
          }
          finalRttMs = pushRes.rttMs;
          this.updateTelemetry({
            lastChunkCount: chunks.length,
            lastPayloadChars: totalChars,
          });
        } else if (transport === 'google_drive') {
          const token = getGoogleAccessToken();
          if (!token) {
            throw new Error('สิทธิ์ Google หมดอายุ กรุณากดเชื่อมต่อ Google อีกครั้ง');
          }
          const pushed = await pushToGoogleDriveAndSheet(
            token,
            stateToCommit,
            effectivePrefs,
            passphrase
          );
          finalRttMs = pushed.rttMs;

          this.callbacks.updateDevicePrefsSilent({
            googleVaultFileId: pushed.vaultFileId,
            googleSpreadsheetId: pushed.spreadsheetId,
            googleSpreadsheetUrl: pushed.spreadsheetUrl,
          });

          const chunkCount = Math.max(1, Math.ceil(pushed.payloadChars / MAX_CHUNK_CHARS));
          this.updateTelemetry({
            lastChunkCount: chunkCount,
            lastPayloadChars: pushed.payloadChars,
          });
        } else {
          const sanitized = sanitizeStateForQuota(stateToCommit);
          const cloudSafe: SyncableAppState = {
            ...sanitized,
            transactions: sanitized.transactions.map(({ isDemo: _d, ...rest }) => rest),
            auditLog: sanitized.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES),
          };
          let rawPayloadString = JSON.stringify(cloudSafe);
          if (useE2EE) {
            const envelope = await encryptPayloadAESGCM(rawPayloadString, passphrase!.trim());
            rawPayloadString = JSON.stringify(envelope);
          }

          const { chunks, totalChars } = shardRawString(rawPayloadString);
          const catNameMap = new Map(stateToCommit.categories.map((c) => [c.id, c.name]));

          const mirrorRows =
            useE2EE && !effectivePrefs.e2eeMirrorPlaintextSheet
              ? [
                  {
                    id: 'e2ee-notice',
                    date: nowIso.slice(0, 10),
                    type: 'E2EE',
                    category: 'ความเป็นส่วนตัว',
                    title: '🔒 ข้อมูลถูกเข้ารหัสไว้อย่างปลอดภัย',
                    amount: 0,
                    note: 'เปิด "สะท้อนตารางสรุป" หากต้องการดูตารางอ่านได้ใน Sheet',
                    driveUrl: '',
                    updatedAt: nowIso,
                  },
                ]
              : stateToCommit.transactions.map((tx) => ({
                  id: tx.id,
                  date: tx.date,
                  type:
                    tx.type === 'income'
                      ? 'รายรับ'
                      : tx.type === 'receivable_settlement'
                        ? 'เพื่อนคืนเงิน'
                        : tx.type === 'card_bill_payment'
                          ? 'จ่ายบิลบัตร'
                          : 'รายจ่าย',
                  category: catNameMap.get(tx.category) ?? tx.category,
                  title: tx.title,
                  amount:
                    tx.type === 'income' || tx.type === 'receivable_settlement'
                      ? tx.amount
                      : -tx.amount,
                  note: tx.note ?? '',
                  driveUrl: tx.attachment?.driveFileUrl ?? '',
                  updatedAt: tx.updatedAt,
                }));

          const pushRes = await postAppsScript(effectivePrefs.scriptUrl, 'PUSH_STATE', {
            deviceId: effectivePrefs.deviceId,
            deviceName: effectivePrefs.deviceName,
            stateUpdatedAt: stateToCommit.stateUpdatedAt,
            chunks,
            newAuditEntries: batchToSendAudits.map((a) => ({
              ...a,
              rttMs: a.rttMs ?? pullRttMs,
            })),
            mirrorRows,
          });

          if (!pushRes.response.ok) {
            throw new Error(pushRes.response.error || 'บันทึกข้อมูลขึ้นคลาวด์ไม่สำเร็จ');
          }

          finalRttMs = pushRes.rttMs;
          this.updateTelemetry({
            lastChunkCount: chunks.length,
            lastPayloadChars: totalChars,
          });
        }

        // Clear rotated previous passphrase once new encrypted state has been pushed successfully
        if (prevPassphrase) {
          this.callbacks.clearPreviousE2EEPassphrase?.();
        }

        stateToCommit = {
          ...stateToCommit,
          connectedDevices: {
            ...stateToCommit.connectedDevices,
            [prefs.deviceId]: {
              ...stateToCommit.connectedDevices[prefs.deviceId],
              lastRttMs: finalRttMs,
            },
          },
        };
      }

      // AUD-C09 FIX: Re-reconcile against latestLocal AFTER async PUSH so mid-flight user edits are NEVER clobbered!
      const latestLocal = this.callbacks.getState();
      const finalStateToApply =
        this.dirtyVersion !== versionAtStart
          ? reconcileStates(latestLocal, stateToCommit).mergedState
          : stateToCommit;

      this.callbacks.applyReconciledState(finalStateToApply);

      const syncedTime = new Date().toISOString();
      saveLastSyncedAt(syncedTime);

      if (this.dirtyVersion === versionAtStart) {
        this.isDirty = false;
      }

      const outboxRemaining = await countMediaOutbox();
      this.updateTelemetry({
        phase: 'synced',
        isSyncInFlight: false,
        isDirty: this.isDirty,
        lastSyncedAt: syncedTime,
        lastRttMs: finalRttMs,
        tombstoneCount:
          Object.keys(finalStateToApply.deletedTransactionIds).length +
          Object.keys(finalStateToApply.deletedEntityIds).length,
        pendingAuditCount: finalStateToApply.auditLog.filter((a) => !a.synced).length,
        mediaOutboxCount: outboxRemaining,
        errorMessage: undefined,
      });

      this.isSyncInFlight = false;

      if (this.needsFollowUpPass || this.dirtyVersion !== versionAtStart) {
        this.needsFollowUpPass = false;
        window.setTimeout(() => {
          void this.syncNow('follow_up');
        }, 300);
      }

      const modeTag =
        transport === 'managed_cloud'
          ? prefs.e2eeEnabled
            ? 'คลาวด์จดเงินแบบเข้ารหัส'
            : 'คลาวด์จดเงินอัตโนมัติ'
          : transport === 'google_drive'
            ? prefs.e2eeEnabled
              ? 'Google Drive แบบเข้ารหัส'
              : 'Google Drive & Sheets'
            : prefs.e2eeEnabled
              ? 'Google Sheets แบบเข้ารหัส'
              : 'Google Sheets';

      return {
        ok: true,
        message: `ซิงก์ ${modeTag} สำเร็จ (${finalStateToApply.transactions.length} รายการ · ${finalRttMs}ms)`,
      };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างซิงก์';
      this.isSyncInFlight = false;

      if (rawMsg === 'E2EE_PASSPHRASE_REQUIRED') {
        this.updateTelemetry({
          phase: 'needs_e2ee_unlock',
          isSyncInFlight: false,
          errorMessage: 'พบข้อมูลเข้ารหัสบนคลาวด์ กรุณากรอกรหัสผ่านเพื่อปลดล็อก',
        });
        return {
          ok: false,
          message: 'ข้อมูลบนคลาวด์ถูกเข้ารหัสอยู่ กรุณากรอกรหัสผ่านเพื่อปลดล็อก',
        };
      }

      this.updateTelemetry({
        phase: 'error',
        isSyncInFlight: false,
        errorMessage: rawMsg,
      });
      return { ok: false, message: rawMsg };
    }
  }

  public dispose(): void {
    this.clearIdleGate();
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibility);
      window.removeEventListener('online', this.boundOnline);
      window.removeEventListener('offline', this.boundOffline);
      window.removeEventListener('storage', this.boundStorage);
    }
  }
}
