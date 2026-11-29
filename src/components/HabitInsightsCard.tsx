import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { CategoryConfig, StreakState, Transaction } from '../types/finance';
import { computeBehavioralHabitInsights } from '../utils/habitAnalytics';

interface HabitInsightsCardProps {
  transactions: Transaction[];
  categories: CategoryConfig[];
  activeYearMonth: string;
  streak: StreakState;
  isPrivacyBlurred?: boolean;
}

const TONE_CLASSES: Record<string, string> = {
  emerald:
    'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200/80 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-200',
  amber:
    'bg-amber-50 dark:bg-amber-500/15 border-amber-200/80 dark:border-amber-800/50 text-amber-900 dark:text-amber-200',
  indigo:
    'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-200/80 dark:border-indigo-800/50 text-indigo-900 dark:text-indigo-200',
  rose:
    'bg-rose-50 dark:bg-rose-500/15 border-rose-200/80 dark:border-rose-800/50 text-rose-900 dark:text-rose-200',
  sky:
    'bg-sky-50 dark:bg-sky-500/15 border-sky-200/80 dark:border-sky-800/50 text-sky-900 dark:text-sky-200',
};

function blurBahtText(text: string, blurred: boolean): string {
  if (!blurred) return text;
  return text.replace(/฿[\d,]+(?:\.\d+)?/g, '฿ •••');
}

export function HabitInsightsCard({
  transactions,
  categories,
  activeYearMonth,
  streak,
  isPrivacyBlurred = false,
}: HabitInsightsCardProps) {
  const insights = useMemo(
    () =>
      computeBehavioralHabitInsights({
        transactions,
        categories,
        yearMonth: activeYearMonth,
        streakState: streak,
      }),
    [transactions, categories, activeYearMonth, streak]
  );

  // Auto-hide when empty so Dashboard never displays filler empty-state cards
  if (insights.length === 0) return null;

  return (
    <section className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4" />
        </span>
        <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
          สรุปนิสัยเดือนนี้
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {insights.map((card) => (
          <div
            key={card.id}
            className={`p-3.5 rounded-2xl border transition-colors ${TONE_CLASSES[card.tone] || TONE_CLASSES.sky}`}
          >
            <div className="text-xs font-semibold opacity-80 inline-flex items-center gap-1 mb-1">
              <span>{card.emoji}</span>
              <span>{card.badge}</span>
            </div>
            <div className="text-sm font-bold leading-snug">
              {blurBahtText(card.title, isPrivacyBlurred)}
            </div>
            <p className="text-xs opacity-85 mt-1 leading-relaxed">
              {blurBahtText(card.detail, isPrivacyBlurred)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
