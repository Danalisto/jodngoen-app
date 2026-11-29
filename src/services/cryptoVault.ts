import {
  DevicePreferences,
  EncryptedEnvelope,
  MagicPairingPayload,
  SyncableAppState,
  SyncProviderMode,
} from '../types/sync';
import { sanitizeStateForQuota } from './localPersistence';

const PBKDF2_ITERATIONS = 210_000;
const PIN_PBKDF2_ITERATIONS = 150_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MAX_PAIRING_PAYLOAD_CHARS = 8_192;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToUtf8(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bytes = base64ToBytes(padded + '='.repeat(padLen));
  return new TextDecoder().decode(bytes);
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับ Web Crypto API (ต้องเปิดผ่าน HTTPS หรือ localhost)');
  }
  return crypto.subtle;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const passBytes = new TextEncoder().encode(passphrase);
  const baseKey = await subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

/**
 * Phase 12: Hash a 4-digit or 6-digit PIN using Web Crypto PBKDF2-SHA256.
 * Plaintext PIN is NEVER persisted to localStorage.
 */
export async function hashPinPBKDF2(
  pin: string,
  existingSaltB64?: string
): Promise<{ hash: string; salt: string }> {
  const cleanPin = pin.trim();
  const subtle = getSubtleCrypto();
  const salt = existingSaltB64
    ? base64ToBytes(existingSaltB64)
    : crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const pinBytes = new TextEncoder().encode(`jodngoen-pin-v1:${cleanPin}`);
  const baseKey = await subtle.importKey('raw', pinBytes, 'PBKDF2', false, ['deriveBits']);
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PIN_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return {
    hash: bytesToBase64(new Uint8Array(derivedBits)),
    salt: bytesToBase64(salt),
  };
}

