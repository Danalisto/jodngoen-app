import {
  InstallmentPlan,
  PaymentCard,
  PlannedExpense,
  RecurringRule,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '../types/finance';
import { getCurrentYearMonth, getTodayISO, roundSatang, shiftYearMonth } from '../utils/format';
import {
  projectMonthRecurring,
  THAI_MONTHS_FULL,
  THAI_MONTHS_SHORT,
} from './recurringEngine';
import {
  computeInstallmentMetrics,
  isInstallmentPaidInMonth,
} from './cardsInstallmentsEngine';

export type ForecastHorizon = 3 | 6 | 9 | 12;

export type ProtectedGuardrailTier = 'safe' | 'warning' | 'breach';

export interface ResolvedMonthlySavingsTarget {
  yearMonth: string;
  targetAmount: number;
  defaultTargetAmount: number;
  isMonthOverride: boolean;
  subBucketsTotal: number;
  activeSubBuckets: SavingsGoal[];
  unallocatedGeneralSavings: number;
}

export interface ProtectedSavingsPlan {
  yearMonth: string;
  monthLabelFull: string;
  daysInMonth: number;
  elapsedDays: number;
  remainingDays: number;
  /** Income components */
  actualIncomeRecorded: number;
  pendingRecurringIncome: number;
  plannedIncomeInMonth: number;
  totalProjectedIncome: number;
  /** Committed obligations */
  fixedBillsTotal: number;
  installmentsTotal: number;
  annualBillsTotal: number;
  plannedExpensesTotal: number;
  totalCommittedObligations: number;
  /** Locked Protected Savings */
  savingsTarget: ResolvedMonthlySavingsTarget;
  lockedSavings: number;
  /** Reverse Budget Planner result */
  rawMaxSafeVariableSpend: number;
  maxSafeVariableSpend: number;
  /** Variable spending recorded so far in this month (non-recurring, non-installment daily spend) */
  variableSpentSoFar: number;
  /** Remaining variable budget before touching Protected Savings */
  remainingVariableBudget: number;
  /** Percentage of Max Safe Variable Spend used (0 - 999) */
  variableUsagePercent: number;
  /** Daily & Weekly allowances across the full month */
  plannedDailyAllowance: number;
  plannedWeeklyAllowance: number;
  /** Adjusted Daily & Weekly allowances for the remaining days of the month */
  adjustedDailyAllowanceRemaining: number;
  adjustedWeeklyAllowanceRemaining: number;
  /** 3-Tier Guardrail status */
  guardrailTier: ProtectedGuardrailTier;
  guardrailBadge: string;
  guardrailHeadline: string;
  guardrailDetail: string;
  /** Exact Baht eaten into Protected Savings if breaching */
  breachAmount: number;
  /** Projected net savings remaining at month end if spending stops/stays on track */
  projectedNetSavings: number;
  /** Friendly actionable Thai CFO advice */
  actionableTips: string[];
}

export interface PreSaveExpenseImpact {
  candidateAmount: number;
  afterVariableSpent: number;
  afterUsagePercent: number;
  afterRemainingVariable: number;
  afterTier: ProtectedGuardrailTier;
  afterBreachAmount: number;
  afterProjectedNetSavings: number;
  afterDailyAllowance: number;
  headline: string;
  detail: string;
}

export interface ForecastLineItem {
  id: string;
  title: string;
  amount: number;
  category?: string;
  subtitle?: string;
  badge?: string;
  sourceType: 'recurring_income' | 'planned_income' | 'actual_income' | 'fixed_bill' | 'annual_bill' | 'sinking_fund' | 'installment' | 'planned_expense' | 'savings_lock';
  paymentMethodName?: string;
  isWhatIf?: boolean;
}

export interface FreedInstallmentEvent {
  id: string;
  title: string;
  monthlyFreedAmount: number;
}

export interface ForecastMonthProjection {
  yearMonth: string;
  monthIndexOffset: number;
  shortLabel: string;
  fullLabel: string;
  isCurrentMonth: boolean;
  /** Totals for Stacked Bar + Net Line Chart */
  totalIncome: number;
  fixedBills: number;
  installments: number;
  annualBills: number;
  plannedExpenses: number;
  lockedSavings: number;
  /** Variable daily spending already recorded in Month 0 (0 for future months) */
  variableSpentSoFar?: number;
  /** Deficit carried over from prior month when excess deficit couldn't be absorbed by cumulative savings */
  deficitCarryOverApplied?: number;
  totalOutflowsAndSavings: number;
  /** Net Spendable Cash left for daily variable spending (Food, Commute, Lifestyle) */
  netSpendableCash: number;
  /** Cumulative projected savings across the horizon up to this month */
  cumulativeSavings: number;
  /** Positive net cash per day across this month */
  spendablePerDay: number;
  /** Health status for this month */
  monthHealth: 'comfortable' | 'tight' | 'deficit';
  /** Transparent itemized details for clicking into the month drawer */
  incomeItems: ForecastLineItem[];
  fixedBillItems: ForecastLineItem[];
  installmentItems: ForecastLineItem[];
  annualBillItems: ForecastLineItem[];
  plannedExpenseItems: ForecastLineItem[];
  savingsItems: ForecastLineItem[];
  /** Installments that finish right before/in this month freeing up monthly cash */
  freedInstallments: FreedInstallmentEvent[];
}

export interface ForwardCashflowSummary {
  horizon: ForecastHorizon;
  startYearMonth: string;
  months: ForecastMonthProjection[];
  averageNetSpendable: number;
  totalProjectedSavings: number;
  tightestMonth: ForecastMonthProjection | null;
  bestMonth: ForecastMonthProjection | null;
  totalFreedMonthlyFromInstallments: number;
  activeWhatIfCount: number;
  totalEnabledPlannedExpense: number;
  totalEnabledPlannedIncome: number;
}

export function yearMonthDiff(fromYM: string, toYM: string): number {
  const [fy, fm] = fromYM.split('-').map((n) => parseInt(n, 10));
  const [ty, tm] = toYM.split('-').map((n) => parseInt(n, 10));
  return (ty - fy) * 12 + (tm - fm);
}

export function formatThaiMonthShortWithYear(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const mIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
  const yearBE = parseInt(yStr, 10) + 543;
  const shortYear = String(yearBE).slice(-2);
  return `${THAI_MONTHS_SHORT[mIdx]} ${shortYear}`;
}

export function formatThaiMonthFullWithBE(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const mIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
  return `${THAI_MONTHS_FULL[mIdx]} ${year + 543}`;
}

/**
 * Resolves the effective locked savings target for a specific YYYY-MM,
 * supporting both per-month overrides and default recurring monthly lock + named sub-buckets.
 */
export function resolveMonthlySavingsTarget(
  yearMonth: string,
  userProfile: UserProfile,
  savingsGoals: SavingsGoal[] = []
): ResolvedMonthlySavingsTarget {
  const defaultTargetAmount = Math.max(0, userProfile.monthlySavingsTarget ?? 0);
  const overrideVal = userProfile.monthlySavingsOverrides?.[yearMonth];
  const isMonthOverride = typeof overrideVal === 'number' && !Number.isNaN(overrideVal);
  const targetAmount = Math.max(0, isMonthOverride ? overrideVal : defaultTargetAmount);

  const activeSubBuckets = savingsGoals.filter((g) => g.active !== false);
  const subBucketsTotal = activeSubBuckets.reduce(
    (sum, g) => sum + Math.max(0, g.monthlyLockAmount || 0),
    0
  );
  const unallocatedGeneralSavings = Math.max(0, targetAmount - subBucketsTotal);

  return {
    yearMonth,
    targetAmount,
    defaultTargetAmount,
    isMonthOverride,
    subBucketsTotal,
    activeSubBuckets,
    unallocatedGeneralSavings,
  };
}

/**
 * Evaluates all enabled PlannedExpense items impacting a specific YYYY-MM,
 * supporting both lump-sum cash AND simulated 0% installments across N months.
 */
function evaluatePlannedEventsForMonth(
  plannedExpenses: PlannedExpense[],
  yearMonth: string,
  cardNameMap: Map<string, string>
): {
  plannedIncomeItems: ForecastLineItem[];
  plannedExpenseItems: ForecastLineItem[];
  totalPlannedIncome: number;
  totalPlannedExpense: number;
} {
  const plannedIncomeItems: ForecastLineItem[] = [];
  const plannedExpenseItems: ForecastLineItem[] = [];
  let totalPlannedIncome = 0;
  let totalPlannedExpense = 0;

  for (const plan of plannedExpenses) {
    if (plan.completed || plan.enabled === false) continue;
    if (!plan.targetDate || plan.amount <= 0) continue;

    const targetYM = plan.targetDate.slice(0, 7);
    const diff = yearMonthDiff(targetYM, yearMonth);
    const isIncome = plan.type === 'income';
    const paymentMethodName = plan.paymentMethodId
      ? cardNameMap.get(plan.paymentMethodId)
      : undefined;

    if (isIncome) {
      if (diff === 0) {
        totalPlannedIncome += plan.amount;
        plannedIncomeItems.push({
          id: `${plan.id}_${yearMonth}`,
          title: plan.title,
          amount: plan.amount,
          category: plan.category,
          subtitle: plan.note || 'รายรับตามแผนอนาคต',
          badge: 'จำลองแผน',
          sourceType: 'planned_income',
          paymentMethodName,
          isWhatIf: true,
        });
      }
      continue;
    }

    const isSimulatedInstallment =
      plan.paymentMode === 'installment' && (plan.installmentMonths ?? 1) > 1;

    if (isSimulatedInstallment) {
      const totalMonths = Math.max(2, Math.round(plan.installmentMonths ?? 10));
      if (diff >= 0 && diff < totalMonths) {
        const baseSlice = Math.floor((plan.amount / totalMonths) * 100) / 100;
        const monthlySlice =
          diff === totalMonths - 1
            ? roundSatang(plan.amount - baseSlice * (totalMonths - 1))
            : roundSatang(baseSlice);
        totalPlannedExpense = roundSatang(totalPlannedExpense + monthlySlice);
        plannedExpenseItems.push({
          id: `${plan.id}_${yearMonth}`,
          title: `${plan.title} (จำลองผ่อน ${diff + 1}/${totalMonths})`,
          amount: monthlySlice,
          category: plan.category,
          subtitle: `ผ่อน 0% ${totalMonths} เดือน จากยอดรวม ฿${plan.amount.toLocaleString('th-TH')}`,
          badge: 'ผ่อนจำลอง',
          sourceType: 'planned_expense',
          paymentMethodName,
          isWhatIf: true,
        });
      }
    } else if (diff === 0) {
      const amt = roundSatang(plan.amount);
      totalPlannedExpense = roundSatang(totalPlannedExpense + amt);
      plannedExpenseItems.push({
        id: `${plan.id}_${yearMonth}`,
        title: plan.title,
        amount: amt,
        category: plan.category,
        subtitle: plan.note || 'แผนรายจ่ายก้อนใหญ่ (จ่ายสด)',
        badge: 'แผนล่วงหน้า',
        sourceType: 'planned_expense',
        paymentMethodName,
        isWhatIf: true,
      });
    }
  }

  return {
    plannedIncomeItems,
    plannedExpenseItems,
    totalPlannedIncome: roundSatang(totalPlannedIncome),
    totalPlannedExpense: roundSatang(totalPlannedExpense),
  };
}

/**
 * PHASE 4 ENGINE PART 1:
 * Automatic Reverse Budget Planner & 3-Tier Protected Savings Guardrail.
 *
 * Max Safe Variable Spend =
 *   Total Monthly Income
 *   - (Fixed Recurring Bills + Monthly Installments + Annual Bills/Sinking Reserve + Planned Events)
 *   - Protected Locked Savings
 */
export function computeProtectedSavingsPlan(params: {
  yearMonth: string;
  userProfile: UserProfile;
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  installments: InstallmentPlan[];
  cards: PaymentCard[];
  savingsGoals: SavingsGoal[];
  plannedExpenses: PlannedExpense[];
}): ProtectedSavingsPlan {
  const {
    yearMonth,
    userProfile,
    transactions,
    recurringRules,
    installments,
    cards,
    savingsGoals,
    plannedExpenses,
  } = params;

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
  }

  const cardNameMap = new Map(cards.map((c) => [c.id, c.nickname]));
  const monthTxs = transactions.filter((t) => t.date.startsWith(yearMonth));

  // 1. Income: Actual recorded + unmaterialized active recurring income + enabled planned income
  const actualIncomeRecorded = monthTxs
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const recurringSummary = projectMonthRecurring(
    recurringRules,
    transactions,
    yearMonth,
    userProfile
  );

  const pendingRecurringIncome = recurringSummary.items
    .filter((i) => i.rule.type === 'income' && i.status === 'pending')
    .reduce((sum, i) => sum + i.effectiveAmount, 0);

  const plannedEval = evaluatePlannedEventsForMonth(
    plannedExpenses,
    yearMonth,
    cardNameMap
  );

  const combinedIncome = roundSatang(
    actualIncomeRecorded + pendingRecurringIncome + plannedEval.totalPlannedIncome
  );

  const totalProjectedIncome =
    combinedIncome > 0
      ? combinedIncome
      : roundSatang(Math.max(0, userProfile.primaryMonthlyIncome ?? 0));

  // 2. Committed Fixed Bills (materialized + pending recurring monthly expenses; exclude bills already settled prior to carry-forward balance!)
  const fixedBillsTotal = roundSatang(
    recurringSummary.monthlyExpenseItems
      .filter((i) => i.status === 'confirmed' || i.status === 'pending')
      .reduce((sum, i) => {
        if (i.rule.monthlyOverrides?.[yearMonth]?.alreadyPaidBeforeCarryover && !i.materializedTx) {
          return sum;
        }
        if (i.materializedTx) {
          return sum + (i.materializedTx.myShareAmount ?? i.materializedTx.amount);
        }
        return sum + i.myShareAmount;
      }, 0)
  );

  // 3. Committed Annual & Multi-Month Bills (no double-charge: if already paid/materialized in this month, use actual paid amount; else reserve 1/N sinking fund on off-months or full due amount on due month)
  const annualBillsTotal = roundSatang(
    recurringSummary.annualExpenseItems.reduce((sum, i) => {
      if (!i.rule.active || i.status === 'skipped') return sum;
      if (i.rule.monthlyOverrides?.[yearMonth]?.alreadyPaidBeforeCarryover && !i.materializedTx) {
        return sum;
      }
      if (i.materializedTx) {
        return sum + (i.materializedTx.myShareAmount ?? i.materializedTx.amount);
      }
      if (i.isDueThisMonth) {
        return sum + (i.rule.sinkingFundEnabled ? roundSatang(i.myShareAmount / i.cycleIntervalMonths) : i.myShareAmount);
      }
      if (i.rule.sinkingFundEnabled) {
        return sum + i.sinkingMonthlyReserve;
      }
      return sum;
    }, 0)
  );

  // 4. Committed Installments for this month (already posted + upcoming active anchored to startDate)
  const installmentsTotal = roundSatang(
    installments.reduce((sum, plan) => {
      const metrics = computeInstallmentMetrics(plan, cards, transactions, yearMonth);
      if (metrics.isPaidThisMonth) {
        const tx = monthTxs.find((t) => t.installmentId === plan.id && t.type === 'expense');
        return sum + (tx ? tx.myShareAmount ?? tx.amount : metrics.myMonthlyShare);
      }
      if (!metrics.isPaidOff && plan.active) {
        const startYM = plan.startDate?.slice(0, 7);
        if (startYM && /^\d{4}-\d{2}$/.test(startYM) && yearMonth < startYM) {
          return sum;
        }
        return sum + metrics.myMonthlyShare;
      }
      return sum;
    }, 0)
  );

  const plannedExpensesTotal = roundSatang(plannedEval.totalPlannedExpense);

  const totalCommittedObligations = roundSatang(
    fixedBillsTotal + installmentsTotal + annualBillsTotal + plannedExpensesTotal
  );

  // 5. Protected Locked Savings
  const savingsTarget = resolveMonthlySavingsTarget(yearMonth, userProfile, savingsGoals);
  const lockedSavings = roundSatang(savingsTarget.targetAmount);

  // 6. Reverse Budget Formula
  const rawMaxSafeVariableSpend = roundSatang(
    totalProjectedIncome - totalCommittedObligations - lockedSavings
  );
  const maxSafeVariableSpend = Math.max(0, rawMaxSafeVariableSpend);

  // 7. Variable Spending So Far (exclude recurring & installment txs already in committed obligations, plus settlements/card bill payments)
  const variableSpentSoFar = roundSatang(
    monthTxs
      .filter(
        (tx) =>
          tx.type === 'expense' && !tx.recurringSourceId && !tx.installmentId
      )
      .reduce((sum, tx) => sum + (tx.myShareAmount ?? tx.amount), 0)
  );

  const remainingVariableBudget = roundSatang(rawMaxSafeVariableSpend - variableSpentSoFar);
  const variableUsagePercent =
    maxSafeVariableSpend > 0
      ? (variableSpentSoFar / maxSafeVariableSpend) * 100
      : variableSpentSoFar > 0 || rawMaxSafeVariableSpend < 0
        ? 100 + Math.min(100, Math.round(Math.abs(remainingVariableBudget) / Math.max(1, lockedSavings || 1000) * 100))
        : 0;

  const plannedDailyAllowance = Math.floor(maxSafeVariableSpend / Math.max(1, daysInMonth));
  const plannedWeeklyAllowance = Math.floor((maxSafeVariableSpend / Math.max(1, daysInMonth)) * 7);
  const adjustedDailyAllowanceRemaining =
    remainingVariableBudget > 0
      ? Math.floor(remainingVariableBudget / Math.max(1, remainingDays))
      : 0;
  const adjustedWeeklyAllowanceRemaining = adjustedDailyAllowanceRemaining * 7;

  // 8. Exact 3-Tier Guardrail Status
  let guardrailTier: ProtectedGuardrailTier = 'safe';
  let guardrailBadge = 'อยู่ในแผนสบายมาก';
  let guardrailHeadline = 'เงินเก็บที่จองไว้ปลอดภัย 100%';
  let guardrailDetail = `คุณใช้งบผันแปรไปแล้ว ${Math.round(variableUsagePercent)}% ของเพดาน ฿${maxSafeVariableSpend.toLocaleString('th-TH')} · ช่วงที่เหลือใช้ได้เฉลี่ยวันละ ฿${adjustedDailyAllowanceRemaining.toLocaleString('th-TH')}`;
  let breachAmount = 0;
  let projectedNetSavings = lockedSavings;
  const actionableTips: string[] = [];

  if (totalProjectedIncome <= 0) {
    guardrailTier = 'safe';
    guardrailBadge = 'รอตั้งค่ารายรับเดือนนี้';
    guardrailHeadline = 'เพิ่มรายรับหรือรายได้ประจำเพื่อคำนวณแผนเงินเก็บ';
    guardrailDetail = 'เมื่อมีข้อมูลรายรับ ระบบจะคำนวณงบใช้จ่ายรายวันและรายสัปดาห์ให้อัตโนมัติ';
  } else if (remainingVariableBudget < 0 || variableUsagePercent >= 100) {
    guardrailTier = 'breach';
    breachAmount = Math.round(Math.abs(Math.min(0, remainingVariableBudget)));
    projectedNetSavings = Math.max(0, lockedSavings - breachAmount);
    const recoverPerDay = Math.ceil(breachAmount / Math.max(1, remainingDays));
    guardrailBadge = 'ปรับสมดุลเงินออม';
    guardrailHeadline = 'ค่อย ๆ ปรับยอดใช้จ่ายเพื่อดึงเงินออมกลับเข้าแผน';
    guardrailDetail =
      lockedSavings > 0
        ? `เกินงบใช้จ่ายมา ฿${breachAmount.toLocaleString('th-TH')} (เงินออมคาดการณ์ ฿${projectedNetSavings.toLocaleString('th-TH')}) · ลดลงเฉลี่ยวันละ ~฿${recoverPerDay.toLocaleString('th-TH')} ในอีก ${remainingDays} วัน`
        : `เกินงบใช้จ่ายเดือนนี้ ฿${breachAmount.toLocaleString('th-TH')} · ชะลอรายจ่ายเสริมใน ${remainingDays} วันที่เหลือจะกลับมาสมดุล`;

    actionableTips.push(
      `ลองพักใช้จ่ายสัก ${Math.min(remainingDays, Math.max(1, Math.ceil(breachAmount / Math.max(150, plannedDailyAllowance || 200))))} วัน หรือลดรายจ่ายจิปาถะเฉลี่ยวันละ ~฿${recoverPerDay.toLocaleString('th-TH')}`
    );
    if (plannedExpensesTotal > 0) {
      actionableTips.push(
        `ลองเลื่อนแผนรายจ่ายล่วงหน้า (฿${plannedExpensesTotal.toLocaleString('th-TH')}) ไปเดือนถัดไปหรือแบ่งผ่อน 0%`
      );
    }
    actionableTips.push(
      'แค่เข้ามาจดสม่ำเสมอก็ช่วยคุมเงินได้ดีขึ้นแล้ว'
    );
  } else if (variableUsagePercent >= 75) {
    guardrailTier = 'warning';
    guardrailBadge = 'ใกล้ถึงลิมิตที่ตั้งไว้';
    guardrailHeadline = `ใช้งบไปแล้ว ${Math.round(variableUsagePercent)}% · ใกล้แตะส่วนเงินออม`;
    guardrailDetail = `เหลืองบอีก ฿${Math.round(remainingVariableBudget).toLocaleString('th-TH')} · แนะนำใช้ไม่เกินวันละ ฿${adjustedDailyAllowanceRemaining.toLocaleString('th-TH')} เพื่อเก็บครบ ฿${lockedSavings.toLocaleString('th-TH')}`;
    actionableTips.push(
      `คุมยอดกินอยู่ไม่เกินวันละ ฿${adjustedDailyAllowanceRemaining.toLocaleString('th-TH')} (สัปดาห์ละ ฿${adjustedWeeklyAllowanceRemaining.toLocaleString('th-TH')})`
    );
    actionableTips.push(
      'เลี่ยงการใช้จ่ายก้อนใหญ่ที่ไม่ได้วางแผนจนกว่าจะขึ้นรอบเงินเดือนใหม่'
    );
  } else {
    actionableTips.push(
      `ยอดเยี่ยม! รักษาจังหวะใช้จ่ายไม่เกินวันละ ฿${adjustedDailyAllowanceRemaining.toLocaleString('th-TH')} จะได้เงินเก็บครบ ฿${lockedSavings.toLocaleString('th-TH')}`
    );
    if (remainingVariableBudget > plannedDailyAllowance * remainingDays * 1.15 && remainingDays > 3) {
      actionableTips.push(
        'ตอนนี้ใช้จ่ายประหยัดกว่าแผน มีโอกาสเติมเงินเข้ากระปุกออมเพิ่มตอนสิ้นเดือน'
      );
    }
  }

  return {
    yearMonth,
    monthLabelFull: formatThaiMonthFullWithBE(yearMonth),
    daysInMonth,
    elapsedDays,
    remainingDays,
    actualIncomeRecorded,
    pendingRecurringIncome,
    plannedIncomeInMonth: plannedEval.totalPlannedIncome,
    totalProjectedIncome,
    fixedBillsTotal,
    installmentsTotal,
    annualBillsTotal,
    plannedExpensesTotal,
    totalCommittedObligations,
    savingsTarget,
    lockedSavings,
    rawMaxSafeVariableSpend,
    maxSafeVariableSpend,
    variableSpentSoFar,
    remainingVariableBudget,
    variableUsagePercent,
    plannedDailyAllowance,
    plannedWeeklyAllowance,
    adjustedDailyAllowanceRemaining,
    adjustedWeeklyAllowanceRemaining,
    guardrailTier,
    guardrailBadge,
    guardrailHeadline,
    guardrailDetail,
    breachAmount,
    projectedNetSavings,
    actionableTips,
  };
}

