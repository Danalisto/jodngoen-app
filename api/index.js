// src/server/apiApp.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import express from "express";
import JSZip from "jszip";
var scryptAsync = promisify(crypto.scrypt);
var IS_PROD = process.env.NODE_ENV === "production";
var IS_VERCEL = process.env.VERCEL === "1" || Boolean(process.env.VERCEL);
var MASTER_APPS_SCRIPT_URL = (process.env.MASTER_APPS_SCRIPT_URL || "").trim();
var MASTER_APPS_SCRIPT_HMAC_SECRET = (process.env.MASTER_APPS_SCRIPT_HMAC_SECRET || "").trim();
var CREATOR_ADMIN_EMAILS = (process.env.CREATOR_ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
var DEFAULT_FIREBASE_PROJECT_ID = "gen-lang-client-0137489688";
var SESSION_COOKIE_NAME = "jodngoen_session";
var SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1e3;
var EMAIL_OTP_MAX_AGE_MS = 10 * 60 * 1e3;
var LOCAL_VAULT_DIR = IS_VERCEL ? "/tmp/jodngoen-vault" : path.resolve(process.cwd(), ".data");
var LOCAL_VAULT_FILE = path.join(LOCAL_VAULT_DIR, "managed-vault.json");
var LOCAL_JWT_SECRET_FILE = path.join(LOCAL_VAULT_DIR, "jwt.secret");
function loadOrCreateSessionSecret() {
  const fromEnv = (process.env.SESSION_JWT_SECRET || "").trim();
  if (fromEnv.length >= 16) return fromEnv;
  if (MASTER_APPS_SCRIPT_HMAC_SECRET.length >= 16) {
    return crypto.createHmac("sha256", MASTER_APPS_SCRIPT_HMAC_SECRET).update("jodngoen-session-jwt-v1").digest("hex");
  }
  if (IS_VERCEL) {
    return crypto.randomBytes(32).toString("hex");
  }
  try {
    if (!fs.existsSync(LOCAL_VAULT_DIR)) {
      fs.mkdirSync(LOCAL_VAULT_DIR, { recursive: true, mode: 448 });
    }
    if (fs.existsSync(LOCAL_JWT_SECRET_FILE)) {
      const existing = fs.readFileSync(LOCAL_JWT_SECRET_FILE, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(LOCAL_JWT_SECRET_FILE, generated, { encoding: "utf8", mode: 384 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
}
var SESSION_JWT_SECRET = loadOrCreateSessionSecret();
function resolveFirebaseProjectId() {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || "").trim();
  if (fromEnv) return fromEnv;
  if (!IS_VERCEL) {
    try {
      const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        if (parsed.projectId) return parsed.projectId.trim();
      }
    } catch {
    }
  }
  return DEFAULT_FIREBASE_PROJECT_ID;
}
var FIREBASE_PROJECT_ID = resolveFirebaseProjectId();
var GOOGLE_SECURETOKEN_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedCerts = {};
var cachedCertsExpiresAt = 0;
async function getGoogleSecureTokenCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1e4);
  try {
    const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      method: "GET",
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Google SecureToken certs (HTTP ${res.status})`);
    }
    const certs = await res.json();
    const cc = res.headers.get("cache-control") || "";
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
    cachedCerts = certs;
    cachedCertsExpiresAt = Date.now() + maxAgeSec * 1e3;
    return certs;
  } finally {
    clearTimeout(timer);
  }
}
var CUSTOM_GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "").trim();
async function verifyGoogleGisIdToken(idToken) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1e4);
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { method: "GET", signal: controller.signal }
    );
    if (!res.ok) {
      throw new Error("\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19 Google \u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07\u0E2B\u0E23\u0E37\u0E2D\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38");
    }
    const data = await res.json();
    const iss = String(data.iss || "");
    if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") {
      throw new Error("\u0E41\u0E2B\u0E25\u0E48\u0E07\u0E17\u0E35\u0E48\u0E21\u0E32\u0E02\u0E2D\u0E07\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19 Google \u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07");
    }
    if (CUSTOM_GOOGLE_CLIENT_ID && String(data.aud || "") !== CUSTOM_GOOGLE_CLIENT_ID) {
      throw new Error("Client ID \u0E02\u0E2D\u0E07\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E44\u0E21\u0E48\u0E15\u0E23\u0E07\u0E01\u0E31\u0E1A\u0E17\u0E35\u0E48\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E1A\u0E19\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C");
    }
    const exp = Number(data.exp || 0);
    if (!exp || exp <= Math.floor(Date.now() / 1e3)) {
      throw new Error("\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19 Google \u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38\u0E41\u0E25\u0E49\u0E27");
    }
    return {
      sub: String(data.sub || ""),
      email: String(data.email || ""),
      email_verified: String(data.email_verified) === "true" || data.email_verified === true,
      name: data.name ? String(data.name) : void 0,
      iss,
      aud: String(data.aud || ""),
      exp,
      iat: Number(data.iat || 0)
    };
  } finally {
    clearTimeout(timer);
  }
}
async function verifyFirebaseIdToken(idToken) {
  const token = String(idToken || "").trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(headerB64));
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    throw new Error("\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E2D\u0E48\u0E32\u0E19\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19\u0E44\u0E14\u0E49");
  }
  if (payload.iss === "https://accounts.google.com" || payload.iss === "accounts.google.com") {
    if (!CUSTOM_GOOGLE_CLIENT_ID) {
      throw new Error("\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32 GOOGLE_CLIENT_ID \u0E1A\u0E19\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C");
    }
    return verifyGoogleGisIdToken(token);
  }
  if (!FIREBASE_PROJECT_ID) {
    throw new Error("\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E01\u0E33\u0E2B\u0E19\u0E14 Firebase Project ID \u0E1A\u0E19\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C");
  }
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("\u0E23\u0E39\u0E1B\u0E41\u0E1A\u0E1A\u0E25\u0E32\u0E22\u0E40\u0E0B\u0E47\u0E19\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07");
  }
  let certs = await getGoogleSecureTokenCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await getGoogleSecureTokenCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error("\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E01\u0E38\u0E0D\u0E41\u0E08\u0E2A\u0E32\u0E18\u0E32\u0E23\u0E13\u0E30\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19");
  }
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(
    sigB64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - sigB64.length % 4) % 4),
    "base64"
  );
  if (!verifier.verify(pem, sigBuf)) {
    throw new Error("\u0E25\u0E32\u0E22\u0E40\u0E0B\u0E47\u0E19\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07");
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.iss !== expectedIss) {
    throw new Error("\u0E41\u0E2B\u0E25\u0E48\u0E07\u0E17\u0E35\u0E48\u0E21\u0E32\u0E02\u0E2D\u0E07\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E44\u0E21\u0E48\u0E15\u0E23\u0E07\u0E01\u0E31\u0E19");
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error("\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E2D\u0E2D\u0E01\u0E43\u0E2B\u0E49\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E41\u0E2D\u0E1B\u0E19\u0E35\u0E49");
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    throw new Error("\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E43\u0E19\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19");
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error("\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48");
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error("\u0E40\u0E27\u0E25\u0E32\u0E2D\u0E2D\u0E01\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07");
  }
  return payload;
}
var rateLimitBuckets = /* @__PURE__ */ new Map();
function checkRateLimit(key, maxHits, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = (rateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (existing.length >= maxHits) {
    const oldest = existing[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1e3));
    rateLimitBuckets.set(key, existing);
    return { allowed: false, retryAfterSec };
  }
  existing.push(now);
  rateLimitBuckets.set(key, existing);
  if (rateLimitBuckets.size > 5e3) {
    for (const [k, list] of rateLimitBuckets.entries()) {
      if (list.length === 0 || list[list.length - 1] < cutoff) {
        rateLimitBuckets.delete(k);
      }
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}
function getClientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || req.ip || req.socket.remoteAddress || "unknown";
}
function isLocalhostRequest(req) {
  const raw = String(req.socket.remoteAddress || req.ip || "").trim();
  return raw === "127.0.0.1" || raw === "::1" || raw === "::ffff:127.0.0.1";
}
function authRateLimitMiddleware(req, res, next) {
  if (req.method === "GET" && req.path === "/session") {
    next();
    return;
  }
  const ip = getClientIp(req);
  const check = checkRateLimit(`auth:${ip}`, 20, 10 * 60 * 1e3);
  if (!check.allowed) {
    res.setHeader("Retry-After", String(check.retryAfterSec));
    res.status(429).json({
      ok: false,
      error: `\u0E17\u0E33\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E1A\u0E48\u0E2D\u0E22\u0E40\u0E01\u0E34\u0E19\u0E44\u0E1B \u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E2D\u0E2A\u0E31\u0E01 ${Math.ceil(check.retryAfterSec / 60)} \u0E19\u0E32\u0E17\u0E35\u0E41\u0E25\u0E49\u0E27\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48`
    });
    return;
  }
  next();
}
function createEmptyVault() {
  return {
    users: {},
    usernameIndex: {},
    emailIndex: {},
    phoneIndex: {},
    userTabs: {},
    userMetaStats: {},
    systemEvents: []
  };
}
function loadLocalVault() {
  if (IS_VERCEL) return createEmptyVault();
  try {
    if (!fs.existsSync(LOCAL_VAULT_FILE)) return createEmptyVault();
    const raw = fs.readFileSync(LOCAL_VAULT_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      users: parsed.users || {},
      usernameIndex: parsed.usernameIndex || {},
      emailIndex: parsed.emailIndex || {},
      phoneIndex: parsed.phoneIndex || {},
      userTabs: parsed.userTabs || {},
      userMetaStats: parsed.userMetaStats || {},
      systemEvents: Array.isArray(parsed.systemEvents) ? parsed.systemEvents : []
    };
  } catch {
    return createEmptyVault();
  }
}
var vault = loadLocalVault();
var localEmailOtpChallenges = /* @__PURE__ */ new Map();
var saveQueue = Promise.resolve();
function saveLocalVault() {
  if (IS_VERCEL) return;
  const snapshotJson = JSON.stringify(vault);
  saveQueue = saveQueue.then(async () => {
    await fs.promises.mkdir(LOCAL_VAULT_DIR, { recursive: true, mode: 448 });
    const tmpPath = `${LOCAL_VAULT_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmpPath, snapshotJson, { encoding: "utf8", mode: 384 });
    await fs.promises.rename(tmpPath, LOCAL_VAULT_FILE);
  }).catch(() => {
  });
}
function pushSystemEvent(userId, action, status, detail) {
  vault.systemEvents.unshift({
    id: crypto.randomUUID(),
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    userId,
    action,
    status,
    detail: detail.slice(0, 240)
  });
  if (vault.systemEvents.length > 200) {
    vault.systemEvents = vault.systemEvents.slice(0, 200);
  }
  saveLocalVault();
}
function base64UrlEncode(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - str.length % 4) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}
function signSessionJwt(uid, role) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      uid,
      role,
      exp: Date.now() + SESSION_MAX_AGE_MS
    })
  );
  const sig = crypto.createHmac("sha256", SESSION_JWT_SECRET).update(`${header}.${payload}`).digest();
  return `${header}.${payload}.${base64UrlEncode(sig)}`;
}
function verifySessionJwt(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts;
    const expected = base64UrlEncode(
      crypto.createHmac("sha256", SESSION_JWT_SECRET).update(`${header}.${payload}`).digest()
    );
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(base64UrlDecode(payload));
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
function signStatelessOtpChallenge(email, otpCode) {
  const exp = Date.now() + EMAIL_OTP_MAX_AGE_MS;
  const nonce = crypto.randomBytes(12).toString("hex");
  const otpMac = crypto.createHmac("sha256", SESSION_JWT_SECRET).update(`otp:${email.toLowerCase()}:${otpCode}:${exp}:${nonce}`).digest("hex");
  const body = base64UrlEncode(JSON.stringify({ email: email.toLowerCase(), exp, nonce, otpMac }));
  const sig = base64UrlEncode(
    crypto.createHmac("sha256", SESSION_JWT_SECRET).update(`challenge:${body}`).digest()
  );
  return `${body}.${sig}`;
}
function verifyStatelessOtpChallenge(challengeToken, email, submittedOtp) {
  if (!challengeToken) return false;
  try {
    const parts = challengeToken.split(".");
    if (parts.length !== 2) return false;
    const [body, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", SESSION_JWT_SECRET).update(`challenge:${body}`).digest()
    );
    const sigBuf = Buffer.from(sig, "utf8");
    const expSigBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expSigBuf.length || !crypto.timingSafeEqual(sigBuf, expSigBuf)) {
      return false;
    }
    const parsed = JSON.parse(base64UrlDecode(body));
    if (parsed.email !== email.toLowerCase() || !parsed.exp || parsed.exp < Date.now() || !parsed.nonce || !parsed.otpMac) {
      return false;
    }
    const candidateMac = crypto.createHmac("sha256", SESSION_JWT_SECRET).update(`otp:${email.toLowerCase()}:${submittedOtp}:${parsed.exp}:${parsed.nonce}`).digest("hex");
    const macBuf = Buffer.from(parsed.otpMac, "hex");
    const candBuf = Buffer.from(candidateMac, "hex");
    return macBuf.length === candBuf.length && crypto.timingSafeEqual(macBuf, candBuf);
  } catch {
    return false;
  }
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, 64);
  return { salt, hash: derived.toString("hex") };
}
async function verifyPassword(password, salt, expectedHash) {
  try {
    const derived = await scryptAsync(password, salt, 64);
    const expected = Buffer.from(expectedHash, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}
function setSessionCookie(req, res, token) {
  const isHttps = req.secure || String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
  const maxAgeSec = Math.floor(SESSION_MAX_AGE_MS / 1e3);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${maxAgeSec}`,
    "HttpOnly",
    isHttps ? "SameSite=None" : "SameSite=Lax"
  ];
  if (isHttps) {
    attrs.push("Secure");
    attrs.push("Partitioned");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function clearSessionCookie(req, res) {
  const isHttps = req.secure || String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    isHttps ? "SameSite=None" : "SameSite=Lax"
  ];
  if (isHttps) {
    attrs.push("Secure");
    attrs.push("Partitioned");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function normalizeUsername(raw) {
  return raw.trim().replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 30);
}
function resolveUserRole(email) {
  if (email && CREATOR_ADMIN_EMAILS.includes(email.trim().toLowerCase())) {
    return "admin";
  }
  return "user";
}
function toSafeSessionUser(user) {
  const mappedProviders = user.providers.map(
    (p) => p === "username" ? "username_password" : p
  );
  return {
    authenticated: true,
    immutableUserId: user.immutableUserId,
    username: user.username,
    displayName: user.nickname,
    nickname: user.nickname,
    email: user.email,
    phoneNumber: user.phoneNumber,
    authProvider: mappedProviders[0] || "username_password",
    linkedProviders: mappedProviders,
    providers: user.providers,
    role: user.role,
    hasPassword: Boolean(user.passwordSalt && user.passwordHash),
    accountDeletion: user.accountDeletion,
    managedBackendReady: true,
    emailDigest: user.emailDigest,
    createdAt: user.createdAt,
    lastSyncAt: user.lastSyncAt
  };
}
function isAllowedMasterScriptUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    return u.protocol === "https:" && (u.hostname === "script.google.com" || u.hostname === "script.googleusercontent.com");
  } catch {
    return false;
  }
}
function isMasterSheetConfigured() {
  return isAllowedMasterScriptUrl(MASTER_APPS_SCRIPT_URL) && Boolean(MASTER_APPS_SCRIPT_HMAC_SECRET);
}
async function callMasterAppsScript(action, userId, payload) {
  if (!isMasterSheetConfigured()) {
    return { ok: false, errorCode: "NOT_CONFIGURED", error: "MASTER_BACKEND_NOT_CONFIGURED" };
  }
  const timestamp = Date.now();
  const payloadJson = JSON.stringify(payload);
  const payloadHash = crypto.createHash("sha256").update(payloadJson).digest("hex");
  const canonical = `${action}.${userId}.${timestamp}.${payloadHash}`;
  const signature = crypto.createHmac("sha256", MASTER_APPS_SCRIPT_HMAC_SECRET).update(canonical).digest("hex");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2e4);
  try {
    const res = await fetch(MASTER_APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, userId, timestamp, payloadHash, signature, payload }),
      redirect: "follow",
      signal: controller.signal
    });
    const text = await res.text();
    const parsed = JSON.parse(text);
    if (!parsed.ok) {
      return {
        ok: false,
        errorCode: parsed.errorCode ? String(parsed.errorCode) : void 0,
        error: String(parsed.error || "Master backend rejected request")
      };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Master backend connection failed"
    };
  } finally {
    clearTimeout(timeout);
  }
}
function parseProvidersCsv(raw) {
  const parts = String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
  const valid = [];
  for (const p of parts) {
    if (p === "username" || p === "username_password") {
      if (!valid.includes("username")) valid.push("username");
    } else if (p === "email_otp" || p === "google" || p === "phone") {
      if (!valid.includes(p)) valid.push(p);
    }
  }
  return valid.length > 0 ? valid : ["username"];
}
function hydrateRemoteUserIntoVault(raw) {
  const uid = String(raw.immutableUserId || "").trim();
  const username = normalizeUsername(String(raw.username || ""));
  if (!uid || !username) return null;
  const emailRaw = String(raw.email || "").trim().toLowerCase();
  const phoneRaw = String(raw.phone || "").trim();
  const passwordSalt = String(raw.passwordSalt || "").trim();
  const passwordHash = String(raw.passwordHash || "").trim();
  let emailDigest;
  const emailDigestStr = String(raw.emailDigestJson || "").trim();
  if (emailDigestStr) {
    try {
      const parsedDigest = JSON.parse(emailDigestStr);
      if (parsedDigest && typeof parsedDigest === "object") {
        emailDigest = parsedDigest;
      }
    } catch {
    }
  }
  let digestSnapshot;
  let accountDeletion;
  const snapStr = String(raw.digestSnapshotJson || "").trim();
  if (snapStr) {
    try {
      const parsedSnap = JSON.parse(snapStr);
      if (parsedSnap && typeof parsedSnap === "object") {
        if (parsedSnap._accountDeletion && typeof parsedSnap._accountDeletion === "object") {
          accountDeletion = parsedSnap._accountDeletion;
        }
        digestSnapshot = {
          monthIncome: Number(parsedSnap.monthIncome || 0),
          monthExpense: Number(parsedSnap.monthExpense || 0),
          safeToSpendToday: Number(parsedSnap.safeToSpendToday || 0),
          streakDays: Number(parsedSnap.streakDays || 0)
        };
      }
    } catch {
    }
  }
  const existing = vault.users[uid];
  const roleFromSheet = raw.role === "admin" ? "admin" : "user";
  const effectiveRole = roleFromSheet === "admin" || resolveUserRole(emailRaw) === "admin" ? "admin" : "user";
  const hydrated = {
    immutableUserId: uid,
    username,
    nickname: String(raw.nickname || username).trim() || username,
    email: emailRaw || existing?.email,
    phoneNumber: phoneRaw || existing?.phoneNumber,
    passwordSalt: passwordSalt || existing?.passwordSalt,
    passwordHash: passwordHash || existing?.passwordHash,
    providers: parseProvidersCsv(raw.authProviders),
    role: effectiveRole,
    accountDeletion: accountDeletion || existing?.accountDeletion,
    emailDigest: emailDigest || existing?.emailDigest,
    digestSnapshot: digestSnapshot || existing?.digestSnapshot,
    createdAt: String(raw.createdAt || existing?.createdAt || (/* @__PURE__ */ new Date()).toISOString()),
    lastSyncAt: String(raw.lastSyncAt || existing?.lastSyncAt || "") || void 0
  };
  if (existing && existing.username !== username) {
    delete vault.usernameIndex[existing.username];
  }
  vault.users[uid] = hydrated;
  vault.usernameIndex[username] = uid;
  if (hydrated.email) vault.emailIndex[hydrated.email] = uid;
  if (hydrated.phoneNumber) vault.phoneIndex[hydrated.phoneNumber] = uid;
  vault.userMetaStats[uid] = {
    chunkCount: Number(raw.chunkCount) || vault.userMetaStats[uid]?.chunkCount || 0,
    payloadChars: Number(raw.payloadChars) || vault.userMetaStats[uid]?.payloadChars || 0,
    txCount: Number(raw.txCount) || vault.userMetaStats[uid]?.txCount || 0
  };
  saveLocalVault();
  return hydrated;
}
async function fetchUserFromMasterSheet(query) {
  if (!isMasterSheetConfigured()) return null;
  const res = await callMasterAppsScript("GET_USER", query.uid || "lookup", query);
  if (!res.ok || !res.data || !res.data.found || !res.data.user) {
    return null;
  }
  return hydrateRemoteUserIntoVault(res.data.user);
}
function buildMasterDigestSnapshot(user) {
  if (!user.digestSnapshot && !user.accountDeletion) return void 0;
  return {
    ...user.digestSnapshot || {
      monthIncome: 0,
      monthExpense: 0,
      safeToSpendToday: 0,
      streakDays: 0
    },
    ...user.accountDeletion ? { _accountDeletion: user.accountDeletion } : {}
  };
}
async function enforceDeletionExpiration(user) {
  if (user.accountDeletion?.status === "pending_deletion" && user.accountDeletion.scheduledDeleteAt) {
    const dueMs = Date.parse(user.accountDeletion.scheduledDeleteAt);
    if (!Number.isNaN(dueMs) && Date.now() >= dueMs) {
      user.accountDeletion = {
        ...user.accountDeletion,
        status: "deleted",
        deletedAt: user.accountDeletion.scheduledDeleteAt
      };
      saveLocalVault();
      await persistUserMetaToMasterSheet(user);
      pushSystemEvent(
        user.immutableUserId,
        "ACCOUNT_AUTO_DELETED_15D",
        "OK",
        `username=@${user.username}`
      );
    }
  }
  return user.accountDeletion?.status === "deleted";
}
async function persistUserMetaToMasterSheet(user) {
  if (!isMasterSheetConfigured()) return;
  const masterSnap = buildMasterDigestSnapshot(user);
  await callMasterAppsScript("UPSERT_USER_META", user.immutableUserId, {
    username: user.username,
    nickname: user.nickname,
    email: user.email || "",
    phone: user.phoneNumber || "",
    passwordSalt: user.passwordSalt,
    passwordHash: user.passwordHash,
    authProviders: user.providers.join(","),
    role: user.role,
    emailDigestJson: user.emailDigest ? JSON.stringify(user.emailDigest) : void 0,
    digestSnapshotJson: masterSnap ? JSON.stringify(masterSnap) : void 0,
    createdAt: user.createdAt,
    lastSyncAt: user.lastSyncAt || (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function registerUserWithUniqueUsername(baseUser) {
  if (!isMasterSheetConfigured()) {
    let candidate2 = baseUser.username;
    let suffix = 1;
    while (vault.usernameIndex[candidate2] && vault.usernameIndex[candidate2] !== baseUser.immutableUserId) {
      candidate2 = `${baseUser.username.slice(0, 24)}${suffix++}`;
    }
    baseUser.username = candidate2;
    vault.users[baseUser.immutableUserId] = baseUser;
    vault.usernameIndex[baseUser.username] = baseUser.immutableUserId;
    if (baseUser.email) vault.emailIndex[baseUser.email] = baseUser.immutableUserId;
    saveLocalVault();
    return baseUser;
  }
  let candidate = baseUser.username;
  for (let attempt = 0; attempt < 6; attempt++) {
    const reg = await callMasterAppsScript("REGISTER_USER", baseUser.immutableUserId, {
      username: candidate,
      nickname: baseUser.nickname,
      email: baseUser.email || "",
      phone: baseUser.phoneNumber || "",
      passwordSalt: baseUser.passwordSalt || "",
      passwordHash: baseUser.passwordHash || "",
      authProviders: baseUser.providers.join(","),
      role: baseUser.role,
      emailDigestJson: baseUser.emailDigest ? JSON.stringify(baseUser.emailDigest) : "",
      createdAt: baseUser.createdAt,
      lastSyncAt: baseUser.createdAt
    });
    if (reg.ok && reg.data?.user) {
      const hydrated = hydrateRemoteUserIntoVault(reg.data.user);
      if (hydrated) return hydrated;
    }
    if (reg.errorCode === "USERNAME_TAKEN") {
      candidate = `${baseUser.username.slice(0, 23)}_${crypto.randomInt(10, 999)}`;
      continue;
    }
    break;
  }
  baseUser.username = candidate;
  vault.users[baseUser.immutableUserId] = baseUser;
  vault.usernameIndex[baseUser.username] = baseUser.immutableUserId;
  if (baseUser.email) vault.emailIndex[baseUser.email] = baseUser.immutableUserId;
  saveLocalVault();
  return baseUser;
}
var app = express();
app.set("trust proxy", 1);
if (IS_VERCEL) {
  app.use((req, _res, next) => {
    if (!req.url.startsWith("/api/") && req.url !== "/api") {
      req.url = `/api${req.url.startsWith("/") ? "" : "/"}${req.url}`;
    }
    next();
  });
}
app.use(express.json({ limit: "12mb" }));
function verifyCsrfGuard(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }
  const requestedWith = String(req.headers["x-requested-with"] || "");
  const origin = String(req.headers["origin"] || "");
  const host = String(req.headers["x-forwarded-host"] || req.headers["host"] || "");
  if (requestedWith === "JodNgoen-Client") {
    next();
    return;
  }
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
    }
  }
  res.status(403).json({ ok: false, error: "CSRF validation failed" });
}
async function resolveAuthUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  let token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    const authHeader = String(req.headers.authorization || "");
    if (authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    }
  }
  if (!token) return null;
  const decoded = verifySessionJwt(token);
  if (!decoded) return null;
  let user = vault.users[decoded.uid];
  if (!user && isMasterSheetConfigured()) {
    user = await fetchUserFromMasterSheet({ uid: decoded.uid });
  }
  if (!user) return null;
  if (await enforceDeletionExpiration(user)) return null;
  if (user.email && CREATOR_ADMIN_EMAILS.includes(user.email.toLowerCase())) {
    user.role = "admin";
  }
  return user;
}
function requireAuth(req, res, next) {
  void resolveAuthUser(req).then((user) => {
    if (!user) {
      res.status(401).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E0B\u0E34\u0E07\u0E01\u0E4C\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25" });
      return;
    }
    req.authUser = user;
    next();
  }).catch(() => {
    res.status(500).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E44\u0E14\u0E49" });
  });
}
function requireAdmin(req, res, next) {
  void resolveAuthUser(req).then((user) => {
    if (!user) {
      res.status(401).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E14\u0E49\u0E27\u0E22\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25" });
      return;
    }
    if (user.role !== "admin") {
      res.status(403).json({ ok: false, error: "\u0E2A\u0E07\u0E27\u0E19\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A" });
      return;
    }
    req.authUser = user;
    next();
  }).catch(() => {
    res.status(500).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E44\u0E14\u0E49" });
  });
}
function hasAnyAdminUser() {
  return Object.values(vault.users).some((u) => u.role === "admin");
}
function buildHourlyFlow(events) {
  const now = /* @__PURE__ */ new Date();
  const buckets = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 3600 * 1e3);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`;
    const label = `${String(d.getHours()).padStart(2, "0")}:00`;
    buckets.push({ label, hourKey: key, syncSuccess: 0, syncError: 0, userSet: /* @__PURE__ */ new Set() });
  }
  const map = new Map(buckets.map((b) => [b.hourKey, b]));
  for (const ev of events) {
    const d = new Date(ev.timestamp);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`;
    const bucket = map.get(key);
    if (!bucket) continue;
    if (ev.status === "OK") bucket.syncSuccess += 1;
    else bucket.syncError += 1;
    if (ev.userId) bucket.userSet.add(ev.userId);
  }
  return buckets.map((b) => ({
    label: b.label,
    syncSuccess: b.syncSuccess,
    syncError: b.syncError,
    activeUsers: b.userSet.size,
    avgRttMs: b.syncSuccess > 0 ? 42 : 0
  }));
}
app.use("/api", verifyCsrfGuard);
app.use("/api/auth", authRateLimitMiddleware);
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    managedCloudReady: true,
    masterSheetConnected: isMasterSheetConfigured(),
    canClaimInitialAdmin: !IS_PROD && CREATOR_ADMIN_EMAILS.length === 0 && !hasAnyAdminUser(),
    serverTime: (/* @__PURE__ */ new Date()).toISOString()
  });
});
app.get("/api/auth/session", async (req, res) => {
  const user = await resolveAuthUser(req);
  res.json({
    ok: true,
    authenticated: Boolean(user),
    user: user ? toSafeSessionUser(user) : null,
    canClaimInitialAdmin: !IS_PROD && CREATOR_ADMIN_EMAILS.length === 0 && !hasAnyAdminUser()
  });
});
app.post("/api/auth/register", async (req, res) => {
  const { nickname, displayName, username: rawUsername, password } = req.body || {};
  const cleanUsername = normalizeUsername(String(rawUsername || ""));
  const cleanNickname = String(nickname || displayName || "").trim().slice(0, 40) || cleanUsername;
  const rawPassword = String(password || "");
  if (cleanUsername.length < 3) {
    res.status(400).json({ ok: false, error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E15\u0E49\u0E2D\u0E07\u0E21\u0E35\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E19\u0E49\u0E2D\u0E22 3 \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23" });
    return;
  }
  if (rawPassword.length < 6) {
    res.status(400).json({ ok: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E15\u0E49\u0E2D\u0E07\u0E21\u0E35\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E19\u0E49\u0E2D\u0E22 6 \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23" });
    return;
  }
  if (vault.usernameIndex[cleanUsername]) {
    res.status(409).json({ ok: false, error: `\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49 @${cleanUsername} \u0E21\u0E35\u0E04\u0E19\u0E43\u0E0A\u0E49\u0E41\u0E25\u0E49\u0E27` });
    return;
  }
  const uid = `u_${crypto.randomBytes(6).toString("hex")}`;
  const { salt, hash } = await hashPassword(rawPassword);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let user = {
    immutableUserId: uid,
    username: cleanUsername,
    nickname: cleanNickname,
    passwordSalt: salt,
    passwordHash: hash,
    providers: ["username"],
    role: "user",
    createdAt: nowIso
  };
  if (isMasterSheetConfigured()) {
    const reg = await callMasterAppsScript("REGISTER_USER", uid, {
      username: cleanUsername,
      nickname: cleanNickname,
      email: "",
      phone: "",
      passwordSalt: salt,
      passwordHash: hash,
      authProviders: "username",
      role: "user",
      emailDigestJson: "",
      createdAt: nowIso,
      lastSyncAt: nowIso
    });
    if (!reg.ok) {
      if (reg.errorCode === "USERNAME_TAKEN") {
        res.status(409).json({ ok: false, error: `\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49 @${cleanUsername} \u0E21\u0E35\u0E04\u0E19\u0E43\u0E0A\u0E49\u0E41\u0E25\u0E49\u0E27` });
        return;
      }
      res.status(502).json({
        ok: false,
        error: reg.error || "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E25\u0E07\u0E10\u0E32\u0E19\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E04\u0E25\u0E32\u0E27\u0E14\u0E4C\u0E44\u0E14\u0E49 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48"
      });
      return;
    }
    if (reg.data?.user) {
      const hydrated = hydrateRemoteUserIntoVault(reg.data.user);
      if (hydrated) user = hydrated;
    }
  }
  vault.users[uid] = user;
  vault.usernameIndex[cleanUsername] = uid;
  pushSystemEvent(uid, "AUTH_REGISTER", "OK", `username=@${cleanUsername}`);
  const token = signSessionJwt(uid, user.role);
  setSessionCookie(req, res, token);
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/auth/login", async (req, res) => {
  const { username: rawUsername, password } = req.body || {};
  const cleanUsername = normalizeUsername(String(rawUsername || ""));
  const rawPassword = String(password || "");
  if (!cleanUsername || !rawPassword) {
    res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E41\u0E25\u0E30\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19" });
    return;
  }
  const cachedUid = vault.usernameIndex[cleanUsername];
  let user = cachedUid ? vault.users[cachedUid] : void 0;
  if ((!user || !user.passwordSalt || !user.passwordHash) && isMasterSheetConfigured()) {
    user = await fetchUserFromMasterSheet({ username: cleanUsername });
  }
  if (!user || !user.passwordSalt || !user.passwordHash) {
    res.status(401).json({ ok: false, error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
    return;
  }
  const valid = await verifyPassword(rawPassword, user.passwordSalt, user.passwordHash);
  if (!valid) {
    res.status(401).json({ ok: false, error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
    return;
  }
  if (await enforceDeletionExpiration(user)) {
    res.status(403).json({
      ok: false,
      error: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E25\u0E1A\u0E41\u0E25\u0E49\u0E27 \u0E2B\u0E32\u0E01\u0E40\u0E1B\u0E47\u0E19\u0E01\u0E32\u0E23\u0E25\u0E1A\u0E42\u0E14\u0E22\u0E44\u0E21\u0E48\u0E15\u0E31\u0E49\u0E07\u0E43\u0E08 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E01\u0E39\u0E49\u0E04\u0E37\u0E19\u0E1A\u0E31\u0E0D\u0E0A\u0E35"
    });
    return;
  }
  pushSystemEvent(user.immutableUserId, "AUTH_LOGIN", "OK", `username=@${user.username}`);
  const token = signSessionJwt(user.immutableUserId, user.role);
  setSessionCookie(req, res, token);
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/auth/email-otp/send", async (req, res) => {
  const ip = getClientIp(req);
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E43\u0E2B\u0E49\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
    return;
  }
  const otpLimit = checkRateLimit(`otp:${ip}:${email}`, 5, 10 * 60 * 1e3);
  if (!otpLimit.allowed) {
    res.setHeader("Retry-After", String(otpLimit.retryAfterSec));
    res.status(429).json({ ok: false, error: "\u0E02\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E1A\u0E48\u0E2D\u0E22\u0E40\u0E01\u0E34\u0E19\u0E44\u0E1B \u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E2D\u0E2A\u0E31\u0E01\u0E04\u0E23\u0E39\u0E48\u0E41\u0E25\u0E49\u0E27\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48" });
    return;
  }
  const otpCode = String(crypto.randomInt(1e5, 1e6));
  const otpChallenge = signStatelessOtpChallenge(email, otpCode);
  if (isMasterSheetConfigured()) {
    const remote = await callMasterAppsScript("SEND_EMAIL_OTP", "otp", {
      email,
      otpCode
    });
    if (!remote.ok) {
      res.status(502).json({
        ok: false,
        error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E2A\u0E48\u0E07\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E17\u0E32\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E44\u0E14\u0E49\u0E43\u0E19\u0E02\u0E13\u0E30\u0E19\u0E35\u0E49 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48\u0E2B\u0E23\u0E37\u0E2D\u0E40\u0E02\u0E49\u0E32\u0E14\u0E49\u0E27\u0E22\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49"
      });
      return;
    }
    res.json({
      ok: true,
      sent: true,
      deliveredViaEmail: true,
      otpChallenge,
      message: `\u0E2A\u0E48\u0E07\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19 6 \u0E2B\u0E25\u0E31\u0E01\u0E44\u0E1B\u0E17\u0E35\u0E48 ${email} \u0E41\u0E25\u0E49\u0E27`
    });
    return;
  }
  if (IS_PROD) {
    res.status(503).json({
      ok: false,
      error: "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E23\u0E30\u0E1A\u0E1A\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E1A\u0E19\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C \u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E14\u0E49\u0E27\u0E22\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49"
    });
    return;
  }
  const { salt, hash } = await hashPassword(otpCode);
  localEmailOtpChallenges.set(email, {
    otpHash: hash,
    salt,
    expiresAt: Date.now() + EMAIL_OTP_MAX_AGE_MS,
    attempts: 0
  });
  res.json({
    ok: true,
    sent: true,
    deliveredViaEmail: false,
    otpChallenge,
    devPreviewCode: otpCode,
    message: `\u0E42\u0E2B\u0E21\u0E14\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E1A\u0E19\u0E40\u0E04\u0E23\u0E37\u0E48\u0E2D\u0E07: \u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19 6 \u0E2B\u0E25\u0E31\u0E01\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A ${email} \u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E41\u0E25\u0E49\u0E27`
  });
});
app.post("/api/auth/email-otp/verify", async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const otpCode = String(req.body?.otpCode || "").trim();
  const otpChallenge = req.body?.otpChallenge ? String(req.body.otpChallenge) : void 0;
  const displayName = String(req.body?.displayName || req.body?.nickname || "").trim();
  if (!email || !/^\d{6}$/.test(otpCode)) {
    res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19 6 \u0E2B\u0E25\u0E31\u0E01\u0E43\u0E2B\u0E49\u0E04\u0E23\u0E1A\u0E16\u0E49\u0E27\u0E19" });
    return;
  }
  let existingRemoteUser = null;
  if (isMasterSheetConfigured()) {
    const verifyRes = await callMasterAppsScript("VERIFY_EMAIL_OTP", "otp", {
      email,
      otpCode
    });
    if (verifyRes.ok && verifyRes.data?.verified) {
      if (verifyRes.data.existingUser) {
        existingRemoteUser = hydrateRemoteUserIntoVault(
          verifyRes.data.existingUser
        );
      }
    } else if (verifyRes.errorCode === "OTP_EXPIRED" && verifyStatelessOtpChallenge(otpChallenge, email, otpCode)) {
      existingRemoteUser = await fetchUserFromMasterSheet({ email });
    } else {
      res.status(401).json({
        ok: false,
        error: verifyRes.error || "\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07\u0E2B\u0E23\u0E37\u0E2D\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38\u0E41\u0E25\u0E49\u0E27"
      });
      return;
    }
  } else {
    const record = localEmailOtpChallenges.get(email);
    if (!record || record.expiresAt < Date.now()) {
      localEmailOtpChallenges.delete(email);
      res.status(401).json({ ok: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E14\u0E02\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E43\u0E2B\u0E21\u0E48" });
      return;
    }
    record.attempts += 1;
    if (record.attempts > 5) {
      localEmailOtpChallenges.delete(email);
      res.status(429).json({ ok: false, error: "\u0E01\u0E23\u0E2D\u0E01\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E34\u0E14\u0E40\u0E01\u0E34\u0E19\u0E08\u0E33\u0E19\u0E27\u0E19\u0E04\u0E23\u0E31\u0E49\u0E07 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E14\u0E02\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E43\u0E2B\u0E21\u0E48" });
      return;
    }
    const validLocal = await verifyPassword(otpCode, record.salt, record.otpHash);
    if (!validLocal) {
      res.status(401).json({ ok: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19 6 \u0E2B\u0E25\u0E31\u0E01\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
      return;
    }
    localEmailOtpChallenges.delete(email);
  }
  const cachedUid = vault.emailIndex[email];
  let user = existingRemoteUser || (cachedUid ? vault.users[cachedUid] : void 0);
  if (!user && isMasterSheetConfigured()) {
    user = await fetchUserFromMasterSheet({ email });
  }
  const role = resolveUserRole(email);
  if (!user) {
    const uid = `e_${crypto.createHash("sha256").update(email).digest("hex").slice(0, 12)}`;
    const baseHandle = normalizeUsername(email.split("@")[0]) || `member_${uid.slice(-4)}`;
    const draftUser = {
      immutableUserId: uid,
      username: baseHandle,
      nickname: displayName.slice(0, 40) || baseHandle,
      email,
      providers: ["email_otp"],
      role,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    user = await registerUserWithUniqueUsername(draftUser);
  } else {
    if (await enforceDeletionExpiration(user)) {
      res.status(403).json({
        ok: false,
        error: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E25\u0E1A\u0E41\u0E25\u0E49\u0E27 \u0E2B\u0E32\u0E01\u0E40\u0E1B\u0E47\u0E19\u0E01\u0E32\u0E23\u0E25\u0E1A\u0E42\u0E14\u0E22\u0E44\u0E21\u0E48\u0E15\u0E31\u0E49\u0E07\u0E43\u0E08 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E01\u0E39\u0E49\u0E04\u0E37\u0E19\u0E1A\u0E31\u0E0D\u0E0A\u0E35"
      });
      return;
    }
    let changed = false;
    if (!user.providers.includes("email_otp")) {
      user.providers.push("email_otp");
      changed = true;
    }
    if (role === "admin" && user.role !== "admin") {
      user.role = "admin";
      changed = true;
    }
    if (displayName && (!user.nickname || user.nickname === user.username)) {
      user.nickname = displayName.slice(0, 40);
      changed = true;
    }
    vault.emailIndex[email] = user.immutableUserId;
    saveLocalVault();
    if (changed) {
      await persistUserMetaToMasterSheet(user);
    }
  }
  pushSystemEvent(user.immutableUserId, "AUTH_EMAIL_OTP", "OK", email);
  const token = signSessionJwt(user.immutableUserId, user.role);
  setSessionCookie(req, res, token);
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/auth/google", async (req, res) => {
  const { idToken, displayName } = req.body || {};
  if (!idToken || typeof idToken !== "string") {
    res.status(401).json({ ok: false, error: "\u0E15\u0E49\u0E2D\u0E07\u0E2A\u0E48\u0E07\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19\u0E08\u0E32\u0E01 Google" });
    return;
  }
  let verified;
  try {
    verified = await verifyFirebaseIdToken(idToken);
  } catch (err) {
    res.status(401).json({
      ok: false,
      error: err instanceof Error ? err.message : "\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19 Google \u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08"
    });
    return;
  }
  const email = String(verified.email || "").trim().toLowerCase();
  if (!email || !email.includes("@") || verified.email_verified === false) {
    res.status(401).json({ ok: false, error: "\u0E2D\u0E35\u0E40\u0E21\u0E25 Google \u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19" });
    return;
  }
  const cachedUid = vault.emailIndex[email];
  let user = cachedUid ? vault.users[cachedUid] : void 0;
  if (!user && isMasterSheetConfigured()) {
    user = await fetchUserFromMasterSheet({ email });
  }
  const role = resolveUserRole(email);
  if (!user) {
    const uid = `g_${crypto.createHash("sha256").update(verified.sub).digest("hex").slice(0, 12)}`;
    const baseHandle = normalizeUsername(email.split("@")[0]) || `user_${uid.slice(-4)}`;
    const draftUser = {
      immutableUserId: uid,
      username: baseHandle,
      nickname: String(verified.name || displayName || "").trim().slice(0, 40) || baseHandle,
      email,
      providers: ["google"],
      role,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    user = await registerUserWithUniqueUsername(draftUser);
  } else {
    if (await enforceDeletionExpiration(user)) {
      res.status(403).json({
        ok: false,
        error: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E25\u0E1A\u0E41\u0E25\u0E49\u0E27 \u0E2B\u0E32\u0E01\u0E40\u0E1B\u0E47\u0E19\u0E01\u0E32\u0E23\u0E25\u0E1A\u0E42\u0E14\u0E22\u0E44\u0E21\u0E48\u0E15\u0E31\u0E49\u0E07\u0E43\u0E08 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E01\u0E39\u0E49\u0E04\u0E37\u0E19\u0E1A\u0E31\u0E0D\u0E0A\u0E35"
      });
      return;
    }
    let changed = false;
    if (!user.providers.includes("google")) {
      user.providers.push("google");
      changed = true;
    }
    if (role === "admin" && user.role !== "admin") {
      user.role = "admin";
      changed = true;
    }
    vault.emailIndex[email] = user.immutableUserId;
    saveLocalVault();
    if (changed) {
      await persistUserMetaToMasterSheet(user);
    }
  }
  pushSystemEvent(user.immutableUserId, "AUTH_GOOGLE", "OK", `role=${user.role}`);
  const token = signSessionJwt(user.immutableUserId, user.role);
  setSessionCookie(req, res, token);
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/auth/claim-admin", requireAuth, async (req, res) => {
  if (IS_PROD || CREATOR_ADMIN_EMAILS.length > 0 || hasAnyAdminUser()) {
    res.status(403).json({
      ok: false,
      error: "\u0E01\u0E32\u0E23\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E16\u0E39\u0E01\u0E04\u0E27\u0E1A\u0E04\u0E38\u0E21\u0E1C\u0E48\u0E32\u0E19\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C\u0E41\u0E25\u0E49\u0E27"
    });
    return;
  }
  const user = req.authUser;
  user.role = "admin";
  await persistUserMetaToMasterSheet(user);
  pushSystemEvent(user.immutableUserId, "ADMIN_CLAIMED", "OK", `username=@${user.username}`);
  const token = signSessionJwt(user.immutableUserId, "admin");
  setSessionCookie(req, res, token);
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
app.patch("/api/auth/username", requireAuth, async (req, res) => {
  const user = req.authUser;
  const nextUsername = normalizeUsername(String(req.body?.username || ""));
  const nextNickname = String(req.body?.nickname || req.body?.displayName || "").trim().slice(0, 40);
  if (nextUsername.length < 3) {
    res.status(400).json({ ok: false, error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E43\u0E2B\u0E21\u0E48\u0E15\u0E49\u0E2D\u0E07\u0E21\u0E35\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E19\u0E49\u0E2D\u0E22 3 \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23" });
    return;
  }
  const ownerUid = vault.usernameIndex[nextUsername];
  if (ownerUid && ownerUid !== user.immutableUserId) {
    res.status(409).json({ ok: false, error: `\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49 @${nextUsername} \u0E16\u0E39\u0E01\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E41\u0E25\u0E49\u0E27` });
    return;
  }
  if (isMasterSheetConfigured()) {
    const remote = await callMasterAppsScript("UPDATE_USERNAME", user.immutableUserId, {
      username: nextUsername,
      nickname: nextNickname || user.nickname
    });
    if (!remote.ok) {
      if (remote.errorCode === "USERNAME_TAKEN") {
        res.status(409).json({ ok: false, error: `\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49 @${nextUsername} \u0E16\u0E39\u0E01\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E41\u0E25\u0E49\u0E27` });
        return;
      }
      res.status(502).json({
        ok: false,
        error: remote.error || "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E44\u0E14\u0E49 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48"
      });
      return;
    }
  }
  delete vault.usernameIndex[user.username];
  user.username = nextUsername;
  if (nextNickname) user.nickname = nextNickname;
  vault.usernameIndex[nextUsername] = user.immutableUserId;
  pushSystemEvent(user.immutableUserId, "USERNAME_UPDATED", "OK", `@${nextUsername}`);
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/auth/link", requireAuth, async (req, res) => {
  const user = req.authUser;
  const { provider, idToken, email: rawEmail, otpCode: rawOtp, otpChallenge } = req.body || {};
  if (provider === "email_otp") {
    const email = String(rawEmail || "").trim().toLowerCase();
    const otpCode = String(rawOtp || "").trim();
    if (!email || !/^\d{6}$/.test(otpCode)) {
      res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E41\u0E25\u0E30\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19 6 \u0E2B\u0E25\u0E31\u0E01" });
      return;
    }
    if (isMasterSheetConfigured()) {
      const verifyRes = await callMasterAppsScript("VERIFY_EMAIL_OTP", user.immutableUserId, {
        email,
        otpCode
      });
      if ((!verifyRes.ok || !verifyRes.data?.verified) && !(verifyRes.errorCode === "OTP_EXPIRED" && verifyStatelessOtpChallenge(
        otpChallenge ? String(otpChallenge) : void 0,
        email,
        otpCode
      ))) {
        res.status(401).json({ ok: false, error: verifyRes.error || "\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
        return;
      }
      const existingOwner = await fetchUserFromMasterSheet({ email });
      if (existingOwner && existingOwner.immutableUserId !== user.immutableUserId) {
        res.status(409).json({ ok: false, error: "\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E1C\u0E39\u0E01\u0E44\u0E27\u0E49\u0E01\u0E31\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E2D\u0E37\u0E48\u0E19\u0E41\u0E25\u0E49\u0E27" });
        return;
      }
    } else {
      const record = localEmailOtpChallenges.get(email);
      if (!record || record.expiresAt < Date.now()) {
        res.status(401).json({ ok: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38\u0E41\u0E25\u0E49\u0E27" });
        return;
      }
      const ok = await verifyPassword(otpCode, record.salt, record.otpHash);
      if (!ok) {
        res.status(401).json({ ok: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
        return;
      }
      localEmailOtpChallenges.delete(email);
    }
    const localOwner = vault.emailIndex[email];
    if (localOwner && localOwner !== user.immutableUserId) {
      res.status(409).json({ ok: false, error: "\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E1C\u0E39\u0E01\u0E44\u0E27\u0E49\u0E01\u0E31\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E2D\u0E37\u0E48\u0E19\u0E41\u0E25\u0E49\u0E27" });
      return;
    }
    user.email = email;
    vault.emailIndex[email] = user.immutableUserId;
    if (!user.providers.includes("email_otp")) user.providers.push("email_otp");
    if (resolveUserRole(email) === "admin") user.role = "admin";
    await persistUserMetaToMasterSheet(user);
    pushSystemEvent(user.immutableUserId, "ACCOUNT_LINKED", "OK", "email_otp");
    res.json({ ok: true, user: toSafeSessionUser(user) });
    return;
  }
  if (provider === "google") {
    if (!idToken || typeof idToken !== "string") {
      res.status(401).json({ ok: false, error: "\u0E15\u0E49\u0E2D\u0E07\u0E2A\u0E48\u0E07\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E1A\u0E31\u0E0D\u0E0A\u0E35" });
      return;
    }
    let verified;
    try {
      verified = await verifyFirebaseIdToken(idToken);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : "\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E42\u0E17\u0E40\u0E04\u0E47\u0E19\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08"
      });
      return;
    }
    const email = String(verified.email || "").trim().toLowerCase();
    if (!email || !email.includes("@") || verified.email_verified === false) {
      res.status(400).json({ ok: false, error: "\u0E2D\u0E35\u0E40\u0E21\u0E25 Google \u0E44\u0E21\u0E48\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E31\u0E27\u0E15\u0E19" });
      return;
    }
    if (isMasterSheetConfigured()) {
      const existingRemote = await fetchUserFromMasterSheet({ email });
      if (existingRemote && existingRemote.immutableUserId !== user.immutableUserId) {
        res.status(409).json({ ok: false, error: "\u0E2D\u0E35\u0E40\u0E21\u0E25 Google \u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E1C\u0E39\u0E01\u0E44\u0E27\u0E49\u0E01\u0E31\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E2D\u0E37\u0E48\u0E19\u0E41\u0E25\u0E49\u0E27" });
        return;
      }
    }
    const existingOwner = vault.emailIndex[email];
    if (existingOwner && existingOwner !== user.immutableUserId) {
      res.status(409).json({ ok: false, error: "\u0E2D\u0E35\u0E40\u0E21\u0E25 Google \u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E1C\u0E39\u0E01\u0E44\u0E27\u0E49\u0E01\u0E31\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E2D\u0E37\u0E48\u0E19\u0E41\u0E25\u0E49\u0E27" });
      return;
    }
    user.email = email;
    vault.emailIndex[email] = user.immutableUserId;
    if (!user.providers.includes("google")) user.providers.push("google");
    if (resolveUserRole(email) === "admin") user.role = "admin";
    await persistUserMetaToMasterSheet(user);
    pushSystemEvent(user.immutableUserId, "ACCOUNT_LINKED", "OK", "google");
    res.json({ ok: true, user: toSafeSessionUser(user) });
    return;
  }
  res.status(400).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E23\u0E2D\u0E07\u0E23\u0E31\u0E1A\u0E1B\u0E23\u0E30\u0E40\u0E20\u0E17\u0E01\u0E32\u0E23\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E19\u0E35\u0E49" });
});
app.post("/api/sync/pull", requireAuth, async (req, res) => {
  const user = req.authUser;
  const uid = user.immutableUserId;
  const remote = await callMasterAppsScript("PULL", uid, {
    deviceId: String(req.body?.deviceId || ""),
    deviceName: String(req.body?.deviceName || "")
  });
  if (remote.ok && remote.data) {
    res.json({
      ok: true,
      chunks: Array.isArray(remote.data.chunks) ? remote.data.chunks : [],
      auditLog: [],
      serverTime: String(remote.data.serverTime || (/* @__PURE__ */ new Date()).toISOString())
    });
    return;
  }
  const tabKey = `User_${uid}`;
  const chunks = vault.userTabs[tabKey] || [];
  pushSystemEvent(uid, "MANAGED_PULL", "OK", `chunks=${chunks.length}`);
  res.json({
    ok: true,
    chunks,
    auditLog: [],
    serverTime: (/* @__PURE__ */ new Date()).toISOString()
  });
});
app.post("/api/sync/push", requireAuth, async (req, res) => {
  const user = req.authUser;
  const uid = user.immutableUserId;
  const chunks = Array.isArray(req.body?.chunks) ? req.body.chunks.map((c) => String(c)) : [];
  const stateUpdatedAt = String(req.body?.stateUpdatedAt || (/* @__PURE__ */ new Date()).toISOString());
  const deviceName = String(req.body?.deviceName || req.body?.deviceId || "Device");
  const txCount = Number(req.body?.txCount || 0);
  const digestSnapshot = req.body?.digestSnapshot;
  const totalChars = chunks.reduce((sum, c) => sum + c.length, 0);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (digestSnapshot && typeof digestSnapshot === "object") {
    user.digestSnapshot = {
      monthIncome: Number(digestSnapshot.monthIncome || 0),
      monthExpense: Number(digestSnapshot.monthExpense || 0),
      safeToSpendToday: Number(digestSnapshot.safeToSpendToday || 0),
      streakDays: Number(digestSnapshot.streakDays || 0)
    };
  }
  const remote = await callMasterAppsScript("PUSH_STATE", uid, {
    chunks,
    stateUpdatedAt,
    deviceName,
    username: user.username,
    nickname: user.nickname,
    email: user.email || "",
    phone: user.phoneNumber || "",
    authProviders: user.providers.join(","),
    role: user.role,
    txCount,
    digestSnapshot: buildMasterDigestSnapshot(user)
  });
  const tabKey = `User_${uid}`;
  vault.userTabs[tabKey] = chunks.map((chunk, idx) => ({
    chunk_index: idx,
    payload_chunk: chunk,
    state_updated_at: stateUpdatedAt,
    total_chunks: chunks.length,
    updated_by_device: deviceName
  }));
  vault.userMetaStats[uid] = {
    chunkCount: chunks.length,
    payloadChars: totalChars,
    txCount
  };
  user.lastSyncAt = nowIso;
  pushSystemEvent(
    uid,
    "MANAGED_PUSH",
    "OK",
    `chunks=${chunks.length} kb=${Math.round(totalChars / 1024)}`
  );
  res.json({
    ok: true,
    chunkCount: chunks.length,
    backend: remote.ok ? "master_sheet_hmac" : "server_local_vault",
    serverTime: nowIso
  });
});
app.post("/api/sync/upload-file", requireAuth, async (req, res) => {
  const user = req.authUser;
  const uid = user.immutableUserId;
  const { base64Data, mimeType, fileName } = req.body || {};
  if (!base64Data) {
    res.status(400).json({ ok: false, error: "Missing file payload" });
    return;
  }
  const remote = await callMasterAppsScript("UPLOAD_FILE", uid, {
    base64Data: String(base64Data),
    mimeType: String(mimeType || "image/jpeg"),
    fileName: String(fileName || `slip_${Date.now()}.jpg`)
  });
  if (remote.ok && remote.data) {
    res.json({
      ok: true,
      driveFileId: String(remote.data.driveFileId || ""),
      driveFileUrl: String(remote.data.driveFileUrl || ""),
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
    return;
  }
  pushSystemEvent(uid, "UPLOAD_FILE_DEFERRED", "OK", String(fileName || "slip"));
  res.json({
    ok: false,
    error: "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E1E\u0E37\u0E49\u0E19\u0E17\u0E35\u0E48\u0E40\u0E01\u0E47\u0E1A\u0E2A\u0E25\u0E34\u0E1B\u0E1A\u0E19\u0E04\u0E25\u0E32\u0E27\u0E14\u0E4C \u2014 \u0E23\u0E39\u0E1B\u0E16\u0E39\u0E01\u0E40\u0E01\u0E47\u0E1A\u0E44\u0E27\u0E49\u0E43\u0E19\u0E40\u0E04\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E41\u0E25\u0E49\u0E27"
  });
});
var handleSaveDigestConfig = async (req, res) => {
  const user = req.authUser;
  const {
    enabled,
    email,
    frequency,
    cadence,
    preferredHourLocal,
    includeTopCategories,
    includeSavingsProgress
  } = req.body || {};
  const cleanEmail = String(email || user.email || "").trim().toLowerCase();
  if (enabled && (!cleanEmail || !cleanEmail.includes("@"))) {
    res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E35\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
    return;
  }
  const rawFreq = frequency || cadence;
  const validFreq = rawFreq === "daily" || rawFreq === "weekly" || rawFreq === "monthly" ? rawFreq : "weekly";
  const hourNum = Number(preferredHourLocal);
  const validHour = Number.isFinite(hourNum) ? Math.max(0, Math.min(23, Math.round(hourNum))) : 21;
  user.emailDigest = {
    enabled: Boolean(enabled),
    email: cleanEmail,
    frequency: validFreq,
    cadence: validFreq,
    preferredHourLocal: validHour,
    includeTopCategories: includeTopCategories !== false,
    includeSavingsProgress: includeSavingsProgress !== false,
    lastSentAt: user.emailDigest?.lastSentAt
  };
  pushSystemEvent(
    user.immutableUserId,
    "DIGEST_CONFIG",
    "OK",
    `enabled=${user.emailDigest.enabled} frequency=${validFreq} hour=${validHour}`
  );
  await callMasterAppsScript("UPSERT_USER_META", user.immutableUserId, {
    emailDigestJson: JSON.stringify(user.emailDigest)
  });
  res.json({ ok: true, emailDigest: user.emailDigest });
};
app.post("/api/notifications/digest-config", requireAuth, handleSaveDigestConfig);
app.post("/api/notifications/email-digest", requireAuth, handleSaveDigestConfig);
app.post("/api/notifications/test-digest", requireAuth, async (req, res) => {
  const user = req.authUser;
  const limit = checkRateLimit(`digest:${user.immutableUserId}`, 3, 60 * 60 * 1e3);
  if (!limit.allowed) {
    res.setHeader("Retry-After", String(limit.retryAfterSec));
    res.status(429).json({
      ok: false,
      error: "\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E04\u0E23\u0E1A 3 \u0E04\u0E23\u0E31\u0E49\u0E07\u0E15\u0E48\u0E2D\u0E0A\u0E31\u0E48\u0E27\u0E42\u0E21\u0E07\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E2D\u0E2A\u0E31\u0E01\u0E04\u0E23\u0E39\u0E48\u0E41\u0E25\u0E49\u0E27\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48"
    });
    return;
  }
  const allowedEmails = /* @__PURE__ */ new Set();
  if (user.email) allowedEmails.add(user.email.trim().toLowerCase());
  if (user.emailDigest?.email) allowedEmails.add(user.emailDigest.email.trim().toLowerCase());
  const requestedEmail = String(req.body?.email || "").trim().toLowerCase();
  const targetEmail = requestedEmail && allowedEmails.has(requestedEmail) ? requestedEmail : user.emailDigest?.email || user.email || "";
  if (!targetEmail || !targetEmail.includes("@")) {
    res.status(400).json({
      ok: false,
      error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E1B\u0E25\u0E32\u0E22\u0E17\u0E32\u0E07\u0E43\u0E19\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E01\u0E48\u0E2D\u0E19\u0E2A\u0E48\u0E07\u0E15\u0E31\u0E27\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E17\u0E14\u0E2A\u0E2D\u0E1A"
    });
    return;
  }
  if (requestedEmail && !allowedEmails.has(requestedEmail)) {
    res.status(403).json({
      ok: false,
      error: "\u0E2A\u0E48\u0E07\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E44\u0E14\u0E49\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E35\u0E48\u0E1C\u0E39\u0E01\u0E01\u0E31\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13\u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19"
    });
    return;
  }
  const snapshot = req.body?.snapshot || user.digestSnapshot || {
    monthIncome: 0,
    monthExpense: 0,
    safeToSpendToday: 0,
    streakDays: 0
  };
  const remote = await callMasterAppsScript("SEND_TEST_DIGEST", user.immutableUserId, {
    email: targetEmail,
    nickname: user.nickname,
    snapshot
  });
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (user.emailDigest) {
    user.emailDigest.lastSentAt = nowIso;
  }
  pushSystemEvent(user.immutableUserId, "TEST_DIGEST", "OK", targetEmail);
  if (remote.ok) {
    res.json({
      ok: true,
      delivered: true,
      message: `\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E15\u0E31\u0E27\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E44\u0E1B\u0E17\u0E35\u0E48 ${targetEmail} \u0E41\u0E25\u0E49\u0E27`,
      sentAt: nowIso
    });
    return;
  }
  res.json({
    ok: true,
    delivered: false,
    message: `\u0E40\u0E15\u0E23\u0E35\u0E22\u0E21\u0E15\u0E31\u0E27\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A ${targetEmail} \u0E40\u0E23\u0E35\u0E22\u0E1A\u0E23\u0E49\u0E2D\u0E22\u0E41\u0E25\u0E49\u0E27`,
    previewSummary: {
      to: targetEmail,
      nickname: user.nickname,
      ...snapshot
    },
    sentAt: nowIso
  });
});
app.post("/api/auth/delete-account", requireAuth, async (req, res) => {
  const user = req.authUser;
  const { password, confirmText, reason } = req.body || {};
  if (user.passwordSalt && user.passwordHash) {
    const rawPassword = String(password || "");
    if (!rawPassword) {
      res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E01\u0E32\u0E23\u0E25\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35" });
      return;
    }
    const valid = await verifyPassword(rawPassword, user.passwordSalt, user.passwordHash);
    if (!valid) {
      res.status(401).json({ ok: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07" });
      return;
    }
  } else {
    const cleanConfirm = String(confirmText || "").trim().toLowerCase();
    if (cleanConfirm !== "delete" && cleanConfirm !== user.username.toLowerCase() && cleanConfirm !== `@${user.username.toLowerCase()}`) {
      res.status(400).json({
        ok: false,
        error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E1E\u0E34\u0E21\u0E1E\u0E4C DELETE \u0E2B\u0E23\u0E37\u0E2D\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E01\u0E32\u0E23\u0E25\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35"
      });
      return;
    }
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const cleanReason = String(reason || "").trim().slice(0, 300);
  user.accountDeletion = {
    status: "deleted",
    deletedBy: "self",
    reason: cleanReason || "\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E25\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E14\u0E49\u0E27\u0E22\u0E15\u0E19\u0E40\u0E2D\u0E07",
    requestedAt: nowIso,
    deletedAt: nowIso
  };
  saveLocalVault();
  await persistUserMetaToMasterSheet(user);
  pushSystemEvent(user.immutableUserId, "ACCOUNT_SELF_DELETE", "OK", `username=@${user.username}`);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
app.post("/api/auth/appeal-deletion", requireAuth, async (req, res) => {
  const user = req.authUser;
  if (user.accountDeletion?.status !== "pending_deletion") {
    res.status(400).json({ ok: false, error: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E2D\u0E22\u0E39\u0E48\u0E43\u0E19\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E23\u0E2D\u0E25\u0E1A" });
    return;
  }
  if (await enforceDeletionExpiration(user)) {
    clearSessionCookie(req, res);
    res.status(403).json({
      ok: false,
      error: "\u0E1E\u0E49\u0E19\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E23\u0E30\u0E22\u0E30\u0E40\u0E27\u0E25\u0E32\u0E2D\u0E38\u0E17\u0E18\u0E23\u0E13\u0E4C 15 \u0E27\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E02\u0E2D\u0E01\u0E39\u0E49\u0E04\u0E37\u0E19\u0E1A\u0E31\u0E0D\u0E0A\u0E35"
    });
    return;
  }
  const appealMessage = String(req.body?.appealMessage || "").trim().slice(0, 500);
  if (!appealMessage) {
    res.status(400).json({ ok: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E40\u0E2B\u0E15\u0E38\u0E1C\u0E25\u0E43\u0E19\u0E01\u0E32\u0E23\u0E2D\u0E38\u0E17\u0E18\u0E23\u0E13\u0E4C" });
    return;
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  user.accountDeletion = {
    ...user.accountDeletion,
    appealedAt: nowIso,
    appealMessage
  };
  saveLocalVault();
  await persistUserMetaToMasterSheet(user);
  pushSystemEvent(
    user.immutableUserId,
    "ACCOUNT_APPEAL",
    "OK",
    appealMessage.slice(0, 120)
  );
  res.json({ ok: true, user: toSafeSessionUser(user) });
});
app.post("/api/admin/users/:userId/delete", requireAdmin, async (req, res) => {
  const targetUid = String(req.params.userId || "").trim();
  if (!targetUid) {
    res.status(400).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49" });
    return;
  }
  if (targetUid === req.authUser.immutableUserId) {
    res.status(400).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E25\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E17\u0E35\u0E48\u0E01\u0E33\u0E25\u0E31\u0E07\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E2D\u0E22\u0E39\u0E48\u0E44\u0E14\u0E49" });
    return;
  }
  let target = vault.users[targetUid];
  if (!target && isMasterSheetConfigured()) {
    target = await fetchUserFromMasterSheet({ uid: targetUid });
  }
  if (!target) {
    res.status(404).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E19\u0E35\u0E49" });
    return;
  }
  const cleanReason = String(req.body?.reason || "").trim().slice(0, 300);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const scheduledDeleteAt = new Date(nowMs + 15 * 24 * 60 * 60 * 1e3).toISOString();
  target.accountDeletion = {
    status: "pending_deletion",
    deletedBy: "admin",
    reason: cleanReason || "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E25\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35 (\u0E21\u0E35\u0E1C\u0E25\u0E43\u0E19 15 \u0E27\u0E31\u0E19)",
    requestedAt: nowIso,
    scheduledDeleteAt
  };
  saveLocalVault();
  await persistUserMetaToMasterSheet(target);
  pushSystemEvent(
    targetUid,
    "ADMIN_SCHEDULE_DELETE",
    "OK",
    `by=@${req.authUser.username}`
  );
  res.json({ ok: true, accountDeletion: target.accountDeletion });
});
app.post("/api/admin/users/:userId/restore", requireAdmin, async (req, res) => {
  const targetUid = String(req.params.userId || "").trim();
  if (!targetUid) {
    res.status(400).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49" });
    return;
  }
  let target = vault.users[targetUid];
  if (!target && isMasterSheetConfigured()) {
    target = await fetchUserFromMasterSheet({ uid: targetUid });
  }
  if (!target) {
    res.status(404).json({ ok: false, error: "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E19\u0E35\u0E49" });
    return;
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  target.accountDeletion = {
    status: "active",
    restoredAt: nowIso,
    restoredBy: req.authUser.username
  };
  saveLocalVault();
  await persistUserMetaToMasterSheet(target);
  pushSystemEvent(
    targetUid,
    "ADMIN_RESTORE_ACCOUNT",
    "OK",
    `by=@${req.authUser.username}`
  );
  res.json({ ok: true, accountDeletion: target.accountDeletion });
});
app.get("/api/admin/telemetry", requireAdmin, async (_req, res) => {
  const remote = await callMasterAppsScript("ADMIN_TELEMETRY", "admin", {});
  const nowMs = Date.now();
  const allUsers = Object.values(vault.users);
  for (const u of allUsers) {
    await enforceDeletionExpiration(u);
  }
  let activeTodayUsers = 0;
  let active7dUsers = 0;
  let totalChars = 0;
  const localUsers = allUsers.map((u) => {
    const stats = vault.userMetaStats[u.immutableUserId] || {
      chunkCount: 0,
      payloadChars: 0,
      txCount: 0
    };
    totalChars += stats.payloadChars;
    if (u.lastSyncAt) {
      const syncMs = Date.parse(u.lastSyncAt);
      if (!Number.isNaN(syncMs)) {
        if (nowMs - syncMs <= 24 * 3600 * 1e3) activeTodayUsers += 1;
        if (nowMs - syncMs <= 7 * 24 * 3600 * 1e3) active7dUsers += 1;
      }
    }
    const userSyncCount = vault.systemEvents.filter(
      (e) => e.userId === u.immutableUserId && e.action.includes("PUSH")
    ).length;
    const lastChunk = vault.userTabs[`User_${u.immutableUserId}`]?.[0];
    return {
      immutableUserId: u.immutableUserId,
      username: u.username,
      displayName: u.nickname,
      authProvider: u.providers.join(", "),
      role: u.role,
      lastDevice: lastChunk?.updated_by_device || "Web",
      lastSyncAt: u.lastSyncAt || u.createdAt,
      syncCount: userSyncCount,
      txCount: stats.txCount,
      chunkCount: stats.chunkCount,
      emailDigestEnabled: Boolean(u.emailDigest?.enabled),
      accountDeletion: u.accountDeletion
    };
  });
  const totalSyncSuccess = vault.systemEvents.filter((e) => e.status === "OK").length;
  const totalSyncError = vault.systemEvents.filter((e) => e.status === "ERR").length;
  const userById = new Map(allUsers.map((u) => [u.immutableUserId, u.username]));
  const recentAudit = vault.systemEvents.slice(0, 60).map((e) => ({
    id: e.id,
    timestamp: e.timestamp,
    immutableUserId: e.userId,
    username: userById.get(e.userId),
    action: e.action,
    status: e.status === "OK" ? "ok" : "error",
    rttMs: 38,
    detail: e.detail
  }));
  if (remote.ok && remote.data) {
    const rawRemoteUsers = Array.isArray(remote.data.users) ? remote.data.users : [];
    if (isMasterSheetConfigured() && rawRemoteUsers.length > 0) {
      const missingUids = rawRemoteUsers.map((ru) => String(ru.userId || "")).filter((uid) => uid && !vault.users[uid]);
      if (missingUids.length > 0) {
        await Promise.all(
          missingUids.slice(0, 30).map((uid) => fetchUserFromMasterSheet({ uid }))
        );
      }
      for (const u of Object.values(vault.users)) {
        await enforceDeletionExpiration(u);
      }
    }
    const remoteUserList = rawRemoteUsers.length > 0 ? rawRemoteUsers.map((ru) => {
      const uid = String(ru.userId || "");
      const cached = vault.users[uid];
      return {
        immutableUserId: uid,
        username: String(ru.username || ""),
        displayName: String(ru.nickname || ru.username || ""),
        authProvider: String(ru.authProviders || "username"),
        role: ru.role === "admin" ? "admin" : "user",
        lastDevice: "Web",
        lastSyncAt: String(ru.lastSyncAt || ru.createdAt || ""),
        syncCount: Number(ru.chunkCount || 0),
        txCount: Number(ru.txCount || 0),
        chunkCount: Number(ru.chunkCount || 0),
        emailDigestEnabled: Boolean(ru.emailDigestEnabled),
        accountDeletion: cached?.accountDeletion
      };
    }) : localUsers;
    const remoteEvents = Array.isArray(remote.data.recentEvents) ? remote.data.recentEvents.map((ev) => ({
      id: String(ev.id || ""),
      timestamp: String(ev.timestamp || ""),
      immutableUserId: String(ev.userId || ""),
      username: remoteUserList.find((u) => u.immutableUserId === String(ev.userId || ""))?.username,
      action: String(ev.action || ""),
      status: String(ev.status || "OK") === "OK" ? "ok" : "error",
      rttMs: 120,
      detail: String(ev.detail || "")
    })) : recentAudit;
    const flowSource = remoteEvents.map((ev) => ({
      id: ev.id,
      timestamp: ev.timestamp,
      userId: ev.immutableUserId,
      action: ev.action,
      status: ev.status === "ok" ? "OK" : "ERR",
      detail: ev.detail || ""
    }));
    res.json({
      ok: true,
      telemetry: {
        totalUsers: Number(remote.data.totalUsers ?? remoteUserList.length),
        activeTodayUsers: Number(remote.data.activeUsers24h ?? activeTodayUsers),
        active7dUsers: Number(remote.data.activeUsers7d ?? active7dUsers),
        totalSyncSuccess: Math.max(
          totalSyncSuccess,
          flowSource.filter((e) => e.status === "OK").length
        ),
        totalSyncError: Math.max(
          totalSyncError,
          flowSource.filter((e) => e.status === "ERR").length
        ),
        avgLatencyMs: 145,
        totalPayloadKB: Number(remote.data.estimatedStorageKB ?? Math.round(totalChars / 1024)),
        backendMode: "master_sheet_hmac",
        hourlyFlow: buildHourlyFlow(flowSource.length > 0 ? flowSource : vault.systemEvents),
        users: remoteUserList,
        recentAudit: remoteEvents
      }
    });
    return;
  }
  res.json({
    ok: true,
    telemetry: {
      totalUsers: allUsers.length,
      activeTodayUsers,
      active7dUsers,
      totalSyncSuccess,
      totalSyncError,
      avgLatencyMs: 38,
      totalPayloadKB: Math.round(totalChars / 1024),
      backendMode: "server_local_vault",
      hourlyFlow: buildHourlyFlow(vault.systemEvents),
      users: localUsers,
      recentAudit
    }
  });
});
app.get("/api/dev/export-project-zip", async (req, res) => {
  const user = await resolveAuthUser(req);
  const allowed = user?.role === "admin" || !IS_PROD && isLocalhostRequest(req);
  if (!allowed) {
    res.status(403).json({ ok: false, error: "\u0E2A\u0E07\u0E27\u0E19\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E2B\u0E23\u0E37\u0E2D\u0E40\u0E04\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E1E\u0E31\u0E12\u0E19\u0E32\u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19" });
    return;
  }
  try {
    const rootDir = path.resolve(process.cwd());
    const JSZipCtor = typeof JSZip === "function" ? JSZip : JSZip.default;
    const zip = new JSZipCtor();
    const allowedTopFiles = [
      "index.html",
      "package.json",
      "vite.config.ts",
      "tsconfig.json",
      "server.ts",
      "vercel.json",
      ".gitignore",
      ".env.example",
      "metadata.json",
      "firebase-applet-config.json"
    ];
    for (const rel of allowedTopFiles) {
      const full = path.resolve(rootDir, rel);
      if (!full.startsWith(rootDir + path.sep)) continue;
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        zip.file(rel, fs.readFileSync(full));
      }
    }
    const addDirSafe = (dirAbs, zipPrefix) => {
      if (!dirAbs.startsWith(rootDir + path.sep) || !fs.existsSync(dirAbs)) return;
      const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
      for (const entry of entries) {
        const name = entry.name;
        if (name.startsWith(".env") || name === "node_modules" || name === "dist" || name === ".data" || name === ".git") {
          continue;
        }
        const full = path.resolve(dirAbs, name);
        if (!full.startsWith(rootDir + path.sep)) continue;
        const relZip = `${zipPrefix}/${name}`;
        if (entry.isDirectory()) {
          addDirSafe(full, relZip);
        } else if (entry.isFile()) {
          zip.file(relZip, fs.readFileSync(full));
        }
      }
    };
    addDirSafe(path.resolve(rootDir, "src"), "src");
    addDirSafe(path.resolve(rootDir, "api"), "api");
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="jodngoen-project.zip"');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E2A\u0E23\u0E49\u0E32\u0E07\u0E44\u0E1F\u0E25\u0E4C ZIP \u0E44\u0E14\u0E49"
    });
  }
});
var apiApp_default = app;
export {
  IS_PROD,
  IS_VERCEL,
  app,
  apiApp_default as default
};
