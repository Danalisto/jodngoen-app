import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Delete, Lock, ShieldCheck, X } from 'lucide-react';

interface PinLockModalProps {
  isOpen: boolean;
  title?: string;
  subtitle?: string;
  pinLength?: 4 | 6;
  allowCancel?: boolean;
  onVerify: (pin: string) => Promise<boolean>;
  onSuccess: () => void;
  onCancel?: () => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;
const LOCKOUT_KEY = 'jodngoen_pin_lockout_until';

function readLockoutRemaining(): number {
  try {
    const raw = sessionStorage.getItem(LOCKOUT_KEY);
    if (!raw) return 0;
    const until = Number(raw);
    if (!Number.isFinite(until)) return 0;
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  } catch {
    return 0;
  }
}

export function PinLockModal({
  isOpen,
  title = 'ยืนยันรหัส PIN',
  subtitle = 'กรอกรหัสผ่านเพื่อปลดล็อกข้อมูล',
  pinLength = 4,
  allowCancel = true,
  onVerify,
  onSuccess,
  onCancel,
}: PinLockModalProps) {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [cooldownSec, setCooldownSec] = useState<number>(() => readLockoutRemaining());

  useEffect(() => {
    if (isOpen) {
      setDigits('');
      setError(null);
      setChecking(false);
      setCooldownSec(readLockoutRemaining());
    }
  }, [isOpen]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => {
        if (prev <= 1) {
          try {
            sessionStorage.removeItem(LOCKOUT_KEY);
          } catch {
            // ignore
          }
          setFailedCount(0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const handlePress = async (num: string) => {
    if (checking || cooldownSec > 0 || digits.length >= pinLength) return;
    const next = digits + num;
    setDigits(next);
    setError(null);

    if (next.length === pinLength) {
      setChecking(true);
      try {
        const ok = await onVerify(next);
        if (ok) {
          setFailedCount(0);
          try {
            sessionStorage.removeItem(LOCKOUT_KEY);
          } catch {
            // ignore
          }
          onSuccess();
          setDigits('');
        } else {
          const nextFailed = failedCount + 1;
          setFailedCount(nextFailed);
          setDigits('');
          if (nextFailed >= MAX_ATTEMPTS) {
            const until = Date.now() + COOLDOWN_SECONDS * 1000;
            try {
              sessionStorage.setItem(LOCKOUT_KEY, String(until));
            } catch {
              // ignore
            }
            setCooldownSec(COOLDOWN_SECONDS);
            setError(`กรอกผิดเกิน ${MAX_ATTEMPTS} ครั้ง กรุณารอ ${COOLDOWN_SECONDS} วินาที`);
          } else {
            setError(`รหัส PIN ไม่ถูกต้อง (เหลือโอกาสอีก ${MAX_ATTEMPTS - nextFailed} ครั้ง)`);
          }
        }
      } finally {
        setChecking(false);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/75 backdrop-blur-md p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="w-full max-w-xs bg-white dark:bg-[#141418] rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 sm:p-6 text-center space-y-5 relative"
      >
        {allowCancel && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
            aria-label="ยกเลิก"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="space-y-1.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">{subtitle}</p>
        </div>

        {/* Dots */}
        <div className="flex items-center justify-center gap-3 py-1">
          {Array.from({ length: pinLength }).map((_, idx) => (
            <span
              key={idx}
              className={`w-3.5 h-3.5 rounded-full transition-all ${
                idx < digits.length
                  ? 'bg-emerald-600 scale-110'
                  : 'bg-slate-200 dark:bg-zinc-700'
              }`}
            />
          ))}
        </div>

        {cooldownSec > 0 ? (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
            กรุณารออีก {cooldownSec} วินาทีก่อนลองใหม่
          </p>
        ) : error ? (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>
        ) : null}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5 max-w-[240px] mx-auto">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
            <button
              key={n}
              type="button"
              disabled={cooldownSec > 0 || checking}
              onClick={() => void handlePress(n)}
              className="h-13 rounded-2xl bg-slate-50 dark:bg-zinc-900 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 disabled:opacity-40 border border-slate-200/80 dark:border-zinc-800 text-lg font-bold text-slate-900 dark:text-zinc-100 active:scale-95 transition-all"
            >
              {n}
            </button>
          ))}
          <div />
          <button
            type="button"
            disabled={cooldownSec > 0 || checking}
            onClick={() => void handlePress('0')}
            className="h-13 rounded-2xl bg-slate-50 dark:bg-zinc-900 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 disabled:opacity-40 border border-slate-200/80 dark:border-zinc-800 text-lg font-bold text-slate-900 dark:text-zinc-100 active:scale-95 transition-all"
          >
            0
          </button>
          <button
            type="button"
            disabled={cooldownSec > 0 || checking}
            onClick={() => setDigits((d) => d.slice(0, -1))}
            className="h-13 rounded-2xl bg-slate-100 dark:bg-zinc-800 disabled:opacity-40 text-slate-600 dark:text-zinc-300 flex items-center justify-center active:scale-95 transition-all"
            aria-label="ลบตัวเลข"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <div className="text-xs text-slate-400 dark:text-zinc-500 inline-flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>เก็บไว้ในเครื่องนี้เท่านั้น</span>
        </div>
      </motion.div>
    </div>
  );
}
