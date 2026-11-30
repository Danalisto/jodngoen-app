import React, { useMemo, useState } from 'react';
import {
  Repeat,
  CalendarClock,
  Users,
  Plus,
  Check,
  SkipForward,
  RotateCcw,
  Pencil,
  Trash2,
  PiggyBank,
  TrendingDown,
  Copy,
  CheckCircle2,
  Clock,
  X,
  CreditCard,
  HandCoins,
  Receipt,
} from 'lucide-react';
import {
  CategoryConfig,
  PaymentCard,
  RecurringIncomeKind,
  RecurringRule,
  RecurringSplitTemplate,
  RecurringTimingType,
  Transaction,
  UserProfile,
} from '../types/finance';
import {
  getEffectiveTimingType,
  ProjectedRecurringItem,
  projectMonthRecurring,
  THAI_MONTHS_FULL,
  THAI_MONTHS_SHORT,
} from '../engines/recurringEngine';
import {
  computeReceivablesBoard,
  generateAllPendingLineSummary,
  generateBillLineSummary,
  generatePersonLineSummary,
} from '../engines/splitEngine';
import {
  BillSplitSection,
  computeSplitSummaryFromDraft,
  createEmptySplitDraft,
  SplitDraftState,
} from '../components/BillSplitSection';
import { formatBaht, formatShortThaiDate, formatThaiMonthYear } from '../utils/format';

export type HubSubTab = 'income' | 'expenses' | 'receivables';

interface RecurringSplitHubViewProps {
  yearMonth: string;
  initialSubTab?: HubSubTab;
  subTab?: HubSubTab;
  onSubTabChange?: (tab: HubSubTab) => void;
  userProfile: UserProfile;
  recurringRules: RecurringRule[];
  transactions: Transaction[];
  categories: CategoryConfig[];
  savedFriends: string[];
  cards: PaymentCard[];
  onAddRecurringRule: (rule: Omit<RecurringRule, 'id' | 'updatedAt'>) => void;
  onUpdateRecurringRule: (rule: RecurringRule) => void;
  onToggleRecurringRule: (ruleId: string) => void;
  onDeleteRecurringRule: (ruleId: string) => void;
  onOverrideRecurringMonth: (
    ruleId: string,
    yearMonth: string,
    patch: { amount?: number; skipped?: boolean; note?: string } | null
  ) => void;
  onMaterializeRecurringItem: (
    ruleId: string,
    yearMonth: string,
    customAmount?: number
  ) => void;
  onRecordVariableUtilityBill?: (
    ruleId: string,
    yearMonth: string,
    actualAmount: number
  ) => void;
  onAddSavedFriend: (name: string) => void;
  onSettleReceivable: (txId: string, recId: string, payAmount?: number) => void;
  onSettleAllForPerson: (personName: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onNotify: (msg: string) => void;
}

const TIMING_OPTIONS: Array<{
  id: RecurringTimingType;
  label: string;
}> = [
  { id: 'on_payday', label: 'วันเงินเดือนเข้า' },
  { id: 'start_of_month', label: 'ต้นเดือน (1–5)' },
  { id: 'mid_of_month', label: 'กลางเดือน (15)' },
  { id: 'end_of_month', label: 'สิ้นเดือน' },
  { id: 'specific_day', label: 'ระบุวันที่' },
  { id: 'annual', label: 'รายปี' },
];

export function RecurringSplitHubView({
  yearMonth,
  initialSubTab = 'expenses',
  subTab: controlledSubTab,
  onSubTabChange,
  userProfile,
  recurringRules,
  transactions,
  categories,
  savedFriends,
  cards,
  onAddRecurringRule,
  onUpdateRecurringRule,
  onToggleRecurringRule,
  onDeleteRecurringRule,
  onOverrideRecurringMonth,
  onMaterializeRecurringItem,
  onRecordVariableUtilityBill,
  onAddSavedFriend,
  onSettleReceivable,
  onSettleAllForPerson,
  onEditTransaction,
  onNotify,
}: RecurringSplitHubViewProps) {
  const [internalSubTab, setInternalSubTab] = useState<HubSubTab>(initialSubTab);
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (tab: HubSubTab) => {
    setInternalSubTab(tab);
    onSubTabChange?.(tab);
  };
  const [receivablesGroupBy, setReceivablesGroupBy] = useState<'person' | 'bill'>('person');

  const [inlineEditRuleId, setInlineEditRuleId] = useState<string | null>(null);
  const [inlineAmountDraft, setInlineAmountDraft] = useState('');

  const [variableBillRuleId, setVariableBillRuleId] = useState<string | null>(null);
  const [variableBillDraft, setVariableBillDraft] = useState('');

  const [partialTargetKey, setPartialTargetKey] = useState<string | null>(null);
  const [partialAmountInput, setPartialAmountInput] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  const [formType, setFormType] = useState<'income' | 'expense'>('expense');
  const [formIncomeKind, setFormIncomeKind] = useState<RecurringIncomeKind>('fixed');
  const [formTitle, setFormTitle] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formAmountMode, setFormAmountMode] = useState<'fixed' | 'variable_estimate'>('fixed');
  const [formIntervalMonths, setFormIntervalMonths] = useState<number>(1);
  const [formLastPaidYM, setFormLastPaidYM] = useState<string>(yearMonth);
  const [formCategory, setFormCategory] = useState('essentials');
  const [formTiming, setFormTiming] = useState<RecurringTimingType>('start_of_month');
  const [formDayOfMonth, setFormDayOfMonth] = useState(1);
  const [formAnnualMonth, setFormAnnualMonth] = useState(11);
  const [formSinkingFund, setFormSinkingFund] = useState(true);
  const [formPaymentMethodId, setFormPaymentMethodId] = useState('');
  const [formPaymentLabel, setFormPaymentLabel] = useState('บัญชีหลัก / เงินสด');
  const [formNote, setFormNote] = useState('');
  const [splitDraft, setSplitDraft] = useState<SplitDraftState>(createEmptySplitDraft);
  const [splitError, setSplitError] = useState('');

