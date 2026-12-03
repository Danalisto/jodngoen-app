import {
  BillSplitInfo,
  CardAccountType,
  CardColorTheme,
  InstallmentKind,
  InstallmentPlan,
  PaymentCard,
  RecurringRule,
  Transaction,
} from '../types/finance';
import { generateId, getTodayISO, roundSatang } from '../utils/format';
import { THAI_MONTHS_SHORT } from './recurringEngine';

export interface CardThemeMeta {
  id: CardColorTheme;
  label: string;
  hex: string;
  gradientClass: string;
  accentTextClass: string;
  chipBorderClass: string;
}

export const CARD_THEME_LIST: CardThemeMeta[] = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    hex: '#18181B',
    gradientClass: 'bg-gradient-to-br from-zinc-900 via-neutral-900 to-zinc-800',
    accentTextClass: 'text-zinc-300',
    chipBorderClass: 'border-white/15',
  },
  {
    id: 'titanium',
    label: 'Titanium',
    hex: '#475569',
    gradientClass: 'bg-gradient-to-br from-slate-600 via-slate-700 to-slate-800',
    accentTextClass: 'text-slate-200',
    chipBorderClass: 'border-white/20',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    hex: '#059669',
    gradientClass: 'bg-gradient-to-br from-emerald-800 via-emerald-900 to-teal-950',
    accentTextClass: 'text-emerald-200',
    chipBorderClass: 'border-emerald-300/20',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    hex: '#0284C7',
    gradientClass: 'bg-gradient-to-br from-sky-800 via-blue-900 to-slate-900',
    accentTextClass: 'text-sky-200',
    chipBorderClass: 'border-sky-300/20',
  },
  {
    id: 'rose_gold',
    label: 'Rose Gold',
    hex: '#BE123C',
    gradientClass: 'bg-gradient-to-br from-rose-700 via-rose-800 to-stone-900',
    accentTextClass: 'text-rose-200',
    chipBorderClass: 'border-rose-200/20',
  },
  {
    id: 'violet',
    label: 'Violet',
    hex: '#6D28D9',
    gradientClass: 'bg-gradient-to-br from-indigo-800 via-violet-900 to-slate-950',
    accentTextClass: 'text-indigo-200',
    chipBorderClass: 'border-indigo-300/20',
  },
];

export function getCardThemeMeta(theme?: CardColorTheme): CardThemeMeta {
  return CARD_THEME_LIST.find((t) => t.id === theme) ?? CARD_THEME_LIST[0];
}

export const CARD_TYPE_LABELS: Record<CardAccountType, string> = {
  bank_account: 'บัญชีธนาคาร',
  debit_wallet: 'วอลเล็ต / เดบิต',
  cash: 'เงินสด',
  credit_card: 'บัตรเครดิต',
  paylater: 'วงเงินผ่อนชำระ',
};

export const INSTALLMENT_KIND_LABELS: Record<InstallmentKind, string> = {
  credit_card: 'ผ่อนผ่านบัตรเครดิต',
  platform: 'ผ่อนแพลตฟอร์ม / สินค้า',
  asset_loan: 'ผ่อนสินทรัพย์ / สินเชื่อ',
};

export function isCreditBasedCard(card: PaymentCard): boolean {
  return card.type === 'credit_card' || card.type === 'paylater';
}

export function isDepositAccount(card: PaymentCard): boolean {
  return !isCreditBasedCard(card);
}

function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeClampedDate(year: number, monthIndex0: number, day: number): Date {
  const lastDay = new Date(year, monthIndex0 + 1, 0).getDate();
  return new Date(year, monthIndex0, Math.min(lastDay, Math.max(1, day)));
}

function diffDays(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`);
  const b = new Date(`${toISO}T00:00:00`);
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatThaiDateShortWithYear(isoDate: string): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = parseInt(yStr, 10);
  const monthIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
  const day = parseInt(dStr, 10);
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]} ${year + 543}`;
}

