import { useMemo, useState } from 'react';
import { CalendarDays, Plus, Sparkles, X } from 'lucide-react';
import { CategoryConfig, StreakState, Transaction } from '../types/finance';
import { formatBaht, formatThaiDateShort, getTodayISO, roundSatang } from '../utils/format';

interface BudgetCalendarViewProps {
  transactions: Transaction[];
  categories: CategoryConfig[];
  activeYearMonth: string;
  streak: StreakState;
  dailySafeAllowance?: number;
  isPrivacyBlurred?: boolean;
  onQuickAddForDate?: (dateIso: string) => void;
  onMarkNoSpendDay?: (dateIso: string) => void;
  onEditTransaction?: (tx: Transaction) => void;
}

const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

export function BudgetCalendarView({
  transactions,
  categories,
  activeYearMonth,
  streak,
  dailySafeAllowance = 500,
  isPrivacyBlurred = false,
  onQuickAddForDate,
  onMarkNoSpendDay,
  onEditTransaction,
}: BudgetCalendarViewProps) {
  const todayIso = getTodayISO();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const noSpendSet = useMemo(() => new Set(streak.noSpendDates || []), [streak.noSpendDates]);

  const { cells, dailyMap, monthTotalExpense, monthNoSpendCount } = useMemo(() => {
    const [yStr, mStr] = activeYearMonth.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || new Date().getMonth() + 1;
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();

    const map = new Map<
      string,
      { income: number; expense: number; txs: Transaction[] }
    >();

    let totalExp = 0;
    for (const tx of transactions) {
      if (!tx.date.startsWith(activeYearMonth)) continue;
      const entry = map.get(tx.date) || { income: 0, expense: 0, txs: [] };
      if (tx.type === 'income') {
        entry.income = roundSatang(entry.income + tx.amount);
      } else if (tx.type === 'expense') {
        const share = roundSatang(tx.myShareAmount ?? tx.amount);
        entry.expense = roundSatang(entry.expense + share);
        totalExp = roundSatang(totalExp + share);
      }
      entry.txs.push(tx);
      map.set(tx.date, entry);
    }

    const grid: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstWeekday; i++) grid.push({ day: null, iso: null });
    let noSpendCount = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (noSpendSet.has(iso)) noSpendCount += 1;
      grid.push({ day: d, iso });
    }

    return {
      cells: grid,
      dailyMap: map,
      monthTotalExpense: totalExp,
      monthNoSpendCount: noSpendCount,
    };
  }, [activeYearMonth, transactions, noSpendSet]);

  const selectedDayData = selectedDate ? dailyMap.get(selectedDate) : null;

  // Compact k-format from >= 1000 so calendar day cells stay crisp at 375px
  const maskCompact = (n: number) => {
    if (isPrivacyBlurred) return '•••';
    if (n >= 1000) {
      const k = n / 1000;
      return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
    }
    return `${Math.round(n)}`;
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
            <CalendarDays className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              ปฏิทินรายวัน
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              วันไม่ใช้เงิน {monthNoSpendCount} วัน · จ่ายรวม{' '}
              {isPrivacyBlurred ? '฿ •••' : formatBaht(monthTotalExpense)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-medium text-slate-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" /> ไม่ใช้เงิน
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> ปกติ
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> ใช้เยอะ
          </span>
        </div>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
        {WEEKDAYS_TH.map((w, idx) => (
          <div
            key={w}
            className={`text-xs font-bold py-1 ${
              idx === 0
                ? 'text-rose-500'
                : idx === 6
                  ? 'text-sky-500'
                  : 'text-slate-400 dark:text-zinc-500'
            }`}
          >
            {w}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {cells.map((cell, idx) => {
          if (!cell.day || !cell.iso) {
            return <div key={`empty-${idx}`} className="h-14 sm:h-16 rounded-xl" />;
          }
          const info = dailyMap.get(cell.iso);
          const isToday = cell.iso === todayIso;
          const isSelected = cell.iso === selectedDate;
          const isNoSpend = noSpendSet.has(cell.iso) && (!info || info.expense === 0);
          const overAllowance =
            info && info.expense > 0 && dailySafeAllowance > 0 && info.expense > dailySafeAllowance * 1.25;

          return (
            <button
              key={cell.iso}
              type="button"
              onClick={() => setSelectedDate(cell.iso === selectedDate ? null : cell.iso)}
              className={`h-14 sm:h-16 p-1 sm:p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all overflow-hidden ${
                isSelected
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/15 ring-1 ring-emerald-500/40'
                  : isNoSpend
                    ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-500/10'
                    : overAllowance
                      ? 'border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-500/5'
                      : 'border-slate-100 dark:border-zinc-800/90 hover:border-slate-300 dark:hover:border-zinc-700 bg-slate-50/40 dark:bg-zinc-900/40'
              }`}
            >
              <div className="flex items-center justify-between gap-0.5">
                <span
                  className={`text-xs font-bold leading-none ${
                    isToday
                      ? 'px-1.5 py-0.5 rounded-md bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {cell.day}
                </span>
                {isNoSpend && <span className="text-[10px]">✨</span>}
              </div>

              <div className="space-y-0.5 leading-none">
                {info && info.income > 0 && (
                  <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 truncate tabular-nums">
                    +{maskCompact(info.income)}
                  </div>
                )}
                {info && info.expense > 0 && (
                  <div
                    className={`text-[10px] font-bold truncate tabular-nums ${
                      overAllowance
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    -{maskCompact(info.expense)}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Day Drawer */}
      {selectedDate && (
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                {formatThaiDateShort(selectedDate)}
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                {selectedDayData
                  ? `รายรับ ${isPrivacyBlurred ? '฿•••' : formatBaht(selectedDayData.income)} · รายจ่าย ${isPrivacyBlurred ? '฿•••' : formatBaht(selectedDayData.expense)}`
                  : noSpendSet.has(selectedDate)
                    ? 'เช็กอินวันไม่ใช้เงินแล้ว'
                    : 'ยังไม่มีรายการวันนี้'}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {onMarkNoSpendDay && (!selectedDayData || selectedDayData.expense === 0) && !noSpendSet.has(selectedDate) && (
                <button
                  type="button"
                  onClick={() => onMarkNoSpendDay(selectedDate)}
                  className="h-8 px-2.5 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  ไม่ใช้เงิน
                </button>
              )}
              {onQuickAddForDate && (
                <button
                  type="button"
                  onClick={() => onQuickAddForDate(selectedDate)}
                  className="h-8 px-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  จดวันนี้
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
                aria-label="ปิดรายละเอียดวัน"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {selectedDayData && selectedDayData.txs.length > 0 && (
            <div className="space-y-1.5">
              {selectedDayData.txs.map((tx) => {
                const cat = catMap.get(tx.category);
                const amt = tx.type === 'expense' ? tx.myShareAmount ?? tx.amount : tx.amount;
                const isPos = tx.type === 'income' || tx.type === 'receivable_settlement';
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onEditTransaction?.(tx)}
                    className="w-full p-2.5 rounded-xl bg-white dark:bg-[#141418] border border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-left hover:border-emerald-300"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {tx.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {cat?.name || tx.category}
                      </div>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums shrink-0 ${
                        isPos ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {isPos ? '+' : '-'}
                      {isPrivacyBlurred ? '฿•••' : formatBaht(amt)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