  const recurringSummary = useMemo(
    () => projectMonthRecurring(recurringRules, transactions, yearMonth, userProfile),
    [recurringRules, transactions, yearMonth, userProfile]
  );

  const receivablesBoard = useMemo(
    () => computeReceivablesBoard(transactions),
    [transactions]
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );

  const openCreateModal = (defaultType: 'income' | 'expense', incomeKind: RecurringIncomeKind = 'fixed') => {
    setEditingRule(null);
    setFormType(defaultType);
    setFormIncomeKind(incomeKind);
    setFormTitle('');
    setFormAmount('');
    setFormAmountMode('fixed');
    setFormIntervalMonths(1);
    setFormLastPaidYM(yearMonth);
    setFormCategory(defaultType === 'income' ? 'income' : expenseCategories[0]?.id ?? 'essentials');
    setFormTiming(defaultType === 'income' ? 'end_of_month' : 'start_of_month');
    setFormDayOfMonth(1);
    setFormAnnualMonth(parseInt(yearMonth.split('-')[1], 10) || 11);
    setFormSinkingFund(true);
    setFormPaymentMethodId('');
    setFormPaymentLabel('บัญชีหลัก / เงินสด');
    setFormNote('');
    setSplitDraft(createEmptySplitDraft());
    setSplitError('');
    setEditorOpen(true);
  };

  const openEditModal = (rule: RecurringRule) => {
    setEditingRule(rule);
    setFormType(rule.type);
    setFormIncomeKind(rule.incomeKind ?? 'fixed');
    setFormTitle(rule.title);
    setFormAmount(String(rule.amount));
    setFormAmountMode(rule.amountMode ?? 'fixed');
    setFormIntervalMonths(
      rule.frequency === 'every_n_months' ? Math.max(2, rule.intervalMonths ?? 3) : 1
    );
    setFormLastPaidYM(rule.lastPaidYearMonth ?? yearMonth);
    setFormCategory(rule.category);
    setFormTiming(getEffectiveTimingType(rule));
    setFormDayOfMonth(rule.dayOfMonth || 1);
    setFormAnnualMonth(rule.annualMonth ?? 11);
    setFormSinkingFund(Boolean(rule.sinkingFundEnabled));
    setFormPaymentMethodId(rule.paymentMethodId ?? '');
    setFormPaymentLabel(rule.paymentMethodLabel ?? '');
    setFormNote(rule.note ?? '');
    setSplitError('');
    if (rule.splitTemplate) {
      const tpl = rule.splitTemplate;
      setSplitDraft({
        enabled: true,
        mode: tpl.mode,
        splitMethod: tpl.splitMethod ?? 'custom',
        participantCount: tpl.participantCount ?? Math.max(2, tpl.participants.length + 1),
        myPercent:
          tpl.totalBillAmount > 0
            ? Math.round((tpl.myActualShare / tpl.totalBillAmount) * 100)
            : 50,
        myCustomShare: tpl.myActualShare,
        participants: tpl.participants.map((p, idx) => ({
          id: `tpl_${idx}_${p.personName}`,
          personName: p.personName,
          amount: p.amount,
          note: p.note,
          settled: false,
        })),
      });
    } else {
      setSplitDraft(createEmptySplitDraft());
    }
    setEditorOpen(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = parseFloat(formAmount.replace(/,/g, ''));
    if (!formTitle.trim() || isNaN(numericAmount) || numericAmount <= 0) return;

    const isAnnual = formTiming === 'annual';
    const isMultiMonth = !isAnnual && formType === 'expense' && formIntervalMonths > 1;
    let splitTemplate: RecurringSplitTemplate | undefined;
    if (formType === 'expense' && splitDraft.enabled) {
      const computed = computeSplitSummaryFromDraft(numericAmount, splitDraft);
      if (splitDraft.mode === 'host' && computed.receivables.length < 1) {
        setSplitError('กรุณาเพิ่มชื่อเพื่อนอย่างน้อย 1 คน');
        return;
      }
      splitTemplate = {
        mode: splitDraft.mode,
        splitMethod: splitDraft.splitMethod,
        totalBillAmount: numericAmount,
        myActualShare: computed.myActualShare,
        participantCount: splitDraft.participantCount,
        participants: computed.receivables.map((r) => ({
          personName: r.personName,
          amount: r.amount,
          note: r.note,
        })),
      };
    }

    setSplitError('');
    const basePayload: Omit<RecurringRule, 'id' | 'updatedAt'> = {
      title: formTitle.trim(),
      type: formType,
      incomeKind: formType === 'income' ? formIncomeKind : undefined,
      frequency: isAnnual ? 'annual' : isMultiMonth ? 'every_n_months' : 'monthly',
      intervalMonths: isMultiMonth ? formIntervalMonths : undefined,
      lastPaidYearMonth: isMultiMonth ? formLastPaidYM : undefined,
      amountMode: formType === 'expense' ? formAmountMode : 'fixed',
      amount: numericAmount,
      category: formType === 'income' ? 'income' : formCategory,
      dayOfMonth:
        formTiming === 'mid_of_month'
          ? 15
          : formTiming === 'end_of_month'
            ? 31
            : Math.min(31, Math.max(1, formDayOfMonth)),
      annualMonth: isAnnual ? formAnnualMonth : undefined,
      timingType: formTiming,
      sinkingFundEnabled:
        (isAnnual || isMultiMonth) && formType === 'expense' ? formSinkingFund : false,
      paymentMethodId: formPaymentMethodId || undefined,
      paymentMethodLabel:
        cards.find((c) => c.id === formPaymentMethodId)?.nickname ||
        formPaymentLabel.trim() ||
        undefined,
      note: formNote.trim() || undefined,
      splitTemplate,
      monthlyOverrides: editingRule?.monthlyOverrides,
      active: editingRule ? editingRule.active : true,
    };

    if (editingRule) {
      onUpdateRecurringRule({
        ...editingRule,
        ...basePayload,
      });
    } else {
      onAddRecurringRule(basePayload);
    }
    setEditorOpen(false);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(label);
    } catch {
      onNotify('ไม่สามารถคัดลอกได้ กรุณาลองใหม่');
    }
  };

