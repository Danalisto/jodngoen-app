import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Cloud,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  Settings,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { AuthUserSession } from '../types/sync';
import { loginWithUsername, registerWithUsername } from '../services/authService';

interface PostSetupAccountModalProps {
  isOpen: boolean;
  defaultDisplayName?: string;
  onAuthenticated: (session: AuthUserSession, mode: 'register' | 'login') => void;
  onSkipForNow: () => void;
}

function normalizeUsernameInput(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '');
}

/**
 * Prompt shown immediately after first-time setup finishes so users create a
 * unique username & password right away for cross-device cloud sync instead of
 * storing everything only in local device storage.
 */
export function PostSetupAccountModal({
  isOpen,
  defaultDisplayName = '',
  onAuthenticated,
  onSkipForNow,
}: PostSetupAccountModalProps) {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const cleanUsername = normalizeUsernameInput(username);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (cleanUsername.length < 3) {
      setErrorMsg('กรุณาตั้งชื่อผู้ใช้ (Username) อย่างน้อย 3 ตัวอักษร (ใช้ a-z, 0-9, _, ., -)');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
      return;
    }

    setLoading(true);
    try {
      const session =
        mode === 'register'
          ? await registerWithUsername({
              displayName: defaultDisplayName.trim() || cleanUsername,
              username: cleanUsername,
              password,
            })
          : await loginWithUsername({
              username: cleanUsername,
              password,
            });
      onAuthenticated(session, mode);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : mode === 'register'
            ? 'ไม่สามารถสร้างบัญชีได้ กรุณาลองใหม่'
            : 'ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="ตั้งชื่อผู้ใช้และรหัสผ่านเพื่อซิงก์ข้อมูล"
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131316] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden max-h-[94dvh] flex flex-col"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3.5 border-b border-slate-100 dark:border-zinc-800 bg-gradient-to-br from-emerald-50/80 via-white to-teal-50/50 dark:from-emerald-950/30 dark:via-[#131316] dark:to-zinc-900">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                ตั้งค่าเสร็จสิ้น • ขั้นตอนสุดท้าย
              </span>
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                {mode === 'register'
                  ? 'ตั้ง Username & Password เพื่อซิงก์ทุกอุปกรณ์'
                  : 'เข้าสู่ระบบบัญชีเดิมของคุณ'}
              </h2>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Persuasive Sync Strategy Benefits */}
          {mode === 'register' && (
            <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50 space-y-2">
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                ทำไมควรตั้งบัญชีตอนนี้เลย?
              </p>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300">
                <li className="flex items-start gap-2">
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>ซิงก์ข้อมูลได้ทุกอุปกรณ์</strong> เปิดดูและจดต่อได้ทั้งมือถือ แท็บเล็ต และคอมพิวเตอร์
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <HardDrive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>ประหยัดพื้นที่โทรศัพท์</strong> ไม่ต้องแบกข้อมูลทั้งหมดไว้ในเครื่องอย่างเดียว และไม่หายเมื่อเปลี่ยนเครื่อง
                  </span>
                </li>
              </ul>
            </div>
          )}

          {/* Register / Login toggle */}
          <div className="flex rounded-xl bg-slate-100 dark:bg-zinc-900 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`flex-1 h-8 rounded-lg transition-colors ${
                mode === 'register'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              สร้างบัญชีใหม่
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`flex-1 h-8 rounded-lg transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              มีบัญชีอยู่แล้ว
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                ชื่อผู้ใช้ (Username){' '}
                {mode === 'register' && (
                  <span className="text-emerald-700 dark:text-emerald-400 font-normal">
                    *ห้ามซ้ำกับผู้อื่น
                  </span>
                )}
              </label>
              <input
                type="text"
                required
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="เช่น somchai99 (อย่างน้อย 3 ตัวอักษร)"
                autoCapitalize="none"
                autoCorrect="off"
                className="mt-1 w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
              />
              {mode === 'register' && (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                  ใช้ตัวอักษรภาษาอังกฤษ a-z, ตัวเลข 0-9, _ หรือ . (ระบบจะเช็กชื่อซ้ำให้อัตโนมัติ)
                </p>
              )}
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                รหัสผ่าน (Password)
              </label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="อย่างน้อย 6 ตัวอักษร"
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs font-medium text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 transition-colors"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : mode === 'register' ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              {mode === 'register' ? 'สร้างบัญชีและซิงก์ข้อมูลทันที' : 'เข้าสู่ระบบและซิงก์ข้อมูล'}
            </button>
          </form>

          {/* Settings reminder */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 flex items-start gap-2 text-[11px] text-slate-600 dark:text-zinc-400 leading-relaxed">
            <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0 mt-0.5" />
            <span>
              คุณสามารถเข้าไปดูชื่อผู้ใช้ แก้ไข หรือจัดการการซิงก์ได้ในภายหลังที่เมนู{' '}
              <strong className="text-slate-800 dark:text-zinc-200">การตั้งค่า</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={onSkipForNow}
            disabled={loading}
            className="w-full py-2 text-xs font-medium text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
          >
            ข้ามไปก่อน (เก็บข้อมูลเฉพาะในเครื่องนี้ชั่วคราว)
          </button>
        </div>
      </motion.div>
    </div>
  );
}
