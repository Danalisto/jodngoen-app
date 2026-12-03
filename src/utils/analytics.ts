import { CategoryConfig, RecurringRule, Transaction, UserProfile } from '../types/finance';
import { getTodayISO, roundSatang } from './format';
import { getReceivableRemainingAmount } from '../engines/splitEngine';
import type { ProtectedSavingsPlan } from '../engines/cashflowForecastEngine';

export interface BudgetPacing {
  category: CategoryConfig;
  spent: number;
  budget: number;
  remaining: number;
  percentUsed: number;
  dailyAllowance: number;
  expectedSpent: number;
  paceStatus: 'under' | 'on-track' | 'ahead' | 'over';
  paceLabel: string;
}

export interface DailySeriesPoint {
  date: string;
  day: number;
  expense: number;
  income: number;
  count: number;
}

export interface CategorySlice {
  id: string;
  name: string;
  value: number;
  color: string;
  percent: number;
}

export interface HeatmapCell {
  date: string | null;
  day: number | null;
  expense: number;
  income: number;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isFuture: boolean;
  isToday: boolean;
}

export interface HabitItemInsight {
  title: string;
  count: number;
  totalAmount: number;
  sentence: string;
}

export type SavingsGuardrailTier = 'safe' | 'approaching' | 'breaching';

export interface MonthlyAnalytics {
  totalIncome: number;
  totalExpense: number;
  /** Actual cash/card outflow paid out before friend repayments */
  totalCashOutflow: number;
  /** Repayments received from friends this month (restores cash, not personal income) */
  settledReceivablesThisMonth: number;
  /** Actual wallet liquidity = totalIncome - totalCashOutflow + settledReceivablesThisMonth */
  actualWalletCash: number;
  /** Total pending receivables owed back by friends across all open bills */
  pendingReceivablesTotal: number;
  /** Monthly sinking fund reserve earmarked for annual bills */
  monthlySinkingFundReserve: number;
  netBalance: number;
  /** Protected Savings Lock subtracted BEFORE computing Spendable Free Cash */
  lockedSavings: number;
  /** Net Spendable Free Cash = unified remaining spendable allowance */
  spendableFreeCash: number;
  /** Safe-to-Spend Today based on remaining budget & protected savings */
  safeToSpendToday: number;
  guardrailTier: SavingsGuardrailTier;
  guardrailMessage: string;
  totalBudget: number;
  overallBudgetRemaining: number;
  daysInMonth: number;
  elapsedDays: number;
  remainingDays: number;
  averageDailyExpense: number;
  averageDailyFood: number;
  noSpendDays: number;
  highestSpendDay: { date: string; amount: number } | null;
  budgetPacings: BudgetPacing[];
  dailySeries: DailySeriesPoint[];
  categoryBreakdown: CategorySlice[];
  heatmapCells: HeatmapCell[];
  topHabits: HabitItemInsight[];
}

function buildThaiHabitSentence(title: string, count: number, totalFormatted: string): string {
  const lower = title.toLowerCase();
  if (
    lower.includes('กาแฟ') ||
    lower.includes('ลาเต้') ||
    lower.includes('อเมริกาโน่') ||
    lower.includes('ชานม')
  ) {
    return `ดื่ม${title}ไป ${count} แก้ว (${totalFormatted})`;
  }
  if (lower.includes('ยิม') || lower.includes('ฟิตเนส')) {
    return `เข้า${title}ไปแล้ว ${count} ครั้ง (${totalFormatted})`;
  }
  if (lower.includes('นม')) {
    return `ซื้อ${title}ไป ${count} ครั้ง (${totalFormatted})`;
  }
  if (lower.includes('รถ') || lower.includes('เดินทาง') || lower.includes('วิน')) {
    return `เดินทาง (${title}) ${count} เที่ยว (${totalFormatted})`;
  }
  return `${title} ${count} ครั้ง (${totalFormatted})`;
}

