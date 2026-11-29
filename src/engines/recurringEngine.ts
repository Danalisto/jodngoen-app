import {
  BillSplitInfo,
  RecurringRule,
  RecurringTimingType,
  Transaction,
  UserProfile,
} from '../types/finance';
import { generateId, roundSatang, shiftYearMonth } from '../utils/format';

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export type RecurringItemMonthStatus =
  | 'confirmed'
  | 'pending'
  | 'skipped'
  | 'inactive'
  | 'sinking_reserve'
  | 'off_month';

export interface ProjectedRecurringItem {
  rule: RecurringRule;
  yearMonth: string;
  resolvedDate: string;
  timingLabel: string;
  /** Effective full bill/income amount for this month (after single-month override) */
  effectiveAmount: number;
  /** Personal budget share (for split expenses; otherwise equals effectiveAmount) */
  myShareAmount: number;
  /** Monthly sinking fund reserve (amount / intervalMonths or / 12) */
  sinkingMonthlyReserve: number;
  /** True for annual OR every_n_months multi-month cycle bills */
  isAnnual: boolean;
  /** True specifically when frequency === 'every_n_months' */
  isMultiMonth: boolean;
  /** Effective cycle interval in months (1 = monthly, 2-12 = multi-month/annual) */
  cycleIntervalMonths: number;
  /** True when amountMode === 'variable_estimate' (water/electricity utility bills) */
  isVariableEstimate: boolean;
  /** Next due YYYY-MM label for multi-month bills */
  nextDueYearMonth?: string;
  isDueThisMonth: boolean;
  hasMonthOverride: boolean;
  status: RecurringItemMonthStatus;
  materializedTx?: Transaction;
}

export interface MonthlyRecurringSummary {
  items: ProjectedRecurringItem[];
  incomeFixedItems: ProjectedRecurringItem[];
  incomeVariableItems: ProjectedRecurringItem[];
  monthlyExpenseItems: ProjectedRecurringItem[];
  annualExpenseItems: ProjectedRecurringItem[];
  projectedFixedIncome: number;
  projectedVariableIncome: number;
  projectedMonthlyBillsMyShare: number;
  projectedMonthlyBillsTotalOutflow: number;
  monthlySinkingFundReserve: number;
  pendingCount: number;
  pendingExpenseTotal: number;
  pendingIncomeTotal: number;
  confirmedCount: number;
}

export function formatShortThaiYM(ym?: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return '';
  const [yStr, mStr] = ym.split('-');
  const mIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
  const beShort = String(parseInt(yStr, 10) + 543).slice(-2);
  return `${THAI_MONTHS_SHORT[mIdx]} ${beShort}`;
}

export function diffMonthsYM(anchorYM: string, targetYM: string): number {
  const [ay, am] = anchorYM.split('-').map((n) => parseInt(n, 10));
  const [ty, tm] = targetYM.split('-').map((n) => parseInt(n, 10));
  if (!Number.isFinite(ay) || !Number.isFinite(am) || !Number.isFinite(ty) || !Number.isFinite(tm)) {
    return 0;
  }
  return (ty - ay) * 12 + (tm - am);
}

/**
 * Compute anchor & next due YYYY-MM for an `every_n_months` rule.
 */
export function resolveMultiMonthSchedule(
  rule: Pick<RecurringRule, 'frequency' | 'intervalMonths' | 'lastPaidYearMonth' | 'nextDueYearMonth'>,
  referenceYM: string
): {
  interval: number;
  anchorYM: string;
  nextDueYM: string;
  isDueInRefMonth: boolean;
} {
  const interval = Math.max(2, Math.min(24, Math.round(rule.intervalMonths || 6)));
  const anchorYM =
    (rule.nextDueYearMonth && /^\d{4}-\d{2}$/.test(rule.nextDueYearMonth)
      ? rule.nextDueYearMonth
      : rule.lastPaidYearMonth && /^\d{4}-\d{2}$/.test(rule.lastPaidYearMonth)
        ? shiftYearMonth(rule.lastPaidYearMonth, interval)
        : referenceYM);

  const monthsDiff = diffMonthsYM(anchorYM, referenceYM);
  const mod = ((monthsDiff % interval) + interval) % interval;
  const isDueInRefMonth = mod === 0 && (
    !rule.lastPaidYearMonth ||
    referenceYM > rule.lastPaidYearMonth ||
    referenceYM === anchorYM
  );

  // Determine the upcoming due month >= referenceYM
  let nextDueYM = anchorYM;
  if (diffMonthsYM(anchorYM, referenceYM) > 0) {
    const stepsForward = Math.ceil(diffMonthsYM(anchorYM, referenceYM) / interval);
    nextDueYM = shiftYearMonth(anchorYM, stepsForward * interval);
  } else if (
    rule.lastPaidYearMonth &&
    nextDueYM <= rule.lastPaidYearMonth
  ) {
    nextDueYM = shiftYearMonth(rule.lastPaidYearMonth, interval);
  }

  return { interval, anchorYM, nextDueYM, isDueInRefMonth };
}

