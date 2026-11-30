import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import {
  Compass,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Lock,
  Plus,
  Pencil,
  Trash2,
  X,
  TrendingUp,
  TrendingDown,
  Sparkles,
  CreditCard,
  Layers,
  Calendar,
  PiggyBank,
  SlidersHorizontal,
  ArrowRight,
  RotateCcw,
  Check,
  Wallet,
} from 'lucide-react';
import {
  CategoryConfig,
  InstallmentPlan,
  PaymentCard,
  PlannedExpense,
  PlannedPaymentMode,
  RecurringRule,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '../types/finance';
import {
  ForecastHorizon,
  ForecastMonthProjection,
  ProtectedSavingsPlan,
  projectForwardCashflow,
  formatThaiMonthShortWithYear,
} from '../engines/cashflowForecastEngine';
import { formatBaht, roundSatang, shiftYearMonth } from '../utils/format';

export type ForecastStudioSubTab = 'timeline' | 'savings';

interface ForecastSavingsViewProps {
  yearMonth: string;
  initialSubTab?: ForecastStudioSubTab;
  subTab?: ForecastStudioSubTab;
  onSubTabChange?: (tab: ForecastStudioSubTab) => void;
  horizon?: ForecastHorizon;
  onHorizonChange?: (h: ForecastHorizon) => void;
  userProfile: UserProfile;
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  cards: PaymentCard[];
  installments: InstallmentPlan[];
  categories: CategoryConfig[];
  savingsGoals: SavingsGoal[];
  plannedExpenses: PlannedExpense[];
  protectedPlan: ProtectedSavingsPlan;
  darkMode: boolean;
  onUpdateDefaultSavingsTarget: (amount: number) => void;
  onSetMonthSavingsOverride: (yearMonth: string, amount: number | null) => void;
  onAddSavingsGoal: (input: Omit<SavingsGoal, 'id' | 'updatedAt'>) => void;
  onUpdateSavingsGoal: (updated: SavingsGoal) => void;
  onDeleteSavingsGoal: (goalId: string) => void;
  onAddPlannedExpense: (input: Omit<PlannedExpense, 'id' | 'updatedAt'>) => void;
  onUpdatePlannedExpense: (updated: PlannedExpense) => void;
  onTogglePlannedExpenseEnabled: (planId: string) => void;
  onTogglePlannedExpensePaymentMode: (planId: string, months?: number) => void;
  onDeletePlannedExpense: (planId: string) => void;
  isPrivacyBlurred?: boolean;
}

const GOAL_COLORS = ['#10B981', '#0284C7', '#6366F1', '#F59E0B', '#EC4899', '#0D9488'];
const HORIZON_OPTIONS: ForecastHorizon[] = [3, 6, 9, 12];
const INSTALLMENT_SIM_CHIPS = [3, 6, 10, 12];

export function ForecastSavingsView({
  yearMonth,
  initialSubTab = 'timeline',
  subTab: controlledSubTab,
  onSubTabChange,
  horizon: controlledHorizon,
  onHorizonChange,
  userProfile,
  transactions,
  recurringRules,
  cards,
  installments,
  categories,
  savingsGoals,
  plannedExpenses,
  protectedPlan,
  darkMode,
  onUpdateDefaultSavingsTarget,
  onSetMonthSavingsOverride,
  onAddSavingsGoal,
  onUpdateSavingsGoal,
  onDeleteSavingsGoal,
  onAddPlannedExpense,
  onUpdatePlannedExpense,
  onTogglePlannedExpenseEnabled,
  onTogglePlannedExpensePaymentMode,
  onDeletePlannedExpense,
  isPrivacyBlurred = false,
}: ForecastSavingsViewProps) {
  const fmt = (n: number, opts?: { showSymbol?: boolean; showSign?: boolean }) =>
    isPrivacyBlurred ? '฿ •••' : formatBaht(n, opts);
  const [internalSubTab, setInternalSubTab] = useState<ForecastStudioSubTab>(initialSubTab);
  const [internalHorizon, setInternalHorizon] = useState<ForecastHorizon>(6);
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (tab: ForecastStudioSubTab) => {
    setInternalSubTab(tab);
    onSubTabChange?.(tab);
  };
  const horizon = controlledHorizon ?? internalHorizon;
  const setHorizon = (h: ForecastHorizon) => {
    setInternalHorizon(h);
    onHorizonChange?.(h);
  };
  const [selectedForecastYM, setSelectedForecastYM] = useState<string>(yearMonth);

  // Target Savings input scope (this month override vs default every month)
  const [targetScope, setTargetScope] = useState<'month' | 'default'>(
    protectedPlan.savingsTarget.isMonthOverride ? 'month' : 'default'
  );
  const [savingsDraft, setSavingsDraft] = useState<string>(
    String(protectedPlan.savingsTarget.targetAmount)
  );

  // Add/Edit Planned Event Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlannedExpense | null>(null);
  const [planType, setPlanType] = useState<'expense' | 'income'>('expense');
  const [planTitle, setPlanTitle] = useState('');
  const [planAmount, setPlanAmount] = useState('');
  const [planTargetMonth, setPlanTargetMonth] = useState(() => shiftYearMonth(yearMonth, 1));
  const [planCategory, setPlanCategory] = useState('lifestyle');
  const [planPaymentMethodId, setPlanPaymentMethodId] = useState('');
  const [planPaymentMode, setPlanPaymentMode] = useState<PlannedPaymentMode>('cash');
  const [planInstallmentMonths, setPlanInstallmentMonths] = useState<number>(10);
  const [planNote, setPlanNote] = useState('');

  // Add/Edit Savings Sub-Bucket Modal
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTargetAmt, setGoalTargetAmt] = useState('30000');
  const [goalCurrentAmt, setGoalCurrentAmt] = useState('0');
  const [goalMonthlyLock, setGoalMonthlyLock] = useState('2000');
  const [goalColor, setGoalColor] = useState('#10B981');
  const [goalNote, setGoalNote] = useState('');

  useEffect(() => {
    setSelectedForecastYM(yearMonth);
  }, [yearMonth]);

  useEffect(() => {
    setSavingsDraft(
      String(
        targetScope === 'month'
          ? protectedPlan.savingsTarget.targetAmount
          : protectedPlan.savingsTarget.defaultTargetAmount
      )
    );
  }, [
    targetScope,
    protectedPlan.savingsTarget.targetAmount,
    protectedPlan.savingsTarget.defaultTargetAmount,
    yearMonth,
  ]);

  const forecast = useMemo(
    () =>
      projectForwardCashflow({
        startYearMonth: yearMonth,
        horizon,
        userProfile,
        transactions,
        recurringRules,
        installments,
        cards,
        savingsGoals,
        plannedExpenses,
      }),
    [
      yearMonth,
      horizon,
      userProfile,
      transactions,
      recurringRules,
      installments,
      cards,
      savingsGoals,
      plannedExpenses,
    ]
  );

  const selectedMonthDetail: ForecastMonthProjection = useMemo(() => {
    return (
      forecast.months.find((m) => m.yearMonth === selectedForecastYM) ??
      forecast.months[0]
    );
  }, [forecast.months, selectedForecastYM]);

  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );

  const futureMonthChoices = useMemo(() => {
    const list = Array.from({ length: 18 }, (_, i) => {
      const ym = shiftYearMonth(yearMonth, i);
      return { ym, label: formatThaiMonthShortWithYear(ym) };
    });
    if (planTargetMonth && !list.some((item) => item.ym === planTargetMonth)) {
      return [
        { ym: planTargetMonth, label: formatThaiMonthShortWithYear(planTargetMonth) },
        ...list,
      ];
    }
    return list;
  }, [yearMonth, planTargetMonth]);

  const openAddPlanModal = () => {
    setEditingPlan(null);
    setPlanType('expense');
    setPlanTitle('');
    setPlanAmount('');
    setPlanTargetMonth(shiftYearMonth(yearMonth, 1));
    setPlanCategory(expenseCategories[0]?.id ?? 'lifestyle');
    setPlanPaymentMethodId(cards[0]?.id ?? '');
    setPlanPaymentMode('cash');
    setPlanInstallmentMonths(10);
    setPlanNote('');
    setPlanModalOpen(true);
  };

  const openEditPlanModal = (plan: PlannedExpense) => {
    setEditingPlan(plan);
    setPlanType(plan.type ?? 'expense');
    setPlanTitle(plan.title);
    setPlanAmount(String(plan.amount));
    setPlanTargetMonth(plan.targetDate.slice(0, 7));
    setPlanCategory(plan.category || 'lifestyle');
    setPlanPaymentMethodId(plan.paymentMethodId ?? '');
    setPlanPaymentMode(plan.paymentMode ?? 'cash');
    setPlanInstallmentMonths(
      plan.installmentMonths && plan.installmentMonths > 1
        ? plan.installmentMonths
        : plan.preferredInstallmentMonths && plan.preferredInstallmentMonths > 1
          ? plan.preferredInstallmentMonths
          : 10
    );
    setPlanNote(plan.note ?? '');
    setPlanModalOpen(true);
  };

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(planAmount.replace(/,/g, ''));
    if (!planTitle.trim() || isNaN(amt) || amt <= 0) return;

    const payload: Omit<PlannedExpense, 'id' | 'updatedAt'> = {
      title: planTitle.trim(),
      type: planType,
      amount: roundSatang(amt),
      category: planType === 'income' ? 'income' : planCategory,
      targetDate: `${planTargetMonth}-15`,
      paymentMethodId: planPaymentMethodId || undefined,
      paymentMode: planType === 'income' ? 'cash' : planPaymentMode,
      installmentMonths:
        planType === 'expense' && planPaymentMode === 'installment'
          ? Math.max(2, planInstallmentMonths)
          : 1,
      preferredInstallmentMonths:
        planType === 'expense' && planPaymentMode === 'installment'
          ? Math.max(2, planInstallmentMonths)
          : editingPlan?.preferredInstallmentMonths,
      enabled: editingPlan ? editingPlan.enabled !== false : true,
      note: planNote.trim() || undefined,
      completed: editingPlan?.completed ?? false,
    };

    if (editingPlan) {
      onUpdatePlannedExpense({
        ...editingPlan,
        ...payload,
      });
    } else {
      onAddPlannedExpense(payload);
    }
    setPlanModalOpen(false);
  };

  const openAddGoalModal = () => {
    setEditingGoal(null);
    setGoalTitle('');
    setGoalTargetAmt('30000');
    setGoalCurrentAmt('0');
    setGoalMonthlyLock('2000');
    setGoalColor('#10B981');
    setGoalNote('');
    setGoalModalOpen(true);
  };

  const openEditGoalModal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setGoalTitle(goal.title);
    setGoalTargetAmt(String(goal.targetAmount));
    setGoalCurrentAmt(String(goal.currentAmount));
    setGoalMonthlyLock(String(goal.monthlyLockAmount));
    setGoalColor(goal.color || '#10B981');
    setGoalNote(goal.note ?? '');
    setGoalModalOpen(true);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const targetAmt = Math.max(0, parseFloat(goalTargetAmt) || 0);
    const currentAmt = Math.max(0, parseFloat(goalCurrentAmt) || 0);
    const lockAmt = Math.max(0, parseFloat(goalMonthlyLock) || 0);
    if (!goalTitle.trim()) return;

    if (editingGoal) {
      onUpdateSavingsGoal({
        ...editingGoal,
        title: goalTitle.trim(),
        targetAmount: targetAmt,
        currentAmount: currentAmt,
        monthlyLockAmount: lockAmt,
        color: goalColor,
        note: goalNote.trim() || undefined,
      });
    } else {
      onAddSavingsGoal({
        title: goalTitle.trim(),
        targetAmount: targetAmt,
        currentAmount: currentAmt,
        monthlyLockAmount: lockAmt,
        color: goalColor,
        active: true,
        note: goalNote.trim() || undefined,
      });
    }
    setGoalModalOpen(false);
  };

  const handleApplySavingsTarget = (overrideAmount?: number) => {
    const val =
      typeof overrideAmount === 'number'
        ? Math.max(0, roundSatang(overrideAmount))
        : Math.max(0, roundSatang(parseFloat(savingsDraft.replace(/,/g, '')) || 0));
    setSavingsDraft(String(val));
    if (targetScope === 'month') {
      onSetMonthSavingsOverride(yearMonth, val);
    } else {
      onUpdateDefaultSavingsTarget(val);
    }
  };

  const gridStroke = darkMode ? '#27272A' : '#E2E8F0';
  const axisTickColor = darkMode ? '#A1A1AA' : '#64748B';
  const tooltipBg = darkMode ? '#18181B' : '#FFFFFF';
  const tooltipBorder = darkMode ? '#27272A' : '#E2E8F0';

  const guardrailMeta = useMemo(() => {
    if (protectedPlan.guardrailTier === 'breach') {
      return {
        icon: ShieldAlert,
        barColor: '#EF4444',
        textClass: 'text-rose-600 dark:text-rose-400',
        surfaceClass:
          'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/60',
      };
    }
    if (protectedPlan.guardrailTier === 'warning') {
      return {
        icon: AlertTriangle,
        barColor: '#F59E0B',
        textClass: 'text-amber-600 dark:text-amber-400',
        surfaceClass:
          'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-900/60',
      };
    }
    return {
      icon: ShieldCheck,
      barColor: '#10B981',
      textClass: 'text-emerald-600 dark:text-emerald-400',
      surfaceClass:
        'bg-emerald-50/75 dark:bg-emerald-950/25 border-emerald-200/75 dark:border-emerald-900/50',
    };
  }, [protectedPlan.guardrailTier]);

  const GuardrailIcon = guardrailMeta.icon;

  return (
    <div className="space-y-5">
      {/* Top Header & Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            แผนเงินเก็บ & อนาคต
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            กันเงินเก็บก่อนใช้ คำนวณงบรายวันอัตโนมัติ และดูแผนล่วงหน้าได้สูงสุด 12 เดือน
          </p>
        </div>

        <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('timeline')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'timeline'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            ภาพอนาคต ({horizon} เดือน)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('savings')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'savings'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            โซนเงินจอง & แผนงบ
          </button>
        </div>
      </div>

      {/* =====================================================================
          SUB-TAB 1: N-MONTH FORWARD CASHFLOW PROJECTOR & WHAT-IF SIMULATOR
         ===================================================================== */}
      {subTab === 'timeline' && (
        <div className="space-y-5">
          {/* 4-Column Forward Cashflow Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                เงินเหลือใช้เฉลี่ย / เดือน
              </div>
              <div
                className={`mt-2 text-xl sm:text-2xl font-bold tracking-tight tabular-nums leading-none ${
                  forecast.averageNetSpendable < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {fmt(forecast.averageNetSpendable)}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                เฉลี่ย {horizon} เดือนหลังหักบิล ผ่อน และเงินเก็บ
              </p>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                เงินออมสะสมคาดการณ์ ({horizon} ด.)
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold tracking-tight tabular-nums leading-none text-slate-900 dark:text-zinc-50">
                {fmt(forecast.totalProjectedSavings)}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                กันออมอัตโนมัติตามเป้าที่ตั้งไว้
              </p>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                เดือนที่ตึงมือที่สุด
              </div>
              <div
                className={`mt-2 text-xl sm:text-2xl font-bold tracking-tight tabular-nums leading-none whitespace-nowrap ${
                  (forecast.tightestMonth?.netSpendableCash ?? 0) < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-zinc-50'
                }`}
              >
                {forecast.tightestMonth ? fmt(forecast.tightestMonth.netSpendableCash) : '—'}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 truncate">
                {forecast.tightestMonth
                  ? `${forecast.tightestMonth.fullLabel}`
                  : 'ยังไม่มีข้อมูล'}
              </p>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                ปลดล็อกเงินผ่อน ({horizon} ด.)
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold tracking-tight tabular-nums leading-none text-indigo-600 dark:text-indigo-400">
                {isPrivacyBlurred ? '฿ •••' : `+${formatBaht(forecast.totalFreedMonthlyFromInstallments)}`}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400">
                {forecast.totalFreedMonthlyFromInstallments > 0
                  ? 'เงินเหลือใช้เพิ่มต่อเดือนหลังปิดงวด'
                  : 'ยังไม่มีรายการผ่อนครบงวดในช่วงนี้'}
              </p>
            </div>
          </div>

          {/* Primary Focal Anchor: Stacked Bar + Net Free Cash Line Chart */}
          <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                  พยากรณ์กระแสเงินสดล่วงหน้า {horizon} เดือน
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  เทียบภาระรายเดือนกับเส้น <strong className="text-emerald-600 dark:text-emerald-400">เงินคงเหลือใช้ได้สุทธิ</strong> · แตะแท่งเดือนเพื่อดูรายการแจกแจง
                </p>
              </div>

              {/* Horizon Selector Segmented Control */}
              <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 self-start sm:self-auto">
                {HORIZON_OPTIONS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHorizon(h)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                      horizon === h
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {h} เดือน
                  </button>
                ))}
              </div>
            </div>

            {/* Chart Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 dark:bg-zinc-500" />
                บิลประจำ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500" />
                งวดผ่อน
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-teal-500" />
                บิลรายปี/กันออม
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                แผนอนาคต
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400/75" />
                เงินเก็บที่กันไว้
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="w-3.5 h-0.5 bg-emerald-500 rounded-full" />
                เงินเหลือใช้สุทธิ
              </span>
            </div>

            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height={290}>
                <ComposedChart
                  data={forecast.months}
                  margin={{ top: 12, right: 10, left: -8, bottom: 0 }}
                  onClick={(chartState) => {
                    const activeLabel = chartState?.activeLabel;
                    if (activeLabel) {
                      const found = forecast.months.find((m) => m.shortLabel === activeLabel);
                      if (found) setSelectedForecastYM(found.yearMonth);
                    }
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 12, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) =>
                      isPrivacyBlurred
                        ? '•••'
                        : v === 0
                          ? '0'
                          : Math.abs(v) >= 1000
                            ? `${(v / 1000).toFixed(0)}k`
                            : `${v}`
                    }
                  />
                  <ReferenceLine y={0} stroke={darkMode ? '#52525B' : '#94A3B8'} strokeDasharray="3 3" />
                  <Tooltip
                    cursor={{
                      fill: darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)',
                    }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as ForecastMonthProjection;
                      return (
                        <div
                          className="rounded-xl p-3 shadow-xl text-xs border tabular-nums min-w-[210px] space-y-1.5"
                          style={{ backgroundColor: tooltipBg, borderColor: tooltipBorder }}
                        >
                          <div className="font-semibold text-slate-900 dark:text-zinc-100 pb-1 border-b border-slate-100 dark:border-zinc-800">
                            {pt.fullLabel}
                          </div>
                          <div className="flex justify-between gap-4 text-emerald-600 dark:text-emerald-400">
                            <span>รายรับรวม</span>
                            <span className="font-semibold">
                              {isPrivacyBlurred ? '฿ •••' : `+${formatBaht(pt.totalIncome)}`}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 text-slate-600 dark:text-zinc-300">
                            <span>บิลประจำ</span>
                            <span>{isPrivacyBlurred ? '฿ •••' : `-${formatBaht(pt.fixedBills)}`}</span>
                          </div>
                          {pt.installments > 0 && (
                            <div className="flex justify-between gap-4 text-indigo-600 dark:text-indigo-400">
                              <span>งวดผ่อน</span>
                              <span>{isPrivacyBlurred ? '฿ •••' : `-${formatBaht(pt.installments)}`}</span>
                            </div>
                          )}
                          {pt.annualBills > 0 && (
                            <div className="flex justify-between gap-4 text-teal-600 dark:text-teal-400">
                              <span>บิลรายปี / กันออม</span>
                              <span>{isPrivacyBlurred ? '฿ •••' : `-${formatBaht(pt.annualBills)}`}</span>
                            </div>
                          )}
                          {pt.plannedExpenses > 0 && (
                            <div className="flex justify-between gap-4 text-amber-600 dark:text-amber-400">
                              <span>แผนอนาคต</span>
                              <span>{isPrivacyBlurred ? '฿ •••' : `-${formatBaht(pt.plannedExpenses)}`}</span>
                            </div>
                          )}
                          {pt.lockedSavings > 0 && (
                            <div className="flex justify-between gap-4 text-emerald-700 dark:text-emerald-300">
                              <span>เงินเก็บที่กันไว้</span>
                              <span>{isPrivacyBlurred ? '฿ •••' : `-${formatBaht(pt.lockedSavings)}`}</span>
                            </div>
                          )}
                          <div className="pt-1.5 border-t border-slate-100 dark:border-zinc-800 flex justify-between gap-4 font-bold">
                            <span className="text-slate-900 dark:text-zinc-100">เหลือใช้ได้สุทธิ</span>
                            <span
                              className={
                                pt.netSpendableCash < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {fmt(pt.netSpendableCash)}
                            </span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="fixedBills" stackId="outflow" fill={darkMode ? '#71717A' : '#64748B'} maxBarSize={32} />
                  <Bar dataKey="installments" stackId="outflow" fill="#6366F1" maxBarSize={32} />
                  <Bar dataKey="annualBills" stackId="outflow" fill="#14B8A6" maxBarSize={32} />
                  <Bar dataKey="plannedExpenses" stackId="outflow" fill="#F59E0B" maxBarSize={32} />
                  <Bar
                    dataKey="lockedSavings"
                    stackId="outflow"
                    fill="#34D399"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                  />
                  <Line
                    type="monotone"
                    dataKey="netSpendableCash"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#10B981', strokeWidth: 2, stroke: darkMode ? '#121215' : '#FFFFFF' }}
                    activeDot={{ r: 6 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* 2-Column Interactive Bento: Left = Month Timeline + Itemized Drawer | Right = What-If Planned Events */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 7 Cols: Month Cards Grid + Transparent Itemized Drawer */}
            <div className="lg:col-span-7 space-y-4">
              <section className="p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                      ไทม์ไลน์เงินคงเหลือรายเดือน
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      คลิกเลือกเดือนใดก็ได้เพื่อเปิดดูรายละเอียดรายรับ-รายจ่ายและงวดผ่อนทุกบรรทัด
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {forecast.months.map((m) => {
                    const isSelected = m.yearMonth === selectedMonthDetail?.yearMonth;
                    const healthColor =
                      m.monthHealth === 'deficit'
                        ? 'text-rose-600 dark:text-rose-400'
                        : m.monthHealth === 'tight'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400';

                    return (
                      <button
                        key={m.yearMonth}
                        type="button"
                        onClick={() => setSelectedForecastYM(m.yearMonth)}
                        className={`p-3.5 rounded-xl border text-left transition-all tabular-nums ${
                          isSelected
                            ? 'border-slate-900 dark:border-zinc-100 bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950 shadow-sm'
                            : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/40 hover:bg-slate-100/70 dark:hover:bg-zinc-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs">
                          <span className="font-semibold truncate">{m.shortLabel}</span>
                          {m.isCurrentMonth && (
                            <span
                              className={`text-xs font-medium ${
                                isSelected ? 'opacity-80' : 'text-slate-400 dark:text-zinc-500'
                              }`}
                            >
                              เดือนนี้
                            </span>
                          )}
                        </div>

                        <div
                          className={`mt-2 text-lg font-bold tracking-tight leading-none ${
                            isSelected
                              ? m.netSpendableCash < 0
                                ? 'text-rose-300 dark:text-rose-600'
                                : 'text-white dark:text-zinc-950'
                              : healthColor
                          }`}
                        >
                          {fmt(m.netSpendableCash)}
                        </div>

                        <div
                          className={`mt-1.5 text-xs truncate ${
                            isSelected
                              ? 'text-white/75 dark:text-zinc-700'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {m.netSpendableCash >= 0
                            ? `เฉลี่ย ${fmt(m.spendablePerDay)}/วัน`
                            : 'ติดลบ · ควรปรับแผน'}
                        </div>

                        {m.freedInstallments.length > 0 && (
                          <div
                            className={`mt-1.5 text-xs font-semibold truncate ${
                              isSelected
                                ? 'text-emerald-300 dark:text-emerald-700'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            +ผ่อนหมด {m.freedInstallments.length} รายการ
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Transparent Itemized Month Inspector Drawer */}
              {selectedMonthDetail && (
                <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-zinc-800">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        รายละเอียดรายรับ-รายจ่าย
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100 mt-0.5">
                        {selectedMonthDetail.fullLabel}
                      </h3>
                    </div>

                    <div className="text-right tabular-nums">
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        เงินคงเหลือใช้ได้สุทธิ
                      </div>
                      <div
                        className={`text-xl font-bold mt-0.5 ${
                          selectedMonthDetail.netSpendableCash < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {fmt(selectedMonthDetail.netSpendableCash)}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {selectedMonthDetail.netSpendableCash >= 0
                          ? `เฉลี่ยใช้ได้วันละ ${fmt(selectedMonthDetail.spendablePerDay)}`
                          : 'งบเดือนนี้ติดลบ ลองปรับแผนล่วงหน้าหรือลดเป้าออม'}
                      </div>
                    </div>
                  </div>

                  {/* Freed Installments Celebration Callout */}
                  {selectedMonthDetail.freedInstallments.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                      <div className="font-semibold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ปลดภาระผ่อนในเดือนนี้
                      </div>
                      {selectedMonthDetail.freedInstallments.map((f) => (
                        <div key={f.id} className="tabular-nums opacity-90">
                          ผ่อนหมด &ldquo;{f.title}&rdquo; แล้ว — มีเงินเหลือใช้เพิ่มเดือนละ{' '}
                          <strong>+{fmt(f.monthlyFreedAmount)}</strong>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Itemized Breakdown Sections */}
                  <div className="space-y-4 text-xs">
                    {/* 1. Income */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                        <span>รายรับที่เข้าเดือนนี้ ({selectedMonthDetail.incomeItems.length})</span>
                        <span className="tabular-nums">
                          {isPrivacyBlurred ? '฿ •••' : `+${formatBaht(selectedMonthDetail.totalIncome)}`}
                        </span>
                      </div>
                      {selectedMonthDetail.incomeItems.length > 0 ? (
                        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {selectedMonthDetail.incomeItems.map((item) => (
                            <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                                  {item.subtitle}
                                  {item.paymentMethodName ? ` · ${item.paymentMethodName}` : ''}
                                </div>
                              </div>
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                                {isPrivacyBlurred ? '฿ •••' : `+${formatBaht(item.amount)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-slate-400 dark:text-zinc-500">ไม่มีรายรับที่ตั้งไว้</p>
                      )}
                    </div>

                    {/* 2. Fixed Bills */}
                    {selectedMonthDetail.fixedBillItems.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                        <div className="flex items-center justify-between font-semibold text-slate-700 dark:text-zinc-300">
                          <span>บิลประจำ ({selectedMonthDetail.fixedBillItems.length})</span>
                          <span className="tabular-nums">
                            {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(selectedMonthDetail.fixedBills)}`}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {selectedMonthDetail.fixedBillItems.map((item) => (
                            <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                                  {item.subtitle}
                                  {item.paymentMethodName ? ` · ${item.paymentMethodName}` : ''}
                                </div>
                              </div>
                              <span className="font-semibold text-slate-800 dark:text-zinc-200 tabular-nums shrink-0">
                                {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(item.amount)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 3. Installments & Card Statements */}
                    {selectedMonthDetail.installmentItems.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                        <div className="flex items-center justify-between font-semibold text-indigo-700 dark:text-indigo-400">
                          <span>งวดผ่อน & บัตรเครดิต ({selectedMonthDetail.installmentItems.length})</span>
                          <span className="tabular-nums">
                            {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(selectedMonthDetail.installments)}`}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {selectedMonthDetail.installmentItems.map((item) => (
                            <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                                  {item.subtitle}
                                  {item.paymentMethodName ? ` · ${item.paymentMethodName}` : ''}
                                </div>
                              </div>
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums shrink-0">
                                {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(item.amount)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4. Annual Bills */}
                    {selectedMonthDetail.annualBillItems.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                        <div className="flex items-center justify-between font-semibold text-teal-700 dark:text-teal-400">
                          <span>บิลรายปี / กันออมล่วงหน้า ({selectedMonthDetail.annualBillItems.length})</span>
                          <span className="tabular-nums">
                            {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(selectedMonthDetail.annualBills)}`}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {selectedMonthDetail.annualBillItems.map((item) => (
                            <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                                  {item.subtitle}
                                </div>
                              </div>
                              <span className="font-semibold text-teal-600 dark:text-teal-400 tabular-nums shrink-0">
                                {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(item.amount)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 5. Planned Events */}
                    {selectedMonthDetail.plannedExpenseItems.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                        <div className="flex items-center justify-between font-semibold text-amber-700 dark:text-amber-400">
                          <span>แผนรายจ่ายล่วงหน้า ({selectedMonthDetail.plannedExpenseItems.length})</span>
                          <span className="tabular-nums">
                            {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(selectedMonthDetail.plannedExpenses)}`}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {selectedMonthDetail.plannedExpenseItems.map((item) => (
                            <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                                  {item.subtitle}
                                  {item.paymentMethodName ? ` · ${item.paymentMethodName}` : ''}
                                </div>
                              </div>
                              <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                                {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(item.amount)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 6. Locked Savings */}
                    {selectedMonthDetail.savingsItems.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                        <div className="flex items-center justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                          <span className="inline-flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5" />
                            เงินเก็บที่กันไว้ล่วงหน้า
                          </span>
                          <span className="tabular-nums">
                            {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(selectedMonthDetail.lockedSavings)}`}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {selectedMonthDetail.savingsItems.map((item) => (
                            <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                                  {item.subtitle}
                                </div>
                              </div>
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                                {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(item.amount)}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Right 5 Cols: Planned Future Events */}
            <section className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <SlidersHorizontal className="w-4 h-4 text-amber-500" />
                    แผนรายจ่าย / รายรับอนาคต
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    เปิด-ปิด หรือสลับจ่ายสดกับผ่อน 0% เพื่อดูผลต่อกราฟทันที
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddPlanModal}
                  className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  เพิ่มแผน
                </button>
              </div>

              {plannedExpenses.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    ยังไม่มีแผนรายจ่ายหรือรายรับในอนาคต
                  </p>
                  <p className="text-xs text-slate-400 dark:text-zinc-500">
                    เช่น ทริปท่องเที่ยว ค่าเทอม ประกัน หรือโบนัสที่คาดว่าจะได้รับ
                  </p>
                  <button
                    type="button"
                    onClick={openAddPlanModal}
                    className="mt-2 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-800 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800"
                  >
                    + เพิ่มแผนแรก
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {plannedExpenses
                    .slice()
                    .sort((a, b) => a.targetDate.localeCompare(b.targetDate))
                    .map((plan) => {
                      const isEnabled = plan.enabled !== false;
                      const isIncome = plan.type === 'income';
                      const isSimInstallment =
                        !isIncome &&
                        plan.paymentMode === 'installment' &&
                        (plan.installmentMonths ?? 1) > 1;
                      const monthsCount = plan.installmentMonths || 10;
                      const monthlySlice = Math.round(plan.amount / Math.max(1, monthsCount));
                      const linkedCard = plan.paymentMethodId
                        ? cardMap.get(plan.paymentMethodId)
                        : undefined;

                      return (
                        <div
                          key={plan.id}
                          className={`py-3.5 space-y-2.5 transition-opacity ${
                            isEnabled ? 'opacity-100' : 'opacity-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {isIncome ? (
                                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <TrendingDown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                )}
                                <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                                  {plan.title}
                                </span>
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                                {formatThaiMonthShortWithYear(plan.targetDate.slice(0, 7))}
                                {linkedCard ? ` · ${linkedCard.nickname}` : ''}
                                {isSimInstallment
                                  ? ` · ผ่อน 0% ${monthsCount} ด. (${fmt(monthlySlice)}/ด.)`
                                  : isIncome
                                    ? ' · รายรับคาดการณ์'
                                    : ' · จ่ายสดก้อนเดียว'}
                              </div>
                              {plan.note && (
                                <p className="mt-0.5 text-xs text-slate-400 dark:text-zinc-500 line-clamp-2">
                                  {plan.note}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right tabular-nums">
                                <div
                                  className={`text-sm font-bold ${
                                    isIncome
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-900 dark:text-zinc-100'
                                  }`}
                                >
                                  {isPrivacyBlurred
                                    ? '฿ •••'
                                    : `${isIncome ? '+' : '-'}${formatBaht(plan.amount)}`}
                                </div>
                              </div>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={isEnabled}
                                aria-label={`เปิดหรือปิดแผน ${plan.title}`}
                                onClick={() => onTogglePlannedExpenseEnabled(plan.id)}
                                className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
                                  isEnabled
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-300 dark:bg-zinc-700'
                                }`}
                              >
                                <span
                                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                                    isEnabled ? 'translate-x-4' : 'translate-x-0'
                                  }`}
                                />
                              </button>
                            </div>
                          </div>

                          {/* Action Row */}
                          <div className="flex items-center justify-between gap-2">
                            {!isIncome ? (
                              <button
                                type="button"
                                onClick={() => onTogglePlannedExpensePaymentMode(plan.id, 10)}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              >
                                <Layers className="w-3 h-3 text-indigo-500" />
                                {isSimInstallment
                                  ? 'สลับเป็นจ่ายสด'
                                  : 'สลับเป็นผ่อน 10 ด.'}
                              </button>
                            ) : (
                              <span className="text-xs text-emerald-600 dark:text-emerald-400">
                                {isEnabled ? 'รวมในพยากรณ์แล้ว' : 'ปิดชั่วคราว'}
                              </span>
                            )}

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditPlanModal(plan)}
                                aria-label={`แก้ไขแผน ${plan.title}`}
                                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeletePlannedExpense(plan.id)}
                                aria-label={`ลบแผน ${plan.title}`}
                                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}

              {/* Summary Footer */}
              {plannedExpenses.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                  <span>เปิดใช้อยู่ {forecast.activeWhatIfCount} แผน</span>
                  <span>
                    จ่าย {fmt(forecast.totalEnabledPlannedExpense)}
                    {forecast.totalEnabledPlannedIncome > 0
                      ? ` · รับ +${fmt(forecast.totalEnabledPlannedIncome)}`
                      : ''}
                  </span>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: TARGET SAVINGS VAULT & PROTECTED MONEY ZONE PLANNER
         ===================================================================== */}
      {subTab === 'savings' && (
        <div className="space-y-5">
          {/* 3-Tier Protected Money Zone Guardrail Banner & Visual Meter */}
          <section className={`p-5 sm:p-6 rounded-2xl border space-y-4 ${guardrailMeta.surfaceClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <GuardrailIcon className={`w-5 h-5 shrink-0 mt-0.5 ${guardrailMeta.textClass}`} />
                <div className="space-y-1">
                  <div className={`text-xs font-semibold ${guardrailMeta.textClass}`}>
                    {protectedPlan.guardrailBadge} · {protectedPlan.monthLabelFull}
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                    {protectedPlan.guardrailHeadline}
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed tabular-nums">
                    {protectedPlan.guardrailDetail}
                  </p>
                </div>
              </div>

              <div className="sm:text-right shrink-0 tabular-nums">
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  เงินเก็บคาดการณ์เดือนนี้
                </div>
                <div className={`text-2xl font-bold ${guardrailMeta.textClass}`}>
                  {fmt(protectedPlan.projectedNetSavings)}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  จากเป้าที่กันไว้ {fmt(protectedPlan.lockedSavings)}
                </div>
              </div>
            </div>

            {/* 3-Tier Visual Progress Meter */}
            <div className="space-y-2">
              <div className="relative h-3 w-full rounded-full bg-white/80 dark:bg-zinc-900/80 overflow-hidden border border-black/5 dark:border-white/5">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.max(0, protectedPlan.variableUsagePercent))}%`,
                    backgroundColor: guardrailMeta.barColor,
                  }}
                />
                <div
                  title="จุดเตือน 75%"
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-500/70"
                  style={{ left: '75%' }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-zinc-400 tabular-nums">
                <span>
                  ใช้จ่ายผันแปรไปแล้ว {fmt(protectedPlan.variableSpentSoFar)} / เพดาน{' '}
                  {fmt(protectedPlan.maxSafeVariableSpend)} ({Math.round(protectedPlan.variableUsagePercent)}%)
                </span>
                <span>
                  {protectedPlan.breachAmount > 0
                    ? `เกินเข้าเงินเก็บแล้ว ${fmt(protectedPlan.breachAmount)}`
                    : `เหลือพื้นที่ปลอดภัย ${fmt(Math.max(0, protectedPlan.remainingVariableBudget))}`}
                </span>
              </div>
            </div>

            {/* Actionable Advice */}
            {protectedPlan.actionableTips.length > 0 && (
              <div className="pt-3 border-t border-black/5 dark:border-white/10 space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  คำแนะนำเพิ่มเติม:
                </div>
                {protectedPlan.actionableTips.map((tip, i) => (
                  <div
                    key={i}
                    className="text-xs text-slate-700 dark:text-zinc-300 flex items-start gap-2"
                  >
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-60" />
                    <span>{tip}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2-Column Core Bento */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left 5 Cols: Savings Input */}
            <section className="lg:col-span-5 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-500" />
                    ตั้งเป้าเงินเก็บ
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                    กำหนดยอดที่อยากเก็บสำหรับ <strong className="text-slate-800 dark:text-zinc-200">{protectedPlan.monthLabelFull}</strong> ระบบจะกันไว้ก่อนทันที
                  </p>
                </div>

                {/* Scope Segmented Switch */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900">
                  <button
                    type="button"
                    onClick={() => setTargetScope('month')}
                    className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                      targetScope === 'month'
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    เฉพาะเดือนนี้
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetScope('default')}
                    className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                      targetScope === 'default'
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    ค่าเริ่มต้นทุกเดือน
                  </button>
                </div>

                {/* Input Row */}
                <div className="space-y-2">
                  <label
                    htmlFor="target-savings-input"
                    className="text-xs font-medium text-slate-600 dark:text-zinc-400"
                  >
                    {targetScope === 'month'
                      ? `ยอดเงินเก็บสำหรับ${protectedPlan.monthLabelFull} (บาท)`
                      : 'เป้าเก็บเงินประจำทุกเดือน (บาท)'}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                        ฿
                      </span>
                      <input
                        id="target-savings-input"
                        type="number"
                        min="0"
                        step="any"
                        value={savingsDraft}
                        onChange={(e) => setSavingsDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleApplySavingsTarget();
                          }
                        }}
                        className="w-full h-12 pl-8 pr-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleApplySavingsTarget()}
                      className="h-12 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Check className="w-4 h-4" />
                      บันทึก
                    </button>
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[3000, 5000, 8000, 10000, 15000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleApplySavingsTarget(amt)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                        protectedPlan.lockedSavings === amt
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                      }`}
                    >
                      {formatBaht(amt)}
                    </button>
                  ))}
                </div>
              </div>

              {protectedPlan.savingsTarget.isMonthOverride && (
                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 tabular-nums">
                    เป้าเฉพาะเดือนนี้ (ปกติ {fmt(protectedPlan.savingsTarget.defaultTargetAmount)})
                  </span>
                  <button
                    type="button"
                    onClick={() => onSetMonthSavingsOverride(yearMonth, null)}
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-zinc-200 hover:underline whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    คืนค่าปกติ
                  </button>
                </div>
              )}
            </section>

            {/* Right 7 Cols: Monthly Allocation Summary */}
            <section className="lg:col-span-7 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 flex flex-col justify-between gap-5">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                  สรุปการจัดสรรเงินเดือนนี้
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  หักภาระคงที่และเงินเก็บก่อน เพื่อคำนวณงบใช้จ่ายรายวัน
                </p>

                <div className="mt-4 divide-y divide-slate-100 dark:divide-zinc-800/80 text-xs tabular-nums">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-zinc-300 font-medium">
                      1. รายรับรวมเดือนนี้
                    </span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                      {isPrivacyBlurred ? '฿ •••' : `+${formatBaht(protectedPlan.totalProjectedIncome)}`}
                    </span>
                  </div>

                  <div className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-zinc-300 font-medium">
                        2. หักบิลประจำ ผ่อน และแผนล่วงหน้า
                      </span>
                      <span className="font-bold text-slate-900 dark:text-zinc-100 text-sm">
                        {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(protectedPlan.totalCommittedObligations)}`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 dark:text-zinc-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>บิลประจำ {fmt(protectedPlan.fixedBillsTotal)}</span>
                      <span>· งวดผ่อน {fmt(protectedPlan.installmentsTotal)}</span>
                      <span>· บิลรายปี/กันออม {fmt(protectedPlan.annualBillsTotal)}</span>
                      {protectedPlan.plannedExpensesTotal > 0 && (
                        <span>· แผนล่วงหน้า {fmt(protectedPlan.plannedExpensesTotal)}</span>
                      )}
                    </div>
                  </div>

                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      3. หักเงินเก็บที่กันไว้
                    </span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                      {isPrivacyBlurred ? '฿ •••' : `-${formatBaht(protectedPlan.lockedSavings)}`}
                    </span>
                  </div>

                  <div className="pt-3 flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-zinc-100 text-sm">
                      = งบใช้จ่ายผันแปรทั้งเดือน
                    </span>
                    <span
                      className={`text-lg font-bold ${
                        protectedPlan.rawMaxSafeVariableSpend < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-900 dark:text-zinc-50'
                      }`}
                    >
                      {fmt(protectedPlan.maxSafeVariableSpend)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Actionable Daily & Weekly Target Strip */}
              <div className="p-4 rounded-xl bg-slate-900 dark:bg-zinc-900 text-white grid grid-cols-2 sm:grid-cols-3 gap-4 tabular-nums">
                <div>
                  <div className="text-xs text-slate-400">เป้าหมาย / วัน</div>
                  <div className="mt-1 text-lg font-bold text-white">
                    {fmt(protectedPlan.plannedDailyAllowance)}
                  </div>
                  <div className="text-xs text-slate-400">
                    เฉลี่ย {protectedPlan.daysInMonth} วัน
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-400">เป้าหมาย / สัปดาห์</div>
                  <div className="mt-1 text-lg font-bold text-white">
                    {fmt(protectedPlan.plannedWeeklyAllowance)}
                  </div>
                  <div className="text-xs text-slate-400">กินอยู่ + จิปาถะ</div>
                </div>

                <div className="col-span-2 sm:col-span-1 pt-2 sm:pt-0 border-t sm:border-t-0 sm:border-l border-white/10 sm:pl-4">
                  <div className="text-xs text-emerald-300">
                    ปรับใหม่ ({protectedPlan.remainingDays} วันสุดท้าย)
                  </div>
                  <div className="mt-1 text-lg font-bold text-emerald-400">
                    {fmt(protectedPlan.adjustedDailyAllowanceRemaining)}/วัน
                  </div>
                  <div className="text-xs text-slate-400">
                    หรือ {fmt(protectedPlan.adjustedWeeklyAllowanceRemaining)}/สัปดาห์
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Named Savings Goals */}
          <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                  <PiggyBank className="w-4 h-4 text-emerald-500" />
                  กระปุกออมเงิน
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  ยอดออมรวมทุกกระปุก {fmt(protectedPlan.savingsTarget.subBucketsTotal)}/เดือน
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {protectedPlan.savingsTarget.subBucketsTotal > 0 &&
                  protectedPlan.savingsTarget.subBucketsTotal !==
                    protectedPlan.savingsTarget.defaultTargetAmount && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDefaultSavingsTarget(
                          protectedPlan.savingsTarget.subBucketsTotal
                        )
                      }
                      className="h-9 px-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap tabular-nums"
                    >
                      ใช้ยอดรวม {fmt(protectedPlan.savingsTarget.subBucketsTotal)} เป็นเป้ารายเดือน
                    </button>
                  )}
                <button
                  type="button"
                  onClick={openAddGoalModal}
                  className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  เพิ่มกระปุกออม
                </button>
              </div>
            </div>

            {savingsGoals.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                ยังไม่มีกระปุกออมเงิน — เพิ่มกระปุก เช่น &ldquo;เงินสำรองฉุกเฉิน&rdquo; หรือ &ldquo;เก็บเที่ยวปลายปี&rdquo;
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {savingsGoals.map((goal) => {
                  const pct =
                    goal.targetAmount > 0
                      ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
                      : 0;
                  const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);
                  const monthsToGo =
                    goal.monthlyLockAmount > 0 && remaining > 0
                      ? Math.ceil(remaining / goal.monthlyLockAmount)
                      : 0;

                  return (
                    <div
                      key={goal.id}
                      className="p-4 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/40 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: goal.color }}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                              {goal.title}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                              ออมเดือนละ {fmt(goal.monthlyLockAmount)}
                              {monthsToGo > 0 ? ` · อีก ~${monthsToGo} เดือนถึงเป้า` : ' · ถึงเป้าแล้ว!'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditGoalModal(goal)}
                            aria-label={`แก้ไขกระปุก ${goal.title}`}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 hover:bg-slate-200/60 dark:hover:bg-zinc-800"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSavingsGoal(goal.id)}
                            aria-label={`ลบกระปุก ${goal.title}`}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5 tabular-nums">
                        <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{ width: `${pct}%`, backgroundColor: goal.color }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 dark:text-zinc-100">
                            สะสมแล้ว {fmt(goal.currentAmount)}
                          </span>
                          <span className="text-slate-500 dark:text-zinc-400">
                            เป้า {fmt(goal.targetAmount)} ({pct}%)
                          </span>
                        </div>
                      </div>

                      {goal.note && (
                        <p className="text-xs text-slate-400 dark:text-zinc-500">{goal.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: ADD / EDIT PLANNED FUTURE EVENT (WHAT-IF SIMULATOR)
         ===================================================================== */}
      {planModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/45 dark:bg-black/70 backdrop-blur-xs md:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPlanModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingPlan ? 'แก้ไขแผนอนาคต' : 'เพิ่มแผนอนาคต'}
            className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
          >
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                {editingPlan ? 'แก้ไขแผนอนาคต' : 'เพิ่มแผนรายจ่าย / รายรับอนาคต'}
              </h3>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                aria-label="ปิด"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePlan} className="p-5 overflow-y-auto space-y-4">
              {/* Type Switch */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setPlanType('expense')}
                  className={`h-10 rounded-lg text-xs font-semibold transition-colors ${
                    planType === 'expense'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  แผนรายจ่ายล่วงหน้า
                </button>
                <button
                  type="button"
                  onClick={() => setPlanType('income')}
                  className={`h-10 rounded-lg text-xs font-semibold transition-colors ${
                    planType === 'income'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  รายรับคาดการณ์ (โบนัส/งานเสริม)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ชื่อแผน / รายการ
                  </label>
                  <input
                    type="text"
                    required
                    value={planTitle}
                    onChange={(e) => setPlanTitle(e.target.value)}
                    placeholder={
                      planType === 'income'
                        ? 'เช่น โบนัสปลายปี, คืนภาษี'
                        : 'เช่น ทริปเชียงใหม่, ค่าเทอม, ซื้อ iPad'
                    }
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    จำนวนเงินรวม (บาท)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    required
                    value={planAmount}
                    onChange={(e) => setPlanAmount(e.target.value)}
                    placeholder="8000"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm font-semibold tabular-nums text-slate-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    เดือนที่วางแผนไว้
                  </label>
                  <select
                    value={planTargetMonth}
                    onChange={(e) => setPlanTargetMonth(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100 tabular-nums"
                  >
                    {futureMonthChoices.map((c) => (
                      <option key={c.ym} value={c.ym}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400 flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5" />
                    บัตร / บัญชีที่คาดว่าจะใช้
                  </label>
                  <select
                    value={planPaymentMethodId}
                    onChange={(e) => setPlanPaymentMethodId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  >
                    <option value="">ไม่ระบุ (เงินสด/บัญชีทั่วไป)</option>
                    {cards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nickname}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Cash vs Simulated 0% Installment Selector for Expenses */}
              {planType === 'expense' && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 space-y-3">
                  <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                    วิธีจ่ายเงินที่ต้องการจำลอง
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPlanPaymentMode('cash')}
                      className={`h-9 rounded-lg text-xs font-semibold border transition-colors ${
                        planPaymentMode === 'cash'
                          ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700'
                      }`}
                    >
                      จ่ายสดก้อนเดียว
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlanPaymentMode('installment')}
                      className={`h-9 rounded-lg text-xs font-semibold border transition-colors ${
                        planPaymentMode === 'installment'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700'
                      }`}
                    >
                      จำลองผ่อน 0% รายเดือน
                    </button>
                  </div>

                  {planPaymentMode === 'installment' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-500 dark:text-zinc-400">
                          จำนวนงวด:
                        </span>
                        {INSTALLMENT_SIM_CHIPS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setPlanInstallmentMonths(m)}
                            className={`h-7 px-2.5 rounded-md text-xs font-semibold tabular-nums ${
                              planInstallmentMonths === m
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700'
                            }`}
                          >
                            {m} ด.
                          </button>
                        ))}
                      </div>
                      {parseFloat(planAmount) > 0 && (
                        <div className="text-xs text-indigo-600 dark:text-indigo-400 tabular-nums">
                          กระจายลงกราฟเดือนละ{' '}
                          <strong>
                            {fmt(
                              Math.round(parseFloat(planAmount) / Math.max(1, planInstallmentMonths))
                            )}
                          </strong>{' '}
                          ต่อเนื่อง {planInstallmentMonths} เดือน เริ่ม {formatThaiMonthShortWithYear(planTargetMonth)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  โน้ตเพิ่มเติม (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={planNote}
                  onChange={(e) => setPlanNote(e.target.value)}
                  placeholder="รายละเอียดหรือเงื่อนไขการตัดสินใจ..."
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-600 dark:text-zinc-300"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 h-11 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-sm font-semibold"
                >
                  {editingPlan ? 'บันทึกการแก้ไข' : 'เพิ่มแผนลงไทม์ไลน์'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: ADD / EDIT SAVINGS SUB-BUCKET
         ===================================================================== */}
      {goalModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/45 dark:bg-black/70 backdrop-blur-xs md:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setGoalModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingGoal ? 'แก้ไขกระปุกออมเงิน' : 'เพิ่มกระปุกออมเงิน'}
            className="w-full md:max-w-md rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
          >
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-500" />
                {editingGoal ? 'แก้ไขกระปุกออมเงิน' : 'เพิ่มกระปุกย่อยในโซนเงินจอง'}
              </h3>
              <button
                type="button"
                onClick={() => setGoalModalOpen(false)}
                aria-label="ปิด"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGoal} className="p-5 space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  ชื่อกระปุกเงินเก็บ
                </label>
                <input
                  type="text"
                  required
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="เช่น เงินสำรองฉุกเฉิน, เก็บเที่ยวญี่ปุ่น"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    เป้าหมายรวม (บาท)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    required
                    value={goalTargetAmt}
                    onChange={(e) => setGoalTargetAmt(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm font-semibold tabular-nums text-slate-900 dark:text-zinc-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    มีอยู่แล้วตอนนี้ (บาท)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={goalCurrentAmt}
                    onChange={(e) => setGoalCurrentAmt(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm font-semibold tabular-nums text-slate-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  จองเก็บเข้ากระปุกนี้เดือนละ (บาท)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  required
                  value={goalMonthlyLock}
                  onChange={(e) => setGoalMonthlyLock(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-zinc-400">สีกระปุก:</span>
                {GOAL_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setGoalColor(c)}
                    aria-label={`เลือกสี ${c}`}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                      goalColor === c
                        ? 'scale-110 ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-zinc-950'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {goalColor === c && <Check className="w-3 h-3 text-white" />}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  โน้ตเป้าหมาย (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={goalNote}
                  onChange={(e) => setGoalNote(e.target.value)}
                  placeholder="เช่น แยกไว้บัญชีออมทรัพย์ดอกเบี้ยสูง"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setGoalModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-600 dark:text-zinc-300"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 h-11 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-sm font-semibold"
                >
                  {editingGoal ? 'บันทึกการแก้ไข' : 'สร้างกระปุกออม'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