export function computeMonthlyAnalytics(
  transactions: Transaction[],
  categories: CategoryConfig[],
  yearMonth: string,
  userProfile?: UserProfile,
  recurringRules: RecurringRule[] = [],
  protectedPlan?: ProtectedSavingsPlan
): MonthlyAnalytics {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const daysInMonth = new Date(year, month, 0).getDate();

  const todayISO = getTodayISO();
  const todayYM = todayISO.slice(0, 7);
  const todayDay = parseInt(todayISO.slice(8, 10), 10);

  let elapsedDays = daysInMonth;
  let remainingDays = 1;

  if (yearMonth === todayYM) {
    elapsedDays = Math.min(daysInMonth, Math.max(1, todayDay));
    remainingDays = Math.max(1, daysInMonth - todayDay + 1);
  } else if (yearMonth > todayYM) {
    elapsedDays = 0;
    remainingDays = daysInMonth;
  } else {
    elapsedDays = daysInMonth;
    remainingDays = 1;
  }

  const monthTxs = transactions.filter((t) => t.date.startsWith(yearMonth));

  let totalIncome = 0;
  let totalExpense = 0;
  let totalCashOutflow = 0;
  let settledReceivablesThisMonth = 0;
  const spentByCategory = new Map<string, number>();
  const dailyMap = new Map<string, { expense: number; income: number; count: number }>();

  for (const tx of monthTxs) {
    // Receivable settlements restore cash WITHOUT inflating personal income
    if (tx.type === 'receivable_settlement') {
      settledReceivablesThisMonth = roundSatang(settledReceivablesThisMonth + tx.amount);
      continue;
    }

    // Credit card statement bill payments & inter-account transfers move money without counting as income/expense
    if (tx.type === 'card_bill_payment' || tx.type === 'transfer') {
      continue;
    }

    if (tx.type === 'income') {
      totalIncome = roundSatang(totalIncome + tx.amount);
    } else {
      // Bill split precision: personal budget tracks myShareAmount while wallet tracks totalPaidOut (tx.amount)
      const budgetImpact = roundSatang(
        typeof tx.myShareAmount === 'number' ? tx.myShareAmount : tx.amount
      );
      totalExpense = roundSatang(totalExpense + budgetImpact);
      totalCashOutflow = roundSatang(
        totalCashOutflow + (tx.splitInfo?.totalPaidOut ?? tx.amount)
      );
      const catId = tx.category || tx.categoryId || 'food';
      spentByCategory.set(catId, roundSatang((spentByCategory.get(catId) ?? 0) + budgetImpact));
    }

    const dayRec = dailyMap.get(tx.date) ?? { expense: 0, income: 0, count: 0 };
    if (tx.type === 'income') {
      dayRec.income = roundSatang(dayRec.income + tx.amount);
    } else {
      const budgetImpact = roundSatang(
        typeof tx.myShareAmount === 'number' ? tx.myShareAmount : tx.amount
      );
      dayRec.expense = roundSatang(dayRec.expense + budgetImpact);
    }
    dayRec.count += 1;
    dailyMap.set(tx.date, dayRec);
  }

  const actualWalletCash = roundSatang(
    totalIncome - totalCashOutflow + settledReceivablesThisMonth
  );

  // Pending Host receivables across all transactions
  let pendingReceivablesTotal = 0;
  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.splitInfo?.receivables?.length) continue;
    for (const rec of tx.splitInfo.receivables) {
      pendingReceivablesTotal = roundSatang(
        pendingReceivablesTotal + getReceivableRemainingAmount(rec)
      );
    }
  }

  // Monthly sinking fund reserve for active annual & every_n_months bills with Sinking Fund enabled
  // Avoid double-charging in the due month OR when the bill is already paid/materialized this month
  const materializedRuleIds = new Set(
    monthTxs.map((tx) => tx.recurringSourceId).filter(Boolean)
  );
  const monthlySinkingFundReserve = roundSatang(
    recurringRules.reduce((sum, rule) => {
      const isMultiMonth =
        rule.frequency === 'every_n_months' || rule.timingType === 'every_n_months';
      const isAnnual =
        !isMultiMonth && (rule.frequency === 'annual' || rule.timingType === 'annual');
      if (!rule.active || (!isAnnual && !isMultiMonth) || !rule.sinkingFundEnabled || rule.type !== 'expense') {
        return sum;
      }
      if (materializedRuleIds.has(rule.id)) {
        return sum;
      }
      if (isAnnual && rule.annualMonth === month) {
        return sum;
      }
      const interval = isMultiMonth
        ? Math.max(2, Math.min(24, Math.round(rule.intervalMonths || 6)))
        : 12;
      if (isMultiMonth && rule.nextDueYearMonth === yearMonth) {
        return sum;
      }
      const share = rule.splitTemplate ? rule.splitTemplate.myActualShare : rule.amount;
      return sum + roundSatang(share / interval);
    }, 0)
  );

  const expenseCategories = categories.filter((c) => c.type === 'expense');
  const totalBudget = roundSatang(
    expenseCategories.reduce((sum, c) => sum + (c.budget || 0), 0)
  );
  const overallBudgetRemaining = roundSatang(totalBudget - totalExpense);

  // Protected Savings Lock & Unified Safe-to-Spend Today (Single Source of Truth with ProtectedSavingsPlan)
  const monthOverrideSavings = userProfile?.monthlySavingsOverrides?.[yearMonth];
  const fallbackLockedSavings = roundSatang(
    Math.max(
      0,
      typeof monthOverrideSavings === 'number'
        ? monthOverrideSavings
        : userProfile?.monthlySavingsTarget ?? 0
    )
  );

  let lockedSavings = fallbackLockedSavings;
  let spendableFreeCash = 0;
  let safeToSpendToday = 0;
  let guardrailTier: SavingsGuardrailTier = 'safe';
  let guardrailMessage = 'การใช้จ่ายยังอยู่ในแผน เงินเก็บเดือนนี้ปลอดภัยดีครับ';

  if (protectedPlan) {
    // 100% Unified with Reverse Budget ProtectedSavingsPlan (no split-brain numbers between Banner & Hero!)
    lockedSavings = roundSatang(protectedPlan.lockedSavings);
    spendableFreeCash = roundSatang(protectedPlan.remainingVariableBudget);
    safeToSpendToday = protectedPlan.adjustedDailyAllowanceRemaining;
    guardrailTier =
      protectedPlan.guardrailTier === 'breach'
        ? 'breaching'
        : protectedPlan.guardrailTier === 'warning'
          ? 'approaching'
          : 'safe';
    guardrailMessage = protectedPlan.guardrailDetail;
  } else {
    // Pending-income cliff fix: add pending active fixed recurring income instead of collapsing to a small side-gig income
    const activeFixedIncomeRules = recurringRules.filter(
      (r) =>
        r.active &&
        r.type === 'income' &&
        r.incomeKind !== 'variable' &&
        r.frequency !== 'annual' &&
        r.timingType !== 'annual'
    );
    const pendingFixedIncome = roundSatang(
      activeFixedIncomeRules
        .filter((r) => !materializedRuleIds.has(r.id) && !r.monthlyOverrides?.[yearMonth]?.skipped)
        .reduce((sum, r) => sum + (r.monthlyOverrides?.[yearMonth]?.amount ?? r.amount), 0)
    );
    const effectiveIncomeBasis =
      activeFixedIncomeRules.length > 0
        ? roundSatang(totalIncome + pendingFixedIncome)
        : roundSatang(Math.max(totalIncome, userProfile?.primaryMonthlyIncome ?? 0));

    spendableFreeCash = roundSatang(
      effectiveIncomeBasis - lockedSavings - monthlySinkingFundReserve - totalExpense
    );

    // Auto-Pilot (default: envelopesEnabled !== true) NEVER clamps spendable cash by category envelopes!
    const useEnvelopes = Boolean(userProfile?.envelopesEnabled);
    const safePool =
      effectiveIncomeBasis > 0
        ? useEnvelopes && totalBudget > 0
          ? Math.min(overallBudgetRemaining, spendableFreeCash)
          : spendableFreeCash
        : useEnvelopes
          ? overallBudgetRemaining
          : spendableFreeCash;
    safeToSpendToday = safePool > 0 ? Math.floor(safePool / remainingDays) : 0;

    if (effectiveIncomeBasis > 0 && spendableFreeCash < 0) {
      guardrailTier = 'breaching';
      const breachAmt = Math.abs(Math.round(spendableFreeCash));
      const recoverPerDay = Math.ceil(breachAmt / Math.max(1, remainingDays));
      guardrailMessage = `ไม่เป็นไรนะครับ เกินแผนมา ฿${breachAmt.toLocaleString('th-TH')} — ค่อย ๆ ลดลงเฉลี่ยวันละ ~฿${recoverPerDay.toLocaleString('th-TH')} ในอีก ${remainingDays} วันก็ดึงคืนได้ครับ`;
    } else if (
      (useEnvelopes && (overallBudgetRemaining < 0 || (totalBudget > 0 && totalExpense / totalBudget >= 0.8))) ||
      (effectiveIncomeBasis > 0 &&
        effectiveIncomeBasis - lockedSavings > 0 &&
        spendableFreeCash / (effectiveIncomeBasis - lockedSavings) <= 0.2)
    ) {
      guardrailTier = 'approaching';
      guardrailMessage = `ใกล้แตะเพดานงบเดือนนี้แล้ว เลขาแนะนำคุมยอดวันละไม่เกิน ฿${safeToSpendToday.toLocaleString('th-TH')} ครับ`;
    }
  }

  const budgetPacings: BudgetPacing[] = expenseCategories.map((cat) => {
    const spent = roundSatang(spentByCategory.get(cat.id) ?? 0);
    const budget = roundSatang(cat.budget || 0);
    const remaining = roundSatang(budget - spent);
    const percentUsed = budget > 0 ? (spent / budget) * 100 : 0;
    const dailyAllowance = remaining > 0 ? Math.floor(remaining / remainingDays) : 0;
    const expectedSpent = budget > 0 ? (budget / daysInMonth) * elapsedDays : 0;

    let paceStatus: BudgetPacing['paceStatus'] = 'on-track';
    let paceLabel = 'ตามแผน';

    if (budget <= 0) {
      paceStatus = 'on-track';
      paceLabel = 'ไม่ได้ตั้งงบ';
    } else if (spent > budget) {
      paceStatus = 'over';
      paceLabel = 'เกินงบ';
    } else if (spent > expectedSpent * 1.12 && elapsedDays > 0) {
      paceStatus = 'ahead';
      paceLabel = 'เร็วกว่าแผน';
    } else if (spent < expectedSpent * 0.85 && elapsedDays > 0) {
      paceStatus = 'under';
      paceLabel = 'ประหยัดกว่าแผน';
    }

    return {
      category: cat,
      spent,
      budget,
      remaining,
      percentUsed,
      dailyAllowance,
      expectedSpent,
      paceStatus,
      paceLabel,
    };
  });

  const dailySeries: DailySeriesPoint[] = [];
  let highestSpendDay: { date: string; amount: number } | null = null;
  let noSpendDays = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${yearMonth}-${String(day).padStart(2, '0')}`;
    const rec = dailyMap.get(date) ?? { expense: 0, income: 0, count: 0 };
    dailySeries.push({
      date,
      day,
      expense: rec.expense,
      income: rec.income,
      count: rec.count,
    });

    if (rec.expense > 0 && (!highestSpendDay || rec.expense > highestSpendDay.amount)) {
      highestSpendDay = { date, amount: rec.expense };
    }

    const isPastOrToday =
      yearMonth < todayYM || (yearMonth === todayYM && day <= todayDay);
    if (isPastOrToday && rec.expense === 0) {
      noSpendDays += 1;
    }
  }

  const effectiveDays = Math.max(1, elapsedDays);
  const averageDailyExpense = totalExpense / effectiveDays;
  const foodSpent = spentByCategory.get('food') ?? 0;
  const averageDailyFood = foodSpent / effectiveDays;

  const categoryBreakdown: CategorySlice[] = expenseCategories
    .map((cat) => {
      const value = spentByCategory.get(cat.id) ?? 0;
      return {
        id: cat.id,
        name: cat.name,
        value,
        color: cat.color,
        percent: totalExpense > 0 ? (value / totalExpense) * 100 : 0,
      };
    })
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value);

  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const maxDailySpend = Math.max(1, ...dailySeries.map((d) => d.expense));
  const heatmapCells: HeatmapCell[] = [];

  for (let i = 0; i < firstWeekday; i++) {
    heatmapCells.push({
      date: null,
      day: null,
      expense: 0,
      income: 0,
      count: 0,
      level: 0,
      isFuture: false,
      isToday: false,
    });
  }

  for (const pt of dailySeries) {
    const isFuture =
      yearMonth > todayYM || (yearMonth === todayYM && pt.day > todayDay);
    const isToday = pt.date === todayISO;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (pt.expense > 0) {
      const ratio = pt.expense / maxDailySpend;
      if (ratio <= 0.25) level = 1;
      else if (ratio <= 0.5) level = 2;
      else if (ratio <= 0.78) level = 3;
      else level = 4;
    }
    heatmapCells.push({
      date: pt.date,
      day: pt.day,
      expense: pt.expense,
      income: pt.income,
      count: pt.count,
      level,
      isFuture,
      isToday,
    });
  }

  const itemCounts = new Map<string, { displayTitle: string; count: number; total: number }>();
  for (const tx of monthTxs) {
    if (tx.type !== 'expense') continue;
    const normalized = tx.title.trim().toLowerCase();
    if (!normalized) continue;
    const amount = typeof tx.myShareAmount === 'number' ? tx.myShareAmount : tx.amount;
    const existing = itemCounts.get(normalized);
    if (existing) {
      existing.count += 1;
      existing.total += amount;
    } else {
      itemCounts.set(normalized, {
        displayTitle: tx.title.trim(),
        count: 1,
        total: amount,
      });
    }
  }

  const topHabits: HabitItemInsight[] = Array.from(itemCounts.values())
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : b.total - a.total))
    .slice(0, 5)
    .map((item) => {
      const amtStr = `฿${item.total.toLocaleString('th-TH', { maximumFractionDigits: 2 })}`;
      return {
        title: item.displayTitle,
        count: item.count,
        totalAmount: item.total,
        sentence: buildThaiHabitSentence(item.displayTitle, item.count, amtStr),
      };
    });

  return {
    totalIncome,
    totalExpense,
    totalCashOutflow,
    settledReceivablesThisMonth,
    actualWalletCash,
    pendingReceivablesTotal,
    monthlySinkingFundReserve,
    netBalance: roundSatang(totalIncome - totalExpense),
    lockedSavings,
    spendableFreeCash,
    safeToSpendToday,
    guardrailTier,
    guardrailMessage,
    totalBudget,
    overallBudgetRemaining,
    daysInMonth,
    elapsedDays,
    remainingDays,
    averageDailyExpense,
    averageDailyFood,
    noSpendDays,
    highestSpendDay,
    budgetPacings,
    dailySeries,
    categoryBreakdown,
    heatmapCells,
    topHabits,
  };
}