  const renderRecurringCard = (item: ProjectedRecurringItem) => {
    const { rule } = item;
    const cat = categoryMap.get(rule.category);
    const isEditingInline = inlineEditRuleId === rule.id;
    const isSplit = Boolean(rule.splitTemplate);

    const statusBadge = () => {
      if (item.status === 'confirmed') {
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {rule.type === 'income' ? 'รับแล้ว' : 'จ่ายแล้ว'}
          </span>
        );
      }
      if (item.status === 'skipped') {
        return (
          <span className="text-xs font-medium text-slate-400 dark:text-zinc-500">
            ข้ามเดือนนี้
          </span>
        );
      }
      if (item.status === 'inactive') {
        return (
          <span className="text-xs font-medium text-slate-400 dark:text-zinc-500">
            ปิดชั่วคราว
          </span>
        );
      }
      if (item.status === 'sinking_reserve') {
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
            <PiggyBank className="w-3.5 h-3.5" />
            กันเก็บ {formatBaht(item.sinkingMonthlyReserve)}/ด.
          </span>
        );
      }
      if (item.status === 'off_month') {
        return (
          <span className="text-xs text-slate-400 dark:text-zinc-500">
            รอบเดือน {THAI_MONTHS_SHORT[(rule.annualMonth ?? 1) - 1]}
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
          <Clock className="w-3.5 h-3.5" />
          รอ{rule.type === 'income' ? 'รับ' : 'จ่าย'} · {formatShortThaiDate(item.resolvedDate)}
        </span>
      );
    };

    const frequencySuffix =
      rule.frequency === 'every_n_months' && (rule.intervalMonths ?? 1) > 1
        ? `/${rule.intervalMonths} เดือน`
        : rule.frequency === 'annual'
          ? '/ปี'
          : '';

