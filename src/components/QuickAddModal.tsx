import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  CornerDownLeft,
  Calendar,
  Trash2,
  Zap,
  FileText,
  ListChecks,
  Camera,
  Image as ImageIcon,
  Loader2,
  AlertTriangle,
  ShieldAlert,
  ArrowLeftRight,
  Banknote,
} from 'lucide-react';
import {
  CategoryConfig,
  PaymentCard,
  PresetItem,
  ReceiptAttachment,
  Transaction,
  TransactionType,
} from '../types/finance';
import { WriteAheadDraft } from '../types/sync';
import {
  formatBaht,
  formatShortThaiDate,
  generateId,
  getTodayISO,
} from '../utils/format';
import {
  inferCategoryAndType,
  normalizeCategoryLearningKey,
  ParsedEntry,
  parseShorthandMultiline,
} from '../utils/parser';
import {
  commitPreparedReceiptMedia,
  prepareReceiptImagePreview,
  StagedReceiptPreview,
} from '../services/mediaPipeline';
import {
  BillSplitSection,
  computeSplitSummaryFromDraft,
  createEmptySplitDraft,
  SplitDraftState,
  splitDraftFromBillSplitInfo,
} from './BillSplitSection';
import {
  ProtectedSavingsPlan,
  simulateExpenseImpact,
} from '../engines/cashflowForecastEngine';

interface QuickAddModalProps {
  isOpen: boolean;
  initialMode?: 'shorthand' | 'form';
  isLightboxOpen?: boolean;
  onClose: () => void;
  categories: CategoryConfig[];
  presets: PresetItem[];
  savedFriends: string[];
  cards: PaymentCard[];
  learnedCategoryRules?: Record<string, string>;
  protectedPlan?: ProtectedSavingsPlan;
  defaultDate?: string;
  defaultPaymentMethodId?: string;
  editingTransaction?: Transaction | null;
  walDraft: WriteAheadDraft;
  onUpdateWalDraft: (patch: Partial<WriteAheadDraft>) => void;
  onSetUserEditing: (editing: boolean) => void;
  onAddSavedFriend: (name: string) => void;
  onLearnCategoryRules?: (updates: Record<string, string>) => void;
  onCreateCashAccount?: () => string;
  onAddTransactions: (
    entries: Array<Omit<Transaction, 'id' | 'updatedAt'> & { id?: string }>,
    options?: { toastLabel?: string }
  ) => void;
  onUpdateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onPreviewReceipt?: (tx: Transaction) => void;
}