export function getEffectiveTimingType(rule: RecurringRule): RecurringTimingType {
  if (rule.timingType) return rule.timingType;
  if (rule.frequency === 'annual') return 'annual';
  if (rule.frequency === 'every_n_months') return 'every_n_months';
  if (rule.timingRule === 'end_of_month') return 'end_of_month';
  if (rule.timingRule === 'start_of_month') return 'start_of_month';
  if (rule.timingRule === 'mid_of_month') return 'mid_of_month';
  if (rule.timingRule === 'flexible_unknown') return 'flexible_unknown';
  return 'specific_day';
}

export function formatRecurringTimingLabel(
  rule: RecurringRule,
  userProfile?: UserProfile,
  referenceYM?: string
): string {
  const timing = getEffectiveTimingType(rule);
  if (rule.frequency === 'every_n_months' || timing === 'every_n_months') {
    const interval = Math.max(2, Math.min(24, Math.round(rule.intervalMonths || 6)));
    const parts = [`จ่ายทุก ${interval} เดือน`];
    if (rule.lastPaidYearMonth && /^\d{4}-\d{2}$/.test(rule.lastPaidYearMonth)) {
      parts.push(`ล่าสุด ${formatShortThaiYM(rule.lastPaidYearMonth)}`);
    }
    const resolvedNext =
      rule.nextDueYearMonth && /^\d{4}-\d{2}$/.test(rule.nextDueYearMonth)
        ? rule.nextDueYearMonth
        : rule.lastPaidYearMonth && /^\d{4}-\d{2}$/.test(rule.lastPaidYearMonth)
          ? shiftYearMonth(rule.lastPaidYearMonth, interval)
          : referenceYM;
    if (resolvedNext) {
      parts.push(`งวดถัดไป ${formatShortThaiYM(resolvedNext)}`);
    }
    return parts.join(' · ');
  }

  switch (timing) {
    case 'on_payday': {
      const paydayText =
        userProfile?.paydayRule === 'end_of_month'
          ? 'วันสิ้นเดือน'
          : userProfile?.paydayRule === 'start_of_month'
            ? 'ต้นเดือน (1–5)'
            : userProfile?.paydayRule === 'mid_of_month'
              ? 'กลางเดือน (15)'
              : userProfile?.paydayRule === 'flexible_unknown'
                ? 'รอบไม่แน่นอน'
                : `วันที่ ${userProfile?.paydayDay ?? 25}`;
      return `หักทันทีวันเงินเดือนเข้า (${paydayText})`;
    }
    case 'start_of_month':
      return `ทุกต้นเดือน (วันที่ ${Math.min(5, Math.max(1, rule.dayOfMonth || 1))})`;
    case 'mid_of_month':
      return 'ทุกกลางเดือน (วันที่ 15)';
    case 'end_of_month':
      return 'ทุกสิ้นเดือน (28/29/30/31 อัตโนมัติ)';
    case 'flexible_unknown':
      return 'วันที่ไม่แน่นอน / ยืดหยุ่น';
    case 'annual': {
      const mIdx = Math.min(12, Math.max(1, rule.annualMonth ?? 1)) - 1;
      return `รายปี ทุกวันที่ ${rule.dayOfMonth || 1} ${THAI_MONTHS_SHORT[mIdx]}`;
    }
    case 'specific_day':
    default:
      return `ทุกวันที่ ${Math.min(31, Math.max(1, rule.dayOfMonth || 1))} ของเดือน`;
  }
}

