import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AuditLogEntry,
  DevicePreferences,
  GoogleWorkspaceSession,
  SyncableAppState,
} from '../types/sync';
import {
  decryptPayloadAESGCM,
  encryptPayloadAESGCM,
  isEncryptedEnvelope,
} from './cryptoVault';
import { sanitizeStateForQuota } from './localPersistence';
import { MAX_AUDIT_LOG_ENTRIES } from './reconciler';

/**
 * Minimal Least-Privilege Google Workspace OAuth Scopes:
 * - drive.appdata: Private hidden appDataFolder vault (auto-discovered on any signed-in device)
 * - drive.file: Only files & spreadsheets created by this app (readable sheet + receipt slips)
 * - spreadsheets: Format & sync human-readable Google Sheets tabs via Sheets v4 API
 */
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

export const VAULT_FILE_NAME = 'personal_cfo_vault.json';
export const READABLE_SHEET_TITLE = 'Personal CFO — บัญชีรายรับรายจ่ายของฉัน';
export const SLIPS_FOLDER_NAME = 'Personal_CFO_Slips';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));

// Strictly in-memory OAuth access token cache (NEVER persisted in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function hasCustomGoogleClientId(): boolean {
  const envClientId =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string> }).env
          ?.VITE_GOOGLE_CLIENT_ID
      : undefined;
  return Boolean(envClientId && envClientId.trim().length > 10);
}

export function getConfiguredGoogleClientId(): string {
  const envClientId =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string> }).env
          ?.VITE_GOOGLE_CLIENT_ID
      : undefined;
  return (
    envClientId?.trim() ||
    (firebaseConfig as { oAuthClientId?: string }).oAuthClientId ||
    ''
  );
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function initGoogleWorkspaceAuth(
  onSessionChange: (session: GoogleWorkspaceSession) => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (!cachedAccessToken && !isSigningIn) {
        onSessionChange({
          signedIn: true,
          hasAccessToken: false,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
        });
        return;
      }
      onSessionChange({
        signedIn: true,
        hasAccessToken: Boolean(cachedAccessToken),
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
      });
    } else {
      cachedAccessToken = null;
      onSessionChange({
        signedIn: false,
        hasAccessToken: false,
        email: null,
        displayName: null,
        photoURL: null,
      });
    }
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  session: GoogleWorkspaceSession;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่สามารถรับสิทธิ์เชื่อมต่อ Google Drive & Sheets ได้ กรุณาลองใหม่อีกครั้ง');
    }
    cachedAccessToken = credential.accessToken;
    const session: GoogleWorkspaceSession = {
      signedIn: true,
      hasAccessToken: true,
      email: result.user.email,
      displayName: result.user.displayName,
      photoURL: result.user.photoURL,
    };
    return { session, accessToken: cachedAccessToken };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (rawMsg.includes('unauthorized-domain') || rawMsg.includes('operation-not-allowed')) {
      throw new Error(
        'เว็บไซต์นี้เชื่อมต่อระบบซิงก์คลาวด์อัตโนมัติไว้ให้แล้ว กรุณากดปุ่ม "เข้าสู่ระบบ" ในการ์ดบัญชีจดเงินด้านบนได้เลย (ไม่ต้องตั้งค่า Google Drive แยก)'
      );
    }
    if (rawMsg.includes('popup-closed-by-user')) {
      throw new Error('ยกเลิกการเปิดหน้าต่างเชื่อมต่อ Google');
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleWorkspace(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

async function googleFetchJson<T>(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('สิทธิ์การเข้าถึง Google หมดอายุแล้ว กรุณากด "เชื่อมต่อ Google" อีกครั้งครับ');
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) detail = errJson.error.message;
    } catch {
      // Ignore parse error
    }
    throw new Error(`Google API error: ${detail}`);
  }

  return (await res.json()) as T;
}