/**
 * Simulates the real-time guardrail impact of a candidate expense BEFORE the user saves it in QuickAddModal.
 */
export function simulateExpenseImpact(
  plan: ProtectedSavingsPlan,
  candidateMyShareAmount: number
): PreSaveExpenseImpact | null {
  if (candidateMyShareAmount <= 0 || plan.totalProjectedIncome <= 0) return null;

  const afterVariableSpent = plan.variableSpentSoFar + candidateMyShareAmount;
  const afterRemainingVariable = plan.rawMaxSafeVariableSpend - afterVariableSpent;
  const afterUsagePercent =
    plan.maxSafeVariableSpend > 0
      ? (afterVariableSpent / plan.maxSafeVariableSpend) * 100
      : 150;

  let afterTier: ProtectedGuardrailTier = 'safe';
  let afterBreachAmount = 0;
  let afterProjectedNetSavings = plan.lockedSavings;
  const afterDailyAllowance =
    afterRemainingVariable > 0
      ? Math.floor(afterRemainingVariable / Math.max(1, plan.remainingDays))
      : 0;

  let headline = '';
  let detail = '';

  if (afterRemainingVariable < 0 || afterUsagePercent >= 100) {
    afterTier = 'breach';
    afterBreachAmount = Math.round(Math.abs(Math.min(0, afterRemainingVariable)));
    afterProjectedNetSavings = Math.max(0, plan.lockedSavings - afterBreachAmount);
    headline = 'เตือน! รายการนี้จะก้าวเข้าสู่โซนเงินเก็บที่จองไว้';
    detail =
      plan.lockedSavings > 0
        ? `จะกินเข้าเงินจองรวม ฿${afterBreachAmount.toLocaleString('th-TH')} (เหลือเงินเก็บคาดการณ์ ฿${afterProjectedNetSavings.toLocaleString('th-TH')})`
        : `เกินงบผันแปรเดือนนี้รวม ฿${afterBreachAmount.toLocaleString('th-TH')}`;
  } else if (afterUsagePercent >= 75) {
    afterTier = 'warning';
    headline = `ใกล้ถึงลิมิตแล้ว (จะใช้ไป ${Math.round(afterUsagePercent)}% ของงบผันแปร)`;
    detail = `หลังบันทึกนี้จะเหลืองบอีก ฿${Math.round(afterRemainingVariable).toLocaleString('th-TH')} (เฉลี่ยวันละ ฿${afterDailyAllowance.toLocaleString('th-TH')})`;
  } else {
    afterTier = 'safe';
    headline = `ยังอยู่ในโซนปลอดภัย (${Math.round(afterUsagePercent)}% ของงบผันแปร)`;
    detail = `เงินเก็บ ฿${plan.lockedSavings.toLocaleString('th-TH')} ปลอดภัย 100% · เหลือใช้ได้อีกวันละ ฿${afterDailyAllowance.toLocaleString('th-TH')}`;
  }

  return {
    candidateAmount: candidateMyShareAmount,
    afterVariableSpent,
    afterUsagePercent,
    afterRemainingVariable,
    afterTier,
    afterBreachAmount,
    afterProjectedNetSavings,
    afterDailyAllowance,
    headline,
    detail,
  };
}