export function resolveRuleDueDate(
  rule: RecurringRule,
  yearMonth: string,
  userProfile?: UserProfile
): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const daysInMonth = new Date(year, month, 0).getDate();

  const timing = getEffectiveTimingType(rule);
  let targetDay = rule.dayOfMonth || 1;

  if (timing === 'on_payday') {
    if (userProfile?.paydayRule === 'end_of_month') {
      targetDay = daysInMonth;
    } else if (userProfile?.paydayRule === 'start_of_month') {
      targetDay = Math.min(5, Math.max(1, userProfile?.paydayDay ?? 1));
    } else if (userProfile?.paydayRule === 'mid_of_month') {
      targetDay = 15;
    } else if (userProfile?.paydayRule === 'flexible_unknown') {
      targetDay = 1;
    } else {
      targetDay = userProfile?.paydayDay ?? 25;
    }
  } else if (timing === 'start_of_month') {
    targetDay = Math.min(5, Math.max(1, rule.dayOfMonth || 1));
  } else if (timing === 'mid_of_month') {
    targetDay = 15;
  } else if (timing === 'end_of_month') {
    targetDay = daysInMonth;
  } else if (timing === 'flexible_unknown') {
    targetDay = Math.min(daysInMonth, Math.max(1, rule.dayOfMonth || 1));
  }

  const clampedDay = Math.min(daysInMonth, Math.max(1, targetDay));
  return `${yearMonth}-${String(clampedDay).padStart(2, '0')}`;
}