/**
 * Auto-discover (or create) the hidden private vault file in Google Drive `appDataFolder`.
 */
export async function findAppDataVaultFile(token: string): Promise<string | null> {
  const q = encodeURIComponent(`name='${VAULT_FILE_NAME}' and trashed=false`);
  const data = await googleFetchJson<{ files?: Array<{ id: string }> }>(
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`,
    token
  );
  return data.files?.[0]?.id ?? null;
}

/**
 * Auto-discover existing human-readable Spreadsheet in the user's Google Drive (`drive.file`),
 * or create & style a fresh one via Google Sheets v4 API.
 */
export async function findOrCreateReadableSpreadsheet(
  token: string,
  cachedSpreadsheetId?: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; createdNew: boolean }> {
  // 1. Validate cached ID first
  if (cachedSpreadsheetId) {
    try {
      const existing = await googleFetchJson<{
        spreadsheetId: string;
        spreadsheetUrl: string;
      }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          cachedSpreadsheetId
        )}?fields=spreadsheetId,spreadsheetUrl`,
        token
      );
      if (existing.spreadsheetId) {
        return {
          spreadsheetId: existing.spreadsheetId,
          spreadsheetUrl: existing.spreadsheetUrl,
          createdNew: false,
        };
      }
    } catch {
      // Fall through to search/create
    }
  }

  // 2. Search Drive for previously created spreadsheet (works automatically on 2nd device!)
  const q = encodeURIComponent(
    `name='${READABLE_SHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
  );
  const found = await googleFetchJson<{
    files?: Array<{ id: string; webViewLink?: string }>;
  }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=5`,
    token
  );

  const match = found.files?.[0];
  if (match?.id) {
    return {
      spreadsheetId: match.id,
      spreadsheetUrl:
        match.webViewLink || `https://docs.google.com/spreadsheets/d/${match.id}/edit`,
      createdNew: false,
    };
  }

  // 3. Create brand-new formatted Thai Personal CFO Spreadsheet
  const created = await googleFetchJson<{
    spreadsheetId: string;
    spreadsheetUrl: string;
  }>('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: {
        title: READABLE_SHEET_TITLE,
        locale: 'th_TH',
        timeZone: 'Asia/Bangkok',
      },
      sheets: [
        {
          properties: {
            title: 'รายการทั้งหมด',
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: 'บัตรและเงินผ่อน',
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: 'Audit_Log',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    createdNew: true,
  };
}

/**
 * Find or create the `Personal_CFO_Slips` folder in Drive (`drive.file`) for receipt blobs.
 */
async function findOrCreateSlipsFolder(
  token: string,
  cachedFolderId?: string
): Promise<string> {
  if (cachedFolderId) return cachedFolderId;

  const q = encodeURIComponent(
    `name='${SLIPS_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const found = await googleFetchJson<{ files?: Array<{ id: string }> }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=5`,
    token
  );
  if (found.files?.[0]?.id) return found.files[0].id;

  const created = await googleFetchJson<{ id: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: SLIPS_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  return created.id;
}

/**
 * Upload full-resolution receipt slip directly to the user's Google Drive (`drive.file`).
 */
export async function uploadReceiptBlobToGoogleDrive(
  token: string,
  blob: Blob,
  fileName: string,
  mimeType: string,
  cachedFolderId?: string
): Promise<{ driveFileId: string; driveFileUrl: string; folderId: string }> {
  const folderId = await findOrCreateSlipsFolder(token, cachedFolderId);

  const metadata = {
    name: fileName,
    mimeType: mimeType || 'image/jpeg',
    parents: [folderId],
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', blob, fileName);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('สิทธิ์ Google หมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้งครับ');
  }
  if (!res.ok) {
    throw new Error(`อัปโหลดสลิปขึ้น Google Drive ไม่สำเร็จ (HTTP ${res.status})`);
  }
  const uploaded = (await res.json()) as { id: string; webViewLink?: string };
  return {
    driveFileId: uploaded.id,
    driveFileUrl:
      uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    folderId,
  };
}

/**
 * Pull canonical state from Google Drive `appDataFolder`, transparently decrypting E2EE if encrypted.
 */
export async function pullFromGoogleDriveVault(
  token: string,
  prefs: DevicePreferences,
  e2eePassphrase: string | null
): Promise<{
  remoteState: SyncableAppState | null;
  remoteAudit: AuditLogEntry[];
  vaultFileId: string | null;
  wasEncrypted: boolean;
  rttMs: number;
}> {
  const startedAt = performance.now();
  let vaultFileId = prefs.googleVaultFileId || null;

  if (!vaultFileId) {
    vaultFileId = await findAppDataVaultFile(token);
  }

  if (!vaultFileId) {
    return {
      remoteState: null,
      remoteAudit: [],
      vaultFileId: null,
      wasEncrypted: false,
      rttMs: Math.max(1, Math.round(performance.now() - startedAt)),
    };
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(vaultFileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  const rttMs = Math.max(1, Math.round(performance.now() - startedAt));

  if (res.status === 404) {
    // Re-discover in case file ID changed
    const rediscovered = await findAppDataVaultFile(token);
    if (!rediscovered) {
      return {
        remoteState: null,
        remoteAudit: [],
        vaultFileId: null,
        wasEncrypted: false,
        rttMs,
      };
    }
    const retryRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        rediscovered
      )}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!retryRes.ok) {
      throw new Error(`ดึงข้อมูลจาก Google Drive ไม่สำเร็จ (HTTP ${retryRes.status})`);
    }
    return parsePulledVaultText(await retryRes.text(), rediscovered, e2eePassphrase, rttMs);
  }

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('สิทธิ์ Google หมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้งครับ');
  }
  if (!res.ok) {
    throw new Error(`ดึงข้อมูลจาก Google Drive ไม่สำเร็จ (HTTP ${res.status})`);
  }

  return parsePulledVaultText(await res.text(), vaultFileId, e2eePassphrase, rttMs);
}