export function formatThaiDateDayMonth(isoDate: string): string {
  const [, mStr, dStr] = isoDate.split('-');
  const monthIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
  const day = parseInt(dStr, 10);
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]}`;
}

export interface CardBillingCycleInfo {
  cycleKey: string;
  cycleStartISO: string;
  cycleEndISO: string;
  dueDateISO: string;
  daysUntilCutoff: number;
  daysUntilDue: number;
  cutoffCountdownText: string;
  dueCountdownText: string;
  /** Previous closed statement cycle (for Grace Period tracking before due date) */
  prevCycleKey: string;
  prevCycleStartISO: string;
  prevCycleEndISO: string;
  prevDueDateISO: string;
  prevDaysUntilDue: number;
}

function computeDueDateForCutoff(card: PaymentCard, cutoffDate: Date, cutoffDay: number): Date {
  if (card.dueMode === 'days_after_cutoff') {
    const offsetDays = Math.max(1, card.dueDaysAfterCutoff ?? 15);
    return new Date(
      cutoffDate.getFullYear(),
      cutoffDate.getMonth(),
      cutoffDate.getDate() + offsetDays
    );
  }
  const targetDueDay = Math.min(31, Math.max(1, card.dueDay || 2));
  // Compare against configured cutoffDay (NOT clamped cutoffDate.getDate() in Feb/30-day months)
  let dueDate =
    targetDueDay > cutoffDay
      ? makeClampedDate(cutoffDate.getFullYear(), cutoffDate.getMonth(), targetDueDay)
      : makeClampedDate(cutoffDate.getFullYear(), cutoffDate.getMonth() + 1, targetDueDay);
  // Guarantee dueDate is strictly after cutoffDate even in 28/29/30-day edge cases
  if (dueDate.getTime() <= cutoffDate.getTime()) {
    dueDate = makeClampedDate(cutoffDate.getFullYear(), cutoffDate.getMonth() + 1, targetDueDay);
  }
  return dueDate;
}

/**
 * Computes exact credit card / PayLater billing cycle from cutoffDay & dueDay/dueDaysAfterCutoff.
 */
export function computeCardBillingCycle(
  card: PaymentCard,
  referenceISO: string = getTodayISO()
): CardBillingCycleInfo {
  const [yStr, mStr, dStr] = referenceISO.split('-');
  const refYear = parseInt(yStr, 10);
  const refMonth0 = parseInt(mStr, 10) - 1;
  const refDay = parseInt(dStr, 10);

  const cutoffDay = Math.min(31, Math.max(1, card.cutoffDay || 15));

  // If today <= cutoffDay, current open statement closes this month on cutoffDay.
  // If today > cutoffDay, current open statement closes next month on cutoffDay.
  let cutoffDate: Date;
  let prevCutoffDate: Date;
  let prevPrevCutoffDate: Date;
  if (refDay <= cutoffDay) {
    cutoffDate = makeClampedDate(refYear, refMonth0, cutoffDay);
    prevCutoffDate = makeClampedDate(refYear, refMonth0 - 1, cutoffDay);
    prevPrevCutoffDate = makeClampedDate(refYear, refMonth0 - 2, cutoffDay);
  } else {
    cutoffDate = makeClampedDate(refYear, refMonth0 + 1, cutoffDay);
    prevCutoffDate = makeClampedDate(refYear, refMonth0, cutoffDay);
    prevPrevCutoffDate = makeClampedDate(refYear, refMonth0 - 1, cutoffDay);
  }

  const cycleStartDate = new Date(
    prevCutoffDate.getFullYear(),
    prevCutoffDate.getMonth(),
    prevCutoffDate.getDate() + 1
  );

  const prevCycleStartDate = new Date(
    prevPrevCutoffDate.getFullYear(),
    prevPrevCutoffDate.getMonth(),
    prevPrevCutoffDate.getDate() + 1
  );

  const dueDate = computeDueDateForCutoff(card, cutoffDate, cutoffDay);
  const prevDueDate = computeDueDateForCutoff(card, prevCutoffDate, cutoffDay);

  const cycleStartISO = toISODate(cycleStartDate);
  const cycleEndISO = toISODate(cutoffDate);
  const dueDateISO = toISODate(dueDate);
  const daysUntilCutoff = Math.max(0, diffDays(referenceISO, cycleEndISO));
  const daysUntilDue = Math.max(0, diffDays(referenceISO, dueDateISO));

  const prevCycleStartISO = toISODate(prevCycleStartDate);
  const prevCycleEndISO = toISODate(prevCutoffDate);
  const prevDueDateISO = toISODate(prevDueDate);
  const prevDaysUntilDue = diffDays(referenceISO, prevDueDateISO);

  const cutoffCountdownText =
    daysUntilCutoff === 0
      ? 'สรุปยอดวันนี้'
      : `สรุปยอดในอีก ${daysUntilCutoff} วัน (${formatThaiDateDayMonth(cycleEndISO)})`;

  const dueCountdownText = `ครบกำหนดจ่ายวันที่ ${formatThaiDateDayMonth(dueDateISO)}`;

  return {
    cycleKey: cycleEndISO,
    cycleStartISO,
    cycleEndISO,
    dueDateISO,
    daysUntilCutoff,
    daysUntilDue,
    cutoffCountdownText,
    dueCountdownText,
    prevCycleKey: prevCycleEndISO,
    prevCycleStartISO,
    prevCycleEndISO,
    prevDueDateISO,
    prevDaysUntilDue,
  };
}

export interface InstallmentMetrics {
  plan: InstallmentPlan;
  linkedCard?: PaymentCard;
  methodDisplayName: string;
  remainingMonths: number;
  isPaidOff: boolean;
  remainingBalance: number;
  myMonthlyShare: number;
  progressPercent: number;
  isPaidThisMonth: boolean;
  freedomMonthYear: string;
  freedomMessage: string;
}

export function isInstallmentPaidInMonth(
  plan: InstallmentPlan,
  transactions: Transaction[],
  yearMonth: string
): boolean {
  if (plan.paidYearMonths?.includes(yearMonth)) return true;
  return transactions.some(
    (tx) =>
      tx.installmentId === plan.id &&
      (tx.installmentYearMonth === yearMonth ||
        (!tx.installmentYearMonth && tx.date.startsWith(yearMonth)))
  );
}

/**
 * Computes freedom date, remaining balance, monthly personal share, and progress for an installment plan.
 */
export function computeInstallmentMetrics(
  plan: InstallmentPlan,
  cards: PaymentCard[],
  transactions: Transaction[],
  activeYearMonth: string
): InstallmentMetrics {
  const linkedCard = plan.cardId ? cards.find((c) => c.id === plan.cardId) : undefined;
  const methodDisplayName =
    linkedCard?.nickname ||
    plan.methodLabel ||
    INSTALLMENT_KIND_LABELS[plan.kind];

  const safeTotalMonths = Math.max(1, plan.totalMonths || 1);
  const safePaidMonths = Math.min(safeTotalMonths, Math.max(0, plan.paidMonths || 0));
  const remainingMonths = plan.isPaidOff ? 0 : Math.max(0, safeTotalMonths - safePaidMonths);
  const isPaidOff = Boolean(plan.isPaidOff || remainingMonths <= 0);
  const remainingBalance = isPaidOff
    ? 0
    : roundSatang(Math.max(0, remainingMonths * plan.monthlyAmount));

  const myMonthlyShare = roundSatang(
    plan.splitTemplate ? plan.splitTemplate.myActualShare : plan.monthlyAmount
  );

  const progressPercent = isPaidOff
    ? 100
    : Math.min(100, Math.round((safePaidMonths / safeTotalMonths) * 100));

  const isPaidThisMonth = isInstallmentPaidInMonth(plan, transactions, activeYearMonth);

  // Anchor Freedom Date deterministically to plan.startDate (never drifts when user browses months)
  const todayYM = getTodayISO().slice(0, 7);
  const isPaidTodayMonth = isInstallmentPaidInMonth(plan, transactions, todayYM);
  const hasValidStart = Boolean(plan.startDate && /^\d{4}-\d{2}/.test(plan.startDate));

  let freedomDate: Date;
  if (isPaidOff) {
    const refYM = plan.paidOffAt?.slice(0, 7) || todayYM;
    const [ry, rm] = refYM.split('-').map((n) => parseInt(n, 10));
    freedomDate = new Date(ry, rm - 1, 1);
  } else {
    const [ty, tm] = todayYM.split('-').map((n) => parseInt(n, 10));
    const remainingOffsetFromToday = isPaidTodayMonth
      ? remainingMonths
      : Math.max(0, remainingMonths - 1);
    const projectedFromToday = new Date(ty, tm - 1 + remainingOffsetFromToday, 1);

    if (hasValidStart) {
      const [sy, sm] = plan.startDate.slice(0, 7).split('-').map((n) => parseInt(n, 10));
      const scheduledEnd = new Date(sy, sm - 1 + safeTotalMonths - 1, 1);
      // Use the later of scheduled end vs remaining months from today so schedule stays anchored
      freedomDate =
        scheduledEnd.getTime() >= projectedFromToday.getTime()
          ? scheduledEnd
          : projectedFromToday;
    } else {
      freedomDate = projectedFromToday;
    }
  }

  const freedomMonthYear = `${THAI_MONTHS_SHORT[freedomDate.getMonth()]} ${freedomDate.getFullYear() + 543}`;

  const freedomMessage = isPaidOff
    ? 'ผ่อนครบปิดยอดแล้ว — วงเงินและกระแสเงินสดปลดล็อกเรียบร้อย'
    : `ผ่อนหมดเดือน ${freedomMonthYear} — หลังเดือนนี้จะมีเงินเหลือใช้เพิ่มเดือนละ +฿${Math.round(myMonthlyShare).toLocaleString('th-TH')}`;

  return {
    plan,
    linkedCard,
    methodDisplayName,
    remainingMonths,
    isPaidOff,
    remainingBalance,
    myMonthlyShare,
    progressPercent,
    isPaidThisMonth,
    freedomMonthYear,
    freedomMessage,
  };
}

export interface CardIntelligence {
  card: PaymentCard;
  isCredit: boolean;
  /** Carry-forward anchor balance ("ยอดยกมา") for bank/wallet/cash accounts */
  openingBalance: number;
  /** Real-time liquid balance = openingBalance + inflows - outflows since openingBalanceDate */
  currentBalance: number;
  /** Monthly inflows credited to this account in activeYearMonth */
  selectedMonthIncome: number;
  cycle: CardBillingCycleInfo;
  isCyclePaid: boolean;
  /** Unpaid balance from the previous closed statement (Grace Period before due date) */
  unpaidStatementBalance: number;
  /** New unbilled swipes in the current open billing cycle */
  unbilledCurrentCycleSpend: number;
  /** True when a closed previous statement still has an unpaid balance */
  hasUnpaidClosedStatement: boolean;
  /** Active payment target cycle key (closed unpaid statement first, else current open cycle) */
  payTargetCycleKey: string;
  payTargetCycleStartISO: string;
  payTargetCycleEndISO: string;
  payTargetDueDateISO: string;
  /** Total unpaid card swipes across closed unpaid statement + current open cycle */
  currentStatementSpend: number;
  /** Upcoming monthly installment charges linked to this card not yet materialized in current cycle */
  unpostedMonthlyInstallments: number;
  /** Total estimated bill due for the active payment target cycle */
  estimatedCycleBillDue: number;
  /** Remaining unpaid principal locked against credit limit (active non-guest installments only) */
  lockedInstallmentPrincipal: number;
  /** True Available Credit = max(0, creditLimit - unpaidStatementBalance - unbilledCurrentCycleSpend - lockedInstallmentPrincipal) */
  trueAvailableCredit: number;
  /** Credit utilization percentage (uncapped so over-limit cards show >100%) */
  utilizationPercent: number;
  /** Total monthly spend on this card during selected yearMonth (useful for debit/cash cards too) */
  selectedMonthSpend: number;
  /** Recurring subscriptions / bills linked to this card */
  linkedRecurringRules: RecurringRule[];
  linkedRecurringMonthlyTotal: number;
  linkedRecurringAnnualTotal: number;
  /** Active unpaid installments linked to this card */
  linkedInstallments: InstallmentMetrics[];
  /** Recent transactions charged to this card */
  recentTransactions: Transaction[];
}

export function computeCardIntelligence(
  card: PaymentCard,
  transactions: Transaction[],
  recurringRules: RecurringRule[],
  installments: InstallmentPlan[],
  activeYearMonth: string,
  referenceISO: string = getTodayISO()
): CardIntelligence {
  const isCredit = isCreditBasedCard(card);
  const cycle = computeCardBillingCycle(card, referenceISO);

  // Expenses linked to this card
  const cardExpenseTxs = transactions.filter(
    (tx) => tx.type === 'expense' && tx.paymentMethodId === card.id
  );

  // 1. Previous closed statement cycle (Grace Period)
  const prevCycleBillPayments = roundSatang(
    transactions
      .filter(
        (tx) =>
          tx.type === 'card_bill_payment' &&
          tx.paymentMethodId === card.id &&
          tx.cardBillCycleKey === cycle.prevCycleKey
      )
      .reduce((sum, tx) => sum + tx.amount, 0)
  );

  const prevRawCycleSpend = roundSatang(
    cardExpenseTxs
      .filter((tx) => tx.date >= cycle.prevCycleStartISO && tx.date <= cycle.prevCycleEndISO)
      .reduce((sum, tx) => sum + (tx.splitInfo?.totalPaidOut ?? tx.amount), 0)
  );

  const prevCycleExplicitlyMarkedPaid =
    card.lastPaidCycleKey === cycle.prevCycleKey ||
    Boolean(card.lastPaidCycleKey && card.lastPaidCycleKey >= cycle.cycleKey);

  // If marked paid with no payment tx record (legacy), treat as settled;
  // if payment txs exist, subtract exact paid amount so any residual swipe still appears.
  const unpaidStatementBalance =
    prevCycleExplicitlyMarkedPaid && prevCycleBillPayments === 0
      ? 0
      : roundSatang(Math.max(0, prevRawCycleSpend - prevCycleBillPayments));

  const hasUnpaidClosedStatement = isCredit && unpaidStatementBalance > 0;

  // 2. Current open billing cycle
  const cycleBillPayments = roundSatang(
    transactions
      .filter(
        (tx) =>
          tx.type === 'card_bill_payment' &&
          tx.paymentMethodId === card.id &&
          tx.cardBillCycleKey === cycle.cycleKey
      )
      .reduce((sum, tx) => sum + tx.amount, 0)
  );

  const rawCycleSpend = roundSatang(
    cardExpenseTxs
      .filter((tx) => tx.date >= cycle.cycleStartISO && tx.date <= cycle.cycleEndISO)
      .reduce((sum, tx) => sum + (tx.splitInfo?.totalPaidOut ?? tx.amount), 0)
  );

  const currentCycleMarkedPaidWithoutTx =
    card.lastPaidCycleKey === cycle.cycleKey && cycleBillPayments === 0;

  const unbilledCurrentCycleSpend = currentCycleMarkedPaidWithoutTx
    ? 0
    : roundSatang(Math.max(0, rawCycleSpend - cycleBillPayments));

  // Total unpaid card swipes occupying credit limit right now
  const currentStatementSpend = roundSatang(
    unpaidStatementBalance + unbilledCurrentCycleSpend
  );

  const selectedMonthSpend = roundSatang(
    cardExpenseTxs
      .filter((tx) => tx.date.startsWith(activeYearMonth))
      .reduce((sum, tx) => sum + (tx.splitInfo?.totalPaidOut ?? tx.amount), 0)
  );

  // Linked active unpaid installments (non-guest only lock OUR card credit limit)
  const linkedInstallments = installments
    .filter((ins) => ins.cardId === card.id)
    .map((ins) => computeInstallmentMetrics(ins, [card], transactions, activeYearMonth))
    .filter((m) => !m.isPaidOff);

  const lockedInstallmentPrincipal = roundSatang(
    linkedInstallments
      .filter((m) => m.plan.active !== false && m.plan.splitTemplate?.mode !== 'guest')
      .reduce((sum, m) => sum + m.remainingBalance, 0)
  );

  const unpostedMonthlyInstallments = roundSatang(
    linkedInstallments
      .filter(
        (m) =>
          m.plan.active !== false &&
          !m.isPaidThisMonth &&
          m.plan.splitTemplate?.mode !== 'guest'
      )
      .reduce((sum, m) => sum + m.plan.monthlyAmount, 0)
  );

  // Determine active payment target (prioritize unpaid closed statement before open cycle)
  const payTargetCycleKey = hasUnpaidClosedStatement ? cycle.prevCycleKey : cycle.cycleKey;
  const payTargetCycleStartISO = hasUnpaidClosedStatement
    ? cycle.prevCycleStartISO
    : cycle.cycleStartISO;
  const payTargetCycleEndISO = hasUnpaidClosedStatement
    ? cycle.prevCycleEndISO
    : cycle.cycleEndISO;
  const payTargetDueDateISO = hasUnpaidClosedStatement
    ? cycle.prevDueDateISO
    : cycle.dueDateISO;

  // Cycle is only considered fully paid when NO unpaid closed statement remains AND current open cycle has no remaining unpaid spend
  const isCyclePaid =
    !hasUnpaidClosedStatement &&
    unbilledCurrentCycleSpend <= 0 &&
    (card.lastPaidCycleKey === cycle.cycleKey || cycleBillPayments > 0);

  const estimatedCycleBillDue = hasUnpaidClosedStatement
    ? unpaidStatementBalance
    : isCyclePaid
      ? 0
      : roundSatang(unbilledCurrentCycleSpend + unpostedMonthlyInstallments);

  const totalUsedCredit = roundSatang(
    unpaidStatementBalance + unbilledCurrentCycleSpend + lockedInstallmentPrincipal
  );

  const trueAvailableCredit = isCredit
    ? roundSatang(Math.max(0, card.creditLimit - totalUsedCredit))
    : 0;

  // Uncapped so over-limit cards accurately report > 100%
  const utilizationPercent =
    isCredit && card.creditLimit > 0
      ? Math.round((totalUsedCredit / card.creditLimit) * 100)
      : 0;

  // Linked recurring rules (by explicit paymentMethodId OR nickname match)
  const nickLower = card.nickname.trim().toLowerCase();
  const linkedRecurringRules = recurringRules.filter((r) => {
    if (r.paymentMethodId === card.id) return true;
    if (!r.paymentMethodId && r.paymentMethodLabel) {
      return r.paymentMethodLabel.trim().toLowerCase().includes(nickLower);
    }
    return false;
  });

  const linkedRecurringMonthlyTotal = roundSatang(
    linkedRecurringRules
      .filter((r) => r.active && r.type === 'expense')
      .reduce((sum, r) => {
        const isAnnual = r.frequency === 'annual' || r.timingType === 'annual';
        const chargeAmt =
          r.splitTemplate?.mode === 'guest' ? r.splitTemplate.myActualShare : r.amount;
        if (isAnnual) {
          return sum + Math.round(chargeAmt / 12);
        }
        return sum + chargeAmt;
      }, 0)
  );

  const linkedRecurringAnnualTotal = roundSatang(
    linkedRecurringRules
      .filter((r) => r.active && r.type === 'expense' && (r.frequency === 'annual' || r.timingType === 'annual'))
      .reduce((sum, r) => sum + r.amount, 0)
  );

  // Deposit / Wallet / Cash real-time carry-forward balance calculation
  const openingBalance = roundSatang(card.openingBalance ?? 0);
  const anchorISO = card.openingBalanceDate || '0000-01-01';
  const allLinkedTxs = transactions.filter(
    (tx) => tx.paymentMethodId === card.id || tx.toPaymentMethodId === card.id
  );
  const selectedMonthIncome = roundSatang(
    allLinkedTxs
      .filter(
        (tx) =>
          (tx.type === 'income' || tx.type === 'receivable_settlement') &&
          tx.date.startsWith(activeYearMonth)
      )
      .reduce((sum, tx) => sum + tx.amount, 0)
  );

  let netDeltaSinceAnchor = 0;
  if (!isCredit) {
    for (const tx of allLinkedTxs) {
      if (tx.date < anchorISO) continue;
      if (tx.type === 'transfer') {
        if (tx.paymentMethodId === card.id) {
          netDeltaSinceAnchor -= tx.amount;
        }
        if (tx.toPaymentMethodId === card.id) {
          netDeltaSinceAnchor += tx.amount;
        }
      } else if (tx.type === 'income' || tx.type === 'receivable_settlement') {
        netDeltaSinceAnchor += tx.amount;
      } else if (tx.type === 'expense' || tx.type === 'card_bill_payment') {
        netDeltaSinceAnchor -= tx.splitInfo?.totalPaidOut ?? tx.amount;
      }
    }
  }
  const currentBalance = isCredit ? 0 : roundSatang(openingBalance + netDeltaSinceAnchor);

  const recentTransactions = (isCredit ? cardExpenseTxs : allLinkedTxs)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  return {
    card,
    isCredit,
    openingBalance,
    currentBalance,
    selectedMonthIncome,
    cycle,
    isCyclePaid,
    unpaidStatementBalance,
    unbilledCurrentCycleSpend,
    hasUnpaidClosedStatement,
    payTargetCycleKey,
    payTargetCycleStartISO,
    payTargetCycleEndISO,
    payTargetDueDateISO,
    currentStatementSpend,
    unpostedMonthlyInstallments,
    estimatedCycleBillDue,
    lockedInstallmentPrincipal,
    trueAvailableCredit,
    utilizationPercent,
    selectedMonthSpend,
    linkedRecurringRules,
    linkedRecurringMonthlyTotal,
    linkedRecurringAnnualTotal,
    linkedInstallments,
    recentTransactions,
  };
}

export interface CardsInstallmentsPortfolioSummary {
  cardIntelligences: CardIntelligence[];
  depositAccounts: CardIntelligence[];
  creditCards: CardIntelligence[];
  totalLiquidBalance: number;
  installmentMetrics: InstallmentMetrics[];
  totalCreditLimit: number;
  totalCurrentStatementSpend: number;
  totalLockedInstallmentPrincipal: number;
  totalTrueAvailableCredit: number;
  activeInstallmentCount: number;
  totalMonthlyInstallmentOutflow: number;
  totalMonthlyInstallmentMyShare: number;
  totalRemainingInstallmentDebt: number;
  soonestDueCard: CardIntelligence | null;
  soonestFreedomInstallment: InstallmentMetrics | null;
}

export function computeCardsInstallmentsPortfolio(
  cards: PaymentCard[],
  installments: InstallmentPlan[],
  transactions: Transaction[],
  recurringRules: RecurringRule[],
  activeYearMonth: string,
  referenceISO: string = getTodayISO()
): CardsInstallmentsPortfolioSummary {
  const cardIntelligences = cards.map((card) =>
    computeCardIntelligence(
      card,
      transactions,
      recurringRules,
      installments,
      activeYearMonth,
      referenceISO
    )
  );

  const installmentMetrics = installments.map((plan) =>
    computeInstallmentMetrics(plan, cards, transactions, activeYearMonth)
  );

  const depositAccounts = cardIntelligences.filter((ci) => !ci.isCredit);
  const creditCards = cardIntelligences.filter((ci) => ci.isCredit);
  const totalLiquidBalance = roundSatang(
    depositAccounts.reduce((sum, ci) => sum + ci.currentBalance, 0)
  );
  const totalCreditLimit = roundSatang(
    creditCards.reduce((sum, ci) => sum + ci.card.creditLimit, 0)
  );
  const totalCurrentStatementSpend = roundSatang(
    creditCards.reduce((sum, ci) => sum + ci.currentStatementSpend, 0)
  );
  const totalLockedInstallmentPrincipal = roundSatang(
    creditCards.reduce((sum, ci) => sum + ci.lockedInstallmentPrincipal, 0)
  );
  const totalTrueAvailableCredit = roundSatang(
    creditCards.reduce((sum, ci) => sum + ci.trueAvailableCredit, 0)
  );

  const activeInstallments = installmentMetrics.filter((m) => !m.isPaidOff && m.plan.active);
  const totalMonthlyInstallmentOutflow = roundSatang(
    activeInstallments.reduce(
      (sum, m) =>
        sum +
        (m.plan.splitTemplate?.mode === 'guest'
          ? m.plan.splitTemplate.myActualShare
          : m.plan.monthlyAmount),
      0
    )
  );
  const totalMonthlyInstallmentMyShare = roundSatang(
    activeInstallments.reduce((sum, m) => sum + m.myMonthlyShare, 0)
  );
  const totalRemainingInstallmentDebt = roundSatang(
    installmentMetrics
      .filter((m) => !m.isPaidOff)
      .reduce((sum, m) => sum + m.remainingBalance, 0)
  );

  const getDueDaysForSort = (ci: CardIntelligence) =>
    ci.hasUnpaidClosedStatement ? ci.cycle.prevDaysUntilDue : ci.cycle.daysUntilDue;

  const soonestDueCard =
    [...creditCards]
      .filter((ci) => !ci.isCyclePaid && ci.estimatedCycleBillDue > 0)
      .sort((a, b) => getDueDaysForSort(a) - getDueDaysForSort(b))[0] ??
    [...creditCards].sort((a, b) => getDueDaysForSort(a) - getDueDaysForSort(b))[0] ??
    null;

  const soonestFreedomInstallment =
    activeInstallments
      .slice()
      .sort((a, b) => a.remainingMonths - b.remainingMonths)[0] ?? null;

  return {
    cardIntelligences,
    depositAccounts,
    creditCards,
    totalLiquidBalance,
    installmentMetrics,
    totalCreditLimit,
    totalCurrentStatementSpend,
    totalLockedInstallmentPrincipal,
    totalTrueAvailableCredit,
    activeInstallmentCount: activeInstallments.length,
    totalMonthlyInstallmentOutflow,
    totalMonthlyInstallmentMyShare,
    totalRemainingInstallmentDebt,
    soonestDueCard,
    soonestFreedomInstallment,
  };
}

/**
 * Builds an expense transaction when toggling an installment paid for a given YYYY-MM.
 * Supports Split Installments (Host / Guest) with exact outflow vs personal budget share.
 */
export function buildInstallmentMonthTransaction(
  plan: InstallmentPlan,
  yearMonth: string,
  nextPaidMonthNumber: number
): Omit<Transaction, 'id' | 'updatedAt'> {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const maxDay = new Date(year, month, 0).getDate();
  const clampedDay = Math.min(maxDay, Math.max(1, plan.billingDay || 1));
  const date = `${yearMonth}-${String(clampedDay).padStart(2, '0')}`;

  const installmentLabel = `${plan.title} (งวดที่ ${nextPaidMonthNumber}/${plan.totalMonths})`;

  if (plan.splitTemplate) {
    const tpl = plan.splitTemplate;
    if (tpl.mode === 'host') {
      const receivables = tpl.participants.map((p) => ({
        id: generateId('rcv'),
        personName: p.personName,
        amount: p.amount,
        paidAmount: 0,
        note: `ผ่อนงวด ${nextPaidMonthNumber}/${plan.totalMonths}`,
        settled: false,
      }));
      const splitInfo: BillSplitInfo = {
        mode: 'host',
        splitMethod: tpl.splitMethod,
        totalBillAmount: plan.monthlyAmount,
        totalPaidOut: plan.monthlyAmount,
        myActualShare: tpl.myActualShare,
        participantCount: tpl.participantCount,
        receivables,
      };
      return {
        date,
        type: 'expense',
        category: plan.category || 'lifestyle',
        categoryId: plan.category || 'lifestyle',
        title: installmentLabel,
        amount: plan.monthlyAmount,
        myShareAmount: tpl.myActualShare,
        paymentMethodId: plan.cardId,
        note: plan.note || 'ค่างวดผ่อนชำระ (ออกให้ก่อน)',
        splitInfo,
        installmentId: plan.id,
        installmentYearMonth: yearMonth,
      };
    }

    const splitInfo: BillSplitInfo = {
      mode: 'guest',
      splitMethod: tpl.splitMethod,
      totalBillAmount: plan.monthlyAmount,
      totalPaidOut: tpl.myActualShare,
      myActualShare: tpl.myActualShare,
      participantCount: tpl.participantCount,
      receivables: [],
    };
    return {
      date,
      type: 'expense',
      category: plan.category || 'lifestyle',
      categoryId: plan.category || 'lifestyle',
      title: installmentLabel,
      amount: tpl.myActualShare,
      myShareAmount: tpl.myActualShare,
      paymentMethodId: plan.cardId,
      note: plan.note || 'ค่างวดผ่อนชำระ (ร่วมหาร)',
      splitInfo,
      installmentId: plan.id,
      installmentYearMonth: yearMonth,
    };
  }

  return {
    date,
    type: 'expense',
    category: plan.category || 'lifestyle',
    categoryId: plan.category || 'lifestyle',
    title: installmentLabel,
    amount: plan.monthlyAmount,
    myShareAmount: plan.monthlyAmount,
    paymentMethodId: plan.cardId,
    note: plan.note || 'ค่างวดผ่อนชำระรายเดือน',
    installmentId: plan.id,
    installmentYearMonth: yearMonth,
  };
}