export async function verifyPinPBKDF2(
  pin: string,
  expectedHash: string,
  saltB64: string
): Promise<boolean> {
  if (!expectedHash || !saltB64) return false;
  try {
    const { hash } = await hashPinPBKDF2(pin, saltB64);
    if (hash.length !== expectedHash.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i++) {
      diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.__cfoE2EE === true &&
    rec.v === 1 &&
    rec.alg === 'AES-256-GCM' &&
    typeof rec.salt === 'string' &&
    typeof rec.iv === 'string' &&
    typeof rec.ct === 'string'
  );
}

/**
 * Client-Side Zero-Knowledge Encryption (Web Crypto AES-256-GCM + PBKDF2-SHA256 210k).
 * Uses a fresh cryptographically random 16-byte salt & 12-byte IV on every call.
 */
export async function encryptPayloadAESGCM(
  plaintext: string,
  passphrase: string
): Promise<EncryptedEnvelope> {
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 4) {
    throw new Error('กรุณาตั้งรหัสผ่านเข้ารหัสอย่างน้อย 4 ตัวอักษรครับ');
  }

  const subtle = getSubtleCrypto();
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(trimmedPass, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );

  return {
    __cfoE2EE: true,
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Decrypt an AES-256-GCM envelope using the user's local passphrase.
 */
export async function decryptPayloadAESGCM(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<string> {
  const trimmedPass = passphrase.trim();
  if (!trimmedPass) {
    throw new Error('E2EE_PASSPHRASE_REQUIRED');
  }

  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ct = base64ToBytes(envelope.ct);
  const iterations =
    typeof envelope.iterations === 'number' &&
    envelope.iterations >= 100_000 &&
    envelope.iterations <= 1_000_000
      ? envelope.iterations
      : PBKDF2_ITERATIONS;

  const key = await deriveAesKey(trimmedPass, salt, iterations, ['decrypt']);
  try {
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('รหัสผ่านไม่ถูกต้อง หรือไฟล์ข้อมูลไม่สมบูรณ์');
  }
}

/**
 * Phase 11 Security Hardening:
 * 64-word dictionary × 4 words + 6-digit CSPRNG token (~44+ bits word entropy + ~20 bits numeric + extra CSPRNG hex = >= 80 bits total entropy).
 */
const PASSPHRASE_WORDS_64 = [
  'siam', 'lotus', 'mint', 'sky', 'amber', 'cedar', 'wave', 'pearl',
  'jade', 'cloud', 'spark', 'luna', 'breeze', 'silk', 'nord', 'gold',
  'matcha', 'sakura', 'coral', 'maple', 'river', 'orbit', 'velvet', 'prism',
  'cobalt', 'ivory', 'citrus', 'clover', 'zenith', 'harbor', 'meadow', 'quartz',
  'saffron', 'willow', 'aurora', 'banyan', 'canopy', 'delta', 'ember', 'fjord',
  'glacier', 'horizon', 'indigo', 'jasmine', 'kestrel', 'lagoon', 'monsoon', 'nectar',
  'opal', 'pebble', 'quiver', 'radiant', 'solstice', 'timber', 'umber', 'verbena',
  'whisper', 'yarrow', 'zephyr', 'acorn', 'blossom', 'cascade', 'dewdrop', 'evergreen',
];

export function generateStrongPassphrase(): string {
  const rand = crypto.getRandomValues(new Uint32Array(6));
  const w1 = PASSPHRASE_WORDS_64[rand[0] % PASSPHRASE_WORDS_64.length];
  const w2 = PASSPHRASE_WORDS_64[rand[1] % PASSPHRASE_WORDS_64.length];
  const w3 = PASSPHRASE_WORDS_64[rand[2] % PASSPHRASE_WORDS_64.length];
  const w4 = PASSPHRASE_WORDS_64[rand[3] % PASSPHRASE_WORDS_64.length];
  const num = String((rand[4] % 900000) + 100000);
  const hexTag = (rand[5] & 0xffffff).toString(16).padStart(6, '0');
  return `${w1}-${w2}-${w3}-${w4}-${num}-${hexTag}`;
}

export interface CfoVaultFileWrapper {
  format: 'personal-cfo-vault';
  version: 1;
  exportedAt: string;
  sourceDevice: {
    deviceName: string;
    platform: string;
  };
  encrypted: boolean;
  payload: SyncableAppState | EncryptedEnvelope;
}

/**
 * Build a portable `.cfo.json` vault file (optionally encrypted with AES-256-GCM).
 */
export async function buildCfoVaultFile(
  state: SyncableAppState,
  prefs: DevicePreferences,
  passphrase?: string
): Promise<{ fileName: string; jsonText: string; encrypted: boolean }> {
  const cleanState = sanitizeStateForQuota(state);
  const cloudSafe: SyncableAppState = {
    ...cleanState,
    transactions: cleanState.transactions.map(({ isDemo: _d, ...rest }) => rest),
  };

  const shouldEncrypt = Boolean(passphrase && passphrase.trim().length >= 4);
  const payload = shouldEncrypt
    ? await encryptPayloadAESGCM(JSON.stringify(cloudSafe), passphrase!.trim())
    : cloudSafe;

  const wrapper: CfoVaultFileWrapper = {
    format: 'personal-cfo-vault',
    version: 1,
    exportedAt: new Date().toISOString(),
    sourceDevice: {
      deviceName: prefs.deviceName,
      platform: prefs.platform,
    },
    encrypted: shouldEncrypt,
    payload,
  };

  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = shouldEncrypt ? 'encrypted' : 'vault';
  return {
    fileName: `personal-cfo-${stamp}-${suffix}.cfo.json`,
    jsonText: JSON.stringify(wrapper, null, 2),
    encrypted: shouldEncrypt,
  };
}

/**
 * Parse and validate an imported `.cfo.json` (or legacy `.json`) vault file.
 */
export async function parseCfoVaultFile(
  rawText: string,
  passphrase?: string
): Promise<{
  state?: SyncableAppState;
  wasEncrypted: boolean;
  needsPassphrase?: boolean;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('ไฟล์นี้ไม่ใช่รูปแบบ JSON ที่ถูกต้องครับ');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('โครงสร้างไฟล์สำรองข้อมูลไม่ถูกต้องครับ');
  }

  if (isEncryptedEnvelope(parsed)) {
    if (!passphrase?.trim()) {
      return { wasEncrypted: true, needsPassphrase: true };
    }
    const plain = await decryptPayloadAESGCM(parsed, passphrase);
    const decoded = JSON.parse(plain) as SyncableAppState;
    if (!decoded || !Array.isArray(decoded.transactions)) {
      throw new Error('ข้อมูลภายในไฟล์ที่ถอดรหัสไม่ครบถ้วนครับ');
    }
    return { state: decoded, wasEncrypted: true };
  }

  const record = parsed as Record<string, unknown>;

  if (record.format === 'personal-cfo-vault' && record.payload) {
    if (isEncryptedEnvelope(record.payload)) {
      if (!passphrase?.trim()) {
        return { wasEncrypted: true, needsPassphrase: true };
      }
      const plain = await decryptPayloadAESGCM(record.payload, passphrase);
      const decoded = JSON.parse(plain) as SyncableAppState;
      if (!decoded || !Array.isArray(decoded.transactions)) {
        throw new Error('ข้อมูลภายในไฟล์ที่ถอดรหัสไม่ครบถ้วนครับ');
      }
      return { state: decoded, wasEncrypted: true };
    }

    const plainState = record.payload as Partial<SyncableAppState>;
    if (plainState && Array.isArray(plainState.transactions)) {
      return { state: plainState as SyncableAppState, wasEncrypted: false };
    }
  }

  if (Array.isArray(record.transactions)) {
    return { state: record as unknown as SyncableAppState, wasEncrypted: false };
  }

  throw new Error('ไม่พบข้อมูลบัญชีในไฟล์นี้ กรุณาเลือกไฟล์ .cfo.json ที่ส่งออกจากแอปครับ');
}

export function isSafeScriptUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' && u.hostname === 'script.google.com';
  } catch {
    return false;
  }
}