async function parsePulledVaultText(
  rawText: string,
  vaultFileId: string,
  e2eePassphrase: string | null,
  rttMs: number
): Promise<{
  remoteState: SyncableAppState | null;
  remoteAudit: AuditLogEntry[];
  vaultFileId: string;
  wasEncrypted: boolean;
  rttMs: number;
}> {
  if (!rawText.trim()) {
    return { remoteState: null, remoteAudit: [], vaultFileId, wasEncrypted: false, rttMs };
  }

  const parsed = JSON.parse(rawText) as unknown;
  if (isEncryptedEnvelope(parsed)) {
    if (!e2eePassphrase?.trim()) {
      throw new Error('E2EE_PASSPHRASE_REQUIRED');
    }
    const decryptedText = await decryptPayloadAESGCM(parsed, e2eePassphrase);
    const state = JSON.parse(decryptedText) as SyncableAppState;
    return {
      remoteState: state,
      remoteAudit: Array.isArray(state.auditLog) ? state.auditLog : [],
      vaultFileId,
      wasEncrypted: true,
      rttMs,
    };
  }

  const state = parsed as SyncableAppState;
  if (!state || !Array.isArray(state.transactions)) {
    return { remoteState: null, remoteAudit: [], vaultFileId, wasEncrypted: false, rttMs };
  }

  return {
    remoteState: state,
    remoteAudit: Array.isArray(state.auditLog) ? state.auditLog : [],
    vaultFileId,
    wasEncrypted: false,
    rttMs,
  };
}

/**
 * Push reconciled state to Google Drive `appDataFolder` AND mirror readable tabs into the user's Google Sheet.
 */
