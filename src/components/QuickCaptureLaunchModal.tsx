import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CornerDownLeft,
  ListChecks,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { CategoryConfig, PaymentCard, PresetItem, Transaction } from '../types/finance';
import { AppThemeId } from '../types/sync';
import { formatBaht, getTodayISO } from '../utils/format';
import { parseSingleShorthand } from '../utils/parser';
import {
  ContextualSmartChip,
  generateMicroRewardMessage,
  getTimeOfDaySmartChips,
} from '../engines/streakNudgeEngine';
import { getAppThemeMeta } from './ThemePickerBar';

interface QuickCaptureLaunchModalProps {
  isOpen: boolean;
  userName?: string;
  themeId?: AppThemeId;
  instantCaptureEnabled: boolean;
  categories: CategoryConfig[];
  presets: PresetItem[];
  cards?: PaymentCard[];
  currentStreak?: number;
  isNoSpendToday?: boolean;
  safeToSpendToday?: number;
  lockedSavings?: number;
  onMarkNoSpendDay?: () => void;
  onClose: () => void;
  onToggleInstantCapture: (enabled: boolean) => void;
  onOpenDetailedForm: (draftText?: string, paymentMethodId?: string) => void;
  onAddTransactions: (
    entries: Array<Omit<Transaction, 'id' | 'updatedAt'>>,
    options?: { toastLabel?: string }
  ) => void;
}