export function projectMonthRecurring(
  rules: RecurringRule[],
  transactions: Transaction[],
  yearMonth: string,
  userProfile?: UserProfile
): MonthlyRecurringSummary {
  const monthNumber = parseInt(yearMonth.split('-')[1], 10) || 1;

  const materializedMap = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (!tx.recurringSourceId) continue;
    const matchesMonth =
      tx.recurringYearMonth === yearMonth ||
      (!tx.recurringYearMonth && tx.date.startsWith(yearMonth));
    if (matchesMonth && !materializedMap.has(tx.recurringSourceId)) {
      materializedMap.set(tx.recurringSourceId, tx);
    }
  }

  const items: ProjectedRecurringItem[] = rules.map((rule) => {
    const isMultiMonth =
      rule.frequency === 'every_n_months' || rule.timingType === 'every_n_months';
    const isYearly =
      !isMultiMonth && (rule.frequency === 'annual' || rule.timingType === 'annual');
    const isAnnualOrMulti = isYearly || isMultiMonth;
    const isVariableEstimate = rule.amountMode === 'variable_estimate';

    let cycleIntervalMonths = 1;
    let isDueThisMonth = true;
    let nextDueYearMonth: string | undefined = undefined;

    if (isMultiMonth) {
      const sched = resolveMultiMonthSchedule(rule, yearMonth);
      cycleIntervalMonths = sched.interval;
      isDueThisMonth = sched.isDueInRefMonth;
      nextDueYearMonth = sched.nextDueYM;
    } else if (isYearly) {
      cycleIntervalMonths = 12;
      const dueMonth = Math.min(12, Math.max(1, rule.annualMonth ?? 1));
      isDueThisMonth = dueMonth === monthNumber;
    }

    const override = rule.monthlyOverrides?.[yearMonth];
    const hasMonthOverride = Boolean(
      override && (typeof override.amount === 'number' || override.skipped)
    );

    const effectiveAmount = roundSatang(
      typeof override?.amount === 'number' ? override.amount : rule.amount
    );

    let myShareAmount = effectiveAmount;
    if (rule.type === 'expense' && rule.splitTemplate) {
      if (
        rule.splitTemplate.totalBillAmount > 0 &&
        effectiveAmount !== rule.amount
      ) {
        const ratio =
          rule.splitTemplate.myActualShare / rule.splitTemplate.totalBillAmount;
        myShareAmount = roundSatang(effectiveAmount * ratio);
      } else {
        myShareAmount = roundSatang(rule.splitTemplate.myActualShare);
      }
    }

    const materializedTx = materializedMap.get(rule.id);

    // Sinking fund reserve for annual or every_n_months bills:
    // NEVER double-charge in the due month or if already materialized!
    const sinkingMonthlyReserve =
      rule.active &&
      isAnnualOrMulti &&
      rule.sinkingFundEnabled &&
      rule.type === 'expense' &&
      !materializedTx &&
      !isDueThisMonth
        ? roundSatang(myShareAmount / cycleIntervalMonths)
        : 0;

    let status: RecurringItemMonthStatus;
    if (materializedTx || override?.alreadyPaidBeforeCarryover) {
      status = 'confirmed';
    } else if (!rule.active) {
      status = 'inactive';
    } else if (override?.skipped) {
      status = 'skipped';
    } else if (isAnnualOrMulti && !isDueThisMonth) {
      status = rule.sinkingFundEnabled ? 'sinking_reserve' : 'off_month';
    } else {
      status = 'pending';
    }

    const resolvedDate =
      override?.postponedToDate && /^\d{4}-\d{2}-\d{2}$/.test(override.postponedToDate)
        ? override.postponedToDate
        : resolveRuleDueDate(rule, yearMonth, userProfile);

    return {
      rule,
      yearMonth,
      resolvedDate,
      timingLabel: formatRecurringTimingLabel(rule, userProfile, yearMonth),
      effectiveAmount,
      myShareAmount,
      sinkingMonthlyReserve,
      isAnnual: isAnnualOrMulti,
      isMultiMonth,
      cycleIntervalMonths,
      isVariableEstimate,
      nextDueYearMonth,
      isDueThisMonth,
      hasMonthOverride,
      status,
      materializedTx,
    };
  });

  const incomeFixedItems = items.filter(
    (i) => i.rule.type === 'income' && (i.rule.incomeKind ?? 'fixed') === 'fixed'
  );
  const incomeVariableItems = items.filter(
    (i) => i.rule.type === 'income' && i.rule.incomeKind === 'variable'
  );
  const monthlyExpenseItems = items.filter(
    (i) => i.rule.type === 'expense' && !i.isAnnual
  );
  const annualExpenseItems = items.filter(
    (i) => i.rule.type === 'expense' && i.isAnnual
  );

  let projectedFixedIncome = 0;
  let projectedVariableIncome = 0;
  let projectedMonthlyBillsMyShare = 0;
  let projectedMonthlyBillsTotalOutflow = 0;
  let monthlySinkingFundReserve = 0;
  let pendingCount = 0;
  let pendingExpenseTotal = 0;
  let pendingIncomeTotal = 0;
  let confirmedCount = 0;

  for (const item of items) {
    if (item.status === 'confirmed') confirmedCount += 1;
    if (item.status === 'pending') {
      pendingCount += 1;
      if (item.rule.type === 'expense') {
        pendingExpenseTotal = roundSatang(pendingExpenseTotal + item.myShareAmount);
      } else {
        pendingIncomeTotal = roundSatang(pendingIncomeTotal + item.effectiveAmount);
      }
    }

    if (!item.rule.active || item.status === 'skipped') continue;

    if (item.rule.type === 'income') {
      if (item.isDueThisMonth) {
        if ((item.rule.incomeKind ?? 'fixed') === 'fixed') {
          projectedFixedIncome = roundSatang(projectedFixedIncome + item.effectiveAmount);
        } else {
          projectedVariableIncome = roundSatang(projectedVariableIncome + item.effectiveAmount);
        }
      }
    } else {
      if (item.isAnnual) {
        monthlySinkingFundReserve = roundSatang(
          monthlySinkingFundReserve + item.sinkingMonthlyReserve
        );
        if (item.isDueThisMonth && !item.rule.sinkingFundEnabled) {
          projectedMonthlyBillsMyShare = roundSatang(
            projectedMonthlyBillsMyShare + item.myShareAmount
          );
          projectedMonthlyBillsTotalOutflow = roundSatang(
            projectedMonthlyBillsTotalOutflow +
              (item.rule.splitTemplate?.mode === 'guest'
                ? item.myShareAmount
                : item.effectiveAmount)
          );
        }
      } else {
        projectedMonthlyBillsMyShare = roundSatang(
          projectedMonthlyBillsMyShare + item.myShareAmount
        );
        projectedMonthlyBillsTotalOutflow = roundSatang(
          projectedMonthlyBillsTotalOutflow +
            (item.rule.splitTemplate?.mode === 'guest'
              ? item.myShareAmount
              : item.effectiveAmount)
        );
      }
    }
  }

  return {
    items,
    incomeFixedItems,
    incomeVariableItems,
    monthlyExpenseItems,
    annualExpenseItems,
    projectedFixedIncome,
    projectedVariableIncome,
    projectedMonthlyBillsMyShare,
    projectedMonthlyBillsTotalOutflow,
    monthlySinkingFundReserve,
    pendingCount,
    pendingExpenseTotal,
    pendingIncomeTotal,
    confirmedCount,
  };
}

