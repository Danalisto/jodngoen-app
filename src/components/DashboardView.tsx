import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Scale,
  ArrowUpRight,
  Sparkles,
  Trash2,
  AlertTriangle,
  ShieldAlert,
  CalendarClock,
  HandCoins,
  Check,
  Copy,
  CreditCard,
  Layers,
  Flame,
  Shield,
} from 'lucide-react';
import {
  CategoryConfig,
  InstallmentPlan,
  PaymentCard,
  PlannedExpense,
  PresetItem,
  RecurringRule,
  SavingsGoal,
  StreakState,
  Transaction,
  UserProfile,
} from '../types/finance';
import { WriteAheadDraft } from '../types/sync';
import { MonthlyAnalytics } from '../utils/analytics';
import { formatBaht, formatShortThaiDate } from '../utils/format';
import { projectMonthRecurring } from '../engines/recurringEngine';
import {
  computeReceivablesBoard,
  generatePersonLineSummary,
} from '../engines/splitEngine';
import { computeCardsInstallmentsPortfolio } from '../engines/cardsInstallmentsEngine';
import { ProtectedSavingsPlan } from '../engines/cashflowForecastEngine';
import { evaluateStreakStatus } from '../engines/streakNudgeEngine';
import { HubSubTab } from '../views/RecurringSplitHubView';
import { CardsStudioSubTab } from '../views/CardsInstallmentsView';
import { ForecastStudioSubTab } from '../views/ForecastSavingsView';
import { HabitInsightsCard } from './HabitInsightsCard';

interface DailyTrendChartProps {
  dailySeries: MonthlyAnalytics['dailySeries'];
  averageDailyExpense: number;
  darkMode: boolean;
  isPrivacyBlurred: boolean;
}

const DashboardDailyTrendChart = React.memo(function DashboardDailyTrendChart({
  dailySeries,
  averageDailyExpense,
  darkMode,
  isPrivacyBlurred,
}: DailyTrendChartProps) {
  const gridStroke = darkMode ? '#27272A' : '#E2E8F0';
  const axisTickColor = darkMode ? '#A1A1AA' : '#64748B';
  const tooltipBg = darkMode ? '#18181B' : '#FFFFFF';
  const tooltipBorder = darkMode ? '#27272A' : '#E2E8F0';

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart
          data={dailySeries}
          margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
          <XAxis
            dataKey="day"
            tick={{ fontSize: 11, fill: axisTickColor }}
            axisLine={false}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fontSize: 11, fill: axisTickColor }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) =>
              isPrivacyBlurred ? '••' : v === 0 ? '0' : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
            }
          />
          <Tooltip
            cursor={{
              fill: darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)',
            }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0].payload as {
                date: string;
                expense: number;
                income: number;
              };
              return (
                <div
                  className="rounded-xl px-3 py-2 shadow-lg text-xs border tabular-nums"
                  style={{ backgroundColor: tooltipBg, borderColor: tooltipBorder }}
                >
                  <div className="font-semibold text-slate-900 dark:text-zinc-100 mb-1">
                    {formatShortThaiDate(pt.date)}
                  </div>
                  <div className="flex items-center justify-between gap-4 text-slate-600 dark:text-zinc-300">
                    <span>รายจ่าย</span>
                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                      {isPrivacyBlurred ? '฿ •••' : formatBaht(pt.expense)}
                    </span>
                  </div>
                  {pt.income > 0 && (
                    <div className="flex items-center justify-between gap-4 text-emerald-600 dark:text-emerald-400 mt-0.5">
                      <span>รายรับ</span>
                      <span className="font-semibold">
                        {isPrivacyBlurred ? '฿ •••' : `+${formatBaht(pt.income)}`}
                      </span>
                    </div>
                  )}
                </div>
              );
            }}
          />
          {averageDailyExpense > 0 && (
            <ReferenceLine
              y={Math.round(averageDailyExpense)}
              stroke="#F59E0B"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
          )}
          <Bar
            dataKey="expense"
            radius={[5, 5, 0, 0]}
            fill={darkMode ? '#E4E4E7' : '#0F172A'}
            maxBarSize={16}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
});

interface CategoryDonutChartProps {
  categoryBreakdown: MonthlyAnalytics['categoryBreakdown'];
  totalExpense: number;
  darkMode: boolean;
  isPrivacyBlurred: boolean;
}

