import React, { useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  CalendarClock,
  Sparkles,
  Layers,
  X,
  Repeat,
  Zap,
  Users,
  Banknote,
  Smartphone,
  Building2,
  Wallet,
  Lock,
  Check,
} from 'lucide-react';
import {
  CardAccountType,
  CardColorTheme,
  CardDueMode,
  CategoryConfig,
  InstallmentKind,
  InstallmentPlan,
  PaymentCard,
  RecurringRule,
  RecurringSplitTemplate,
  Transaction,
} from '../types/finance';
import {
  CARD_THEME_LIST,
  CARD_TYPE_LABELS,
  computeCardsInstallmentsPortfolio,
  formatThaiDateDayMonth,
  getCardThemeMeta,
  INSTALLMENT_KIND_LABELS,
  InstallmentMetrics,
} from '../engines/cardsInstallmentsEngine';
import { formatBaht, formatShortThaiDate, formatThaiMonthYear, getTodayISO } from '../utils/format';
import {
  BillSplitSection,
  computeSplitSummaryFromDraft,
  createEmptySplitDraft,
  SplitDraftState,
} from '../components/BillSplitSection';

export type CardsStudioSubTab = 'cards' | 'installments';

interface CardsInstallmentsViewProps {
  yearMonth: string;
  initialSubTab?: CardsStudioSubTab;
  subTab?: CardsStudioSubTab;
  onSubTabChange?: (tab: CardsStudioSubTab) => void;
  cards: PaymentCard[];
  installments: InstallmentPlan[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  categories: CategoryConfig[];
  savedFriends: string[];
  onAddCard: (card: Omit<PaymentCard, 'id' | 'updatedAt'>) => void;
  onUpdateCard: (card: PaymentCard) => void;
  onDeleteCard: (cardId: string) => void;
  onPayCardBillInFull: (
    cardId: string,
    amount: number,
    cycleKey: string,
    cycleLabel: string
  ) => void;
  onAddInstallment: (plan: Omit<InstallmentPlan, 'id' | 'updatedAt'>) => void;
  onUpdateInstallment: (plan: InstallmentPlan) => void;
  onToggleInstallmentActive: (installmentId: string) => void;
  onToggleInstallmentPaidForMonth: (installmentId: string, yearMonth: string) => void;
  onEarlyPayoffInstallment: (
    installmentId: string,
    customPayoffAmount?: number,
    logExpense?: boolean
  ) => void;
  onDeleteInstallment: (installmentId: string) => void;
  onAddSavedFriend: (name: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenQuickAddForCard: (cardId: string) => void;
  isPrivacyBlurred?: boolean;
}

const MONTH_PRESET_CHIPS = [3, 6, 10, 12, 24, 36];
const BANK_NAME_CHIPS = ['กสิกรไทย', 'ไทยพาณิชย์', 'กรุงไทย', 'กรุงเทพ', 'กรุงศรี', 'ทีทีบี', 'ออมสิน', 'TrueMoney'];

function CardTypeIcon({ type, className = 'w-4 h-4' }: { type: CardAccountType; className?: string }) {
  if (type === 'credit_card') return <CreditCard className={className} />;
  if (type === 'paylater') return <Smartphone className={className} />;
  if (type === 'bank_account') return <Building2 className={className} />;
  if (type === 'debit_wallet') return <Wallet className={className} />;
  return <Banknote className={className} />;
}

export function CardsInstallmentsView({
  yearMonth,
  initialSubTab = 'cards',
  subTab: controlledSubTab,
  onSubTabChange,
  cards,
  installments,
  transactions,
  recurringRules,
  categories,
  savedFriends,
  onAddCard,
  onUpdateCard,
  onDeleteCard,
  onPayCardBillInFull,
  onAddInstallment,
  onUpdateInstallment,
  onToggleInstallmentActive,
  onToggleInstallmentPaidForMonth,
  onEarlyPayoffInstallment,
  onDeleteInstallment,
  onAddSavedFriend,
  onEditTransaction,
  onOpenQuickAddForCard,
  isPrivacyBlurred = false,
}: CardsInstallmentsViewProps) {
  const fmt = (n: number, opts?: { showSymbol?: boolean; showSign?: boolean }) =>
    isPrivacyBlurred ? '฿ •••' : formatBaht(n, opts);
  const [internalSubTab, setInternalSubTab] = useState<CardsStudioSubTab>(initialSubTab);
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (tab: CardsStudioSubTab) => {
    setInternalSubTab(tab);
    onSubTabChange?.(tab);
  };
  const [selectedCardId, setSelectedCardId] = useState<string | null>(
    () => cards[0]?.id ?? null
  );
  const [installmentFilter, setInstallmentFilter] = useState<'all' | InstallmentKind>('all');
  const [showPaidOff, setShowPaidOff] = useState(false);

  // Add/Edit Card Modal state
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<PaymentCard | null>(null);
  const [cardNickname, setCardNickname] = useState('');
  const [cardBank, setCardBank] = useState('');
  const [cardType, setCardType] = useState<CardAccountType>('credit_card');
  const [cardTheme, setCardTheme] = useState<CardColorTheme>('obsidian');
  const [cardPurpose, setCardPurpose] = useState('');
  const [cardLimit, setCardLimit] = useState('50000');
  const [cardCutoffDay, setCardCutoffDay] = useState('15');
  const [cardDueMode, setCardDueMode] = useState<CardDueMode>('fixed_day');
  const [cardDueDay, setCardDueDay] = useState('2');
  const [cardDueAfterDays, setCardDueAfterDays] = useState('15');
  const [cardOpeningBalance, setCardOpeningBalance] = useState('0');
  const [resetAnchorToday, setResetAnchorToday] = useState(false);

  // Add/Edit Installment Modal state
  const [insModalOpen, setInsModalOpen] = useState(false);
  const [editingIns, setEditingIns] = useState<InstallmentPlan | null>(null);
  const [insTitle, setInsTitle] = useState('');
  const [insKind, setInsKind] = useState<InstallmentKind>('credit_card');
  const [insCardId, setInsCardId] = useState('');
  const [insMethodLabel, setInsMethodLabel] = useState('');
  const [insCategory, setInsCategory] = useState('lifestyle');
  const [insPrincipal, setInsPrincipal] = useState('');
  const [insInterestRate, setInsInterestRate] = useState('0');
  const [insTotalMonths, setInsTotalMonths] = useState('10');
  const [insPaidMonths, setInsPaidMonths] = useState('0');
  const [insMonthlyManual, setInsMonthlyManual] = useState('');
  const [insBillingDay, setInsBillingDay] = useState('15');
  const [insActive, setInsActive] = useState(true);
  const [insNote, setInsNote] = useState('');
  const [insSplitDraft, setInsSplitDraft] = useState<SplitDraftState>(createEmptySplitDraft);

  // Early Payoff Confirmation Modal
  const [payoffTarget, setPayoffTarget] = useState<InstallmentMetrics | null>(null);
  const [payoffAmountInput, setPayoffAmountInput] = useState('');
  const [payoffLogExpense, setPayoffLogExpense] = useState(true);

  const portfolio = useMemo(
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

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );

  const selectedCardIntel = useMemo(() => {
    if (portfolio.cardIntelligences.length === 0) return null;
    return (
      portfolio.cardIntelligences.find((ci) => ci.card.id === selectedCardId) ??
      portfolio.cardIntelligences[0]
    );
  }, [portfolio.cardIntelligences, selectedCardId]);

  const filteredInstallments = useMemo(() => {
    return portfolio.installmentMetrics
      .filter((m) => (showPaidOff ? true : !m.isPaidOff))
      .filter((m) => (installmentFilter === 'all' ? true : m.plan.kind === installmentFilter))
      .sort((a, b) => {
        if (a.isPaidOff !== b.isPaidOff) return a.isPaidOff ? 1 : -1;
        return a.remainingMonths - b.remainingMonths;
      });
  }, [portfolio.installmentMetrics, showPaidOff, installmentFilter]);

  // Compute live auto-monthly payment inside Installment Modal
  const computedInsMonthly = useMemo(() => {
    const manual = parseFloat(insMonthlyManual.replace(/,/g, ''));
    if (!isNaN(manual) && manual > 0) return manual;
    const principal = parseFloat(insPrincipal.replace(/,/g, '')) || 0;
    const months = Math.max(1, parseInt(insTotalMonths, 10) || 1);
    const rate = Math.max(0, parseFloat(insInterestRate) || 0);
    if (principal <= 0) return 0;
    const totalInterest = principal * (rate / 100) * months;
    return Math.round(((principal + totalInterest) / months) * 100) / 100;
  }, [insPrincipal, insTotalMonths, insInterestRate, insMonthlyManual]);

  const openCreateCardModal = () => {
    setEditingCard(null);
    setCardNickname('');
    setCardBank('');
    setCardType('bank_account');
    setCardTheme('emerald');
    setCardPurpose('');
    setCardLimit('50000');
    setCardCutoffDay('15');
    setCardDueMode('fixed_day');
    setCardDueDay('2');
    setCardDueAfterDays('15');
    setCardOpeningBalance('');
    setResetAnchorToday(true);
    setCardModalOpen(true);
  };

  const openEditCardModal = (card: PaymentCard) => {
    setEditingCard(card);
    setCardNickname(card.nickname);
    setCardBank(card.bankName ?? '');
    setCardType(card.type);
    setCardTheme(card.colorTheme || 'obsidian');
    setCardPurpose(card.purposeNote ?? '');
    setCardLimit(String(card.creditLimit || 0));
    setCardCutoffDay(String(card.cutoffDay || 15));
    setCardDueMode(card.dueMode ?? 'fixed_day');
    setCardDueDay(String(card.dueDay || 2));
    setCardDueAfterDays(String(card.dueDaysAfterCutoff ?? 15));
    setCardOpeningBalance(String(card.openingBalance ?? 0));
    setResetAnchorToday(false);
    setCardModalOpen(true);
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardNickname.trim()) return;
    const themeMeta = getCardThemeMeta(cardTheme);
    const isCredit = cardType === 'credit_card' || cardType === 'paylater';
    const numericLimit = isCredit ? Math.max(0, parseFloat(cardLimit.replace(/,/g, '')) || 0) : 0;
    const numericOpening = !isCredit
      ? Math.max(0, parseFloat(cardOpeningBalance.replace(/,/g, '')) || 0)
      : undefined;
    const cutoff = Math.min(31, Math.max(1, parseInt(cardCutoffDay, 10) || 15));
    const due = Math.min(31, Math.max(1, parseInt(cardDueDay, 10) || 2));
    const dueAfter = Math.min(45, Math.max(1, parseInt(cardDueAfterDays, 10) || 15));

    const payload: Omit<PaymentCard, 'id' | 'updatedAt'> = {
      nickname: cardNickname.trim(),
      bankName: cardBank.trim() || undefined,
      type: cardType,
      colorTheme: cardTheme,
      color: themeMeta.hex,
      purposeNote: cardPurpose.trim() || undefined,
      creditLimit: numericLimit,
      openingBalance: numericOpening,
      openingBalanceDate: !isCredit
        ? resetAnchorToday || !editingCard?.openingBalanceDate
          ? getTodayISO()
          : editingCard.openingBalanceDate
        : undefined,
      cutoffDay: cutoff,
      dueDay: due,
      dueMode: isCredit ? cardDueMode : 'fixed_day',
      dueDaysAfterCutoff: isCredit && cardDueMode === 'days_after_cutoff' ? dueAfter : undefined,
      lastPaidCycleKey: editingCard?.lastPaidCycleKey,
    };

    if (editingCard) {
      onUpdateCard({
        ...editingCard,
        ...payload,
      });
    } else {
      onAddCard(payload);
    }
    setCardModalOpen(false);
  };

  const openCreateInstallmentModal = (prefillCardId?: string) => {
    const defaultCreditCard =
      cards.find((c) => c.id === prefillCardId) ??
      cards.find((c) => c.type === 'credit_card' || c.type === 'paylater');

    setEditingIns(null);
    setInsTitle('');
    setInsKind(
      defaultCreditCard?.type === 'paylater' ? 'platform' : 'credit_card'
    );
    setInsCardId(defaultCreditCard?.id ?? '');
    setInsMethodLabel('');
    setInsCategory(expenseCategories.find((c) => c.id === 'lifestyle')?.id ?? expenseCategories[0]?.id ?? 'lifestyle');
    setInsPrincipal('');
    setInsInterestRate('0');
    setInsTotalMonths('10');
    setInsPaidMonths('0');
    setInsMonthlyManual('');
    setInsBillingDay(String(defaultCreditCard?.cutoffDay ?? 15));
    setInsActive(true);
    setInsNote('');
    setInsSplitDraft(createEmptySplitDraft());
    setInsModalOpen(true);
  };

  const openEditInstallmentModal = (plan: InstallmentPlan) => {
    setEditingIns(plan);
    setInsTitle(plan.title);
    setInsKind(plan.kind);
    setInsCardId(plan.cardId ?? '');
    setInsMethodLabel(plan.methodLabel ?? '');
    setInsCategory(plan.category || 'lifestyle');
    setInsPrincipal(String(plan.principalAmount ?? plan.totalAmount));
    setInsInterestRate(String(plan.interestRateMonthly ?? 0));
    setInsTotalMonths(String(plan.totalMonths));
    setInsPaidMonths(String(plan.paidMonths));
    setInsMonthlyManual(String(plan.monthlyAmount));
    setInsBillingDay(String(plan.billingDay || 15));
    setInsActive(plan.active);
    setInsNote(plan.note ?? '');
    if (plan.splitTemplate) {
      const tpl = plan.splitTemplate;
      setInsSplitDraft({
        enabled: true,
        mode: tpl.mode,
        splitMethod: tpl.splitMethod ?? 'equal',
        participantCount: tpl.participantCount ?? Math.max(2, tpl.participants.length + 1),
        myPercent:
          tpl.totalBillAmount > 0
            ? Math.round((tpl.myActualShare / tpl.totalBillAmount) * 100)
            : 50,
        myCustomShare: tpl.myActualShare,
        participants: tpl.participants.map((p, idx) => ({
          id: `ins_tpl_${idx}_${p.personName}`,
          personName: p.personName,
          amount: p.amount,
          note: p.note,
          settled: false,
        })),
      });
    } else {
      setInsSplitDraft(createEmptySplitDraft());
    }
    setInsModalOpen(true);
  };

  const handleSaveInstallment = (e: React.FormEvent) => {
    e.preventDefault();
    const principal = parseFloat(insPrincipal.replace(/,/g, '')) || 0;
    const totalMonths = Math.max(1, parseInt(insTotalMonths, 10) || 1);
    const paidMonths = Math.min(totalMonths, Math.max(0, parseInt(insPaidMonths, 10) || 0));
    const rate = Math.max(0, parseFloat(insInterestRate) || 0);
    const monthly = computedInsMonthly;
    if (!insTitle.trim() || monthly <= 0) return;

    const totalAmount = Math.round(monthly * totalMonths * 100) / 100;
    const billingDay = Math.min(31, Math.max(1, parseInt(insBillingDay, 10) || 15));

    let splitTemplate: RecurringSplitTemplate | undefined;
    if (insSplitDraft.enabled) {
      const computedSplit = computeSplitSummaryFromDraft(monthly, insSplitDraft);
      splitTemplate = {
        mode: insSplitDraft.mode,
        splitMethod: insSplitDraft.splitMethod,
        totalBillAmount: monthly,
        myActualShare: computedSplit.myActualShare,
        participantCount: insSplitDraft.participantCount,
        participants: computedSplit.receivables.map((r) => ({
          personName: r.personName,
          amount: r.amount,
          note: r.note,
        })),
      };
    }

    const payload: Omit<InstallmentPlan, 'id' | 'updatedAt'> = {
      title: insTitle.trim(),
      kind: insKind,
      cardId: insCardId || undefined,
      methodLabel: insMethodLabel.trim() || undefined,
      category: insCategory,
      principalAmount: principal > 0 ? principal : totalAmount,
      interestRateMonthly: rate,
      totalAmount,
      monthlyAmount: monthly,
      totalMonths,
      paidMonths,
      paidYearMonths: editingIns?.paidYearMonths ?? [],
      billingDay,
      startDate: editingIns?.startDate ?? getTodayISO(),
      active: insActive,
      isPaidOff: paidMonths >= totalMonths,
      note: insNote.trim() || undefined,
      splitTemplate,
    };

    if (editingIns) {
      onUpdateInstallment({
        ...editingIns,
        ...payload,
      });
    } else {
      onAddInstallment(payload);
    }
    setInsModalOpen(false);
  };

  const openEarlyPayoffModal = (metrics: InstallmentMetrics) => {
    setPayoffTarget(metrics);
    setPayoffAmountInput(String(Math.round(metrics.remainingBalance)));
    setPayoffLogExpense(true);
  };

  const handleConfirmEarlyPayoff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoffTarget) return;
    const amount = Math.max(0, parseFloat(payoffAmountInput.replace(/,/g, '')) || 0);
    onEarlyPayoffInstallment(payoffTarget.plan.id, amount, payoffLogExpense);
    setPayoffTarget(null);
  };

  const previewTheme = getCardThemeMeta(cardTheme);

  const renderCardInspector = (
    intel: (typeof portfolio.cardIntelligences)[number],
    stickyDesktop: boolean
  ) => (
    <section
      className={`rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 space-y-5 ${
        stickyDesktop ? 'xl:sticky xl:top-20' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-zinc-800/80">
        <div className="min-w-0">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            รายละเอียด · {CARD_TYPE_LABELS[intel.card.type]}
            {intel.card.bankName ? ` · ${intel.card.bankName}` : ''}
          </div>
          <h3 className="mt-0.5 text-lg font-bold text-slate-900 dark:text-zinc-100 truncate">
            {intel.card.nickname}
          </h3>
          {intel.card.purposeNote && (
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
              {intel.card.purposeNote}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => openEditCardModal(intel.card)}
            aria-label="แก้ไข"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteCard(intel.card.id)}
            aria-label="ลบ"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-500 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900/60"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Deposit Account Live Summary Strip */}
      {!intel.isCredit && (
        <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 tabular-nums">
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">คงเหลือจริง</div>
            <div className="mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
              {fmt(intel.currentBalance)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">รับเดือนนี้</div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-zinc-100">
              +{fmt(intel.selectedMonthIncome)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">จ่ายเดือนนี้</div>
            <div className="mt-0.5 text-sm font-bold text-rose-600 dark:text-rose-400">
              -{fmt(intel.selectedMonthSpend)}
            </div>
          </div>
        </div>
      )}

      {/* Quick Actions on This Card / Account */}
      <div className={intel.isCredit ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
        <button
          type="button"
          onClick={() => onOpenQuickAddForCard(intel.card.id)}
          className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          {intel.isCredit ? 'จดรายการบัตรนี้' : 'จดรับ/จ่ายบัญชีนี้'}
        </button>
        {intel.isCredit && (
          <button
            type="button"
            onClick={() => openCreateInstallmentModal(intel.card.id)}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            เพิ่มผ่อนบัตรนี้
          </button>
        )}
      </div>

      {/* Linked Recurring Income & Bills */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
            <Repeat className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            รายรับ & บิลประจำที่ผูกไว้
          </h4>
          {intel.linkedRecurringMonthlyTotal > 0 && (
            <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-zinc-100">
              บิล {fmt(intel.linkedRecurringMonthlyTotal)}/เดือน
            </span>
          )}
        </div>

        {intel.linkedRecurringRules.length === 0 ? (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 text-xs text-slate-500 dark:text-zinc-400">
            ยังไม่มีรายรับหรือบิลประจำที่ผูกกับช่องทางนี้
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border border-slate-100 dark:border-zinc-800 rounded-xl overflow-hidden">
            {intel.linkedRecurringRules.map((rule) => {
              const isAnnual = rule.frequency === 'annual' || rule.timingType === 'annual';
              const isIncomeRule = rule.type === 'income';
              return (
                <div
                  key={rule.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-white dark:bg-[#121215]"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                      {rule.title}
                      {!rule.active && (
                        <span className="ml-1.5 text-xs text-slate-400">(ปิดอยู่)</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {isIncomeRule ? 'รายรับประจำ · ' : ''}
                      {isAnnual ? 'รายปี' : `วันที่ ${rule.dayOfMonth}`}
                      {rule.splitTemplate && ' · หารบิล'}
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div
                      className={`font-semibold ${
                        isIncomeRule
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-zinc-100'
                      }`}
                    >
                      {isIncomeRule ? '+' : ''}
                      {fmt(rule.amount)}
                      {isAnnual ? '/ปี' : ''}
                    </div>
                    {isAnnual && (
                      <div className="text-xs text-teal-600 dark:text-teal-400">
                        ≈ {fmt(Math.round(rule.amount / 12))}/เดือน
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Linked Active Installments */}
      {intel.linkedInstallments.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-500" />
              รายการผ่อนที่ล็อกวงเงิน ({intel.linkedInstallments.length})
            </h4>
            <span className="text-xs font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
              ล็อก {fmt(intel.lockedInstallmentPrincipal)}
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border border-slate-100 dark:border-zinc-800 rounded-xl overflow-hidden">
            {intel.linkedInstallments.map((m) => (
              <button
                key={m.plan.id}
                type="button"
                onClick={() => setSubTab('installments')}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-left hover:bg-slate-50 dark:hover:bg-zinc-900/70 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                    {m.plan.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                    งวดที่ {m.plan.paidMonths}/{m.plan.totalMonths} · ผ่อนหมด {m.freedomMonthYear}
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    {fmt(m.plan.monthlyAmount)}/เดือน
                  </div>
                  <div className="text-xs text-slate-400 dark:text-zinc-500">
                    คงค้าง {fmt(m.remainingBalance)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Recent Swipes / Transactions on This Card / Account */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {intel.isCredit ? 'รายการรูดล่าสุด' : 'รายการเคลื่อนไหวล่าสุด'}
          </h4>
          <span className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
            {intel.recentTransactions.length} รายการ
          </span>
        </div>

        {intel.recentTransactions.length === 0 ? (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 text-xs text-slate-500 dark:text-zinc-400">
            {intel.isCredit ? 'ยังไม่มีรายการรูดผ่านบัตรใบนี้' : 'ยังไม่มีรายการเคลื่อนไหวในบัญชีนี้'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border border-slate-100 dark:border-zinc-800 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
            {intel.recentTransactions.map((tx) => {
              const isInflow =
                tx.type === 'income' ||
                tx.type === 'receivable_settlement' ||
                (tx.type === 'transfer' && tx.toPaymentMethodId === intel.card.id);
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onEditTransaction(tx)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-left hover:bg-slate-50 dark:hover:bg-zinc-900/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                      {tx.title}
                    </div>
                    <div className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
                      {formatShortThaiDate(tx.date)}
                      {tx.splitInfo?.mode === 'host' && ' · ออกให้เพื่อนก่อน'}
                    </div>
                  </div>
                  <span
                    className={`font-semibold tabular-nums shrink-0 ${
                      isInflow
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-zinc-100'
                    }`}
                  >
                    {isInflow ? '+' : ''}
                    {fmt(tx.splitInfo?.totalPaidOut ?? tx.amount)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      {/* Top 4 KPI Bento Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 lg:gap-4">
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
            <span>เงินคงเหลือในบัญชีรวม</span>
            <Building2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2.5 text-xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-none text-emerald-600 dark:text-emerald-400">
            {fmt(portfolio.totalLiquidBalance)}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {portfolio.depositAccounts.length} บัญชี / กระเป๋าเงิน
          </p>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
            <span>วงเงินบัตรคงเหลือจริง</span>
            <CreditCard className="w-4 h-4 text-sky-500" />
          </div>
          <div className="mt-2.5 text-xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-none text-slate-900 dark:text-zinc-50">
            {fmt(portfolio.totalTrueAvailableCredit)}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            จากวงเงินรวม {fmt(portfolio.totalCreditLimit)}
          </p>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
            <span>ยอดรูดรอบบิลนี้</span>
            <CalendarClock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2.5 text-xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-none text-slate-900 dark:text-zinc-50">
            {fmt(portfolio.totalCurrentStatementSpend)}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums truncate">
            {portfolio.soonestDueCard
              ? `ครบกำหนด: ${portfolio.soonestDueCard.card.nickname} (${formatThaiDateDayMonth(portfolio.soonestDueCard.cycle.dueDateISO)})`
              : 'ยังไม่มีบิลค้างชำระ'}
          </p>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
            <span>ยอดผ่อนต่อเดือน</span>
            <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2.5 text-xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-none text-slate-900 dark:text-zinc-50">
            {fmt(portfolio.totalMonthlyInstallmentMyShare)}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            ผ่อนอยู่ {portfolio.activeInstallmentCount} รายการ
          </p>
        </div>
      </div>

      {/* Sub-Tab Bar + Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 self-start">
          <button
            type="button"
            onClick={() => setSubTab('cards')}
            className={`h-9 px-3.5 rounded-lg text-xs sm:text-[13px] font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'cards'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Building2 className="w-4 h-4" />
            บัญชี & บัตร ({cards.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('installments')}
            className={`h-9 px-3.5 rounded-lg text-xs sm:text-[13px] font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'installments'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            รายการผ่อนทั้งหมด ({portfolio.activeInstallmentCount})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openCreateCardModal}
            className={`h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'cards'
                ? 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950'
                : 'bg-white dark:bg-[#121215] border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            เพิ่มบัตร / บัญชี
          </button>

          <button
            type="button"
            onClick={() => openCreateInstallmentModal()}
            className={`h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'installments'
                ? 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950'
                : 'bg-white dark:bg-[#121215] border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            เพิ่มรายการผ่อน
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: PRIVACY-FIRST CARD & WALLET VAULT                          */}
      {/* ================================================================= */}
      {subTab === 'cards' && (
        <div className="space-y-5">
          {portfolio.cardIntelligences.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-zinc-900 flex items-center justify-center text-slate-500">
                <CreditCard className="w-6 h-6" />
              </div>
              <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                ยังไม่มีบัตรหรือบัญชีในคลัง
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                เพิ่มชื่อเล่นบัตรเครดิต PayLater หรือบัญชีหลัก เพื่อติดตามวงเงินคงเหลือ วันสรุปยอด และบิลประจำที่ผูกไว้ได้ในที่เดียว
              </p>
              <button
                type="button"
                onClick={openCreateCardModal}
                className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                เพิ่มบัตรใบแรก
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Visual Proportion Bar Across Deposit Accounts */}
              {portfolio.depositAccounts.length > 0 && (
                <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                        สัดส่วนเงินคงเหลือแต่ละบัญชี
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        อัปเดตอัตโนมัติจากยอดยกมา รายรับที่เข้า และรายจ่ายที่ตัดผ่านบัญชี
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="text-xs text-slate-500 dark:text-zinc-400 block">
                        รวมทุกบัญชี
                      </span>
                      <span className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                        {fmt(portfolio.totalLiquidBalance)}
                      </span>
                    </div>
                  </div>

                  {/* Multi-Segment Proportion Bar */}
                  <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden flex gap-0.5">
                    {portfolio.depositAccounts.map((acc) => {
                      const positivePool = portfolio.depositAccounts.reduce(
                        (s, a) => s + Math.max(0, a.currentBalance),
                        0
                      );
                      const pct =
                        positivePool > 0
                          ? Math.max(0, (Math.max(0, acc.currentBalance) / positivePool) * 100)
                          : 100 / portfolio.depositAccounts.length;
                      if (pct <= 0) return null;
                      const skin = getCardThemeMeta(acc.card.colorTheme);
                      return (
                        <div
                          key={acc.card.id}
                          style={{ width: `${pct}%`, backgroundColor: skin.hex }}
                          className="h-full first:rounded-l-full last:rounded-r-full transition-all"
                          title={`${acc.card.nickname}: ${fmt(acc.currentBalance)}`}
                        />
                      );
                    })}
                  </div>

                  {/* Account Share Pills */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-0.5">
                    {portfolio.depositAccounts.map((acc) => {
                      const positivePool = portfolio.depositAccounts.reduce(
                        (s, a) => s + Math.max(0, a.currentBalance),
                        0
                      );
                      const sharePct =
                        positivePool > 0
                          ? Math.round((Math.max(0, acc.currentBalance) / positivePool) * 100)
                          : 0;
                      const skin = getCardThemeMeta(acc.card.colorTheme);
                      return (
                        <button
                          key={acc.card.id}
                          type="button"
                          onClick={() => setSelectedCardId(acc.card.id)}
                          className="p-2.5 rounded-xl border border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900/50 flex items-center justify-between gap-2 text-left transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: skin.hex }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                                {acc.card.nickname}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                                {acc.card.bankName || CARD_TYPE_LABELS[acc.card.type]} · {sharePct}%
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-xs font-bold tabular-nums shrink-0 ${
                              acc.currentBalance < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {fmt(acc.currentBalance)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Left 7 Cols: Wallet Cards Grid (+ Inline Inspector on < xl) */}
              <div className="xl:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-4">
                {portfolio.cardIntelligences.map((ci) => {
                  const theme = getCardThemeMeta(ci.card.colorTheme);
                  const isSelected = selectedCardIntel?.card.id === ci.card.id;
                  const swipePct =
                    ci.isCredit && ci.card.creditLimit > 0
                      ? Math.min(100, (ci.currentStatementSpend / ci.card.creditLimit) * 100)
                      : 0;
                  const lockedPct =
                    ci.isCredit && ci.card.creditLimit > 0
                      ? Math.min(
                          Math.max(0, 100 - swipePct),
                          (ci.lockedInstallmentPrincipal / ci.card.creditLimit) * 100
                        )
                      : 0;

                  return (
                    <div key={ci.card.id} className="space-y-3">
                      <div
                        onClick={() => setSelectedCardId(ci.card.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedCardId(ci.card.id);
                          }
                        }}
                        className={`group rounded-2xl border transition-all cursor-pointer overflow-hidden bg-white dark:bg-[#121215] ${
                          isSelected
                            ? 'border-slate-900 dark:border-zinc-200 ring-2 ring-slate-900/10 dark:ring-zinc-100/15'
                            : 'border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        {/* Tactile Visual Card Header */}
                        <div
                          className={`relative p-4 sm:p-5 text-white ${theme.gradientClass} overflow-hidden`}
                        >
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-white/10 blur-2xl"
                          />

                          <div className="relative flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className={`text-xs font-medium ${theme.accentTextClass} flex items-center gap-1.5`}>
                                <CardTypeIcon type={ci.card.type} className="w-3.5 h-3.5" />
                                <span>{CARD_TYPE_LABELS[ci.card.type]}</span>
                                {ci.card.bankName && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate">{ci.card.bankName}</span>
                                  </>
                                )}
                              </div>
                              <h3 className="mt-1 text-base font-bold tracking-tight text-white truncate">
                                {ci.card.nickname}
                              </h3>
                            </div>

                            <div
                              className={`w-9 h-7 rounded-md border ${theme.chipBorderClass} bg-white/10 flex items-center justify-center shrink-0`}
                              aria-hidden="true"
                            >
                              <div className="w-4 h-3 rounded-xs border border-white/35" />
                            </div>
                          </div>

                          {ci.card.purposeNote && (
                            <p className="relative mt-2.5 text-xs text-white/80 line-clamp-1">
                              {ci.card.purposeNote}
                            </p>
                          )}

                          <div className="relative mt-4 pt-3 border-t border-white/12 flex items-end justify-between gap-2">
                            {ci.isCredit ? (
                              <>
                                <div>
                                  <div className="text-xs text-white/75">
                                    วงเงินคงเหลือจริง
                                  </div>
                                  <div className="mt-0.5 text-xl font-bold tabular-nums tracking-tight text-white">
                                    {fmt(ci.trueAvailableCredit)}
                                  </div>
                                </div>
                                <div className="text-right tabular-nums">
                                  <div className="text-xs text-white/75">
                                    วงเงินรวม {fmt(ci.card.creditLimit)}
                                  </div>
                                  <div
                                    className={`text-xs font-semibold ${
                                      ci.utilizationPercent > 100
                                        ? 'text-rose-200'
                                        : 'text-white/95'
                                    }`}
                                  >
                                    ใช้ไป {ci.utilizationPercent}%
                                    {ci.utilizationPercent > 100 ? ' (เกินวงเงิน)' : ''}
                                  </div>
                                </div>
                              </>
                            ) : (
                              <>
                                <div>
                                  <div className="text-xs text-white/75">
                                    ยอดคงเหลือในบัญชี
                                  </div>
                                  <div className="mt-0.5 text-xl font-bold tabular-nums tracking-tight text-white">
                                    {fmt(ci.currentBalance)}
                                  </div>
                                </div>
                                <div className="text-right text-xs text-white/85 tabular-nums">
                                  <div>+{fmt(ci.selectedMonthIncome)} รับเดือนนี้</div>
                                  <div className="text-white/75">-{fmt(ci.selectedMonthSpend)} จ่ายเดือนนี้</div>
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Card Utilization Body */}
                        <div className="p-4 space-y-3">
                          {ci.isCredit ? (
                            <>
                              <div className="space-y-1.5">
                                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden flex">
                                  {swipePct > 0 && (
                                    <div
                                      className="h-full bg-amber-500 transition-all"
                                      style={{ width: `${swipePct}%` }}
                                      title={`ยอดรูดรอบบิล: ${fmt(ci.currentStatementSpend)}`}
                                    />
                                  )}
                                  {lockedPct > 0 && (
                                    <div
                                      className="h-full bg-indigo-500 transition-all"
                                      style={{ width: `${lockedPct}%` }}
                                      title={`ยอดผ่อนล็อกวงเงิน: ${fmt(ci.lockedInstallmentPrincipal)}`}
                                    />
                                  )}
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums pt-0.5">
                                  <div>
                                    <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                                      <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${
                                          ci.hasUnpaidClosedStatement ? 'bg-rose-500' : 'bg-amber-500'
                                        }`}
                                      />
                                      {ci.hasUnpaidClosedStatement
                                        ? 'บิลปิดรอบค้างจ่าย'
                                        : 'ยอดรูดรอบบิลนี้'}
                                    </div>
                                    <div
                                      className={`mt-0.5 font-semibold ${
                                        ci.hasUnpaidClosedStatement
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-slate-900 dark:text-zinc-100'
                                      }`}
                                    >
                                      {fmt(
                                        ci.hasUnpaidClosedStatement
                                          ? ci.unpaidStatementBalance
                                          : ci.currentStatementSpend
                                      )}
                                    </div>
                                    {ci.hasUnpaidClosedStatement && ci.unbilledCurrentCycleSpend > 0 && (
                                      <div className="text-xs text-amber-600 dark:text-amber-400">
                                        + รอบใหม่ {fmt(ci.unbilledCurrentCycleSpend)}
                                      </div>
                                    )}
                                  </div>
                                  <div>
                                    <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                                      <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
                                      ผ่อนล็อกวงเงิน
                                    </div>
                                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-zinc-100">
                                      {fmt(ci.lockedInstallmentPrincipal)}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800/80 space-y-1 text-xs text-slate-600 dark:text-zinc-400 tabular-nums">
                                <div className="flex items-center justify-between gap-2">
                                  <span>{ci.cycle.cutoffCountdownText}</span>
                                  <span className="text-slate-400 dark:text-zinc-500">
                                    ตัดรอบวันที่ {ci.card.cutoffDay}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`font-medium ${
                                      ci.hasUnpaidClosedStatement
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-slate-800 dark:text-zinc-200'
                                    }`}
                                  >
                                    {ci.hasUnpaidClosedStatement
                                      ? `ครบกำหนดบิลรอบก่อน ${formatThaiDateDayMonth(ci.payTargetDueDateISO)}`
                                      : ci.cycle.dueCountdownText}
                                  </span>
                                  <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                    {ci.isCyclePaid
                                      ? isPrivacyBlurred
                                        ? '฿ •••'
                                        : '฿0 (ชำระแล้ว)'
                                      : fmt(ci.estimatedCycleBillDue)}
                                  </span>
                                </div>
                              </div>

                              <div className="pt-1 flex items-center gap-2">
                                {ci.isCyclePaid ? (
                                  <div className="flex-1 h-9 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    ชำระบิลรอบนี้ครบแล้ว
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={ci.estimatedCycleBillDue <= 0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onPayCardBillInFull(
                                        ci.card.id,
                                        ci.estimatedCycleBillDue,
                                        ci.payTargetCycleKey,
                                        `${formatThaiDateDayMonth(ci.payTargetCycleStartISO)} – ${formatThaiDateDayMonth(ci.payTargetCycleEndISO)}`
                                      );
                                    }}
                                    className={`flex-1 h-9 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                                      ci.hasUnpaidClosedStatement
                                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                        : 'bg-slate-900 hover:bg-slate-800 disabled:bg-slate-100 dark:bg-zinc-100 dark:hover:bg-white dark:disabled:bg-zinc-800 text-white disabled:text-slate-400 dark:text-zinc-950 dark:disabled:text-zinc-500'
                                    }`}
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    {ci.estimatedCycleBillDue > 0
                                      ? ci.hasUnpaidClosedStatement
                                        ? `จ่ายบิลปิดรอบ (${fmt(ci.estimatedCycleBillDue)})`
                                        : `จ่ายบิลเต็มจำนวน (${fmt(ci.estimatedCycleBillDue)})`
                                      : 'ยังไม่มีบิลค้างรอบนี้'}
                                  </button>
                                )}
                              </div>
                            </>
                          ) : (
                            <div className="space-y-1.5 text-xs text-slate-600 dark:text-zinc-400 tabular-nums">
                              <div className="flex items-center justify-between">
                                <span>ยอดยกมาตั้งต้น</span>
                                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                  {fmt(ci.openingBalance)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span>รายการประจำที่ผูกไว้</span>
                                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                  {ci.linkedRecurringRules.filter((r) => r.active).length} รายการ
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Inline Selected Card Inspector on Mobile / Tablet (< xl) */}
                      {isSelected && (
                        <div className="xl:hidden">{renderCardInspector(ci, false)}</div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Right 5 Cols: Deep Inspector for Selected Card on Desktop (xl+) */}
              {selectedCardIntel && (
                <div className="hidden xl:block xl:col-span-5">
                  {renderCardInspector(selectedCardIntel, true)}
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: COMPREHENSIVE INSTALLMENTS TRACKER                         */}
      {/* ================================================================= */}
      {subTab === 'installments' && (
        <div className="space-y-4">
          {/* Freedom Date Spotlight Banner */}
          {portfolio.soonestFreedomInstallment && (
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 dark:bg-[#141418] text-white border border-slate-800 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-slate-300">
                    รายการที่ใกล้ผ่อนหมดที่สุด · เหลืออีกเพียง{' '}
                    <span className="font-bold text-white tabular-nums">
                      {portfolio.soonestFreedomInstallment.remainingMonths} งวด
                    </span>
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-bold text-white">
                    {portfolio.soonestFreedomInstallment.plan.title} — ผ่อนหมดเดือน{' '}
                    {portfolio.soonestFreedomInstallment.freedomMonthYear}
                  </div>
                  <div className="mt-1 text-xs text-emerald-300 tabular-nums">
                    หลังเดือนนี้จะมีเงินเหลือใช้เพิ่มเดือนละ +
                    {fmt(portfolio.soonestFreedomInstallment.myMonthlyShare)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openEarlyPayoffModal(portfolio.soonestFreedomInstallment!)}
                className="self-start sm:self-center h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5 text-amber-300" />
                ลองคำนวณโปะปิดยอด
              </button>
            </div>
          )}

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: 'ทั้งหมด' },
                  { id: 'credit_card', label: 'ผ่อนผ่านบัตรเครดิต' },
                  { id: 'platform', label: 'แพลตฟอร์ม / สินค้า' },
                  { id: 'asset_loan', label: 'สินทรัพย์ / สินเชื่อ' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInstallmentFilter(tab.id)}
                  className={`h-9 px-3 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                    installmentFilter === tab.id
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                      : 'bg-white dark:bg-[#121215] text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPaidOff}
                onChange={(e) => setShowPaidOff(e.target.checked)}
                className="rounded border-slate-300 dark:border-zinc-700 text-slate-900 focus:ring-0"
              />
              แสดงรายการที่ผ่อนหมดแล้ว
            </label>
          </div>

          {/* Installments List */}
          {filteredInstallments.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-zinc-900 flex items-center justify-center text-slate-500">
                <Layers className="w-6 h-6" />
              </div>
              <div className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                ไม่มีรายการผ่อนในหมวดนี้
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                เพิ่มรายการผ่อน 0% ผ่อนบัตร หรือสินเชื่อรายเดือน ระบุงวดที่จ่ายไปแล้วได้ทันที
              </p>
              <button
                type="button"
                onClick={() => openCreateInstallmentModal()}
                className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                เพิ่มรายการผ่อนใหม่
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredInstallments.map((m) => {
                const { plan } = m;
                const useSegmentedBar = plan.totalMonths <= 24;
                const rateLabel =
                  !plan.interestRateMonthly || plan.interestRateMonthly === 0
                    ? '0%'
                    : `${plan.interestRateMonthly}%/เดือน`;

                return (
                  <article
                    key={plan.id}
                    className={`p-5 rounded-2xl bg-white dark:bg-[#121215] border transition-all space-y-4 ${
                      m.isPaidOff
                        ? 'border-emerald-200/80 dark:border-emerald-900/50 opacity-85'
                        : !plan.active
                          ? 'border-slate-200/70 dark:border-zinc-800/70 opacity-75'
                          : 'border-slate-200/80 dark:border-zinc-800'
                    }`}
                  >
                    {/* Top Row: Title + Meta + Active Switch */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 flex-wrap">
                          <span>{INSTALLMENT_KIND_LABELS[plan.kind]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-700 dark:text-zinc-300">
                            {m.methodDisplayName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">ดอกเบี้ย {rateLabel}</span>
                          {plan.splitTemplate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-indigo-600 dark:text-indigo-400 font-medium inline-flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                หารบิล
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-zinc-100">
                          {plan.title}
                        </h3>
                      </div>

                      {!m.isPaidOff && (
                        <button
                          type="button"
                          onClick={() => onToggleInstallmentActive(plan.id)}
                          role="switch"
                          aria-checked={plan.active}
                          aria-label={`เปิด-ปิดหักอัตโนมัติ ${plan.title}`}
                          className="flex items-center gap-2 shrink-0"
                        >
                          <span className="text-xs text-slate-400 dark:text-zinc-500 hidden sm:inline">
                            {plan.active ? 'หักอัตโนมัติ' : 'พักไว้'}
                          </span>
                          <span
                            className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center ${
                              plan.active
                                ? 'bg-emerald-600 justify-end'
                                : 'bg-slate-300 dark:bg-zinc-700 justify-start'
                            }`}
                          >
                            <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Segmented Progress Bar + Counter */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-zinc-100">
                          {m.isPaidOff
                            ? `ผ่อนครบทั้ง ${plan.totalMonths} งวดแล้ว`
                            : `งวดที่ ${plan.paidMonths} จาก ${plan.totalMonths} · เหลืออีก ${m.remainingMonths} งวด`}
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400 font-medium">
                          {m.progressPercent}%
                        </span>
                      </div>

                      {useSegmentedBar ? (
                        <div
                          className="grid gap-1"
                          style={{
                            gridTemplateColumns: `repeat(${plan.totalMonths}, minmax(0, 1fr))`,
                          }}
                        >
                          {Array.from({ length: plan.totalMonths }).map((_, idx) => {
                            const filled = idx < plan.paidMonths;
                            return (
                              <div
                                key={idx}
                                className={`h-2 rounded-full transition-colors ${
                                  filled
                                    ? m.isPaidOff
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-900 dark:bg-zinc-100'
                                    : 'bg-slate-100 dark:bg-zinc-800'
                                }`}
                              />
                            );
                          })}
                        </div>
                      ) : (
                        <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              m.isPaidOff
                                ? 'bg-emerald-500'
                                : 'bg-slate-900 dark:bg-zinc-100'
                            }`}
                            style={{ width: `${m.progressPercent}%` }}
                          />
                        </div>
                      )}
                    </div>

                    {/* 3 Clean Numeric Metrics */}
                    <div className="grid grid-cols-3 gap-3 pt-1 text-xs tabular-nums">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          ค่างวด / เดือน
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-zinc-100">
                          {fmt(plan.monthlyAmount)}
                        </div>
                        {plan.splitTemplate && (
                          <div className="text-xs text-indigo-600 dark:text-indigo-400">
                            ส่วนเรา {fmt(m.myMonthlyShare)}
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          ยอดคงค้าง
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-zinc-100">
                          {fmt(m.remainingBalance)}
                        </div>
                        <div className="text-xs text-slate-400 dark:text-zinc-500">
                          จาก {fmt(plan.totalAmount)}
                        </div>
                      </div>

                      <div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          วันตัดรอบ
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-zinc-100">
                          วันที่ {plan.billingDay}
                        </div>
                        <div className="text-xs text-slate-400 dark:text-zinc-500">
                          ทุกเดือน
                        </div>
                      </div>
                    </div>

                    {/* Freedom Date Callout */}
                    <div
                      className={`px-3.5 py-2.5 rounded-xl text-xs leading-relaxed tabular-nums ${
                        m.isPaidOff
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50'
                          : 'bg-slate-50 dark:bg-zinc-900/80 text-slate-700 dark:text-zinc-300 border border-slate-200/70 dark:border-zinc-800'
                      }`}
                    >
                      {m.isPaidOff ? (
                        <span className="font-semibold">
                          ผ่อนหมดปิดยอดเรียบร้อย — ปลดล็อกวงเงินแล้ว
                        </span>
                      ) : (
                        <span>
                          <strong className="font-semibold text-slate-900 dark:text-zinc-100">
                            ผ่อนหมดเดือน {m.freedomMonthYear}
                          </strong>{' '}
                          — หลังเดือนนี้จะมีเงินเหลือใช้เพิ่มเดือนละ{' '}
                          <strong className="font-semibold text-emerald-600 dark:text-emerald-400">
                            +{fmt(m.myMonthlyShare)}
                          </strong>
                        </span>
                      )}
                    </div>

                    {/* Action Controls */}
                    <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {!m.isPaidOff && (
                          <button
                            type="button"
                            onClick={() => onToggleInstallmentPaidForMonth(plan.id, yearMonth)}
                            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                              m.isPaidThisMonth
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100/70'
                                : 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950'
                            }`}
                          >
                            {m.isPaidThisMonth ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                จ่ายงวดเดือนนี้แล้ว (เลิกทำ)
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                จ่ายงวดเดือนนี้ ({fmt(m.myMonthlyShare)})
                              </>
                            )}
                          </button>
                        )}

                        {!m.isPaidOff && (
                          <button
                            type="button"
                            onClick={() => openEarlyPayoffModal(m)}
                            className="h-9 px-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            โปะปิดยอดก่อนกำหนด
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditInstallmentModal(plan)}
                          aria-label={`แก้ไข ${plan.title}`}
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteInstallment(plan.id)}
                          aria-label={`ลบ ${plan.title}`}
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 1: ADD / EDIT CARD (PRIVACY-FIRST)                          */}
      {/* ================================================================= */}
      {cardModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/45 dark:bg-black/70 backdrop-blur-xs md:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCardModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingCard ? 'แก้ไขข้อมูลบัตร' : 'เพิ่มบัตรหรือบัญชีใหม่'}
            className="w-full md:max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
          >
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-zinc-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                {editingCard ? 'แก้ไขบัตร / บัญชี' : 'เพิ่มบัตร / บัญชีใหม่'}
              </h2>
              <button
                type="button"
                onClick={() => setCardModalOpen(false)}
                aria-label="ปิดหน้าต่างบัตร"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveCard}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
            >
              {/* Live Card Preview */}
              <div
                className={`p-4 rounded-2xl text-white ${previewTheme.gradientClass} space-y-3`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className={`text-xs ${previewTheme.accentTextClass}`}>
                      {CARD_TYPE_LABELS[cardType]}
                      {cardBank.trim() ? ` · ${cardBank.trim()}` : ''}
                    </div>
                    <div className="mt-0.5 text-base font-bold">
                      {cardNickname.trim() || 'ชื่อเล่นบัตรของคุณ'}
                    </div>
                  </div>
                  <div className="w-8 h-6 rounded border border-white/25 bg-white/10" />
                </div>
                <div className="flex items-end justify-between text-xs pt-2 border-t border-white/15">
                  <span className="text-white/75 truncate max-w-[65%]">
                    {cardPurpose.trim() || 'ไม่เก็บเลขบัญชี เลขบัตร 16 หลัก หรือรหัสหลังบัตร'}
                  </span>
                  {cardType === 'credit_card' || cardType === 'paylater' ? (
                    <span className="font-bold tabular-nums">
                      วงเงิน {fmt(parseFloat(cardLimit.replace(/,/g, '')) || 0)}
                    </span>
                  ) : (
                    <span className="font-bold tabular-nums">
                      ยอดตั้งต้น {fmt(parseFloat(cardOpeningBalance.replace(/,/g, '')) || 0)}
                    </span>
                  )}
                </div>
              </div>

              {/* Card Type */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  ประเภทบัตร / ช่องทาง
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(CARD_TYPE_LABELS) as CardAccountType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setCardType(t)}
                      className={`h-10 px-3 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                        cardType === t
                          ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <CardTypeIcon type={t} className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{CARD_TYPE_LABELS[t]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Skin Theme Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  สีหน้าบัตร
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {CARD_THEME_LIST.map((skin) => (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => setCardTheme(skin.id)}
                      className={`p-1.5 rounded-xl border text-center transition-all ${
                        cardTheme === skin.id
                          ? 'border-slate-900 dark:border-zinc-100 ring-2 ring-slate-900/15 dark:ring-zinc-100/20'
                          : 'border-slate-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className={`h-6 rounded-lg ${skin.gradientClass}`} />
                      <div className="mt-1 text-xs font-medium text-slate-600 dark:text-zinc-400 truncate">
                        {skin.label}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Nickname + Bank */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ชื่อเล่นบัตร / บัญชี *
                  </label>
                  <input
                    type="text"
                    required
                    value={cardNickname}
                    onChange={(e) => setCardNickname(e.target.value)}
                    placeholder='เช่น KBank Shopee, FirstChoice ผ่อนของ'
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ธนาคาร / ผู้ให้บริการ (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={cardBank}
                    onChange={(e) => setCardBank(e.target.value)}
                    placeholder="เช่น กสิกรไทย, ไทยพาณิชย์, กรุงศรี, Shopee"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  />
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-1">
                    {BANK_NAME_CHIPS.map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          setCardBank(b);
                          if (!cardNickname.trim()) {
                            setCardNickname(cardType === 'bank_account' ? `บัญชี${b}` : b);
                          }
                        }}
                        className="shrink-0 px-2 py-0.5 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:border-emerald-500"
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Deposit Account Opening / Current Balance ("ยอดยกมา") */}
              {!(cardType === 'credit_card' || cardType === 'paylater') && (
                <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                      {editingCard ? 'ยอดยกมาตั้งต้นในบัญชี (บาท)' : 'ยอดเงินที่มีอยู่จริงตอนนี้ / ยอดยกมา (บาท)'}
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={cardOpeningBalance}
                      onChange={(e) => setCardOpeningBalance(e.target.value)}
                      placeholder="เช่น 12500"
                      className="w-full h-10 px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums"
                    />
                    <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                      เมื่อมีเงินเดือนเข้าหรือจดรายจ่ายผ่านบัญชีนี้ ระบบจะบวก/ลบยอดคงเหลือให้อัตโนมัติ
                    </p>
                  </div>

                  {editingCard && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={resetAnchorToday}
                        onChange={(e) => setResetAnchorToday(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>ปรับยอดนี้เป็นยอดคงเหลือจริง ณ วันนี้ (นับรายการใหม่ตั้งแต่วันนี้เป็นต้นไป)</span>
                    </label>
                  )}
                </div>
              )}

              {/* Credit Limit + Billing Cycle (only for Credit / PayLater) */}
              {(cardType === 'credit_card' || cardType === 'paylater') && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                        วงเงินบัตรรวม (บาท)
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={cardLimit}
                        onChange={(e) => setCardLimit(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                        วันสรุปยอดบัญชี (วันที่ 1–31)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={cardCutoffDay}
                        onChange={(e) => setCardCutoffDay(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Payment Due Rule */}
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      วันครบกำหนดชำระ
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-200/70 dark:bg-zinc-800">
                      <button
                        type="button"
                        onClick={() => setCardDueMode('fixed_day')}
                        className={`h-8 rounded-md text-xs font-medium transition-colors ${
                          cardDueMode === 'fixed_day'
                            ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400'
                        }`}
                      >
                        ระบุวันที่แน่นอน
                      </button>
                      <button
                        type="button"
                        onClick={() => setCardDueMode('days_after_cutoff')}
                        className={`h-8 rounded-md text-xs font-medium transition-colors ${
                          cardDueMode === 'days_after_cutoff'
                            ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400'
                        }`}
                      >
                        +จำนวนวันหลังสรุปยอด
                      </button>
                    </div>

                    {cardDueMode === 'fixed_day' ? (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 dark:text-zinc-400">
                          ครบกำหนดชำระทุกวันที่ (เช่น วันที่ 2 ของเดือนถัดไป)
                        </span>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={cardDueDay}
                          onChange={(e) => setCardDueDay(e.target.value)}
                          className="w-20 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center text-base sm:text-xs font-bold tabular-nums"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 dark:text-zinc-400">
                          จำนวนวันหลังวันสรุปยอด (เช่น +15 หรือ +20 วัน)
                        </span>
                        <div className="flex items-center gap-1.5">
                          {[15, 20].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setCardDueAfterDays(String(d))}
                              className={`h-8 px-2.5 rounded-lg text-xs font-semibold tabular-nums border ${
                                cardDueAfterDays === String(d)
                                  ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                                  : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700'
                              }`}
                            >
                              +{d}
                            </button>
                          ))}
                          <input
                            type="number"
                            min="1"
                            max="45"
                            value={cardDueAfterDays}
                            onChange={(e) => setCardDueAfterDays(e.target.value)}
                            className="w-16 h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center text-base sm:text-xs font-bold tabular-nums"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Purpose Note */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  โน้ตจุดประสงค์การใช้งานบัตร (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={cardPurpose}
                  onChange={(e) => setCardPurpose(e.target.value)}
                  placeholder="เช่น ผูกบิลรายเดือน + เติมน้ำมันคืน 3%"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCardModalOpen(false)}
                  className="h-11 px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold"
                >
                  {editingCard ? 'บันทึกการแก้ไข' : 'เพิ่มเข้าคลังบัตร'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 2: ADD / EDIT INSTALLMENT PLAN (WITH SPLIT SUPPORT)         */}
      {/* ================================================================= */}
      {insModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/45 dark:bg-black/70 backdrop-blur-xs md:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setInsModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingIns ? 'แก้ไขรายการผ่อน' : 'เพิ่มรายการผ่อนใหม่'}
            className="w-full md:max-w-xl max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
          >
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-zinc-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                {editingIns ? 'แก้ไขรายการผ่อนชำระ' : 'เพิ่มรายการผ่อนชำระ'}
              </h2>
              <button
                type="button"
                onClick={() => setInsModalOpen(false)}
                aria-label="ปิดหน้าต่างรายการผ่อน"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveInstallment}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
            >
              {/* Installment Kind */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900">
                {(Object.keys(INSTALLMENT_KIND_LABELS) as InstallmentKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setInsKind(k)}
                    className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                      insKind === k
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    {k === 'credit_card'
                      ? 'ผ่อนบัตรเครดิต'
                      : k === 'platform'
                        ? 'แพลตฟอร์ม/สินค้า'
                        : 'สินทรัพย์/สินเชื่อ'}
                  </button>
                ))}
              </div>

              {/* Item Title + Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ชื่อสินค้า / รายการผ่อน *
                  </label>
                  <input
                    type="text"
                    required
                    value={insTitle}
                    onChange={(e) => setInsTitle(e.target.value)}
                    placeholder="เช่น MacBook Air M4, iPhone 16 Pro, ผ่อนรถ"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    หมวดหมู่รายจ่าย
                  </label>
                  <select
                    value={insCategory}
                    onChange={(e) => setInsCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                  >
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Linked Card or External Loan Provider */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ผูกกับบัตรในคลัง (เพื่อล็อกวงเงินอัตโนมัติ)
                  </label>
                  <select
                    value={insCardId}
                    onChange={(e) => {
                      setInsCardId(e.target.value);
                      const matched = cards.find((c) => c.id === e.target.value);
                      if (matched) setInsBillingDay(String(matched.cutoffDay || 15));
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                  >
                    <option value="">ไม่ผูกกับบัตร (สินเชื่อ / ผ่อนภายนอก)</option>
                    {cards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nickname} ({CARD_TYPE_LABELS[c.type]})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ชื่อผู้ให้บริการ (ถ้าไม่ผูกบัตร)
                  </label>
                  <input
                    type="text"
                    value={insMethodLabel}
                    onChange={(e) => setInsMethodLabel(e.target.value)}
                    placeholder="เช่น SPayLater, กรุงศรี ออโต้, กยศ."
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              {/* Financial Figures: Principal, Interest %, Total Months, Paid Months */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      ยอดเต็ม / ราคาสินค้า (บาท)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="any"
                      value={insPrincipal}
                      onChange={(e) => {
                        setInsPrincipal(e.target.value);
                        setInsMonthlyManual('');
                      }}
                      placeholder="32900"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      ดอกเบี้ย (% ต่อเดือน)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={insInterestRate}
                        onChange={(e) => {
                          setInsInterestRate(e.target.value);
                          setInsMonthlyManual('');
                        }}
                        className="w-full h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setInsInterestRate('0');
                          setInsMonthlyManual('');
                        }}
                        className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold shrink-0"
                      >
                        0%
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 col-span-2 sm:col-span-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      ยอดผ่อนต่อเดือนจริง (บาท) *
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="any"
                      required
                      value={insMonthlyManual !== '' ? insMonthlyManual : computedInsMonthly || ''}
                      onChange={(e) => setInsMonthlyManual(e.target.value)}
                      placeholder="3290"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400"
                    />
                  </div>
                </div>

                {/* Total Months + Presets */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-zinc-400">
                    <span>จำนวนงวดทั้งหมด (เดือน)</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {MONTH_PRESET_CHIPS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setInsTotalMonths(String(m));
                            setInsMonthlyManual('');
                          }}
                          className={`px-2 py-0.5 rounded-md text-xs font-semibold tabular-nums border ${
                            insTotalMonths === String(m)
                              ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 dark:text-zinc-400">
                        งวดทั้งหมด
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="360"
                        value={insTotalMonths}
                        onChange={(e) => {
                          setInsTotalMonths(e.target.value);
                          setInsMonthlyManual('');
                        }}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 dark:text-zinc-400">
                        จ่ายแล้ว (งวด)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={parseInt(insTotalMonths, 10) || 1}
                        value={insPaidMonths}
                        onChange={(e) => setInsPaidMonths(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 dark:text-zinc-400">
                        วันตัดรอบ (1–31)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={insBillingDay}
                        onChange={(e) => setInsBillingDay(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Split Installment Support */}
              <BillSplitSection
                totalBillAmount={computedInsMonthly}
                draft={insSplitDraft}
                savedFriends={savedFriends}
                onChange={setInsSplitDraft}
                onAddSavedFriend={onAddSavedFriend}
                isTemplate
              />

              {/* Active Auto-Deduct Switch + Note */}
              <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="text-xs">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    เปิดใช้งานหักงวดอัตโนมัติในแผนรายเดือน
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    รวมยอดผ่อนนี้เข้ากับภาระคงที่และวงเงินบัตร
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInsActive((v) => !v)}
                  className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                    insActive
                      ? 'bg-emerald-600 justify-end'
                      : 'bg-slate-300 dark:bg-zinc-700 justify-start'
                  }`}
                >
                  <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs" />
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  หมายเหตุ (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={insNote}
                  onChange={(e) => setInsNote(e.target.value)}
                  placeholder="เช่น ผ่อน 0% 10 เดือน โปรโมชั่นร้าน..."
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInsModalOpen(false)}
                  className="h-11 px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold"
                >
                  {editingIns ? 'บันทึกการแก้ไข' : 'เพิ่มรายการผ่อน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 3: EARLY PAYOFF CONFIRMATION ("โปะปิดยอดก่อนกำหนด")        */}
      {/* ================================================================= */}
      {payoffTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs md:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPayoffTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="โปะปิดยอดก่อนกำหนด"
            className="w-full md:max-w-md rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
          >
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" />
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                  โปะปิดยอดก่อนกำหนด
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPayoffTarget(null)}
                aria-label="ปิดหน้าต่างโปะปิดยอด"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmEarlyPayoff} className="p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 text-xs text-emerald-900 dark:text-emerald-200 space-y-1 tabular-nums">
                <div className="font-semibold">{payoffTarget.plan.title}</div>
                <div>
                  ปิดอีก {payoffTarget.remainingMonths} งวดที่เหลือทันที · คืนวงเงินบัตร{' '}
                  <strong>{fmt(payoffTarget.remainingBalance)}</strong> และเพิ่มเงินเหลือใช้เดือนละ{' '}
                  <strong>+{fmt(payoffTarget.myMonthlyShare)}</strong>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  ยอดเงินที่จ่ายโปะปิดจริง (บาท)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  required
                  value={payoffAmountInput}
                  onChange={(e) => setPayoffAmountInput(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base font-bold tabular-nums"
                />
                <p className="text-xs text-slate-400 dark:text-zinc-500">
                  แก้ไขได้หากธนาคารให้ส่วนลดดอกเบี้ยเมื่อปิดก่อนกำหนด
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={payoffLogExpense}
                  onChange={(e) => setPayoffLogExpense(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 dark:border-zinc-700"
                />
                <span>บันทึกรายการจ่ายเงินโปะลงตารางรายจ่ายของวันนี้ด้วย</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPayoffTarget(null)}
                  className="h-10 px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  ยืนยันโปะปิดยอด
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