export function buildTransactionFromRecurring(
  rule: RecurringRule,
  yearMonth: string,
  userProfile?: UserProfile,
  amountOverride?: number
): Omit<Transaction, 'id' | 'updatedAt'> {
  const override = rule.monthlyOverrides?.[yearMonth];
  const effectiveAmount = roundSatang(
    typeof amountOverride === 'number'
      ? amountOverride
      : typeof override?.amount === 'number'
        ? override.amount
        : rule.amount
  );

  const date =
    override?.postponedToDate && /^\d{4}-\d{2}-\d{2}$/.test(override.postponedToDate)
      ? override.postponedToDate
      : resolveRuleDueDate(rule, yearMonth, userProfile);
  const noteParts: string[] = [];
  if (override?.note) noteParts.push(override.note);
  else if (rule.note) noteParts.push(rule.note);
  if (rule.paymentMethodLabel) noteParts.push(rule.paymentMethodLabel);

  if (rule.type === 'expense' && rule.splitTemplate) {
    const tpl = rule.splitTemplate;
    const scale =
      tpl.totalBillAmount > 0 ? effectiveAmount / tpl.totalBillAmount : 1;
    const myActualShare =
      Math.abs(scale - 1) < 0.001
        ? roundSatang(tpl.myActualShare)
        : roundSatang(tpl.myActualShare * scale);

    if (tpl.mode === 'host') {
      const receivables = tpl.participants.map((p) => ({
        id: generateId('rcv'),
        personName: p.personName,
        amount:
          Math.abs(scale - 1) < 0.001 ? roundSatang(p.amount) : roundSatang(p.amount * scale),
        paidAmount: 0,
        note: p.note,
        settled: false,
      }));
      const splitInfo: BillSplitInfo = {
        mode: 'host',
        splitMethod: tpl.splitMethod,
        totalBillAmount: effectiveAmount,
        totalPaidOut: effectiveAmount,
        myActualShare,
        participantCount: tpl.participantCount,
        receivables,
      };
      return {
        date,
        type: 'expense',
        category: rule.category,
        categoryId: rule.category,
        title: rule.title,
        amount: effectiveAmount,
        myShareAmount: myActualShare,
        paymentMethodId: rule.paymentMethodId,
        note: noteParts.join(' · ') || 'รายการประจำ (ออกให้ก่อน)',
        splitInfo,
        recurringSourceId: rule.id,
        recurringYearMonth: yearMonth,
      };
    }

    const splitInfo: BillSplitInfo = {
      mode: 'guest',
      splitMethod: tpl.splitMethod,
      totalBillAmount: effectiveAmount,
      totalPaidOut: myActualShare,
      myActualShare,
      participantCount: tpl.participantCount,
      receivables: [],
    };
    return {
      date,
      type: 'expense',
      category: rule.category,
      categoryId: rule.category,
      title: rule.title,
      amount: myActualShare,
      myShareAmount: myActualShare,
      paymentMethodId: rule.paymentMethodId,
      note: noteParts.join(' · ') || `รายการประจำ (หารร่วมจาก ฿${effectiveAmount.toLocaleString('th-TH')})`,
      splitInfo,
      recurringSourceId: rule.id,
      recurringYearMonth: yearMonth,
    };
  }

  return {
    date,
    type: rule.type,
    category: rule.category,
    categoryId: rule.category,
    title: rule.title,
    amount: effectiveAmount,
    myShareAmount: effectiveAmount,
    paymentMethodId: rule.paymentMethodId,
    note:
      noteParts.join(' · ') ||
      (rule.frequency === 'annual'
        ? 'รายการประจำรายปี'
        : rule.frequency === 'every_n_months'
          ? `รายการประจำทุก ${rule.intervalMonths || 6} เดือน`
          : 'รายการประจำรายเดือน'),
    recurringSourceId: rule.id,
    recurringYearMonth: yearMonth,
  };
}