export function QuickAddModal({
  isOpen,
  initialMode,
  isLightboxOpen = false,
  onClose,
  categories,
  presets,
  savedFriends,
  cards,
  learnedCategoryRules,
  protectedPlan,
  defaultDate,
  defaultPaymentMethodId,
  editingTransaction,
  walDraft,
  onUpdateWalDraft,
  onSetUserEditing,
  onAddSavedFriend,
  onLearnCategoryRules,
  onCreateCashAccount,
  onAddTransactions,
  onUpdateTransaction,
  onDeleteTransaction,
  onPreviewReceipt,
}: QuickAddModalProps) {
  const [mode, setMode] = useState<'shorthand' | 'form'>(initialMode ?? 'shorthand');
  const [entryDate, setEntryDate] = useState(defaultDate || getTodayISO());
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, string>>({});

  // Structured form state
  const [formType, setFormType] = useState<TransactionType>('expense');
  const [formCategory, setFormCategory] = useState('food');
  const [formTitle, setFormTitle] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formPaymentMethodId, setFormPaymentMethodId] = useState<string>('');
  const [formToPaymentMethodId, setFormToPaymentMethodId] = useState<string>('');
  const [formCategoryManuallyPicked, setFormCategoryManuallyPicked] = useState(false);
  const [splitDraft, setSplitDraft] = useState<SplitDraftState>(createEmptySplitDraft);

  // Pending receipt attachment (staged in memory until Save)
  const [pendingTxId, setPendingTxId] = useState<string>(() => generateId('tx'));
  const [attachment, setAttachment] = useState<ReceiptAttachment | undefined>(undefined);
  const [stagedMedia, setStagedMedia] = useState<StagedReceiptPreview | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);

  const shorthandRef = useRef<HTMLTextAreaElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isEditing = Boolean(editingTransaction);
  const isSpecialTransaction =
    editingTransaction?.type === 'receivable_settlement' ||
    editingTransaction?.type === 'card_bill_payment';
  const shorthandText = walDraft.shorthandText;

  // Sync state when modal opens
  useEffect(() => {
    if (!isOpen) {
      onSetUserEditing(false);
      return;
    }

    onSetUserEditing(true);

    if (editingTransaction) {
      setMode('form');
      setEntryDate(editingTransaction.date);
      setFormType(
        editingTransaction.type === 'income'
          ? 'income'
          : editingTransaction.type === 'transfer'
            ? 'transfer'
            : 'expense'
      );
      setFormCategory(editingTransaction.category);
      setFormTitle(editingTransaction.title);
      setFormAmount(
        String(editingTransaction.splitInfo?.totalBillAmount ?? editingTransaction.amount)
      );
      setFormNote(editingTransaction.note ?? '');
      setFormPaymentMethodId(editingTransaction.paymentMethodId ?? '');
      setFormToPaymentMethodId(editingTransaction.toPaymentMethodId ?? '');
      setFormCategoryManuallyPicked(true);
      setSplitDraft(splitDraftFromBillSplitInfo(editingTransaction.splitInfo));
      setPendingTxId(editingTransaction.id);
      setAttachment(editingTransaction.attachment);
      setStagedMedia(null);
    } else {
      const targetMode = initialMode ?? (defaultPaymentMethodId ? 'form' : 'shorthand');
      setMode(targetMode);
      setEntryDate(defaultDate || walDraft.shorthandDate || getTodayISO());
      setFormType('expense');
      const defaultCatId =
        (walDraft.formCategory && categories.some((c) => c.id === walDraft.formCategory)
          ? walDraft.formCategory
          : categories.find((c) => c.type === 'expense')?.id) ?? 'food';
      setFormCategory(defaultCatId);
      setFormTitle(walDraft.formTitle ?? '');
      setFormAmount(walDraft.formAmount ?? '');
      setFormNote(walDraft.formNote ?? '');
      setFormPaymentMethodId(defaultPaymentMethodId ?? '');
      setFormToPaymentMethodId('');
      setFormCategoryManuallyPicked(false);
      setSplitDraft(createEmptySplitDraft());
      setPendingTxId(generateId('tx'));
      setAttachment(undefined);
      setStagedMedia(null);
    }
  }, [isOpen, editingTransaction, defaultDate, defaultPaymentMethodId, initialMode, categories, onSetUserEditing]);

  // Autofocus active input
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      if (mode === 'shorthand') {
        shorthandRef.current?.focus();
      } else {
        amountRef.current?.focus();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, mode]);

  // Esc key to close
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isLightboxOpen) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isLightboxOpen, onClose]);

  const parsedEntries: ParsedEntry[] = useMemo(() => {
    if (!shorthandText.trim()) return [];
    const raw = parseShorthandMultiline(shorthandText, entryDate, categories, learnedCategoryRules);
    return raw.map((entry) => {
      const lineKey = entry.rawLine.trim();
      const overrideCatId = categoryOverrides[lineKey];
      if (!overrideCatId) return entry;
      const cat = categories.find((c) => c.id === overrideCatId);
      return {
        ...entry,
        category: overrideCatId,
        type: cat?.type ?? entry.type,
      };
    });
  }, [shorthandText, entryDate, categories, categoryOverrides, learnedCategoryRules]);

  // Auto-guess category in Form mode while typing title (unless user already picked a category)
  useEffect(() => {
    if (!isOpen || isEditing || mode !== 'form' || formType === 'transfer' || formCategoryManuallyPicked) {
      return;
    }
    const cleanTitle = formTitle.trim();
    if (!cleanTitle) return;
    const inferred = inferCategoryAndType(
      cleanTitle,
      formType === 'income',
      categories,
      learnedCategoryRules
    );
    if (inferred.type === formType && categories.some((c) => c.id === inferred.category)) {
      setFormCategory(inferred.category);
    }
  }, [
    isOpen,
    isEditing,
    mode,
    formType,
    formTitle,
    formCategoryManuallyPicked,
    categories,
    learnedCategoryRules,
  ]);

  const filteredFormCategories = useMemo(
    () => categories.filter((c) => c.type === formType),
    [categories, formType]
  );

  useEffect(() => {
    if (!filteredFormCategories.some((c) => c.id === formCategory) && filteredFormCategories[0]) {
      setFormCategory(filteredFormCategories[0].id);
    }
  }, [filteredFormCategories, formCategory]);

  // Pre-save impact simulation (all hooks strictly BEFORE early return!)
  const preSaveImpact = useMemo(() => {
    if (!protectedPlan || isEditing) return null;
    if (!entryDate.startsWith(protectedPlan.yearMonth)) return null;

    if (mode === 'shorthand') {
      const candidateExpense = parsedEntries
        .filter((e) => e.type === 'expense')
        .reduce((sum, e) => sum + e.amount, 0);
      if (candidateExpense <= 0) return null;
      return simulateExpenseImpact(protectedPlan, candidateExpense);
    }

    if (formType !== 'expense') return null;
    const rawAmt = parseFloat(formAmount.replace(/,/g, ''));
    if (isNaN(rawAmt) || rawAmt <= 0) return null;
    const myShare = splitDraft.enabled
      ? computeSplitSummaryFromDraft(rawAmt, splitDraft).myActualShare
      : rawAmt;
    return simulateExpenseImpact(protectedPlan, myShare);
  }, [
    protectedPlan,
    isEditing,
    entryDate,
    mode,
    parsedEntries,
    formType,
    formAmount,
    splitDraft,
  ]);

  const numericFormAmount = parseFloat(formAmount.replace(/,/g, '')) || 0;
  const hostSplitError = useMemo(() => {
    if (
      isSpecialTransaction ||
      formType !== 'expense' ||
      !splitDraft.enabled ||
      splitDraft.mode !== 'host'
    ) {
      return null;
    }
    const summary = computeSplitSummaryFromDraft(numericFormAmount, splitDraft);
    if (summary.receivables.length === 0) {
      return 'กรุณาเพิ่มชื่อเพื่อนอย่างน้อย 1 คน';
    }
    if (numericFormAmount > 0 && summary.totalFriendsShare > numericFormAmount + 0.005) {
      return 'ยอดรวมที่เพื่อนต้องคืนเกินยอดบิลเต็ม';
    }
    return null;
  }, [isSpecialTransaction, formType, splitDraft, numericFormAmount]);

  const showWarningBanner = Boolean(
    preSaveImpact &&
      (preSaveImpact.afterTier === 'warning' || preSaveImpact.afterTier === 'breach')
  );

  // Guard strictly AFTER all hooks
  if (!isOpen) return null;

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingImage(true);
    try {
      const staged = await prepareReceiptImagePreview(file);
      setStagedMedia(staged);
      setAttachment({
        id: 'staged_preview',
        thumbnailDataUrl: staged.thumbnailDataUrl,
        mimeType: staged.mimeType,
        sizeBytes: staged.fullResBytes,
        localBlobKey: '',
        uploadStatus: 'pending',
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Ignore invalid image files
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handlePresetTap = (preset: PresetItem) => {
    onAddTransactions(
      [
        {
          date: entryDate,
          type: preset.type,
          category: preset.category,
          title: preset.title,
          amount: preset.amount,
          paymentMethodId: formPaymentMethodId || undefined,
        },
      ],
      {
        toastLabel: `บันทึก ${preset.emoji} ${preset.title} ${formatBaht(preset.amount)} แล้ว`,
      }
    );
  };

  const resolveCommittedAttachment = async (
    targetTxId: string
  ): Promise<ReceiptAttachment | undefined> => {
    if (!stagedMedia) return attachment;
    setIsProcessingImage(true);
    try {
      const committed = await commitPreparedReceiptMedia(stagedMedia, targetTxId);
      return committed.attachment;
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleShorthandSubmit = async () => {
    if (parsedEntries.length === 0 || isProcessingImage) return;
    const finalAttachment = await resolveCommittedAttachment(pendingTxId);

    // Learn from any user category overrides in shorthand preview
    if (onLearnCategoryRules && Object.keys(categoryOverrides).length > 0) {
      const learnedUpdates: Record<string, string> = {};
      for (const entry of parsedEntries) {
        const lineKey = entry.rawLine.trim();
        if (categoryOverrides[lineKey]) {
          const norm = normalizeCategoryLearningKey(entry.title);
          if (norm) learnedUpdates[norm] = entry.category;
        }
      }
      if (Object.keys(learnedUpdates).length > 0) {
        onLearnCategoryRules(learnedUpdates);
      }
    }

    onAddTransactions(
      parsedEntries.map((p, idx) => ({
        id: idx === 0 ? pendingTxId : undefined,
        date: p.date,
        type: p.type,
        category: p.category,
        title: p.title,
        amount: p.amount,
        paymentMethodId: formPaymentMethodId || undefined,
        note: p.note,
        attachment: idx === 0 ? finalAttachment : undefined,
      }))
    );
    onUpdateWalDraft({ shorthandText: '' });
    setCategoryOverrides({});
    setAttachment(undefined);
    setStagedMedia(null);
    onClose();
  };

  const handleShorthandKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void handleShorthandSubmit();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !shorthandText.includes('\n')) {
      if (parsedEntries.length > 0) {
        e.preventDefault();
        void handleShorthandSubmit();
      }
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessingImage) return;
    const numericAmount = parseFloat(formAmount.replace(/,/g, ''));
    if (isNaN(numericAmount) || numericAmount <= 0) return;

    if (formType === 'transfer') {
      if (!formPaymentMethodId || !formToPaymentMethodId || formPaymentMethodId === formToPaymentMethodId) {
        return;
      }
      let resolvedToId = formToPaymentMethodId;
      if (resolvedToId === '__AUTO_CREATE_CASH__') {
        resolvedToId = onCreateCashAccount ? onCreateCashAccount() : '';
        if (!resolvedToId) return;
      }
      const fromCard = cards.find((c) => c.id === formPaymentMethodId);
      const toCard = cards.find((c) => c.id === resolvedToId);
      const defaultTransferTitle =
        toCard?.type === 'cash' || formToPaymentMethodId === '__AUTO_CREATE_CASH__'
          ? `กดเงินสด (${fromCard?.nickname ?? 'บัญชี'})`
          : `ย้ายเงิน ${fromCard?.nickname ?? ''} → ${toCard?.nickname ?? ''}`.trim();
      const finalTitle = formTitle.trim() || defaultTransferTitle;
      const targetTxId = editingTransaction ? editingTransaction.id : pendingTxId;
      const finalAttachment = await resolveCommittedAttachment(targetTxId);

      if (editingTransaction) {
        onUpdateTransaction({
          ...editingTransaction,
          date: entryDate,
          type: 'transfer',
          category: 'transfer',
          title: finalTitle,
          amount: numericAmount,
          myShareAmount: 0,
          paymentMethodId: formPaymentMethodId,
          toPaymentMethodId: resolvedToId,
          splitInfo: undefined,
          note: formNote.trim() || undefined,
          attachment: finalAttachment,
        });
      } else {
        onAddTransactions(
          [
            {
              id: pendingTxId,
              date: entryDate,
              type: 'transfer',
              category: 'transfer',
              title: finalTitle,
              amount: numericAmount,
              myShareAmount: 0,
              paymentMethodId: formPaymentMethodId,
              toPaymentMethodId: resolvedToId,
              note: formNote.trim() || undefined,
              attachment: finalAttachment,
            },
          ],
          { toastLabel: `บันทึก${finalTitle} ${formatBaht(numericAmount)} แล้ว` }
        );
        onUpdateWalDraft({ formTitle: '', formAmount: '', formNote: '' });
      }
      setStagedMedia(null);
      onClose();
      return;
    }

    if (!formTitle.trim()) return;
    if (hostSplitError) return;

    const targetTxId = editingTransaction ? editingTransaction.id : pendingTxId;
    const finalAttachment = await resolveCommittedAttachment(targetTxId);

    if (editingTransaction && isSpecialTransaction) {
      onUpdateTransaction({
        ...editingTransaction,
        date: entryDate,
        type: editingTransaction.type,
        category: editingTransaction.category,
        title: formTitle.trim(),
        amount: numericAmount,
        myShareAmount: 0,
        paymentMethodId: formPaymentMethodId || undefined,
        note: formNote.trim() || undefined,
        attachment: finalAttachment,
      });
      setStagedMedia(null);
      onClose();
      return;
    }

    // Learn category correction in form mode
    if (onLearnCategoryRules) {
      const normTitle = normalizeCategoryLearningKey(formTitle);
      if (normTitle) {
        if (editingTransaction && formCategory !== editingTransaction.category) {
          onLearnCategoryRules({ [normTitle]: formCategory });
        } else if (!editingTransaction) {
          const guessed = inferCategoryAndType(
            formTitle,
            formType === 'income',
            categories,
            learnedCategoryRules
          );
          if (guessed.category !== formCategory) {
            onLearnCategoryRules({ [normTitle]: formCategory });
          }
        }
      }
    }

    const isSplitExpense = formType === 'expense' && splitDraft.enabled;
    const splitComputed = isSplitExpense
      ? computeSplitSummaryFromDraft(numericAmount, splitDraft)
      : null;

    const finalOutflowAmount = splitComputed ? splitComputed.totalPaidOut : numericAmount;
    const finalMyShare = splitComputed ? splitComputed.myActualShare : numericAmount;

    if (editingTransaction) {
      onUpdateTransaction({
        ...editingTransaction,
        date: entryDate,
        type: formType,
        category: formCategory,
        title: formTitle.trim(),
        amount: finalOutflowAmount,
        myShareAmount: finalMyShare,
        paymentMethodId: formPaymentMethodId || undefined,
        splitInfo: splitComputed?.splitInfo,
        note: formNote.trim() || undefined,
        attachment: finalAttachment,
      });
    } else {
      onAddTransactions([
        {
          id: pendingTxId,
          date: entryDate,
          type: formType,
          category: formCategory,
          title: formTitle.trim(),
          amount: finalOutflowAmount,
          myShareAmount: finalMyShare,
          paymentMethodId: formPaymentMethodId || undefined,
          splitInfo: splitComputed?.splitInfo,
          note: formNote.trim() || undefined,
          attachment: finalAttachment,
        },
      ]);
      onUpdateWalDraft({
        formTitle: '',
        formAmount: '',
        formNote: '',
      });
    }
    setStagedMedia(null);
    onClose();
  };

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const depositCards = cards.filter((c) => c.type !== 'credit_card' && c.type !== 'paylater');
  const hasCashCard = depositCards.some((c) => c.type === 'cash');
  const canSubmitForm =
    !isProcessingImage &&
    numericFormAmount > 0 &&
    (formType === 'transfer'
      ? Boolean(
          formPaymentMethodId &&
            formToPaymentMethodId &&
            formPaymentMethodId !== formToPaymentMethodId
        )
      : !hostSplitError && Boolean(formTitle.trim()));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/45 dark:bg-black/70 backdrop-blur-xs md:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? 'แก้ไขรายการ' : 'จดรายการ'}
        className="w-full md:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="md:hidden pt-2 pb-0.5 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleReceiptFileChange(e)}
          className="hidden"
        />

        {/* Header */}
        <div className="px-4 sm:px-5 pt-2.5 md:pt-4 pb-2.5 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800/80 shrink-0">
          <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
            {isEditing ? 'แก้ไขรายการ' : 'จดรายการ'}
          </h2>

          <div className="flex items-center gap-1.5">
            {!isEditing && (
              <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800/90">
                <button
                  type="button"
                  onClick={() => setMode('shorthand')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'shorthand'
                      ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  จดสั้น
                </button>
                <button
                  type="button"
                  onClick={() => setMode('form')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'form'
                      ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  ละเอียด
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่าง"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        {mode === 'shorthand' ? (
          <>
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3.5 space-y-3.5">
              {/* 1-Tap Frequent Presets (shown ONLY in shorthand mode) */}
              {!isEditing && presets.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    จดบ่อย
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
                    {presets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handlePresetTap(preset)}
                        className="shrink-0 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 hover:bg-slate-100 dark:hover:bg-zinc-800 active:scale-95 transition-all flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-zinc-200 whitespace-nowrap"
                      >
                        <span>{preset.emoji}</span>
                        <span>{preset.title}</span>
                        <span className="tabular-nums text-slate-500 dark:text-zinc-400 text-xs">
                          {preset.amount}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Compact Date + Slip Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    id="quick-entry-date"
                    type="date"
                    value={entryDate}
                    onChange={(e) => {
                      setEntryDate(e.target.value);
                      if (!isEditing) onUpdateWalDraft({ shorthandDate: e.target.value });
                    }}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100 tabular-nums"
                  />
                </div>

                <button
                  type="button"
                  disabled={isProcessingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {isProcessingImage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  {attachment ? 'เปลี่ยนสลิป' : 'แนบสลิป'}
                </button>
              </div>

              {/* Payment Method Chips */}
              {cards.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    บัญชี / บัตรที่ใช้
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <button
                      type="button"
                      onClick={() => setFormPaymentMethodId('')}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 ${
                        !formPaymentMethodId
                          ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800'
                      }`}
                    >
                      ไม่ระบุบัญชี
                    </button>
                    {cards.map((card) => {
                      const active = formPaymentMethodId === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => setFormPaymentMethodId(card.id)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-800'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: card.color }}
                          />
                          {card.nickname}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Attached Slip Preview */}
              {attachment && (
                <div className="p-2.5 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/60 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {attachment.thumbnailDataUrl ? (
                      <img
                        src={attachment.thumbnailDataUrl}
                        alt="ตัวอย่างสลิป"
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-slate-200/70 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <ImageIcon className="w-4 h-4 text-slate-500" />
                      </div>
                    )}
                    <div className="min-w-0 text-xs">
                      <div className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                        แนบสลิปแล้ว
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                        {stagedMedia ? 'พร้อมบันทึกไปกับรายการ' : 'เก็บไว้แล้ว'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachment(undefined);
                      setStagedMedia(null);
                    }}
                    aria-label="ลบสลิป"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div>
                <textarea
                  ref={shorthandRef}
                  rows={4}
                  value={shorthandText}
                  onChange={(e) => onUpdateWalDraft({ shorthandText: e.target.value })}
                  onKeyDown={handleShorthandKeyDown}
                  placeholder={`พิมพ์ทีละบรรทัด เช่น\nกาแฟ 55\nค่ารถ 70\nเงินเดือน +25000`}
                  className="w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/60 px-3.5 py-3 text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20 resize-none leading-relaxed"
                />
                <div className="mt-1 flex items-center justify-between text-xs text-slate-400 dark:text-zinc-500">
                  <span>ใส่ + หน้าจำนวนเงินสำหรับรายรับ</span>
                  <span className="hidden md:inline">Enter บันทึก</span>
                </div>
              </div>

              {/* Live Parsed Preview */}
              {parsedEntries.length > 0 && (
                <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800/80 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 dark:bg-zinc-900/80 flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                    <span>พบ {parsedEntries.length} รายการ</span>
                    <span className="tabular-nums font-medium text-slate-700 dark:text-zinc-300">
                      รวม{' '}
                      {formatBaht(
                        parsedEntries.reduce(
                          (acc, p) => acc + (p.type === 'income' ? p.amount : -p.amount),
                          0
                        ),
                        { showSign: true }
                      )}
                    </span>
                  </div>

                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/80">
                    {parsedEntries.map((entry, idx) => {
                      const cat = categoryMap.get(entry.category);
                      return (
                        <div
                          key={entry.tempId}
                          className="px-3 py-2 flex items-center justify-between gap-2 bg-white dark:bg-[#141417]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {entry.title}
                            </div>
                            <div className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
                              {formatShortThaiDate(entry.date)}
                              {idx === 0 && attachment ? ' · สลิป' : ''}
                            </div>
                          </div>

                          <select
                            value={entry.category}
                            onChange={(e) => {
                              const lineKey = entry.rawLine.trim();
                              setCategoryOverrides((prev) => ({
                                ...prev,
                                [lineKey]: e.target.value,
                              }));
                            }}
                            aria-label={`หมวดหมู่ของ ${entry.title}`}
                            className="h-9 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-700 dark:text-zinc-200"
                            style={{ borderColor: cat ? `${cat.color}55` : undefined }}
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.type === 'income' ? `+ ${c.name}` : c.name}
                              </option>
                            ))}
                          </select>

                          <span
                            className={`tabular-nums text-sm font-semibold shrink-0 min-w-[60px] text-right ${
                              entry.type === 'income'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {entry.type === 'income' ? '+' : '-'}
                            {formatBaht(entry.amount, { showSymbol: false })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Warning-Only Impact Banner */}
              {showWarningBanner && preSaveImpact && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 tabular-nums ${
                    preSaveImpact.afterTier === 'breach'
                      ? 'bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {preSaveImpact.afterTier === 'breach' ? (
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold">{preSaveImpact.headline}</div>
                    <div className="text-xs opacity-90 mt-0.5">{preSaveImpact.detail}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="sticky bottom-0 px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-zinc-800/80 bg-white/95 dark:bg-[#141417]/95 backdrop-blur-sm pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0">
              <button
                type="button"
                disabled={parsedEntries.length === 0 || isProcessingImage}
                onClick={() => void handleShorthandSubmit()}
                className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 dark:bg-zinc-100 dark:hover:bg-white dark:disabled:bg-zinc-800 text-white disabled:text-slate-400 dark:text-zinc-950 dark:disabled:text-zinc-600 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
              >
                <CornerDownLeft className="w-4 h-4" />
                <span>
                  {parsedEntries.length > 0
                    ? `บันทึก ${parsedEntries.length} รายการ`
                    : 'พิมพ์รายการเพื่อบันทึก'}
                </span>
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleFormSubmit} className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3.5 space-y-3.5">
              {/* Top: Type Toggle + Large Amount Input */}
              {!isSpecialTransaction ? (
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900">
                  <button
                    type="button"
                    onClick={() => setFormType('expense')}
                    className={`h-9 rounded-lg text-sm font-medium transition-all ${
                      formType === 'expense'
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    รายจ่าย
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormType('income')}
                    className={`h-9 rounded-lg text-sm font-medium transition-all ${
                      formType === 'income'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    รายรับ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormType('transfer');
                      if (!formPaymentMethodId && depositCards[0]) {
                        setFormPaymentMethodId(depositCards[0].id);
                      }
                      if (!formToPaymentMethodId) {
                        const cashCard = depositCards.find(
                          (c) => c.type === 'cash' && c.id !== (formPaymentMethodId || depositCards[0]?.id)
                        );
                        const otherCard = depositCards.find(
                          (c) => c.id !== (formPaymentMethodId || depositCards[0]?.id)
                        );
                        setFormToPaymentMethodId(
                          cashCard?.id ?? otherCard?.id ?? (!hasCashCard ? '__AUTO_CREATE_CASH__' : '')
                        );
                      }
                    }}
                    className={`h-9 rounded-lg text-sm font-medium transition-all inline-flex items-center justify-center gap-1 ${
                      formType === 'transfer'
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    ย้ายเงิน
                  </button>
                </div>
              ) : (
                <div className="px-3.5 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 text-xs text-indigo-800 dark:text-indigo-200">
                  {editingTransaction?.type === 'receivable_settlement'
                    ? 'รับเงินคืนจากเพื่อน (ไม่นับเป็นรายได้ซ้ำ)'
                    : 'ชำระบิลบัตรเครดิต (คืนวงเงินโดยไม่นับรายจ่ายซ้ำ)'}
                </div>
              )}

              {/* Large Amount Hero Input */}
              <div className="space-y-1">
                <label
                  htmlFor="tx-amount"
                  className="text-xs font-medium text-slate-600 dark:text-zinc-400"
                >
                  {formType === 'expense' && splitDraft.enabled
                    ? 'ยอดบิลเต็มทั้งหมด (บาท)'
                    : 'จำนวนเงิน (บาท)'}
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-bold text-slate-400">
                    ฿
                  </span>
                  <input
                    ref={amountRef}
                    id="tx-amount"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.01"
                    required
                    value={formAmount}
                    onChange={(e) => {
                      setFormAmount(e.target.value);
                      if (!isEditing) onUpdateWalDraft({ formAmount: e.target.value });
                    }}
                    placeholder="0"
                    className="w-full h-13 pl-9 pr-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-xl font-bold tabular-nums text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20"
                  />
                </div>
              </div>

              {/* Transfer Source & Destination Accounts */}
              {formType === 'transfer' && (
                <div className="p-3 rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                      ย้ายเงินระหว่างบัญชี / กดเงินสด (ยอดรวมสมดุล)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const cashCard = depositCards.find((c) => c.type === 'cash');
                        setFormToPaymentMethodId(
                          cashCard ? cashCard.id : '__AUTO_CREATE_CASH__'
                        );
                        if (!formTitle.trim()) {
                          setFormTitle('กดเงินสด');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-sky-200 dark:border-sky-800 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/40"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      กดเงินสด (ATM)
                    </button>
                  </div>

                  {depositCards.length === 0 ? (
                    <div className="text-xs text-rose-600 dark:text-rose-400">
                      กรุณาเพิ่มบัญชีธนาคารหรือกระเป๋าเงินสดในหน้า &quot;บัญชี &amp; บัตร&quot; ก่อนย้ายเงิน
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                          จากบัญชี (ถอนออก)
                        </label>
                        <select
                          value={formPaymentMethodId}
                          onChange={(e) => setFormPaymentMethodId(e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-slate-900 dark:text-zinc-100"
                        >
                          <option value="">เลือกบัญชีต้นทาง</option>
                          {depositCards.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nickname}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                          ไปยังบัญชี (รับเข้า)
                        </label>
                        <select
                          value={formToPaymentMethodId}
                          onChange={(e) => setFormToPaymentMethodId(e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-slate-900 dark:text-zinc-100"
                        >
                          <option value="">เลือกบัญชีปลายทาง</option>
                          {depositCards
                            .filter((c) => c.id !== formPaymentMethodId)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.type === 'cash' ? `💵 ${c.nickname}` : c.nickname}
                              </option>
                            ))}
                          {!hasCashCard && (
                            <option value="__AUTO_CREATE_CASH__">
                              💵 เงินสด (สร้างกระเป๋าเงินสดให้อัตโนมัติ)
                            </option>
                          )}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Title */}
              <div className="space-y-1">
                <label
                  htmlFor="tx-title"
                  className="text-xs font-medium text-slate-600 dark:text-zinc-400"
                >
                  {formType === 'transfer' ? 'ชื่อรายการ (ไม่บังคับ)' : 'ชื่อรายการ'}
                </label>
                <input
                  id="tx-title"
                  type="text"
                  required={formType !== 'transfer'}
                  value={formTitle}
                  onChange={(e) => {
                    setFormTitle(e.target.value);
                    if (!isEditing) onUpdateWalDraft({ formTitle: e.target.value });
                  }}
                  placeholder={
                    formType === 'transfer'
                      ? 'เช่น โอนเข้าบัญชีออมทรัพย์, กดเงินสด'
                      : 'เช่น กาแฟ, ค่ารถ, เงินเดือน'
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20"
                />
              </div>

              {/* Category selector */}
              {formType !== 'transfer' && (
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    หมวดหมู่
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {filteredFormCategories.map((cat) => {
                      const selected = formCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setFormCategory(cat.id);
                            setFormCategoryManuallyPicked(true);
                            if (!isEditing) onUpdateWalDraft({ formCategory: cat.id });
                          }}
                          className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-medium border transition-all flex items-center gap-1.5 whitespace-nowrap ${
                            selected
                              ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-slate-900 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-800'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact Date + Card + Slip Action Bar */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <input
                  id="quick-entry-date-form"
                  type="date"
                  value={entryDate}
                  onChange={(e) => {
                    setEntryDate(e.target.value);
                    if (!isEditing) onUpdateWalDraft({ shorthandDate: e.target.value });
                  }}
                  aria-label="วันที่"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100 tabular-nums"
                />

                {cards.length > 0 && formType !== 'transfer' && (
                  <select
                    value={formPaymentMethodId}
                    onChange={(e) => setFormPaymentMethodId(e.target.value)}
                    aria-label={formType === 'income' ? 'เข้าบัญชี' : 'จ่ายผ่านบัญชีหรือบัตร'}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <option value="">
                      {formType === 'income' ? 'เข้า: ไม่ระบุบัญชี' : 'จ่ายจาก: ไม่ระบุบัญชี'}
                    </option>
                    {cards.map((card) => (
                      <option key={card.id} value={card.id}>
                        {formType === 'income' ? `เข้า: ${card.nickname}` : `จ่ายจาก: ${card.nickname}`}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  disabled={isProcessingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap ml-auto"
                >
                  {isProcessingImage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  {attachment ? 'เปลี่ยนสลิป' : 'แนบสลิป'}
                </button>
              </div>

              {/* Attached Slip Preview */}
              {attachment && (
                <div className="p-2.5 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/60 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {attachment.thumbnailDataUrl ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTransaction && onPreviewReceipt) {
                            onPreviewReceipt({ ...editingTransaction, attachment });
                          }
                        }}
                        className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-zinc-700 shrink-0 bg-white"
                      >
                        <img
                          src={attachment.thumbnailDataUrl}
                          alt="ตัวอย่างสลิป"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-slate-200/70 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <ImageIcon className="w-4 h-4 text-slate-500" />
                      </div>
                    )}
                    <div className="min-w-0 text-xs">
                      <div className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                        แนบสลิปแล้ว
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                        {stagedMedia
                          ? 'พร้อมบันทึกไปกับรายการ'
                          : attachment.driveFileUrl
                            ? 'สำรองบน Google Drive แล้ว'
                            : 'เก็บไว้ในเครื่องแล้ว'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachment(undefined);
                      setStagedMedia(null);
                    }}
                    aria-label="ลบสลิป"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Bill Splitting Section */}
              {formType === 'expense' && !isSpecialTransaction && (
                <BillSplitSection
                  totalBillAmount={numericFormAmount}
                  draft={splitDraft}
                  savedFriends={savedFriends}
                  onChange={setSplitDraft}
                  onAddSavedFriend={onAddSavedFriend}
                />
              )}

              {/* Optional Note */}
              <div className="space-y-1">
                <label
                  htmlFor="tx-note"
                  className="text-xs font-medium text-slate-600 dark:text-zinc-400"
                >
                  หมายเหตุ
                </label>
                <input
                  id="tx-note"
                  type="text"
                  value={formNote}
                  onChange={(e) => {
                    setFormNote(e.target.value);
                    if (!isEditing) onUpdateWalDraft({ formNote: e.target.value });
                  }}
                  placeholder="รายละเอียดเพิ่มเติม (ไม่บังคับ)"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20"
                />
              </div>

              {/* Warning-Only Impact Banner */}
              {showWarningBanner && preSaveImpact && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 tabular-nums ${
                    preSaveImpact.afterTier === 'breach'
                      ? 'bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {preSaveImpact.afterTier === 'breach' ? (
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold">{preSaveImpact.headline}</div>
                    <div className="text-xs opacity-90 mt-0.5">{preSaveImpact.detail}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Bottom Footer */}
            <div className="sticky bottom-0 px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-zinc-800/80 bg-white/95 dark:bg-[#141417]/95 backdrop-blur-sm pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2 shrink-0">
              {editingTransaction && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTransaction(editingTransaction.id);
                    onClose();
                  }}
                  className="h-12 px-4 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  ลบ
                </button>
              )}

              <button
                type="submit"
                disabled={!canSubmitForm}
                className="flex-1 h-12 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 dark:bg-zinc-100 dark:hover:bg-white dark:disabled:bg-zinc-800 text-white disabled:text-slate-400 dark:text-zinc-950 dark:disabled:text-zinc-600 font-semibold text-sm transition-all active:scale-[0.99]"
              >
                {isEditing ? 'บันทึกการแก้ไข' : 'บันทึก'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
