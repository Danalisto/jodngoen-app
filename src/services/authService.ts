import { EmailDigestConfig } from '../types/finance';
import { AdminTelemetrySummary, AuthUserSession } from '../types/sync';

const API_TIMEOUT_MS = 20_000;

async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...options,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'JodNgoen-Client',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง (${res.status})`);
    }
    if (!res.ok || parsed.ok === false) {
      throw new Error(String(parsed.error || `ทำรายการไม่สำเร็จ (${res.status})`));
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('การเชื่อมต่อหมดเวลา กรุณาลองใหม่อีกครั้ง');
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchAuthSession(): Promise<{
  session: AuthUserSession | null;
  canClaimInitialAdmin: boolean;
}> {
  try {
    const data = await apiFetch<{
      ok: boolean;
      authenticated: boolean;
      user: AuthUserSession | null;
      canClaimInitialAdmin?: boolean;
    }>('/api/auth/session', { method: 'GET' });
    return {
      session: data.authenticated && data.user ? data.user : null,
      canClaimInitialAdmin: Boolean(data.canClaimInitialAdmin),
    };
  } catch {
    return { session: null, canClaimInitialAdmin: false };
  }
}

export async function registerWithUsername(params: {
  displayName: string;
  username: string;
  password: string;
}): Promise<AuthUserSession> {
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      nickname: params.displayName,
      displayName: params.displayName,
      username: params.username,
      password: params.password,
    }),
  });
  return data.user;
}

export async function loginWithUsername(params: {
  username: string;
  password: string;
}): Promise<AuthUserSession> {
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return data.user;
}

/**
 * Zero-Billing Email 6-Digit OTP Login (sent via Master Google Apps Script MailApp — ฿0 forever)
 */
export async function sendEmailOtpCode(email: string): Promise<{
  sent: boolean;
  deliveredViaEmail: boolean;
  otpChallenge?: string;
  devPreviewCode?: string;
  message: string;
}> {
  const data = await apiFetch<{
    ok: boolean;
    sent: boolean;
    deliveredViaEmail: boolean;
    otpChallenge?: string;
    devPreviewCode?: string;
    message: string;
  }>('/api/auth/email-otp/send', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
  return data;
}

export async function verifyEmailOtpAndSignIn(params: {
  email: string;
  otpCode: string;
  otpChallenge?: string;
  displayName?: string;
}): Promise<AuthUserSession> {
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>(
    '/api/auth/email-otp/verify',
    {
      method: 'POST',
      body: JSON.stringify({
        email: params.email.trim().toLowerCase(),
        otpCode: params.otpCode.trim(),
        otpChallenge: params.otpChallenge || undefined,
        displayName: params.displayName?.trim() || undefined,
      }),
    }
  );
  return data.user;
}

export async function linkEmailOtpToCurrentAccount(params: {
  email: string;
  otpCode: string;
  otpChallenge?: string;
}): Promise<AuthUserSession> {
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/link', {
    method: 'POST',
    body: JSON.stringify({
      provider: 'email_otp',
      email: params.email.trim().toLowerCase(),
      otpCode: params.otpCode.trim(),
      otpChallenge: params.otpChallenge || undefined,
    }),
  });
  return data.user;
}

/**
 * Optional Google Sign-In (lazy-loaded only when clicked; RSA-SHA256 idToken verified on server.ts)
 */
export async function signInWithGoogleManagedAccount(): Promise<AuthUserSession> {
  const [{ getApps, initializeApp }, { getAuth, GoogleAuthProvider, signInWithPopup }, cfgMod] =
    await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('../../firebase-applet-config.json'),
    ]);
  const firebaseConfig = cfgMod.default;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  const user = result.user;
  if (!user.email) {
    throw new Error('ไม่พบอีเมลจากบัญชี Google');
  }
  const idToken = await user.getIdToken();
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({
      idToken,
      displayName: user.displayName || user.email.split('@')[0],
    }),
  });
  return data.user;
}

export async function linkGoogleToCurrentAccount(): Promise<AuthUserSession> {
  const [{ getApps, initializeApp }, { getAuth, GoogleAuthProvider, signInWithPopup }, cfgMod] =
    await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('../../firebase-applet-config.json'),
    ]);
  const firebaseConfig = cfgMod.default;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  if (!result.user.email) {
    throw new Error('ไม่พบอีเมล Google');
  }
  const idToken = await result.user.getIdToken();
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/link', {
    method: 'POST',
    body: JSON.stringify({ provider: 'google', idToken }),
  });
  return data.user;
}

export async function logoutManagedAccount(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
}

export async function updateManagedUsername(params: {
  username: string;
  displayName?: string;
}): Promise<AuthUserSession> {
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/username', {
    method: 'PATCH',
    body: JSON.stringify(params),
  });
  return data.user;
}

export async function claimInitialAdminRole(): Promise<AuthUserSession> {
  const data = await apiFetch<{ ok: boolean; user: AuthUserSession }>('/api/auth/claim-admin', {
    method: 'POST',
    body: '{}',
  });
  return data.user;
}

export async function saveEmailDigestConfig(
  config: EmailDigestConfig
): Promise<EmailDigestConfig> {
  const data = await apiFetch<{ ok: boolean; emailDigest: EmailDigestConfig }>(
    '/api/notifications/digest-config',
    {
      method: 'POST',
      body: JSON.stringify({
        ...config,
        cadence: config.frequency,
      }),
    }
  );
  return data.emailDigest;
}

export async function sendTestEmailDigest(params: {
  email: string;
  snapshot: {
    monthIncome: number;
    monthExpense: number;
    safeToSpendToday: number;
    streakDays: number;
  };
}): Promise<{ ok: boolean; delivered: boolean; message: string }> {
  return apiFetch<{ ok: boolean; delivered: boolean; message: string }>(
    '/api/notifications/test-digest',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export async function fetchAdminTelemetry(): Promise<AdminTelemetrySummary> {
  const data = await apiFetch<{ ok: boolean; telemetry: AdminTelemetrySummary }>(
    '/api/admin/telemetry',
    { method: 'GET' }
  );
  return data.telemetry;
}