    return (
      <div
        key={rule.id}
        className={`p-4 rounded-2xl border transition-all ${
          !rule.active || item.status === 'skipped'
            ? 'bg-slate-50/70 dark:bg-zinc-900/40 border-slate-200/70 dark:border-zinc-800/70 opacity-75'
            : 'bg-white dark:bg-[#121215] border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <button
              type="button"
              role="switch"
              aria-checked={rule.active}
              aria-label={`เปิด/ปิด ${rule.title}`}
              onClick={() => onToggleRecurringRule(rule.id)}
              className={`mt-0.5 w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                rule.active
                  ? rule.type === 'income'
                    ? 'bg-emerald-500 justify-end'
                    : 'bg-slate-900 dark:bg-zinc-100 justify-end'
                  : 'bg-slate-300 dark:bg-zinc-700 justify-start'
              }`}
            >
              <span
                className={`w-4.5 h-4.5 rounded-full shadow-xs ${
                  rule.active && rule.type === 'expense'
                    ? 'bg-white dark:bg-zinc-950'
                    : 'bg-white'
                }`}
              />
            </button>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {rule.title}
                </h3>
                {cat && rule.type === 'expense' && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-zinc-400">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    {cat.name}
                  </span>
                )}
                {isSplit && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-semibold">
                    <Users className="w-3 h-3" />
                    {rule.splitTemplate?.mode === 'host'
                      ? `หาร ${rule.splitTemplate.participants.length + 1} คน`
                      : 'ร่วมหาร'}
                  </span>
                )}
                {rule.amountMode === 'variable_estimate' && (
                  <span className="px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-medium">
                    ยอดผันแปร
                  </span>
                )}
                {rule.frequency === 'every_n_months' && (rule.intervalMonths ?? 1) > 1 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 text-xs font-medium">
                    ทุก {rule.intervalMonths} เดือน
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
                <span>{item.timingLabel}</span>
                {rule.paymentMethodLabel && (
                  <span className="inline-flex items-center gap-1">
                    · <CreditCard className="w-3 h-3" />
                    {rule.paymentMethodLabel}
                  </span>
                )}
              </div>

              {rule.note && (
                <p className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                  {rule.note}
                </p>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div
              className={`text-base font-bold tabular-nums ${
                rule.type === 'income'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-zinc-100'
              }`}
            >
              {rule.type === 'income' ? '+' : ''}
              {formatBaht(item.effectiveAmount)}
              {frequencySuffix && (
                <span className="text-xs font-normal text-slate-400 dark:text-zinc-500">
                  {frequencySuffix}
                </span>
              )}
            </div>
            {isSplit && item.myShareAmount !== item.effectiveAmount && (
              <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium tabular-nums">
                ส่วนเรา {formatBaht(item.myShareAmount)}
              </div>
            )}
            <div className="mt-1">{statusBadge()}</div>
          </div>
        </div>

        {/* Inline Single-Month Override Editor */}
        {isEditingInline && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              ยอดเดือน {formatThaiMonthYear(yearMonth)}:
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              step="any"
              value={inlineAmountDraft}
              onChange={(e) => setInlineAmountDraft(e.target.value)}
              className="w-28 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-right text-base sm:text-sm font-bold tabular-nums"
              autoFocus
            />
            <button
              type="button"
              onClick={() => {
                const val = parseFloat(inlineAmountDraft);
                if (isNaN(val) || val <= 0) {
                  onNotify('กรุณากรอกยอดมากกว่า 0 บาท');
                  return;
                }
                onOverrideRecurringMonth(rule.id, yearMonth, { amount: val, skipped: false });
                onNotify(`ปรับยอด "${rule.title}" เป็น ${formatBaht(val)} แล้ว`);
                setInlineEditRuleId(null);
              }}
              className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium"
            >
              เฉพาะเดือนนี้
            </button>
            <button
              type="button"
              onClick={() => {
                const val = parseFloat(inlineAmountDraft);
                if (isNaN(val) || val <= 0) {
                  onNotify('กรุณากรอกยอดมากกว่า 0 บาท');
                  return;
                }
                onUpdateRecurringRule({ ...rule, amount: val });
                setInlineEditRuleId(null);
              }}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200"
            >
              แก้ทุกเดือน
            </button>
            {rule.monthlyOverrides?.[yearMonth]?.amount !== undefined && (
              <button
                type="button"
                onClick={() => {
                  onOverrideRecurringMonth(rule.id, yearMonth, null);
                  setInlineEditRuleId(null);
                }}
                className="h-8 px-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 text-xs font-medium inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                คืนค่า
              </button>
            )}
            <button
              type="button"
              onClick={() => setInlineEditRuleId(null)}
              className="h-8 px-2 rounded-lg text-xs text-slate-400 hover:text-slate-700"
            >
              ยกเลิก
            </button>
          </div>
        )}

        {/* Inline Variable Utility Bill Quick-Record Prompt */}
        {variableBillRuleId === rule.id && (
          <div className="mt-3 pt-3 border-t border-sky-100 dark:border-sky-900/50 flex flex-wrap items-center gap-2 bg-sky-50/50 dark:bg-sky-950/20 -mx-4 px-4 py-2.5">
            <span className="text-xs font-medium text-sky-900 dark:text-sky-200">
              ยอดจริงเดือนนี้:
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              step="any"
              value={variableBillDraft}
              onChange={(e) => setVariableBillDraft(e.target.value)}
              className="w-28 h-9 px-2.5 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-zinc-900 text-right text-base sm:text-sm font-bold tabular-nums"
              autoFocus
            />
            <button
              type="button"
              onClick={() => {
                const val = parseFloat(variableBillDraft);
                if (isNaN(val) || val <= 0) {
                  onNotify('กรุณากรอกยอดมากกว่า 0 บาท');
                  return;
                }
                if (onRecordVariableUtilityBill) {
                  onRecordVariableUtilityBill(rule.id, yearMonth, val);
                } else {
                  onMaterializeRecurringItem(rule.id, yearMonth, val);
                }
                setVariableBillRuleId(null);
              }}
              className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
            >
              บันทึก
            </button>
            <button
              type="button"
              onClick={() => setVariableBillRuleId(null)}
              className="h-8 px-2 rounded-lg text-xs text-slate-400 hover:text-slate-700"
            >
              ยกเลิก
            </button>
          </div>
        )}

        {/* Action Bar */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.status === 'pending' && (
              <>
                {rule.amountMode === 'variable_estimate' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setVariableBillRuleId(rule.id);
                      setVariableBillDraft(String(item.effectiveAmount));
                    }}
                    className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    จดยอดจริง
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onMaterializeRecurringItem(rule.id, yearMonth)}
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {rule.type === 'income' ? 'รับแล้ว' : 'จ่ายแล้ว'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onOverrideRecurringMonth(rule.id, yearMonth, { skipped: true });
                    onNotify(`ข้าม "${rule.title}" เดือนนี้แล้ว`);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  ข้าม
                </button>
              </>
            )}

            {item.status === 'skipped' && (
              <button
                type="button"
                onClick={() => {
                  onOverrideRecurringMonth(rule.id, yearMonth, { skipped: false });
                  onNotify(`คืนค่า "${rule.title}" แล้ว`);
                }}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                คืนค่า
              </button>
            )}

            {item.status === 'confirmed' && item.materializedTx && (
              <button
                type="button"
                onClick={() => onEditTransaction(item.materializedTx!)}
                className="h-8 px-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium inline-flex items-center gap-1"
              >
                <Pencil className="w-3 h-3" />
                แก้รายการ
              </button>
            )}

            {item.status !== 'confirmed' && (
              <button
                type="button"
                onClick={() => {
                  setInlineEditRuleId(rule.id);
                  setInlineAmountDraft(String(item.effectiveAmount));
                }}
                className="h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                ปรับยอด
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => openEditModal(rule)}
              aria-label={`แก้ไข ${rule.title}`}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteRecurringRule(rule.id)}
              aria-label={`ลบ ${rule.title}`}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Compact 1-Row Sub-Tab Switcher + Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-zinc-900 max-w-full">
          <button
            type="button"
            onClick={() => setSubTab('expenses')}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
              subTab === 'expenses'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            บิลประจำ
          </button>
          <button
            type="button"
            onClick={() => setSubTab('income')}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
              subTab === 'income'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            รายรับประจำ
          </button>
          <button
            type="button"
            onClick={() => setSubTab('receivables')}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
              subTab === 'receivables'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            รอเพื่อนคืน
            {receivablesBoard.pendingItemsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-md bg-indigo-600 text-white text-xs font-bold tabular-nums">
                {receivablesBoard.pendingItemsCount}
              </span>
            )}
          </button>
        </div>

        {subTab !== 'receivables' ? (
          <button
            type="button"
            onClick={() => openCreateModal(subTab === 'income' ? 'income' : 'expense')}
            className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {subTab === 'income' ? 'เพิ่มรายรับ' : 'เพิ่มบิล'}
          </button>
        ) : (
          receivablesBoard.totalPending > 0 && (
            <button
              type="button"
              onClick={() =>
                void handleCopyText(
                  generateAllPendingLineSummary(receivablesBoard, userProfile.name),
                  'คัดลอกสรุปยอดส่ง LINE แล้ว'
                )
              }
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              คัดลอกส่ง LINE
            </button>
          )
        )}
      </div>

      {/* Contextual Compact KPI for Active Sub-Tab */}
      {subTab === 'expenses' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
              <span>บิลประจำเดือนนี้</span>
              <TrendingDown className="w-4 h-4 text-amber-500" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
              {formatBaht(recurringSummary.projectedMonthlyBillsMyShare)}
            </div>
            <p className="mt-0.5 text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
              รอจ่าย {recurringSummary.pendingCount} · จ่ายแล้ว {recurringSummary.confirmedCount}
            </p>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
              <span>กันเก็บรายปี</span>
              <PiggyBank className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-teal-600 dark:text-teal-400 tabular-nums">
              {formatBaht(recurringSummary.monthlySinkingFundReserve)}
              <span className="text-xs font-normal text-slate-400 dark:text-zinc-500">/ด.</span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400 dark:text-zinc-500">
              เฉลี่ยเก็บล่วงหน้า
            </p>
          </div>
        </div>
      )}

      {subTab === 'income' && (
        <div className="p-4 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">รายรับประจำเดือนนี้</div>
            <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatBaht(
                recurringSummary.projectedFixedIncome + recurringSummary.projectedVariableIncome
              )}
            </div>
          </div>
          <div className="text-right text-xs text-slate-500 dark:text-zinc-400 tabular-nums space-y-0.5">
            <div>แน่นอน {formatBaht(recurringSummary.projectedFixedIncome)}</div>
            <div>เสริม {formatBaht(recurringSummary.projectedVariableIncome)}</div>
          </div>
        </div>
      )}

      {subTab === 'receivables' && (
        <div className="p-4 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <HandCoins className="w-5 h-5" />
            </span>
            <div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">ยอดรอเพื่อนโอนคืน</div>
              <div className="text-xl font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {formatBaht(receivablesBoard.totalPending)}
              </div>
            </div>
          </div>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setReceivablesGroupBy('person')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                receivablesGroupBy === 'person'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              รายคน ({receivablesBoard.byPerson.length})
            </button>
            <button
              type="button"
              onClick={() => setReceivablesGroupBy('bill')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                receivablesGroupBy === 'bill'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              รายบิล ({receivablesBoard.byBill.length})
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: RECURRING INCOME */}
      {subTab === 'income' && (
        <div className="space-y-5">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                รายรับประจำ
              </h2>
              <button
                type="button"
                onClick={() => openCreateModal('income', 'fixed')}
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                + เพิ่ม
              </button>
            </div>

            {recurringSummary.incomeFixedItems.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {recurringSummary.incomeFixedItems.map(renderRecurringCard)}
              </div>
            ) : (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
                ยังไม่มีรายรับประจำ
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                รายรับเสริม / ตามโอกาส
              </h2>
              <button
                type="button"
                onClick={() => openCreateModal('income', 'variable')}
                className="text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:underline"
              >
                + เพิ่ม
              </button>
            </div>

            {recurringSummary.incomeVariableItems.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {recurringSummary.incomeVariableItems.map(renderRecurringCard)}
              </div>
            ) : (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
                ยังไม่มีรายรับเสริม
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: RECURRING EXPENSES & ANNUAL */}
      {subTab === 'expenses' && (
        <div className="space-y-5">
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              บิลรายเดือน
            </h2>
            {recurringSummary.monthlyExpenseItems.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {recurringSummary.monthlyExpenseItems.map(renderRecurringCard)}
              </div>
            ) : (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
                ยังไม่มีบิลรายเดือน
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                <PiggyBank className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                บิลรายปีและรายหลายเดือน
              </h2>
              {recurringSummary.monthlySinkingFundReserve > 0 && (
                <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 tabular-nums">
                  กันเก็บ {formatBaht(recurringSummary.monthlySinkingFundReserve)}/ด.
                </span>
              )}
            </div>

            {recurringSummary.annualExpenseItems.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {recurringSummary.annualExpenseItems.map(renderRecurringCard)}
              </div>
            ) : (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
                ยังไม่มีบิลรายปี
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: RECEIVABLES BOARD */}
      {subTab === 'receivables' && (
        <div className="space-y-4">
          {receivablesBoard.byPerson.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-300 dark:text-zinc-600 mx-auto" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                ไม่มียอดค้างจากเพื่อน
              </h3>
            </div>
          ) : receivablesGroupBy === 'person' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {receivablesBoard.byPerson.map((group) => {
                const isAllSettled = group.pendingTotal <= 0;
                return (
                  <div
                    key={group.personName}
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                            isAllSettled
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                              : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          {group.personName.slice(0, 2)}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100 truncate">
                            {group.personName}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                            {isAllSettled
                              ? `ครบแล้ว (${group.totalItemsCount} รายการ)`
                              : `ค้าง ${group.pendingCount} รายการ · คืนแล้ว ${formatBaht(group.settledTotal)}`}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-lg font-bold tabular-nums ${
                            isAllSettled
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          {isAllSettled ? 'ครบแล้ว' : formatBaht(group.pendingTotal)}
                        </div>
                        {!isAllSettled && (
                          <div className="text-xs text-slate-400">รอโอนคืน</div>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border-t border-slate-100 dark:border-zinc-800/80">
                      {group.items.map((item) => {
                        const rowKey = `${item.transactionId}_${item.receivableId}`;
                        const isPartialOpen = partialTargetKey === rowKey;
                        return (
                          <div key={rowKey} className="py-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {item.billTitle}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
                                  {formatShortThaiDate(item.date)}
                                  {item.paidAmount > 0 && !item.settled
                                    ? ` · คืนแล้ว ${formatBaht(item.paidAmount)}`
                                    : ''}
                                  {item.note ? ` · ${item.note}` : ''}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                {item.settled ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {formatBaht(item.totalAmount)}
                                  </span>
                                ) : (
                                  <>
                                    <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                                      {formatBaht(item.remainingAmount)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPartialTargetKey(isPartialOpen ? null : rowKey);
                                        setPartialAmountInput(
                                          String(Math.round(item.remainingAmount / 2))
                                        );
                                      }}
                                      className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-600 dark:text-zinc-300"
                                    >
                                      บางส่วน
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSettleReceivable(item.transactionId, item.receivableId)
                                      }
                                      className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                                    >
                                      รับคืน
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isPartialOpen && !item.settled && (
                              <div className="flex items-center justify-end gap-2 pt-1">
                                <span className="text-xs text-slate-500">ยอดคืน (฿):</span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0.01"
                                  step="any"
                                  max={item.remainingAmount}
                                  value={partialAmountInput}
                                  onChange={(e) => setPartialAmountInput(e.target.value)}
                                  className="w-24 h-9 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-right text-base sm:text-xs font-bold tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const val = parseFloat(partialAmountInput);
                                    if (!isNaN(val) && val > 0) {
                                      onSettleReceivable(
                                        item.transactionId,
                                        item.receivableId,
                                        val
                                      );
                                    }
                                    setPartialTargetKey(null);
                                  }}
                                  className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium"
                                >
                                  บันทึก
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {!isAllSettled && (
                      <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText(
                              generatePersonLineSummary(group, userProfile.name),
                              `คัดลอกสรุปยอดให้ ${group.personName} แล้ว`
                            )
                          }
                          className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5"
                        >
                          <Copy className="w-3.5 h-3.5 text-emerald-500" />
                          ส่ง LINE
                        </button>
                        <button
                          type="button"
                          onClick={() => onSettleAllForPerson(group.personName)}
                          className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          รับคืนทั้งหมด ({formatBaht(group.pendingTotal)})
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {receivablesBoard.byBill.map((bill) => (
                <div
                  key={bill.transaction.id}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-slate-400 shrink-0" />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100 truncate">
                          {bill.transaction.title}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                        {formatShortThaiDate(bill.transaction.date)} · จ่าย{' '}
                        {formatBaht(bill.totalPaidOut)} · ส่วนเรา {formatBaht(bill.myActualShare)}
                      </p>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <div
                        className={`text-sm font-bold ${
                          bill.pendingAmount > 0
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {bill.pendingAmount > 0
                          ? `รอ ${formatBaht(bill.pendingAmount)}`
                          : 'ครบแล้ว'}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border-t border-slate-100 dark:border-zinc-800/80">
                    {bill.items.map((item) => (
                      <div
                        key={item.receivableId}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                            {item.personName}
                          </span>
                          {item.note && (
                            <span className="ml-1.5 text-xs text-slate-400">
                              · {item.note}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          {item.settled ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {formatBaht(item.totalAmount)}
                            </span>
                          ) : (
                            <>
                              <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                                {formatBaht(item.remainingAmount)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onSettleReceivable(item.transactionId, item.receivableId)
                                }
                                className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                              >
                                รับคืน
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          generateBillLineSummary(bill, userProfile.name),
                          `คัดลอกสรุปบิล "${bill.transaction.title}" แล้ว`
                        )
                      }
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5 text-emerald-500" />
                      ส่ง LINE
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditTransaction(bill.transaction)}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100"
                    >
                      แก้ไขบิล
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT RECURRING RULE MODAL */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs md:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditorOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingRule ? 'แก้ไขรายการประจำ' : 'เพิ่มรายการประจำ'}
            className="w-full md:max-w-xl max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                {editingRule ? 'แก้ไขรายการประจำ' : 'เพิ่มรายการประจำ'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="ปิด"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveRule}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
            >
              {/* Type Toggle */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => {
                    setFormType('expense');
                    setFormCategory(expenseCategories[0]?.id ?? 'essentials');
                  }}
                  className={`h-9 rounded-lg text-xs font-semibold transition-all ${
                    formType === 'expense'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  บิลประจำ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormType('income');
                    setFormCategory('income');
                  }}
                  className={`h-9 rounded-lg text-xs font-semibold transition-all ${
                    formType === 'income'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  รายรับประจำ
                </button>
              </div>

              {formType === 'income' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormIncomeKind('fixed')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      formIncomeKind === 'fixed'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-zinc-800'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      รายรับแน่นอน
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormIncomeKind('variable')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      formIncomeKind === 'variable'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-zinc-800'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      รายรับเสริม
                    </div>
                  </button>
                </div>
              )}

              {/* Title + Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ชื่อรายการ
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder={
                      formType === 'income'
                        ? 'เช่น เงินเดือน, ฟรีแลนซ์'
                        : 'เช่น ค่าหอ, YouTube, ประกัน'
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    {formAmountMode === 'variable_estimate'
                      ? 'ยอดประมาณ (บาท)'
                      : `จำนวนเงิน${formTiming === 'annual' ? 'ต่อปี' : formIntervalMonths > 1 ? `/${formIntervalMonths} เดือน` : '/เดือน'} (บาท)`}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold tabular-nums text-slate-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              {formType === 'expense' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      รูปแบบยอดบิล
                    </label>
                    <select
                      value={formAmountMode}
                      onChange={(e) =>
                        setFormAmountMode(e.target.value as 'fixed' | 'variable_estimate')
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                    >
                      <option value="fixed">ยอดคงที่ทุกงวด</option>
                      <option value="variable_estimate">ยอดผันแปรตามใช้จริง</option>
                    </select>
                  </div>

                  {formTiming !== 'annual' && (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                        ความถี่
                      </label>
                      <select
                        value={formIntervalMonths}
                        onChange={(e) => setFormIntervalMonths(Number(e.target.value))}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                      >
                        <option value={1}>ทุกเดือน</option>
                        <option value={2}>ทุก 2 เดือน</option>
                        <option value={3}>ทุก 3 เดือน</option>
                        <option value={4}>ทุก 4 เดือน</option>
                        <option value={6}>ทุก 6 เดือน</option>
                      </select>
                    </div>
                  )}

                  {formTiming !== 'annual' && formIntervalMonths > 1 && (
                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-zinc-800 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600 dark:text-zinc-300">จ่ายล่าสุด:</span>
                        <input
                          type="month"
                          value={formLastPaidYM}
                          onChange={(e) => setFormLastPaidYM(e.target.value)}
                          className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs tabular-nums"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-teal-700 dark:text-teal-300 font-medium">
                        <input
                          type="checkbox"
                          checked={formSinkingFund}
                          onChange={(e) => setFormSinkingFund(e.target.checked)}
                          className="w-4 h-4 accent-teal-600"
                        />
                        <span>
                          เฉลี่ยเก็บ {formatBaht(Math.round((parseFloat(formAmount) || 0) / formIntervalMonths))}/ด.
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {formType === 'expense' && (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      หมวดหมู่
                    </label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                    >
                      {expenseCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={`space-y-1 ${formType === 'income' ? 'sm:col-span-2' : ''}`}>
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    {formType === 'income' ? 'โอนเข้าบัญชีไหน' : 'ตัดจ่ายผ่านบัญชี / บัตรไหน'}
                  </label>
                  {cards.length > 0 ? (
                    <select
                      value={formPaymentMethodId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setFormPaymentMethodId(nextId);
                        const card = cards.find((c) => c.id === nextId);
                        if (card) setFormPaymentLabel(card.nickname);
                      }}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                    >
                      <option value="">ไม่ระบุบัญชี / บัตร</option>
                      {cards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nickname}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={formPaymentLabel}
                      onChange={(e) => setFormPaymentLabel(e.target.value)}
                      placeholder="เช่น บัญชีหลัก, บัตรเครดิต"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
                    />
                  )}
                </div>
              </div>

              {/* Timing Rules */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400 block">
                  รอบวันที่
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {TIMING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFormTiming(opt.id)}
                      className={`h-9 px-2.5 rounded-xl border text-xs font-semibold transition-all ${
                        formTiming === opt.id
                          ? 'border-slate-900 dark:border-zinc-200 bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {(formTiming === 'start_of_month' || formTiming === 'specific_day') && (
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800">
                    <span className="text-xs text-slate-600 dark:text-zinc-300">
                      วันที่ของเดือน ({formTiming === 'start_of_month' ? '1–5' : '1–31'})
                    </span>
                    <input
                      type="number"
                      min="1"
                      max={formTiming === 'start_of_month' ? 5 : 31}
                      value={formDayOfMonth || ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setFormDayOfMonth(0);
                          return;
                        }
                        const parsed = parseInt(raw, 10);
                        if (!Number.isNaN(parsed)) {
                          const maxDay = formTiming === 'start_of_month' ? 5 : 31;
                          setFormDayOfMonth(Math.min(maxDay, Math.max(0, parsed)));
                        }
                      }}
                      onBlur={() => {
                        const maxDay = formTiming === 'start_of_month' ? 5 : 31;
                        setFormDayOfMonth((v) => Math.min(maxDay, Math.max(1, v || 1)));
                      }}
                      className="w-20 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center text-base sm:text-sm font-bold tabular-nums"
                    />
                  </div>
                )}

                {formTiming === 'annual' && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 border border-teal-200/80 dark:border-teal-900/60 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-teal-800 dark:text-teal-300">
                          เดือนที่ครบกำหนด
                        </label>
                        <select
                          value={formAnnualMonth}
                          onChange={(e) => setFormAnnualMonth(Number(e.target.value))}
                          className="w-full h-9 px-2.5 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium"
                        >
                          {THAI_MONTHS_FULL.map((mName, idx) => (
                            <option key={mName} value={idx + 1}>
                              {mName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-teal-800 dark:text-teal-300">
                          วันที่
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={formDayOfMonth || ''}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') {
                              setFormDayOfMonth(0);
                              return;
                            }
                            const parsed = parseInt(raw, 10);
                            if (!Number.isNaN(parsed)) {
                              setFormDayOfMonth(Math.min(31, Math.max(0, parsed)));
                            }
                          }}
                          onBlur={() =>
                            setFormDayOfMonth((v) => Math.min(31, Math.max(1, v || 1)))
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-teal-200 dark:border-teal-800 bg-white dark:bg-zinc-900 text-center text-base sm:text-xs font-bold tabular-nums"
                        />
                      </div>
                    </div>

                    {formType === 'expense' && (
                      <button
                        type="button"
                        onClick={() => setFormSinkingFund((v) => !v)}
                        className="w-full p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-teal-200/80 dark:border-teal-800/80 flex items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                            <PiggyBank className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            เฉลี่ยกันเก็บรายเดือน
                          </div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                            {formSinkingFund
                              ? `กันเก็บเดือนละ ${formatBaht(
                                  Math.round((parseFloat(formAmount) || 0) / 12)
                                )}`
                              : 'จ่ายเต็มเฉพาะเดือนที่ครบกำหนด'}
                          </div>
                        </div>
                        <span
                          className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                            formSinkingFund
                              ? 'bg-teal-600 justify-end'
                              : 'bg-slate-300 dark:bg-zinc-700 justify-start'
                          }`}
                        >
                          <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs" />
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {formType === 'expense' && (
                <div className="space-y-2">
                  <BillSplitSection
                    totalBillAmount={parseFloat(formAmount) || 0}
                    draft={splitDraft}
                    savedFriends={savedFriends}
                    onChange={(next) => {
                      setSplitDraft(next);
                      if (splitError) setSplitError('');
                    }}
                    onAddSavedFriend={onAddSavedFriend}
                    isTemplate
                  />
                  {splitError && (
                    <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                      {splitError}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  หมายเหตุ
                </label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="รายละเอียดเพิ่มเติม..."
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="h-11 px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold"
                >
                  บันทึก
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
