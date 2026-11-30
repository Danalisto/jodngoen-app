import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Cloud,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { AuthUserSession } from '../types/sync';
import {
  isPopupGoogleOAuthAvailable,
  loginWithUsername,
  registerWithUsername,
  sendEmailOtpCode,
  signInWithGoogleManagedAccount,
  verifyEmailOtpAndSignIn,
} from '../services/authService';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (session: AuthUserSession) => void;
  initialRegisterMode?: boolean;
}

type AuthTab = 'username' | 'email_otp' | 'google';

export function AuthModal({
  isOpen,
  onClose,
  onAuthenticated,
  initialRegisterMode = false,
}: AuthModalProps) {
  const [tab, setTab] = useState<AuthTab>('username');
  const [isRegisterMode, setIsRegisterMode] = useState(initialRegisterMode);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Free 6-Digit Email / Gmail OTP
  const [emailInput, setEmailInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpChallenge, setOtpChallenge] = useState<string | undefined>(undefined);
  const [otpInfoMsg, setOtpInfoMsg] = useState<string | null>(null);
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTab('username');
    setIsRegisterMode(initialRegisterMode);
    setErrorMsg(null);
  }, [isOpen, initialRegisterMode]);

  if (!isOpen) return null;

  const canUseGooglePopup = isPopupGoogleOAuthAvailable();

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const session = isRegisterMode
        ? await registerWithUsername({
            displayName: displayName.trim() || username.trim(),
            username: username.trim(),
            password,
          })
        : await loginWithUsername({
            username: username.trim(),
            password,
          });
      onAuthenticated(session);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบได้');
    } finally {
      setLoading(false);
    }
  };

  const handleGooglePopupLogin = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const session = await signInWithGoogleManagedAccount();
      onAuthenticated(session);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'GOOGLE_POPUP_UNAVAILABLE') {
        setOtpInfoMsg('กรอกอีเมล Gmail ของคุณด้านล่างเพื่อรับรหัส 6 หลักเข้าใช้งานทันที');
      } else {
        setErrorMsg(msg || 'เชื่อมต่อบัญชี Google ไม่สำเร็จ กรุณากรอกอีเมลรับรหัส 6 หลักด้านล่าง');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSendEmailOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('กรุณากรอกอีเมลให้ถูกต้อง');
      return;
    }
    setErrorMsg(null);
    setOtpInfoMsg(null);
    setLoading(true);
    try {
      const res = await sendEmailOtpCode(cleanEmail);
      setOtpSent(true);
      setOtpChallenge(res.otpChallenge);
      setOtpInfoMsg(res.message || `ส่งรหัสยืนยัน 6 หลักไปที่ ${cleanEmail} แล้ว`);
      setDevPreviewCode(res.devPreviewCode ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const session = await verifyEmailOtpAndSignIn({
        email: emailInput.trim().toLowerCase(),
        otpCode: otpCode.trim(),
        otpChallenge,
        displayName: displayName.trim() || undefined,
      });
      onAuthenticated(session);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'รหัสยืนยันไม่ถูกต้องหรือหมดอายุ');
    } finally {
      setLoading(false);
    }
  };

  const renderEmailOtpFlow = (isGoogleStyled: boolean) => (
    <div className="space-y-3">
      {isGoogleStyled && canUseGooglePopup && !otpSent && (
        <>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGooglePopupLogin()}
            className="w-full h-11 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            เปิดหน้าต่างล็อกอิน Google
          </button>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <div className="h-px flex-1 bg-slate-200 dark:bg-zinc-800" />
            <span>หรือเข้าด้วยอีเมล Google โดยตรง</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-zinc-800" />
          </div>
        </>
      )}

      {!otpSent ? (
        <form onSubmit={(e) => void handleSendEmailOtp(e)} className="space-y-3">
          {isGoogleStyled && (
            <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50 text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
              กรอกอีเมล <strong className="text-emerald-700 dark:text-emerald-300">Gmail / Google</strong> ของคุณ ระบบจะส่งรหัสยืนยัน 6 หลักเข้ากล่องจดหมายทันที (ไม่ต้องเปิดป๊อปอัป และใช้ได้ทุกอุปกรณ์)
            </div>
          )}
          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              {isGoogleStyled ? 'อีเมล Google / Gmail' : 'อีเมลของคุณ'}
            </label>
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={isGoogleStyled ? 'yourname@gmail.com' : 'you@example.com'}
              autoCapitalize="none"
              className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              ชื่อเล่น (สำหรับเข้าใช้งานครั้งแรก · ไม่บังคับ)
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="เช่น มิ้นท์"
              className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !emailInput.trim().includes('@')}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            {isGoogleStyled ? 'รับรหัสเข้าใช้งานทาง Gmail' : 'ส่งรหัสยืนยัน 6 หลัก'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerifyEmailOtp} className="space-y-3">
          {otpInfoMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300">
              {otpInfoMsg}
            </div>
          )}

          {devPreviewCode && (
            <button
              type="button"
              onClick={() => setOtpCode(devPreviewCode)}
              className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-700/60 text-xs font-bold text-amber-800 dark:text-amber-300 transition-colors"
            >
              รหัสทดสอบบนเครื่อง: {devPreviewCode} · แตะเพื่อกรอก
            </button>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              รหัสยืนยัน 6 หลักจากอีเมล {emailInput}
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm tracking-widest text-center font-bold text-slate-900 dark:text-zinc-100 tabular-nums"
            />
          </div>

          <button
            type="submit"
            disabled={loading || otpCode.trim().length < 6}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? 'กำลังตรวจสอบ...' : 'ยืนยันและดึงข้อมูลทันที'}
          </button>

          <div className="flex items-center justify-between text-xs pt-0.5">
            <button
              type="button"
              onClick={() => {
                setOtpSent(false);
                setOtpCode('');
                setOtpChallenge(undefined);
                setDevPreviewCode(null);
                setErrorMsg(null);
              }}
              className="text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              เปลี่ยนอีเมล
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleSendEmailOtp()}
              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              ส่งรหัสใหม่
            </button>
          </div>
        </form>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                บัญชีจดเงิน · ซิงก์ข้ามเครื่อง
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                เข้าสู่ระบบเพื่อดึงข้อมูลเดิม หรือสมัครใหม่ฟรี
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Zero-Billing Channels */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-zinc-900">
            {[
              { id: 'username' as const, label: 'ชื่อผู้ใช้', icon: UserPlus },
              { id: 'google' as const, label: 'Google / Gmail', icon: Sparkles },
              { id: 'email_otp' as const, label: 'อีเมลอื่น', icon: Mail },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setErrorMsg(null);
                  }}
                  className={`h-9 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* TAB 1: @username + Password */}
          {tab === 'username' && (
            <form onSubmit={handleUsernameSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100/80 dark:bg-zinc-900/80 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(false);
                    setErrorMsg(null);
                  }}
                  className={`h-8 rounded-lg font-bold transition-colors ${
                    !isRegisterMode
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  มีบัญชีแล้ว (เข้าสู่ระบบ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(true);
                    setErrorMsg(null);
                  }}
                  className={`h-8 rounded-lg font-bold transition-colors ${
                    isRegisterMode
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  สมัครบัญชีใหม่
                </button>
              </div>

              {isRegisterMode && (
                <div>
                  <label className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    ชื่อเล่น
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="เช่น มิ้นท์"
                    className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  ชื่อผู้ใช้
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="เช่น mint_daily"
                  autoCapitalize="none"
                  className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                {isRegisterMode ? 'สร้างบัญชีและเปิดซิงก์' : 'เข้าสู่ระบบและดึงข้อมูล'}
              </button>
            </form>
          )}

          {/* TAB 2: Google / Gmail (Zero Firebase Domain Error!) */}
          {tab === 'google' && renderEmailOtpFlow(true)}

          {/* TAB 3: Other Email OTP */}
          {tab === 'email_otp' && renderEmailOtpFlow(false)}

          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400 dark:text-zinc-500 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>ข้อมูลของคุณเก็บแยกเป็นส่วนตัว 100%</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