/**
 * PHASE 4 ENGINE PART 2:
 * Multi-Month Forward Cashflow Projector (3 / 6 / 9 / 12 months ahead) + What-If Simulator.
 * Automatically tracks installment drop-offs, annual bills/sinking funds, per-month savings locks,
 * and simulated future one-off expenses/income (cash vs 0% installment spread).
 */
export function projectForwardCashflow(params: {
  startYearMonth: string;
  horizon: ForecastHorizon;
  userProfile: UserProfile;
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  installments: InstallmentPlan[];
  cards: PaymentCard[];
  savingsGoals: SavingsGoal[];
  plannedExpenses: PlannedExpense[];
}): ForwardCashflowSummary {
  const {
    startYearMonth,
    horizon,
    userProfile,
    transactions,
    recurringRules,
    installments,
    cards,
    savingsGoals,
    plannedExpenses,
  } = params;

  const currentYM = getCurrentYearMonth();
  const cardNameMap = new Map(cards.map((c) => [c.id, c.nickname]));

  // Pre-compute baseline installment status at startYearMonth so we know exact future installment schedules
  const installmentBaselines = installments.map((plan) => {
    const paidInStart = isInstallmentPaidInMonth(plan, transactions, startYearMonth);
    const totalMonths = Math.max(1, plan.totalMonths || 1);
    const paidMonths = Math.min(totalMonths, Math.max(0, plan.paidMonths || 0));
    const remaining = plan.isPaidOff ? 0 : Math.max(0, totalMonths - paidMonths);
    const myShare = plan.splitTemplate ? plan.splitTemplate.myActualShare : plan.monthlyAmount;
    const methodLabel =
      (plan.cardId ? cardNameMap.get(plan.cardId) : undefined) ||
      plan.methodLabel ||
      'ผ่อนชำระ';

    return {
      plan,
      paidInStart,
      totalMonths,
      paidMonths,
      remaining,
      myShare,
      methodLabel,
    };
  });

  const months: ForecastMonthProjection[] = [];
  let cumulativeSavings = 0;
  let rollingDeficitCarryOver = 0;

  for (let offset = 0; offset < horizon; offset++) {
    const ym = shiftYearMonth(startYearMonth, offset);
    const [yStr, mStr] = ym.split('-');
    const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();

    const incomeItems: ForecastLineItem[] = [];
    const fixedBillItems: ForecastLineItem[] = [];
    const installmentItems: ForecastLineItem[] = [];
    const annualBillItems: ForecastLineItem[] = [];
    const savingsItems: ForecastLineItem[] = [];
    const freedInstallments: FreedInstallmentEvent[] = [];

    // 1. Recurring Income & Expenses for month ym
    const recSummary = projectMonthRecurring(recurringRules, transactions, ym, userProfile);

    // For offset 0 (current selected month), include any extra non-recurring actual income already recorded
    if (offset === 0) {
      const adHocIncomeTxs = transactions.filter(
        (t) => t.type === 'income' && t.date.startsWith(ym) && !t.recurringSourceId
      );
      for (const tx of adHocIncomeTxs) {
        incomeItems.push({
          id: `actual_${tx.id}`,
          title: tx.title,
          amount: tx.amount,
          subtitle: 'รายรับที่บันทึกแล้วในเดือนนี้',
          badge: 'รับแล้ว',
          sourceType: 'actual_income',
          paymentMethodName: tx.paymentMethodId ? cardNameMap.get(tx.paymentMethodId) : undefined,
        });
      }
    }

    for (const item of recSummary.items) {
      if (!item.rule.active || item.status === 'skipped') continue;
      const pmName =
        (item.rule.paymentMethodId ? cardNameMap.get(item.rule.paymentMethodId) : undefined) ||
        item.rule.paymentMethodLabel;

      if (item.rule.type === 'income') {
        if (!item.isDueThisMonth) continue;
        incomeItems.push({
          id: `rec_inc_${item.rule.id}_${ym}`,
          title: item.rule.title,
          amount: item.materializedTx ? item.materializedTx.amount : item.effectiveAmount,
          category: item.rule.category,
          subtitle: item.timingLabel,
          badge: item.rule.incomeKind === 'variable' ? 'ไม่แน่นอน' : 'ประจำแน่นอน',
          sourceType: 'recurring_income',
          paymentMethodName: pmName,
        });
      } else if (item.isAnnual) {
        const cycleLabel = item.isMultiMonth
          ? `ทุก ${item.cycleIntervalMonths} เดือน`
          : 'รายปี';
        if (item.materializedTx) {
          annualBillItems.push({
            id: `rec_ann_paid_${item.rule.id}_${ym}`,
            title: item.rule.title,
            amount: roundSatang(
              item.materializedTx.myShareAmount ?? item.materializedTx.amount
            ),
            category: item.rule.category,
            subtitle: `ชำระบิล${cycleLabel}แล้วในเดือนนี้`,
            badge: 'จ่ายแล้ว',
            sourceType: 'annual_bill',
            paymentMethodName: pmName,
          });
        } else if (item.rule.sinkingFundEnabled) {
          const reserveAmt = item.isDueThisMonth
            ? roundSatang(item.myShareAmount / item.cycleIntervalMonths)
            : roundSatang(item.sinkingMonthlyReserve);
          annualBillItems.push({
            id: `rec_sf_${item.rule.id}_${ym}`,
            title: `กันเงิน${cycleLabel}: ${item.rule.title}`,
            amount: reserveAmt,
            category: item.rule.category,
            subtitle: `เฉลี่ย 1/${item.cycleIntervalMonths} จาก ฿${item.myShareAmount.toLocaleString('th-TH')}`,
            badge: item.isDueThisMonth ? 'ครบกำหนดเดือนนี้' : 'ทยอยกันเงิน',
            sourceType: 'sinking_fund',
            paymentMethodName: pmName,
          });
        } else if (item.isDueThisMonth) {
          annualBillItems.push({
            id: `rec_ann_${item.rule.id}_${ym}`,
            title: item.rule.title,
            amount: roundSatang(item.myShareAmount),
            category: item.rule.category,
            subtitle: item.timingLabel,
            badge: item.isMultiMonth ? `บิลทุก ${item.cycleIntervalMonths} เดือน` : 'บิลรายปีครบกำหนด',
            sourceType: 'annual_bill',
            paymentMethodName: pmName,
          });
        }
      } else {
        fixedBillItems.push({
          id: `rec_exp_${item.rule.id}_${ym}`,
          title: item.rule.title,
          amount: item.materializedTx
            ? item.materializedTx.myShareAmount ?? item.materializedTx.amount
            : item.myShareAmount,
          category: item.rule.category,
          subtitle: item.rule.splitTemplate
            ? `ส่วนของเรา (บิลเต็ม ฿${item.effectiveAmount.toLocaleString('th-TH')})`
            : item.timingLabel,
          sourceType: 'fixed_bill',
          paymentMethodName: pmName,
        });
      }
    }

    // Fallback to userProfile.primaryMonthlyIncome if user has no active income recurring rules & no income items
    if (incomeItems.length === 0 && (userProfile.primaryMonthlyIncome ?? 0) > 0) {
      incomeItems.push({
        id: `profile_inc_${ym}`,
        title: userProfile.primaryIncomeTitle || 'รายรับหลักประจำเดือน',
        amount: userProfile.primaryMonthlyIncome,
        subtitle: 'อ้างอิงจากโปรไฟล์รายได้หลัก',
        badge: 'ประมาณการ',
        sourceType: 'recurring_income',
      });
    }

    // 2. Installments schedule & automatic drop-off detection (respecting startDate)
    for (const base of installmentBaselines) {
      if (base.plan.isPaidOff || !base.plan.active) continue;
      const startYM = base.plan.startDate?.slice(0, 7);
      if (startYM && /^\d{4}-\d{2}$/.test(startYM) && ym < startYM) {
        continue;
      }

      if (offset === 0) {
        if (base.paidInStart) {
          installmentItems.push({
            id: `ins_${base.plan.id}_${ym}`,
            title: base.plan.title,
            amount: roundSatang(base.myShare),
            category: base.plan.category,
            subtitle: `งวดที่ ${base.paidMonths}/${base.totalMonths} · จ่ายแล้วเดือนนี้`,
            badge: `งวด ${base.paidMonths}/${base.totalMonths}`,
            sourceType: 'installment',
            paymentMethodName: base.methodLabel,
          });
        } else if (base.remaining > 0) {
          const nextNum = Math.min(base.totalMonths, base.paidMonths + 1);
          installmentItems.push({
            id: `ins_${base.plan.id}_${ym}`,
            title: base.plan.title,
            amount: roundSatang(base.myShare),
            category: base.plan.category,
            subtitle: `งวดที่ ${nextNum}/${base.totalMonths} · ตัดทุกวันที่ ${base.plan.billingDay}`,
            badge: `งวด ${nextNum}/${base.totalMonths}`,
            sourceType: 'installment',
            paymentMethodName: base.methodLabel,
          });
        }
      } else {
        // For future months (offset >= 1):
        // If paidInStart was true, offset 1 corresponds to paidMonths + 1.
        // If paidInStart was false, offset 0 took paidMonths + 1, so offset 1 corresponds to paidMonths + 2.
        const installmentNumber = base.paidInStart
          ? base.paidMonths + offset
          : base.paidMonths + offset + 1;

        if (installmentNumber <= base.totalMonths) {
          installmentItems.push({
            id: `ins_${base.plan.id}_${ym}`,
            title: base.plan.title,
            amount: base.myShare,
            category: base.plan.category,
            subtitle:
              installmentNumber === base.totalMonths
                ? `งวดสุดท้าย! (${installmentNumber}/${base.totalMonths}) · ตัดวันที่ ${base.plan.billingDay}`
                : `งวดที่ ${installmentNumber}/${base.totalMonths} · ตัดวันที่ ${base.plan.billingDay}`,
            badge:
              installmentNumber === base.totalMonths
                ? `งวดสุดท้าย`
                : `งวด ${installmentNumber}/${base.totalMonths}`,
            sourceType: 'installment',
            paymentMethodName: base.methodLabel,
          });
        } else if (installmentNumber === base.totalMonths + 1) {
          // Exact first month where cashflow is freed!
          freedInstallments.push({
            id: base.plan.id,
            title: base.plan.title,
            monthlyFreedAmount: base.myShare,
          });
        }
      }
    }

    // 3. Planned Future Expenses & What-If Simulations
    const plannedEval = evaluatePlannedEventsForMonth(plannedExpenses, ym, cardNameMap);
    incomeItems.push(...plannedEval.plannedIncomeItems);

    // 4. Protected Locked Savings for month ym
    const savingsTarget = resolveMonthlySavingsTarget(ym, userProfile, savingsGoals);
    if (savingsTarget.targetAmount > 0) {
      if (savingsTarget.activeSubBuckets.length > 0 && !savingsTarget.isMonthOverride) {
        let allocated = 0;
        for (const bucket of savingsTarget.activeSubBuckets) {
          const slice = Math.min(
            Math.max(0, bucket.monthlyLockAmount),
            Math.max(0, savingsTarget.targetAmount - allocated)
          );
          if (slice > 0) {
            allocated += slice;
            savingsItems.push({
              id: `sav_${bucket.id}_${ym}`,
              title: bucket.title,
              amount: slice,
              subtitle: `กระปุกเงินจอง · เป้ารวม ฿${bucket.targetAmount.toLocaleString('th-TH')}`,
              badge: 'ล็อกออม',
              sourceType: 'savings_lock',
            });
          }
        }
        const generalRest = Math.max(0, savingsTarget.targetAmount - allocated);
        if (generalRest > 0) {
          savingsItems.push({
            id: `sav_gen_${ym}`,
            title: 'เงินออมทั่วไป (โซนเงินจอง)',
            amount: generalRest,
            subtitle: 'หักเก็บก่อนคำนวณเงินใช้จ่าย',
            badge: 'ล็อกออม',
            sourceType: 'savings_lock',
          });
        }
      } else {
        savingsItems.push({
          id: `sav_lock_${ym}`,
          title: savingsTarget.isMonthOverride
            ? 'เป้าเงินเก็บพิเศษประจำเดือนนี้'
            : 'เงินเก็บที่จองไว้ประจำเดือน',
          amount: savingsTarget.targetAmount,
          subtitle: savingsTarget.isMonthOverride
            ? 'กำหนดเป้าเฉพาะเดือนนี้'
            : 'หักล่วงหน้าทุกเดือนอัตโนมัติ',
          badge: savingsTarget.isMonthOverride ? 'เป้าเฉพาะเดือน' : 'ล็อกออม',
          sourceType: 'savings_lock',
        });
      }
    }

    const totalIncome = roundSatang(incomeItems.reduce((s, i) => s + i.amount, 0));
    const fixedBills = roundSatang(fixedBillItems.reduce((s, i) => s + i.amount, 0));
    const installmentsTotal = roundSatang(installmentItems.reduce((s, i) => s + i.amount, 0));
    const annualBills = roundSatang(annualBillItems.reduce((s, i) => s + i.amount, 0));
    const plannedExpTotal = roundSatang(plannedEval.totalPlannedExpense);
    const lockedSavings = roundSatang(savingsTarget.targetAmount);

    // For Month 0 (startYearMonth), deduct actual non-recurring/non-installment variable spend already recorded
    // so Month 0 aligns with ProtectedSavingsPlan.remainingVariableBudget!
    const variableSpentInMonth =
      offset === 0
        ? roundSatang(
            transactions
              .filter(
                (tx) =>
                  tx.date.startsWith(ym) &&
                  tx.type === 'expense' &&
                  !tx.recurringSourceId &&
                  !tx.installmentId
              )
              .reduce((sum, tx) => sum + (tx.myShareAmount ?? tx.amount), 0)
          )
        : 0;

    const deficitCarryOverApplied = rollingDeficitCarryOver;
    const totalOutflowsAndSavings = roundSatang(
      fixedBills +
        installmentsTotal +
        annualBills +
        plannedExpTotal +
        lockedSavings +
        variableSpentInMonth
    );
    const netSpendableCash = roundSatang(
      totalIncome - totalOutflowsAndSavings - deficitCarryOverApplied
    );

    if (netSpendableCash >= 0) {
      cumulativeSavings = roundSatang(cumulativeSavings + lockedSavings);
      rollingDeficitCarryOver = 0;
    } else {
      const deficitAbs = Math.abs(netSpendableCash);
      const effectiveSavedThisMonth = roundSatang(Math.max(0, lockedSavings - deficitAbs));
      const excessBeyondLock = roundSatang(Math.max(0, deficitAbs - lockedSavings));
      const absorbedFromPriorSavings = roundSatang(
        Math.min(cumulativeSavings, excessBeyondLock)
      );
      cumulativeSavings = roundSatang(
        Math.max(0, cumulativeSavings + effectiveSavedThisMonth - absorbedFromPriorSavings)
      );
      rollingDeficitCarryOver = roundSatang(
        Math.max(0, excessBeyondLock - absorbedFromPriorSavings)
      );
    }

    const spendablePerDay =
      netSpendableCash > 0 ? Math.floor(netSpendableCash / Math.max(1, daysInMonth)) : 0;

    let monthHealth: ForecastMonthProjection['monthHealth'] = 'comfortable';
    if (netSpendableCash < 0) {
      monthHealth = 'deficit';
    } else if (totalIncome > 0 && netSpendableCash / totalIncome < 0.2) {
      monthHealth = 'tight';
    }

    months.push({
      yearMonth: ym,
      monthIndexOffset: offset,
      shortLabel: formatThaiMonthShortWithYear(ym),
      fullLabel: formatThaiMonthFullWithBE(ym),
      isCurrentMonth: ym === currentYM,
      totalIncome,
      fixedBills,
      installments: installmentsTotal,
      annualBills,
      plannedExpenses: plannedExpTotal,
      lockedSavings,
      variableSpentSoFar: variableSpentInMonth,
      deficitCarryOverApplied,
      totalOutflowsAndSavings,
      netSpendableCash,
      cumulativeSavings,
      spendablePerDay,
      monthHealth,
      incomeItems,
      fixedBillItems,
      installmentItems,
      annualBillItems,
      plannedExpenseItems: plannedEval.plannedExpenseItems,
      savingsItems,
      freedInstallments,
    });
  }

  const averageNetSpendable =
    months.length > 0
      ? Math.round(months.reduce((s, m) => s + m.netSpendableCash, 0) / months.length)
      : 0;

  const tightestMonth =
    months.length > 0
      ? months.reduce((min, m) => (m.netSpendableCash < min.netSpendableCash ? m : min), months[0])
      : null;

  const bestMonth =
    months.length > 0
      ? months.reduce((max, m) => (m.netSpendableCash > max.netSpendableCash ? m : max), months[0])
      : null;

  const totalFreedMonthlyFromInstallments = months.reduce(
    (sum, m) => sum + m.freedInstallments.reduce((s, f) => s + f.monthlyFreedAmount, 0),
    0
  );

  const enabledPlans = plannedExpenses.filter((p) => !p.completed && p.enabled !== false);
  const totalEnabledPlannedExpense = enabledPlans
    .filter((p) => p.type !== 'income')
    .reduce((s, p) => s + p.amount, 0);
  const totalEnabledPlannedIncome = enabledPlans
    .filter((p) => p.type === 'income')
    .reduce((s, p) => s + p.amount, 0);

  return {
    horizon,
    startYearMonth,
    months,
    averageNetSpendable,
    totalProjectedSavings: cumulativeSavings,
    tightestMonth,
    bestMonth,
    totalFreedMonthlyFromInstallments,
    activeWhatIfCount: enabledPlans.length,
    totalEnabledPlannedExpense,
    totalEnabledPlannedIncome,
  };
}