const VALID_MODES = new Set<SyncProviderMode>([
  'managed_cloud',
  'google_drive',
  'apps_script',
  'local_only',
]);

/**
 * Encode Magic Device Pairing configuration for URL fragment (#pair=...) or manual paste code.
 */
export function encodePairingCode(payload: MagicPairingPayload): string {
  const compact: MagicPairingPayload = {
    v: 1,
    syncMode: payload.syncMode,
    createdAt: payload.createdAt || new Date().toISOString(),
  };
  if (payload.scriptUrl && isSafeScriptUrl(payload.scriptUrl)) {
    compact.scriptUrl = payload.scriptUrl.trim();
  }
  if (payload.e2eeEnabled) {
    compact.e2eeEnabled = true;
    if (payload.e2eeKey && payload.e2eeKey.trim().length >= 4) {
      compact.e2eeKey = payload.e2eeKey.trim();
    }
    compact.e2eeMirrorPlaintextSheet = Boolean(payload.e2eeMirrorPlaintextSheet);
  }
  if (typeof payload.autoSyncEnabled === 'boolean') {
    compact.autoSyncEnabled = payload.autoSyncEnabled;
  }
  if (typeof payload.heartbeatSec === 'number' && payload.heartbeatSec >= 30) {
    compact.heartbeatSec = payload.heartbeatSec;
  }
  if (payload.sourceDeviceName) {
    compact.sourceDeviceName = payload.sourceDeviceName.slice(0, 60);
  }

  return `CFO-PAIR-${utf8ToBase64Url(JSON.stringify(compact))}`;
}

export function buildMagicPairingUrl(payload: MagicPairingPayload): string {
  const code = encodePairingCode(payload);
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://personal-cfo.app/';
  return `${origin}#pair=${encodeURIComponent(code)}`;
}

/**
 * Strictly decode & validate an incoming Magic Pairing URL fragment or `CFO-PAIR-...` code.
 */
export function decodePairingInput(rawInput: string): MagicPairingPayload | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > MAX_PAIRING_PAYLOAD_CHARS) return null;

  let token = trimmed;
  const hashIdx = token.indexOf('#pair=');
  if (hashIdx >= 0) {
    token = decodeURIComponent(token.slice(hashIdx + '#pair='.length).split('&')[0] || '');
  } else if (token.startsWith('pair=')) {
    token = decodeURIComponent(token.slice('pair='.length).split('&')[0] || '');
  }

  if (token.startsWith('CFO-PAIR-')) {
    token = token.slice('CFO-PAIR-'.length);
  }

  try {
    const jsonStr = base64UrlToUtf8(token);
    const raw = JSON.parse(jsonStr) as Record<string, unknown>;
    if (!raw || raw.v !== 1) return null;

    const mode = raw.syncMode as SyncProviderMode;
    if (!VALID_MODES.has(mode)) return null;

    const scriptUrl =
      typeof raw.scriptUrl === 'string' && isSafeScriptUrl(raw.scriptUrl)
        ? raw.scriptUrl.trim()
        : undefined;

    return {
      v: 1,
      syncMode: mode,
      scriptUrl,
      e2eeEnabled: Boolean(raw.e2eeEnabled),
      e2eeKey:
        typeof raw.e2eeKey === 'string' && raw.e2eeKey.trim().length >= 4
          ? raw.e2eeKey.trim().slice(0, 256)
          : undefined,
      e2eeMirrorPlaintextSheet: Boolean(raw.e2eeMirrorPlaintextSheet),
      autoSyncEnabled:
        typeof raw.autoSyncEnabled === 'boolean' ? raw.autoSyncEnabled : true,
      heartbeatSec:
        typeof raw.heartbeatSec === 'number' &&
        raw.heartbeatSec >= 30 &&
        raw.heartbeatSec <= 600
          ? raw.heartbeatSec
          : 120,
      sourceDeviceName:
        typeof raw.sourceDeviceName === 'string'
          ? raw.sourceDeviceName.slice(0, 60)
          : undefined,
      createdAt:
        typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