export async function pushToGoogleDriveAndSheet(
  token: string,
  state: SyncableAppState,
  prefs: DevicePreferences,
  e2eePassphrase: string | null
): Promise<{
  vaultFileId: string;
  spreadsheetId: string;
  spreadsheetUrl: string;
  payloadChars: number;
  rttMs: number;
}> {
  const startedAt = performance.now();

  const sanitized = sanitizeStateForQuota(state);
  const cloudSafe: SyncableAppState = {
    ...sanitized,
    transactions: sanitized.transactions.map(({ isDemo: _d, ...rest }) => rest),
    auditLog: sanitized.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES),
  };

  let bodyString = JSON.stringify(cloudSafe);
  const useE2EE = Boolean(prefs.e2eeEnabled && e2eePassphrase?.trim());
  if (useE2EE) {
    const envelope = await encryptPayloadAESGCM(bodyString, e2eePassphrase!.trim());
    bodyString = JSON.stringify(envelope);
  }

  // 1. Write private sync vault in appDataFolder
  let vaultFileId = prefs.googleVaultFileId || (await findAppDataVaultFile(token));

  if (vaultFileId) {
    const updateRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        vaultFileId
      )}?uploadType=media&fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json;charset=utf-8',
        },
        body: bodyString,
      }
    );
    if (!updateRes.ok) {
      throw new Error(`บันทึกไฟล์สำรองใน Google Drive ไม่สำเร็จ (${updateRes.status})`);
    }
  } else {
    const form = new FormData();
    form.append(
      'metadata',
      new Blob(
        [
          JSON.stringify({
            name: VAULT_FILE_NAME,
            parents: ['appDataFolder'],
            mimeType: 'application/json',
          }),
        ],
        { type: 'application/json' }
      )
    );
    form.append('file', new Blob([bodyString], { type: 'application/json' }), VAULT_FILE_NAME);

    const createRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      }
    );
    if (!createRes.ok) {
      throw new Error(`สร้างไฟล์สำรองใน Google Drive ไม่สำเร็จ (${createRes.status})`);
    }
    const created = (await createRes.json()) as { id: string };
    vaultFileId = created.id;
  }

  // 2. Auto-discover or create the formatted Thai Google Spreadsheet & update tabs
  const sheetInfo = await findOrCreateReadableSpreadsheet(token, prefs.googleSpreadsheetId);
  await mirrorStateToGoogleSheet(
    token,
    sheetInfo.spreadsheetId,
    cloudSafe,
    useE2EE && !prefs.e2eeMirrorPlaintextSheet
  );

  const rttMs = Math.max(1, Math.round(performance.now() - startedAt));
  return {
    vaultFileId,
    spreadsheetId: sheetInfo.spreadsheetId,
    spreadsheetUrl: sheetInfo.spreadsheetUrl,
    payloadChars: bodyString.length,
    rttMs,
  };
}

/**
 * Inspect actual sheet tab names before writing (per Sheets best practices) and sync readable rows.
 */