export function QuickCaptureLaunchModal({
  isOpen,
  themeId = 'minimal',
  categories,
  presets,
  cards = [],
  currentStreak = 0,
  isNoSpendToday = false,
  safeToSpendToday = 0,
  lockedSavings = 0,
  onMarkNoSpendDay,
  onClose,
  onOpenDetailedForm,
  onAddTransactions,
}: QuickCaptureLaunchModalProps) {
  const [text, setText] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const [microReward, setMicroReward] = useState<string | null>(null);
  const [keepOpenAfterSave, setKeepOpenAfterSave] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const todayISO = getTodayISO();
  const themeMeta = getAppThemeMeta(themeId);

  const timeChips = useMemo(() => getTimeOfDaySmartChips(presets), [presets]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const preview = useMemo(() => {
    if (!text.trim()) return null;
    return parseSingleShorthand(text, todayISO, categories);
  }, [text, todayISO, categories]);

  useEffect(() => {
    if (!isOpen) return;
    setMicroReward(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const submitEntry = (closeAfter: boolean) => {
    if (!preview) return;
    onAddTransactions(
      [
        {
          date: preview.date,
          type: preview.type,
          category: preview.category,
          title: preview.title,
          amount: preview.amount,
          note: preview.note,
          paymentMethodId: paymentMethodId || undefined,
        },
      ],
      {
        toastLabel: `บันทึก ${preview.title} ${formatBaht(preview.amount)} แล้ว`,
      }
    );
    setText('');
    setSavedCount((c) => c + 1);
    setMicroReward(
      generateMicroRewardMessage({
        title: preview.title,
        amount: preview.amount,
        safeToSpendToday: Math.max(
          0,
          safeToSpendToday - (preview.type === 'expense' ? preview.amount : 0)
        ),
        lockedSavings,
        currentStreak: Math.max(1, currentStreak),
      })
    );
    if (closeAfter) {
      onClose();
    } else {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitEntry(!keepOpenAfterSave);
  };

  const handleSmartChipTap = (chip: ContextualSmartChip) => {
    onAddTransactions(
      [
        {
          date: todayISO,
          type: 'expense',
          category: chip.category,
          title: chip.title,
          amount: chip.amount,
          paymentMethodId: paymentMethodId || undefined,
        },
      ],
      {
        toastLabel: `บันทึก ${chip.emoji} ${chip.title} ${formatBaht(chip.amount)} แล้ว`,
      }
    );
    setSavedCount((c) => c + 1);
    setMicroReward(
      generateMicroRewardMessage({
        title: chip.title,
        amount: chip.amount,
        safeToSpendToday: Math.max(0, safeToSpendToday - chip.amount),
        lockedSavings,
        currentStreak: Math.max(1, currentStreak),
      })
    );
  };

  const handleNoSpendTap = () => {
    if (!onMarkNoSpendDay) return;
    onMarkNoSpendDay();
    setMicroReward(
      generateMicroRewardMessage({
        safeToSpendToday,
        lockedSavings,
        currentStreak: Math.max(1, currentStreak + (isNoSpendToday ? 0 : 1)),
        isNoSpendDay: true,
      })
    );
  };

  const previewCat = preview ? categoryMap.get(preview.category) : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 dark:bg-black/72 backdrop-blur-xs sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="จดด่วนวันนี้"
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141418] border border-slate-200/90 dark:border-zinc-800 shadow-2xl overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-0"
      >
        <div className="sm:hidden pt-2 pb-0.5 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Compact Header */}
        <div className="px-4 sm:px-5 pt-3 sm:pt-4 pb-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl app-accent-soft flex items-center justify-center text-lg shrink-0">
              <span aria-hidden="true">{themeMeta.mascot}</span>
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100 truncate">
                จดด่วนวันนี้
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                วันนี้ใช้ได้ {formatBaht(safeToSpendToday)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-4 sm:px-5 pb-4 space-y-3.5">
          <form onSubmit={handleFormSubmit} className="space-y-2.5">
            <div className="relative">
              <input
                ref={inputRef}
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder='เช่น กาแฟ 55, ข้าว 65, โอนเข้า +2000'
                className="w-full h-12 pl-4 pr-12 rounded-2xl border border-slate-200 dark:border-zinc-700 bg-slate-50/80 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-slate-900/20 dark:focus:ring-zinc-100/25"
              />
              <button
                type="submit"
                disabled={!preview}
                aria-label="บันทึก"
                className="absolute right-1.5 top-1.5 w-9 h-9 rounded-xl app-accent-btn disabled:opacity-35 flex items-center justify-center transition-all active:scale-95"
              >
                <CornerDownLeft className="w-4 h-4" />
              </button>
            </div>

            {/* Live Instant Parse Preview or Micro-Reward */}
            {preview ? (
              <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900/90 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: previewCat?.color ?? '#94A3B8' }}
                  />
                  <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                    {preview.title}
                  </span>
                  <span className="text-slate-400 dark:text-zinc-500 shrink-0">
                    · {previewCat?.name ?? preview.category}
                  </span>
                </div>
                <span
                  className={`font-bold tabular-nums shrink-0 ${
                    preview.type === 'income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-zinc-100'
                  }`}
                >
                  {preview.type === 'income' ? '+' : '-'}
                  {formatBaht(preview.amount)}
                </span>
              </div>
            ) : microReward ? (
              <div className="px-3 py-2 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{microReward}</span>
              </div>
            ) : savedCount > 0 ? (
              <div className="px-3 py-2 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>บันทึกแล้ว {savedCount} รายการ</span>
              </div>
            ) : null}

            {preview && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => submitEntry(false)}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-800 dark:text-zinc-200"
                >
                  บันทึกแล้วจดต่อ
                </button>
                <button
                  type="button"
                  onClick={() => submitEntry(true)}
                  className="h-10 px-3 rounded-xl app-accent-btn text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  บันทึก
                </button>
              </div>
            )}
          </form>

          {/* Simple Account / Card Selector */}
          {cards.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                {preview?.type === 'income'
                  ? 'ได้รับเงินเข้าบัญชี / บัตร'
                  : preview?.type === 'expense'
                  ? 'หักเงินจากบัญชี / บัตร'
                  : 'บัญชี / บัตรที่ใช้'}
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
                <button
                  type="button"
                  onClick={() => setPaymentMethodId('')}
                  className={`h-8 px-2.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                    !paymentMethodId
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                      : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  ไม่ระบุบัญชี
                </button>
                {cards.map((card) => {
                  const active = paymentMethodId === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setPaymentMethodId(card.id)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: card.color }}
                      />
                      {card.nickname}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Time-of-Day Chips */}
          {timeChips.chips.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  จดด่วน{timeChips.periodLabel}
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={keepOpenAfterSave}
                    onChange={(e) => setKeepOpenAfterSave(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-slate-900 dark:accent-zinc-100"
                  />
                  <span>จดต่อ</span>
                </label>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
                {timeChips.chips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleSmartChipTap(chip)}
                    className="shrink-0 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/70 hover:bg-slate-100 dark:hover:bg-zinc-800 active:scale-95 transition-all inline-flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-zinc-200 whitespace-nowrap"
                  >
                    <span>{chip.emoji}</span>
                    <span>{chip.title}</span>
                    <span className="tabular-nums text-xs text-slate-500 dark:text-zinc-400">
                      {chip.amount}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Compact 2-Col Action Row (40px height) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenDetailedForm(text.trim() || undefined, paymentMethodId || undefined)
              }
              className="h-10 px-3 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <ListChecks className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
              <span>แนบสลิป / หารบิล</span>
            </button>

            {onMarkNoSpendDay ? (
              <button
                type="button"
                onClick={handleNoSpendTap}
                disabled={isNoSpendToday}
                className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                  isNoSpendToday
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-emerald-300/80 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/25 hover:bg-emerald-100/70 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{isNoSpendToday ? 'เช็กอินแล้ว' : 'วันนี้ไม่ใช้เงิน'}</span>
              </button>
            ) : (
              <div />
            )}
          </div>

          {/* Clean Text Link to Home */}
          <div className="pt-0.5 text-center">
            <button
              type="button"
              onClick={onClose}
              className="py-1.5 px-4 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
            >
              เข้าหน้าแรก
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