const DashboardCategoryDonutChart = React.memo(function DashboardCategoryDonutChart({
  categoryBreakdown,
  totalExpense,
  darkMode,
  isPrivacyBlurred,
}: CategoryDonutChartProps) {
  const tooltipBg = darkMode ? '#18181B' : '#FFFFFF';
  const tooltipBorder = darkMode ? '#27272A' : '#E2E8F0';

  return (
    <div className="relative h-[185px] w-full">
      <ResponsiveContainer width="100%" height={185}>
        <PieChart>
          <Pie
            data={categoryBreakdown}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={54}
            outerRadius={78}
            paddingAngle={3}
            stroke="none"
          >
            {categoryBreakdown.map((slice) => (
              <Cell key={slice.id} fill={slice.color} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const s = payload[0].payload as {
                name: string;
                value: number;
                percent: number;
              };
              return (
                <div
                  className="rounded-xl px-3 py-2 shadow-lg text-xs border tabular-nums"
                  style={{ backgroundColor: tooltipBg, borderColor: tooltipBorder }}
                >
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    {s.name}
                  </div>
                  <div className="text-slate-600 dark:text-zinc-300 mt-0.5">
                    {isPrivacyBlurred ? '฿ •••' : formatBaht(s.value)} ({Math.round(s.percent)}%)
                  </div>
                </div>
              );
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span className="text-xs text-slate-400 dark:text-zinc-500">รายจ่ายรวม</span>
        <span className="text-base font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
          {isPrivacyBlurred ? '฿ •••' : formatBaht(totalExpense)}
        </span>
      </div>
    </div>
  );
});

interface DashboardViewProps {
  yearMonth: string;
  userProfile: UserProfile;
  recurringRules: RecurringRule[];
  cards: PaymentCard[];
  installments: InstallmentPlan[];
  savingsGoals: SavingsGoal[];
  plannedExpenses: PlannedExpense[];
  protectedPlan: ProtectedSavingsPlan;
  analytics: MonthlyAnalytics;
  transactions: Transaction[];
  categories: CategoryConfig[];
  presets: PresetItem[];
  streak?: StreakState;
  isPrivacyBlurred?: boolean;
  darkMode: boolean;
  hasDemoData: boolean;
  walDraft: WriteAheadDraft;
  onUpdateWalDraft: (patch: Partial<WriteAheadDraft>) => void;
  onSetUserEditing: (editing: boolean) => void;
  onClearDemoData: () => void;
  onAddTransactions: (
    entries: Array<Omit<Transaction, 'id' | 'updatedAt'>>,
    options?: { toastLabel?: string }
  ) => void;
  onEditTransaction: (tx: Transaction) => void;
  onPreviewReceipt: (tx: Transaction) => void;
  onJumpToDayInTable: (date: string) => void;
  onOpenBudgets: () => void;
  onOpenQuickAdd: () => void;
  onOpenQuickAddForDate?: (dateIso: string) => void;
  onOpenRecurringHub: (subTab?: HubSubTab) => void;
  onOpenCardsStudio: (subTab?: CardsStudioSubTab) => void;
  onOpenForecastStudio: (subTab?: ForecastStudioSubTab) => void;
  onMaterializeRecurringItem: (ruleId: string, yearMonth: string) => void;
  onRecordVariableUtilityBill?: (ruleId: string, yearMonth: string, actualAmount: number) => void;
  onMarkNoSpendDay?: (dateIso?: string) => void;
  onRecoverYesterdayStreak?: () => void;
  onOpenWhyBest?: () => void;
  onSettleAllForPerson: (personName: string) => void;
  onNotify: (msg: string) => void;
}

export function DashboardView({
  yearMonth,
  userProfile,
  recurringRules,
  cards,
  installments,
  protectedPlan,
  analytics,
  transactions,
  categories,
  streak,
  isPrivacyBlurred = false,
  darkMode,
  hasDemoData,
  onClearDemoData,
  onOpenBudgets,
  onOpenRecurringHub,
  onOpenCardsStudio,
  onOpenForecastStudio,
  onMaterializeRecurringItem,
  onRecordVariableUtilityBill,
  onMarkNoSpendDay,
  onRecoverYesterdayStreak,
  onSettleAllForPerson,
  onNotify,
}: DashboardViewProps) {
  const [chartTab, setChartTab] = useState<'daily' | 'category'>('daily');
  const [utilityInputs, setUtilityInputs] = useState<Record<string, string>>({});

  const fmt = (amount: number, opts?: { showSymbol?: boolean; showSign?: boolean }) =>
    isPrivacyBlurred ? '฿ •••' : formatBaht(amount, opts);

  const recurringSummary = useMemo(
    () => projectMonthRecurring(recurringRules, transactions, yearMonth, userProfile),
    [recurringRules, transactions, yearMonth, userProfile]
  );

  const receivablesBoard = useMemo(
    () => computeReceivablesBoard(transactions),
    [transactions]
  );

  const cardsPortfolio = useMemo(
    () =>
      computeCardsInstallmentsPortfolio(
        cards,
        installments,
        transactions,
        recurringRules,
        yearMonth
      ),
    [cards, installments, transactions, recurringRules, yearMonth]
  );

  const streakEval = useMemo(
    () => evaluateStreakStatus(streak, transactions),
    [streak, transactions]
  );

  const pendingRecurringItems = useMemo(
    () => recurringSummary.items.filter((i) => i.status === 'pending' && i.isDueThisMonth),
    [recurringSummary.items]
  );

  const pendingFriends = useMemo(
    () => receivablesBoard.byPerson.filter((p) => p.pendingTotal > 0.005),
    [receivablesBoard.byPerson]
  );

  const hasPendingActions = pendingRecurringItems.length > 0 || pendingFriends.length > 0;
  const envelopesEnabled = Boolean(userProfile.envelopesEnabled);

  // Commitment total for KPI slot 4 when envelopes are off
  const monthlyBillsAndInstallmentsTotal =
    recurringSummary.projectedMonthlyBillsMyShare +
    cardsPortfolio.totalMonthlyInstallmentMyShare;

  // Hero progress utilization
  const spendableCap = Math.max(
    1,
    protectedPlan.maxSafeVariableSpend > 0
      ? protectedPlan.maxSafeVariableSpend
      : Math.max(protectedPlan.totalProjectedIncome, analytics.totalExpense, 1)
  );
  const usedRatio = Math.min(
    100,
    Math.max(0, Math.round((protectedPlan.variableSpentSoFar / spendableCap) * 100))
  );

  const handleCopyFriendLine = async (personName: string) => {
    const person = receivablesBoard.byPerson.find((p) => p.personName === personName);
    if (!person) return;
    const text = generatePersonLineSummary(person);
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`คัดลอกยอดแจ้ง ${personName} แล้ว`);
    } catch {
      onNotify('ไม่สามารถคัดลอกข้อความได้');
    }
  };

  return (
    <div className="space-y-4">
      {/* BLOCK 1: Unified Safe-to-Spend Hero Card (starts at 0px on mobile) */}
      <section
        data-tour="safe-to-spend"
        className="rounded-3xl bg-white dark:bg-[#141418] border border-slate-200/85 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-3.5"
      >
        {/* Compact 1-line Demo Strip */}
        {hasDemoData && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-900/60 text-xs">
            <span className="font-medium text-amber-900 dark:text-amber-200 truncate">
              กำลังดูข้อมูลตัวอย่าง
            </span>
            <button
              type="button"
              onClick={onClearDemoData}
              className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              ล้างออก
            </button>
          </div>
        )}

        {/* Top Row: Inline Streak Chip + No-Spend Check-in */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 text-xs font-bold tabular-nums">
              <Flame className="w-3.5 h-3.5 text-orange-500" />
              {streakEval.currentStreak} วัน
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 text-xs font-semibold tabular-nums">
              <Shield className="w-3 h-3 text-sky-500" />
              {streakEval.freezeShields}
            </span>
            {streakEval.yesterdayRecoverable &&
              streakEval.freezeShields > 0 &&
              onRecoverYesterdayStreak && (
                <button
                  type="button"
                  onClick={onRecoverYesterdayStreak}
                  className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-semibold whitespace-nowrap"
                >
                  กู้เมื่อวาน
                </button>
              )}
          </div>

          {onMarkNoSpendDay && (
            <button
              type="button"
              onClick={() => onMarkNoSpendDay()}
              disabled={streakEval.isNoSpendToday}
              className={`h-8 px-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                streakEval.isNoSpendToday
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60'
                  : 'bg-slate-100 dark:bg-zinc-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-slate-700 dark:text-zinc-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
              <span>{streakEval.isNoSpendToday ? 'เช็กอินแล้ว' : 'วันนี้ไม่ใช้เงิน'}</span>
            </button>
          )}
        </div>

        {/* Center: Primary Safe-to-Spend Today Number */}
        <div className="pt-0.5">
          <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
            วันนี้ใช้ได้
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-3 flex-wrap">
            <div
              className={`text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums ${
                protectedPlan.guardrailTier === 'breach'
                  ? 'text-rose-600 dark:text-rose-400'
                  : protectedPlan.guardrailTier === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-zinc-50'
              }`}
            >
              {fmt(analytics.safeToSpendToday)}
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 tabular-nums">
              เหลืออีก {analytics.remainingDays} วันในเดือนนี้
            </span>
          </div>
        </div>

        {/* Thin Progress Bar */}
        <div className="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              protectedPlan.guardrailTier === 'breach'
                ? 'bg-rose-500'
                : protectedPlan.guardrailTier === 'warning'
                  ? 'bg-amber-500'
                  : 'bg-emerald-500'
            }`}
            style={{ width: `${usedRatio}%` }}
          />
        </div>

        {/* Bottom 2 Stats */}
        <div data-tour="budgets-savings" className="grid grid-cols-2 gap-3 pt-0.5 tabular-nums">
          <button
            type="button"
            onClick={() => onOpenForecastStudio('timeline')}
            className="p-2.5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80 text-left hover:border-slate-300 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="text-xs text-slate-500 dark:text-zinc-400">คงเหลือใช้ได้</div>
            <div className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 dark:text-zinc-100">
              {fmt(analytics.spendableFreeCash)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenForecastStudio('savings')}
            className="p-2.5 rounded-2xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80 text-left hover:border-slate-300 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="text-xs text-slate-500 dark:text-zinc-400">ออมเดือนนี้</div>
            <div className="mt-0.5 text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400">
              {fmt(protectedPlan.lockedSavings)}
            </div>
          </button>
        </div>

        {/* Conditional 1-line Warning ONLY when near/over limit */}
        {(protectedPlan.guardrailTier === 'warning' || protectedPlan.guardrailTier === 'breach') && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              protectedPlan.guardrailTier === 'breach'
                ? 'bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
                : 'bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
            }`}
          >
            {protectedPlan.guardrailTier === 'breach' ? (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">
              {protectedPlan.guardrailTier === 'breach'
                ? `ใช้เกินงบใช้จ่ายแล้ว ${fmt(protectedPlan.breachAmount)}`
                : `ใกล้เต็มงบใช้จ่ายเดือนนี้แล้ว (${usedRatio}%)`}
            </span>
          </div>
        )}
      </section>

      {/* BLOCK 2: 2×2 Compact KPI Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5 tabular-nums">
        <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span>รายรับเดือนนี้</span>
            <TrendingUp className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 truncate">
            {fmt(analytics.totalIncome)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span>รายจ่ายเดือนนี้</span>
            <TrendingDown className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-zinc-100 truncate">
            {fmt(analytics.totalExpense)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span>คงเหลือสุทธิ</span>
            <Scale className="w-4 h-4 text-sky-500 shrink-0" />
          </div>
          <div
            className={`mt-1.5 text-xl sm:text-2xl font-bold truncate ${
              analytics.netBalance >= 0
                ? 'text-slate-900 dark:text-zinc-100'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmt(analytics.netBalance, { showSign: true })}
          </div>
        </div>

        {envelopesEnabled ? (
          <button
            type="button"
            onClick={onOpenBudgets}
            className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4 text-left hover:border-slate-300 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
              <span>งบหมวดคงเหลือ</span>
              <Wallet className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-zinc-100 truncate">
              {fmt(analytics.overallBudgetRemaining)}
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenRecurringHub('expenses')}
            className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4 text-left hover:border-slate-300 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
              <span>บิล & ผ่อนเดือนนี้</span>
              <CalendarClock className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-zinc-100 truncate">
              {fmt(monthlyBillsAndInstallmentsTotal)}
            </div>
          </button>
        )}
      </section>

      {/* BLOCK 3: Pending Action Card (Completely hidden when 0 pending bills AND 0 pending receivables) */}
      {hasPendingActions && (
        <section className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              รายการรอจัดการ
            </h3>
            <button
              type="button"
              onClick={() =>
                onOpenRecurringHub(pendingFriends.length > 0 && pendingRecurringItems.length === 0 ? 'receivables' : 'expenses')
              }
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-0.5 hover:underline"
            >
              ดูทั้งหมด
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Pending Recurring Bills / Income */}
          {pendingRecurringItems.length > 0 && (
            <div className="space-y-2">
              {pendingRecurringItems.slice(0, 4).map((item) => {
                const isVar = item.isVariableEstimate && Boolean(onRecordVariableUtilityBill);
                const val = utilityInputs[item.rule.id] ?? String(item.effectiveAmount);
                return (
                  <div
                    key={item.rule.id}
                    className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {item.rule.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                        {formatShortThaiDate(item.resolvedDate)} ·{' '}
                        {item.rule.type === 'income' ? '+' : ''}
                        {fmt(item.myShareAmount)}
                      </div>
                    </div>

                    {isVar ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          inputMode="decimal"
                          value={val}
                          onChange={(e) =>
                            setUtilityInputs((prev) => ({
                              ...prev,
                              [item.rule.id]: e.target.value,
                            }))
                          }
                          aria-label={`ยอดจริงของ ${item.rule.title}`}
                          className="w-20 h-9 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-right text-base sm:text-xs font-semibold tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const num = parseFloat(val);
                            if (num > 0) {
                              onRecordVariableUtilityBill?.(item.rule.id, yearMonth, num);
                            }
                          }}
                          className="h-9 px-3 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold whitespace-nowrap"
                        >
                          บันทึก
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onMaterializeRecurringItem(item.rule.id, yearMonth)}
                        className="h-9 px-3 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                        ยืนยัน
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pending Friend Receivables */}
          {pendingFriends.length > 0 && (
            <div className="space-y-2">
              {pendingFriends.slice(0, 3).map((person) => (
                <div
                  key={person.personName}
                  className="p-2.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-200/70 dark:border-indigo-900/50 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <HandCoins className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {person.personName}
                      </div>
                      <div className="text-xs font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                        รอคืน {fmt(person.pendingTotal)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyFriendLine(person.personName)}
                      aria-label={`คัดลอกยอด ${person.personName}`}
                      className="w-8 h-8 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-300 flex items-center justify-center"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSettleAllForPerson(person.personName)}
                      className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      คืนแล้ว
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* BLOCK 4: Single Tabbed Chart Card [รายวัน | หมวดหมู่] */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            สรุปการใช้จ่าย
          </h3>

          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-zinc-800/90">
            <button
              type="button"
              onClick={() => setChartTab('daily')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                chartTab === 'daily'
                  ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              รายวัน
            </button>
            <button
              type="button"
              onClick={() => setChartTab('category')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                chartTab === 'category'
                  ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              หมวดหมู่
            </button>
          </div>
        </div>

        {chartTab === 'daily' ? (
          <div className="space-y-2">
            <DashboardDailyTrendChart
              dailySeries={analytics.dailySeries}
              averageDailyExpense={analytics.averageDailyExpense}
              darkMode={darkMode}
              isPrivacyBlurred={isPrivacyBlurred}
            />
            {analytics.averageDailyExpense > 0 && (
              <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center justify-between tabular-nums">
                <span>เฉลี่ยวันละ</span>
                <span className="font-semibold text-slate-800 dark:text-zinc-200">
                  {fmt(analytics.averageDailyExpense)}
                </span>
              </div>
            )}
          </div>
        ) : analytics.categoryBreakdown.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 dark:text-zinc-500">
            ยังไม่มีรายจ่ายในเดือนนี้
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <DashboardCategoryDonutChart
              categoryBreakdown={analytics.categoryBreakdown}
              totalExpense={analytics.totalExpense}
              darkMode={darkMode}
              isPrivacyBlurred={isPrivacyBlurred}
            />
            <div className="space-y-2 tabular-nums">
              {analytics.categoryBreakdown.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-sm font-medium text-slate-800 dark:text-zinc-200 truncate">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-slate-400">{Math.round(item.percent)}%</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                      {fmt(item.value)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* BLOCK 5: Behavioral Habit Insights (auto-hidden when empty) */}
      {streak && (
        <HabitInsightsCard
          transactions={transactions}
          categories={categories}
          activeYearMonth={yearMonth}
          streak={streak}
          isPrivacyBlurred={isPrivacyBlurred}
        />
      )}

      {/* BLOCK 6: Compact 2-Col Credit Card & Installments Summary (only when present) */}
      {(cards.length > 0 || installments.length > 0) && (
        <section className="grid grid-cols-2 gap-2.5 sm:gap-3.5 tabular-nums">
          <button
            type="button"
            onClick={() => onOpenCardsStudio('cards')}
            className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4 text-left hover:border-slate-300 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
              <span>วงเงินบัตรคงเหลือ</span>
              <CreditCard className="w-4 h-4 text-sky-500 shrink-0" />
            </div>
            <div className="mt-1.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-zinc-100 truncate">
              {fmt(cardsPortfolio.totalTrueAvailableCredit)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenCardsStudio('installments')}
            className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-3.5 sm:p-4 text-left hover:border-slate-300 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
              <span>ผ่อนชำระเดือนนี้</span>
              <Layers className="w-4 h-4 text-violet-500 shrink-0" />
            </div>
            <div className="mt-1.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-zinc-100 truncate">
              {fmt(cardsPortfolio.totalMonthlyInstallmentMyShare)}
            </div>
          </button>
        </section>
      )}
    </div>
  );
}