async function mirrorStateToGoogleSheet(
  token: string,
  spreadsheetId: string,
  state: SyncableAppState,
  redactForE2EE: boolean
): Promise<void> {
  // Fetch actual sheet tab names so we never assume hardcoded Sheet1
  const meta = await googleFetchJson<{
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=sheets.properties.title`,
    token
  );

  const tabTitles = (meta.sheets ?? [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));

  const txTab = tabTitles.includes('รายการทั้งหมด') ? 'รายการทั้งหมด' : tabTitles[0];
  const cardsTab = tabTitles.includes('บัตรและเงินผ่อน') ? 'บัตรและเงินผ่อน' : null;
  const auditTab = tabTitles.includes('Audit_Log') ? 'Audit_Log' : null;

  if (!txTab) return;

  const catNameMap = new Map(state.categories.map((c) => [c.id, c.name]));

  const txRows: Array<Array<string | number>> = redactForE2EE
    ? [
        ['สถานะความเป็นส่วนตัว', 'รายละเอียด', 'อัปเดตล่าสุด'],
        [
          '🔒 เปิดเข้ารหัสข้อมูลส่วนตัวแล้ว',
          'ข้อมูลบัญชีทั้งหมดถูกเข้ารหัสไว้ในพื้นที่ส่วนตัวของ Google Drive แล้ว หากต้องการแสดงตารางอ่านได้ใน Sheet นี้ ให้เปิด "ยังคงสะท้อนตารางอ่านได้ใน Google Sheet" ในหน้าตั้งค่า',
          state.stateUpdatedAt,
        ],
      ]
    : [
        [
          'วันที่',
          'ประเภท',
          'หมวดหมู่',
          'รายการ',
          'ยอดจ่ายรวม (฿)',
          'ส่วนของฉัน (฿)',
          'หมายเหตุ',
          'ลิงก์สลิป Drive',
          'อัปเดตล่าสุด',
        ],
        ...state.transactions.slice(0, 1500).map((tx) => {
          const share = typeof tx.myShareAmount === 'number' ? tx.myShareAmount : tx.amount;
          return [
            tx.date,
            tx.type === 'income'
              ? 'รายรับ'
              : tx.type === 'receivable_settlement'
                ? 'เพื่อนโอนคืน'
                : 'รายจ่าย',
            catNameMap.get(tx.category) ?? tx.category,
            tx.title,
            tx.type === 'income' ? tx.amount : -tx.amount,
            tx.type === 'income' ? share : -share,
            tx.note ?? '',
            tx.attachment?.driveFileUrl ?? '',
            tx.updatedAt,
          ];
        }),
      ];

  // Clear then write cleanly via batchClear + values:batchUpdate
  const rangesToClear = [`'${txTab}'!A1:I2000`];
  const dataUpdates: Array<{ range: string; values: Array<Array<string | number>> }> = [
    { range: `'${txTab}'!A1`, values: txRows },
  ];

  if (cardsTab) {
    rangesToClear.push(`'${cardsTab}'!A1:G500`);
    const cardRows: Array<Array<string | number>> = redactForE2EE
      ? [['🔒 เข้ารหัสข้อมูลส่วนตัวไว้ใน Google Drive แล้ว']]
      : [
          ['ประเภทข้อมูล', 'ชื่อเล่นบัตร / สินค้าผ่อน', 'วงเงิน / ยอดรวม', 'ค่างวดต่อเดือน', 'ความคืบหน้า', 'หมายเหตุ'],
          ...state.cards.map((c) => [
            'บัตร/บัญชี',
            c.nickname,
            c.creditLimit ?? 0,
            '',
            c.cutoffDay ? `ตัดรอบวันที่ ${c.cutoffDay}` : c.type,
            c.purposeNote ?? '',
          ]),
          ...state.installments.map((ins) => [
            'รายการผ่อน',
            ins.title,
            ins.totalAmount,
            ins.monthlyAmount,
            `${ins.paidMonths}/${ins.totalMonths} งวด`,
            !ins.interestRateMonthly || ins.interestRateMonthly <= 0
              ? '0%'
              : `${ins.interestRateMonthly}%/เดือน`,
          ]),
        ];
    dataUpdates.push({ range: `'${cardsTab}'!A1`, values: cardRows });
  }

  if (auditTab) {
    rangesToClear.push(`'${auditTab}'!A1:F250`);
    const auditRows: Array<Array<string | number>> = [
      ['เวลา', 'อุปกรณ์', 'เหตุการณ์', 'รายละเอียด', 'ความเร็วตอบกลับ'],
      ...state.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES).map((a) => [
        a.timestamp,
        a.deviceName,
        a.action,
        a.detail ?? '',
        a.rttMs ?? '',
      ]),
    ];
    dataUpdates.push({ range: `'${auditTab}'!A1`, values: auditRows });
  }

  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ranges: rangesToClear }),
    }
  );

  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataUpdates,
      }),
    }
  );
}
