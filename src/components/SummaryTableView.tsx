import { useMemo, useState } from 'react';
import {
  Search,
  Download,
  FileSpreadsheet,
  Pencil,
  Trash2,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  X,
  Plus,
  Columns3,
  List,
  Receipt,
  CalendarDays,
  Paperclip,
  FileDown,
} from 'lucide-react';
import { CategoryConfig, PaymentCard, StreakState, Transaction } from '../types/finance';
import {
  exportTransactionsToCSV,
  formatBaht,
  formatShortThaiDate,
} from '../utils/format';
import { BudgetCalendarView } from './BudgetCalendarView';

interface SummaryTableViewProps {
  yearMonth: string;
  transactions: Transaction[];
  categories: CategoryConfig[];
  cards: PaymentCard[];
  streak?: StreakState;
  dailySafeAllowance?: number;
  isPrivacyBlurred?: boolean;
  filterDate: string | null;
  onClearFilterDate: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onPreviewReceipt: (tx: Transaction) => void;
  onMarkNoSpendDay?: (dateIso: string) => void;
  onOpenExportModal?: () => void;
  onOpenBulkImport: () => void;
  onOpenQuickAddForDate: (date?: string) => void;
}

type TableMode = 'matrix' | 'ledger' | 'calendar';
type SortField = 'date' | 'amount' | 'title';
type SortDir = 'asc' | 'desc';

export function SummaryTableView({
  yearMonth,
  transactions,
  categories,
  cards,
  streak,
  dailySafeAllowance,
  isPrivacyBlurred = false,
  filterDate,
  onClearFilterDate,
  onEditTransaction,
  onDeleteTransaction,
  onPreviewReceipt,
  onMarkNoSpendDay,
  onOpenExportModal,
  onOpenBulkImport,
  onOpenQuickAddForDate,
}: SummaryTableViewProps) {
  const [tableMode, setTableMode] = useState<TableMode>('matrix');
  const [mobileMatrixLayout, setMobileMatrixLayout] = useState<'cards' | 'scroll'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'cards' : 'scroll'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedCardFilter, setSelectedCardFilter] = useState<string>('all');
  const [onlyWithReceipt, setOnlyWithReceipt] = useState(false);
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [collapsedDays, setCollapsedDays] = useState<Set<string>>(new Set());

  const maskMoney = (n: number, opts?: { showSymbol?: boolean }) =>
    isPrivacyBlurred ? (opts?.showSymbol === false ? '•••' : '฿ •••') : formatBaht(n, opts);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const cardMap = useMemo(
    () => new Map(cards.map((c) => [c.id, c])),
    [cards]
  );

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );

  const receiptCountInMonth = useMemo(
    () =>
      transactions.filter(
        (tx) => tx.date.startsWith(yearMonth) && Boolean(tx.attachment || tx.receiptThumb)
      ).length,
    [transactions, yearMonth]
  );

  const monthTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (!tx.date.startsWith(yearMonth)) return false;
      if (filterDate && tx.date !== filterDate) return false;
      if (onlyWithReceipt && !(tx.attachment || tx.receiptThumb)) return false;
      if (selectedCategory !== 'all' && tx.category !== selectedCategory) return false;
      if (selectedCardFilter !== 'all' && tx.paymentMethodId !== selectedCardFilter) return false;
      if (q) {
        const catName = categoryMap.get(tx.category)?.name.toLowerCase() ?? '';
        const cardName = tx.paymentMethodId
          ? cardMap.get(tx.paymentMethodId)?.nickname.toLowerCase() ?? ''
          : '';
        const match =
          tx.title.toLowerCase().includes(q) ||
          (tx.note ?? '').toLowerCase().includes(q) ||
          catName.includes(q) ||
          cardName.includes(q) ||
          String(tx.amount).includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [
    transactions,
    yearMonth,
    filterDate,
    onlyWithReceipt,
    selectedCategory,
    selectedCardFilter,
    searchQuery,
    categoryMap,
    cardMap,
  ]);

  const matrixRows = useMemo(() => {
    const byDate = new Map<string, Transaction[]>();
    for (const tx of monthTransactions) {
      const list = byDate.get(tx.date) ?? [];
      list.push(tx);
      byDate.set(tx.date, list);
    }

    const dates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
    return dates.map((date) => {
      const items = byDate.get(date) ?? [];
      const byCategory: Record<string, Transaction[]> = {};
      const incomeItems: Transaction[] = [];
      let dailyExpense = 0;
      let dailyIncome = 0;

      for (const tx of items) {
        if (tx.type === 'receivable_settlement' || tx.type === 'card_bill_payment' || tx.type === 'transfer') {
          continue;
        }
        if (tx.type === 'income') {
          incomeItems.push(tx);
          dailyIncome += tx.amount;
        } else {
          if (!byCategory[tx.category]) byCategory[tx.category] = [];
          byCategory[tx.category].push(tx);
          dailyExpense += tx.myShareAmount ?? tx.amount;
        }
      }

      return {
        date,
        byCategory,
        incomeItems,
        dailyExpense,
        dailyIncome,
        allItems: items,
      };
    });
  }, [monthTransactions]);

  const columnTotals = useMemo(() => {
    const perCat: Record<string, number> = {};
    let totalIncome = 0;
    let totalExpense = 0;

    for (const tx of monthTransactions) {
      if (tx.type === 'receivable_settlement' || tx.type === 'card_bill_payment' || tx.type === 'transfer') continue;
      if (tx.type === 'income') {
        totalIncome += tx.amount;
      } else {
        const share = tx.myShareAmount ?? tx.amount;
        perCat[tx.category] = (perCat[tx.category] ?? 0) + share;
        totalExpense += share;
      }
    }

    return { perCat, totalIncome, totalExpense };
  }, [monthTransactions]);

  const ledgerRows = useMemo(() => {
    return monthTransactions.slice().sort((a, b) => {
      let cmp = 0;
      if (sortField === 'date') {
        cmp = a.date.localeCompare(b.date);
        if (cmp === 0) cmp = (a.updatedAt || '').localeCompare(b.updatedAt || '');
      } else if (sortField === 'amount') {
        const valA =
          a.type === 'income' || a.type === 'receivable_settlement'
            ? a.amount
            : -(a.type === 'expense' ? (a.myShareAmount ?? a.amount) : a.amount);
        const valB =
          b.type === 'income' || b.type === 'receivable_settlement'
            ? b.amount
            : -(b.type === 'expense' ? (b.myShareAmount ?? b.amount) : b.amount);
        cmp = valA - valB;
      } else {
        cmp = a.title.localeCompare(b.title, 'th');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [monthTransactions, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const toggleDayCollapse = (date: string) => {
    setCollapsedDays((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const handleExportCSV = () => {
    exportTransactionsToCSV(
      monthTransactions,
      categories,
      `jodngoen-${yearMonth}.csv`
    );
  };

  return (
    <div className="space-y-4">
      {/* Compact 2-Row Mobile-First Toolbar */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2.5">
        {/* Row 1: Mode Segmented Toggle + Export/Import */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 min-w-0">
            <button
              type="button"
              onClick={() => setTableMode('matrix')}
              className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-all whitespace-nowrap ${
                tableMode === 'matrix'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              รายวัน
            </button>
            <button
              type="button"
              onClick={() => setTableMode('ledger')}
              className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-all whitespace-nowrap ${
                tableMode === 'ledger'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              รายการ
            </button>
            <button
              type="button"
              onClick={() => setTableMode('calendar')}
              className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-all whitespace-nowrap ${
                tableMode === 'calendar'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              ปฏิทิน
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenBulkImport}
              className="h-9 px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">นำเข้า</span>
            </button>
            {onOpenExportModal ? (
              <button
                type="button"
                onClick={onOpenExportModal}
                className="h-9 px-2.5 sm:px-3 rounded-xl app-accent-btn text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>ส่งออก</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleExportCSV}
                disabled={monthTransactions.length === 0}
                className="h-9 px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 disabled:opacity-45 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Search + Horizontal Scrollable Filter Chips */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหารายการ..."
              className="w-full h-10 pl-9 pr-8 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="ล้างคำค้นหา"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setOnlyWithReceipt((v) => !v)}
              className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border ${
                onlyWithReceipt
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-900/50 hover:bg-indigo-100/70'
              }`}
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>มีสลิป ({receiptCountInMonth})</span>
            </button>

            {cards.length > 0 && (
              <select
                value={selectedCardFilter}
                onChange={(e) => setSelectedCardFilter(e.target.value)}
                aria-label="กรองตามบัตร"
                className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-700 dark:text-zinc-200 shrink-0"
              >
                <option value="all">ทุกบัตร</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nickname}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`h-9 px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                  : 'bg-slate-100/80 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              ทุกหมวด
            </button>
            {categories.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      : 'bg-slate-100/80 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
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

        {(filterDate || tableMode === 'matrix') && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            {filterDate ? (
              <div className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300">
                <span>
                  วันที่ <strong className="font-semibold">{formatShortThaiDate(filterDate)}</strong>
                </span>
                <button
                  type="button"
                  onClick={onClearFilterDate}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100 underline underline-offset-2"
                >
                  ดูทั้งเดือน
                </button>
              </div>
            ) : (
              <span className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
                {monthTransactions.length} รายการ
              </span>
            )}

            {tableMode === 'matrix' && (
              <div className="md:hidden flex items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => setMobileMatrixLayout('cards')}
                  className={`px-2.5 py-1 rounded-lg font-medium ${
                    mobileMatrixLayout === 'cards'
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  การ์ดรายวัน
                </button>
                <button
                  type="button"
                  onClick={() => setMobileMatrixLayout('scroll')}
                  className={`px-2.5 py-1 rounded-lg font-medium ${
                    mobileMatrixLayout === 'scroll'
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  ตาราง
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Calendar View Mode */}
      {tableMode === 'calendar' ? (
        <BudgetCalendarView
          transactions={monthTransactions}
          categories={categories}
          activeYearMonth={yearMonth}
          streak={
            streak ?? {
              loggedDates: [],
              noSpendDates: [],
              freezeShields: 1,
              usedFreezeDates: [],
              longestStreak: 0,
              updatedAt: '',
            }
          }
          dailySafeAllowance={dailySafeAllowance}
          isPrivacyBlurred={isPrivacyBlurred}
          onQuickAddForDate={(d) => onOpenQuickAddForDate(d)}
          onMarkNoSpendDay={onMarkNoSpendDay}
          onEditTransaction={onEditTransaction}
        />
      ) : monthTransactions.length === 0 ? (
        <div className="py-14 px-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-700 dark:text-zinc-300">
            {onlyWithReceipt
              ? 'ยังไม่มีรายการที่แนบสลิปในเดือนนี้'
              : 'ยังไม่มีรายการในเดือนนี้'}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {onlyWithReceipt ? (
              <button
                type="button"
                onClick={() => setOnlyWithReceipt(false)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200"
              >
                แสดงทุกรายการ
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenQuickAddForDate(filterDate ?? undefined)}
                className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                จดรายการ
              </button>
            )}
          </div>
        </div>
      ) : tableMode === 'matrix' ? (
        <>
          {/* Mobile Collapsible Day Cards */}
          {mobileMatrixLayout === 'cards' && (
            <div className="md:hidden space-y-2.5">
              {matrixRows.map((row) => {
                const isCollapsed = collapsedDays.has(row.date);
                return (
                  <div
                    key={row.date}
                    className="rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleDayCollapse(row.date)}
                      className="w-full px-4 py-3 flex items-center justify-between text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                          {formatShortThaiDate(row.date)}
                        </span>
                        <span className="text-xs text-slate-400 dark:text-zinc-500">
                          {row.allItems.length} รายการ
                        </span>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums">
                        {row.dailyIncome > 0 && (
                          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            +{maskMoney(row.dailyIncome, { showSymbol: false })}
                          </span>
                        )}
                        <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                          {maskMoney(row.dailyExpense)}
                        </span>
                        {isCollapsed ? (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="px-4 pb-3 pt-1 border-t border-slate-100 dark:border-zinc-800/80 space-y-2">
                        {expenseCategories.map((cat) => {
                          const items = row.byCategory[cat.id];
                          if (!items || items.length === 0) return null;
                          return (
                            <div key={cat.id} className="space-y-1">
                              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: cat.color }}
                                />
                                {cat.name}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {items.map((tx) => (
                                  <span
                                    key={tx.id}
                                    className="inline-flex items-center rounded-lg text-xs font-medium text-slate-800 dark:text-zinc-200 border tabular-nums overflow-hidden"
                                    style={{
                                      backgroundColor: `${cat.color}14`,
                                      borderColor: `${cat.color}30`,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onEditTransaction(tx)}
                                      className="px-2.5 py-1"
                                    >
                                      {tx.title} {maskMoney(tx.amount, { showSymbol: false })}
                                    </button>
                                    {(tx.attachment || tx.receiptThumb) && (
                                      <button
                                        type="button"
                                        onClick={() => onPreviewReceipt(tx)}
                                        aria-label="ดูสลิป"
                                        className="pr-2 py-1 text-slate-600 dark:text-zinc-300"
                                      >
                                        <Receipt className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })}

                        {row.incomeItems.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              รายรับ
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {row.incomeItems.map((tx) => (
                                <button
                                  key={tx.id}
                                  type="button"
                                  onClick={() => onEditTransaction(tx)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 tabular-nums"
                                >
                                  {tx.title} +{maskMoney(tx.amount, { showSymbol: false })}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="p-4 rounded-2xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 space-y-2 text-xs tabular-nums">
                <div className="font-semibold text-sm">สรุปรวมเดือนนี้</div>
                <div className="grid grid-cols-2 gap-2.5">
                  {expenseCategories.map((cat) => {
                    const spent = columnTotals.perCat[cat.id] ?? 0;
                    const rem = cat.budget > 0 ? cat.budget - spent : null;
                    return (
                      <div key={cat.id} className="space-y-0.5">
                        <div className="opacity-75">{cat.name}</div>
                        <div className="text-sm font-bold">{maskMoney(spent)}</div>
                        {rem !== null && (
                          <div className="text-xs opacity-80">
                            {rem >= 0
                              ? `เหลือ ${maskMoney(rem)}`
                              : `เกิน ${maskMoney(Math.abs(rem))}`}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Horizontal Scrollable Matrix Table */}
          <div
            className={`${
              mobileMatrixLayout === 'cards' ? 'hidden md:block' : 'block'
            } rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden`}
          >
            <div className="overflow-x-auto max-h-[68vh]">
              <table className="w-full min-w-[760px] text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-50/95 dark:bg-zinc-900/95 backdrop-blur-sm border-b border-slate-200/80 dark:border-zinc-800 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                  <tr>
                    <th className="sticky left-0 z-30 bg-slate-50 dark:bg-zinc-900 py-3 pl-4 pr-3 w-[96px] border-r border-slate-200/70 dark:border-zinc-800 whitespace-nowrap">
                      วันที่
                    </th>
                    {expenseCategories.map((cat) => (
                      <th key={cat.id} className="py-3 px-3 min-w-[165px] whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          {cat.name}
                          {cat.budget > 0 && (
                            <span className="font-normal text-slate-400 dark:text-zinc-500 tabular-nums">
                              ({maskMoney(cat.budget, { showSymbol: false })})
                            </span>
                          )}
                        </span>
                      </th>
                    ))}
                    <th className="py-3 px-3 min-w-[135px] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        รายรับ
                      </span>
                    </th>
                    <th className="py-3 pl-3 pr-4 w-[112px] text-right whitespace-nowrap">
                      รวมรายวัน
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80 text-xs">
                  {matrixRows.map((row) => (
                    <tr
                      key={row.date}
                      className="hover:bg-slate-50/60 dark:hover:bg-zinc-900/40 transition-colors align-top"
                    >
                      <td className="sticky left-0 z-10 bg-white dark:bg-[#121215] py-2.5 pl-4 pr-3 border-r border-slate-100 dark:border-zinc-800/80 font-semibold text-slate-800 dark:text-zinc-200 tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenQuickAddForDate(row.date)}
                          title={`เพิ่มรายการ ${formatShortThaiDate(row.date)}`}
                          className="hover:underline underline-offset-2 text-left"
                        >
                          {formatShortThaiDate(row.date)}
                        </button>
                      </td>

                      {expenseCategories.map((cat) => {
                        const cellItems = row.byCategory[cat.id] ?? [];
                        return (
                          <td key={cat.id} className="py-2 px-3">
                            {cellItems.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {cellItems.map((tx) => (
                                  <span
                                    key={tx.id}
                                    className="inline-flex items-center rounded-lg text-xs font-medium text-slate-800 dark:text-zinc-200 border transition-all hover:brightness-95 dark:hover:brightness-110 tabular-nums overflow-hidden"
                                    style={{
                                      backgroundColor: `${cat.color}14`,
                                      borderColor: `${cat.color}30`,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onEditTransaction(tx)}
                                      title={tx.note ? `${tx.title} — ${tx.note}` : tx.title}
                                      className="px-2 py-1 text-left"
                                    >
                                      <span>{tx.title}</span>{' '}
                                      <span className="font-semibold">
                                        {maskMoney(tx.amount, { showSymbol: false })}
                                      </span>
                                    </button>
                                    {(tx.attachment || tx.receiptThumb) && (
                                      <button
                                        type="button"
                                        onClick={() => onPreviewReceipt(tx)}
                                        title="ดูสลิป"
                                        className="pr-1.5 py-1 flex items-center text-slate-600 dark:text-zinc-300 hover:text-slate-950 dark:hover:text-white"
                                      >
                                        {tx.attachment?.thumbnailDataUrl || tx.receiptThumb ? (
                                          <img
                                            src={tx.attachment?.thumbnailDataUrl || tx.receiptThumb}
                                            alt=""
                                            className="w-4 h-4 rounded-xs object-cover"
                                          />
                                        ) : (
                                          <Receipt className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    )}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-300 dark:text-zinc-700">—</span>
                            )}
                          </td>
                        );
                      })}

                      <td className="py-2 px-3">
                        {row.incomeItems.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {row.incomeItems.map((tx) => (
                              <span
                                key={tx.id}
                                className="inline-flex items-center rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 tabular-nums overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => onEditTransaction(tx)}
                                  className="px-2 py-1 hover:bg-emerald-500/15 transition-colors"
                                >
                                  {tx.title} +{maskMoney(tx.amount, { showSymbol: false })}
                                </button>
                                {(tx.attachment || tx.receiptThumb) && (
                                  <button
                                    type="button"
                                    onClick={() => onPreviewReceipt(tx)}
                                    title="ดูสลิป"
                                    className="pr-1.5 py-1"
                                  >
                                    <Receipt className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300 dark:text-zinc-700">—</span>
                        )}
                      </td>

                      <td className="py-2.5 pl-3 pr-4 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-zinc-100">
                          {row.dailyExpense > 0 ? maskMoney(row.dailyExpense) : '—'}
                        </div>
                        {row.dailyIncome > 0 && (
                          <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            +{maskMoney(row.dailyIncome, { showSymbol: false })}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>

                <tfoot className="sticky bottom-0 z-20 bg-slate-50/98 dark:bg-zinc-900/98 backdrop-blur-md border-t-2 border-slate-200 dark:border-zinc-700 text-xs tabular-nums">
                  <tr className="font-semibold text-slate-900 dark:text-zinc-100">
                    <td className="sticky left-0 z-30 bg-slate-50 dark:bg-zinc-900 py-2.5 pl-4 pr-3 border-r border-slate-200/70 dark:border-zinc-800 whitespace-nowrap">
                      รวมทั้งหมด
                    </td>
                    {expenseCategories.map((cat) => (
                      <td key={cat.id} className="py-2.5 px-3 whitespace-nowrap">
                        {maskMoney(columnTotals.perCat[cat.id] ?? 0)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      +{maskMoney(columnTotals.totalIncome)}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                      {maskMoney(columnTotals.totalExpense)}
                    </td>
                  </tr>

                  <tr className="border-t border-slate-200/70 dark:border-zinc-800 text-xs">
                    <td className="sticky left-0 z-30 bg-slate-50 dark:bg-zinc-900 py-2 pl-4 pr-3 border-r border-slate-200/70 dark:border-zinc-800 font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                      งบคงเหลือ
                    </td>
                    {expenseCategories.map((cat) => {
                      const spent = columnTotals.perCat[cat.id] ?? 0;
                      const rem = cat.budget - spent;
                      const tone =
                        cat.budget <= 0
                          ? 'text-slate-400 dark:text-zinc-500'
                          : rem < 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : spent / cat.budget >= 0.75
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400 font-semibold';
                      return (
                        <td key={cat.id} className={`py-2 px-3 whitespace-nowrap ${tone}`}>
                          {cat.budget <= 0
                            ? '—'
                            : rem >= 0
                              ? `เหลือ ${maskMoney(rem)}`
                              : `เกิน ${maskMoney(Math.abs(rem))}`}
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                      สุทธิ {maskMoney(columnTotals.totalIncome - columnTotals.totalExpense)}
                    </td>
                    <td className="py-2 pl-3 pr-4 text-right text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                      {matrixRows.length} วัน
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Ledger Mode: Mobile Card List (< 640px) + Desktop Sortable Table (>= 640px) */
        <>
          {/* Mobile Transaction Card List */}
          <div className="sm:hidden space-y-2">
            <div className="flex items-center justify-between px-1 text-xs text-slate-500 dark:text-zinc-400">
              <span>{ledgerRows.length} รายการ</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleSort('date')}
                  className={`inline-flex items-center gap-1 ${
                    sortField === 'date' ? 'font-semibold text-slate-900 dark:text-zinc-100' : ''
                  }`}
                >
                  วันที่ <ArrowUpDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleSort('amount')}
                  className={`inline-flex items-center gap-1 ${
                    sortField === 'amount' ? 'font-semibold text-slate-900 dark:text-zinc-100' : ''
                  }`}
                >
                  ยอดเงิน <ArrowUpDown className="w-3 h-3" />
                </button>
              </div>
            </div>

            {ledgerRows.map((tx) => {
              const cat = categoryMap.get(tx.category);
              const linkedCard = tx.paymentMethodId ? cardMap.get(tx.paymentMethodId) : undefined;
              const toCard = tx.toPaymentMethodId ? cardMap.get(tx.toPaymentMethodId) : undefined;
              const dotColor =
                tx.type === 'receivable_settlement'
                  ? '#6366F1'
                  : tx.type === 'card_bill_payment'
                    ? '#14B8A6'
                    : tx.type === 'transfer'
                      ? '#0EA5E9'
                      : cat?.color ?? '#94A3B8';
              const catLabel =
                tx.type === 'receivable_settlement'
                  ? 'รับคืนหารบิล'
                  : tx.type === 'card_bill_payment'
                    ? 'ชำระบิลบัตร'
                    : tx.type === 'transfer'
                      ? 'ย้ายเงิน'
                      : cat?.name ?? tx.category;
              const displayAmt =
                tx.type === 'expense' ? tx.myShareAmount ?? tx.amount : tx.amount;

              return (
                <div
                  key={tx.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onEditTransaction(tx)}
                    className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                      style={{ backgroundColor: dotColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {tx.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                        {formatShortThaiDate(tx.date)} · {catLabel}
                        {tx.type === 'transfer' && linkedCard && toCard
                          ? ` · ${linkedCard.nickname} → ${toCard.nickname}`
                          : linkedCard
                            ? ` · ${linkedCard.nickname}`
                            : ''}
                      </div>
                      {tx.note && (
                        <div className="text-xs text-slate-400 dark:text-zinc-500 truncate mt-0.5">
                          {tx.note}
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(tx.attachment || tx.receiptThumb) && (
                      <button
                        type="button"
                        onClick={() => onPreviewReceipt(tx)}
                        aria-label="ดูสลิป"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40"
                      >
                        <Receipt className="w-4 h-4" />
                      </button>
                    )}
                    <div className="text-right tabular-nums">
                      <div
                        className={`text-sm font-bold ${
                          tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : tx.type === 'receivable_settlement'
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : tx.type === 'card_bill_payment'
                                ? 'text-teal-600 dark:text-teal-400'
                                : tx.type === 'transfer'
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-slate-900 dark:text-zinc-100'
                        }`}
                      >
                        {tx.type === 'income' || tx.type === 'receivable_settlement'
                          ? '+'
                          : tx.type === 'card_bill_payment' || tx.type === 'transfer'
                            ? ''
                            : '-'}
                        {maskMoney(displayAmt)}
                      </div>
                      {tx.type === 'expense' &&
                        tx.splitInfo?.mode === 'host' &&
                        tx.splitInfo.totalPaidOut !== tx.splitInfo.myActualShare && (
                          <div className="text-xs text-slate-400 dark:text-zinc-500">
                            จ่าย {maskMoney(tx.splitInfo.totalPaidOut)}
                          </div>
                        )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteTransaction(tx.id)}
                      aria-label={`ลบ ${tx.title}`}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Sortable Ledger Table */}
          <div className="hidden sm:block rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/90 dark:bg-zinc-900/90 border-b border-slate-200/80 dark:border-zinc-800 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('date')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-zinc-100"
                      >
                        วันที่
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 whitespace-nowrap">หมวดหมู่</th>
                    <th className="py-3 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('title')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-zinc-100"
                      >
                        รายการ
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3 whitespace-nowrap">สลิป / หมายเหตุ</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('amount')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-zinc-100 ml-auto"
                      >
                        จำนวนเงิน
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap w-20">จัดการ</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80 text-sm">
                  {ledgerRows.map((tx) => {
                    const cat = categoryMap.get(tx.category);
                    const linkedCard = tx.paymentMethodId
                      ? cardMap.get(tx.paymentMethodId)
                      : undefined;
                    const toCard = tx.toPaymentMethodId
                      ? cardMap.get(tx.toPaymentMethodId)
                      : undefined;
                    return (
                      <tr
                        key={tx.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-zinc-900/50 transition-colors"
                      >
                        <td className="py-3 pl-4 pr-3 text-xs text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                          {formatShortThaiDate(tx.date)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {tx.type === 'receivable_settlement' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                              <span className="w-2 h-2 rounded-full shrink-0 bg-indigo-500" />
                              รับคืนหารบิล
                            </span>
                          ) : tx.type === 'card_bill_payment' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-600 dark:text-teal-400">
                              <span className="w-2 h-2 rounded-full shrink-0 bg-teal-500" />
                              ชำระบิลบัตร
                            </span>
                          ) : tx.type === 'transfer' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400">
                              <span className="w-2 h-2 rounded-full shrink-0 bg-sky-500" />
                              ย้ายเงิน
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: cat?.color ?? '#94A3B8' }}
                              />
                              {cat?.name ?? tx.category}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 dark:text-zinc-100 flex flex-wrap items-center gap-1.5">
                            <span>{tx.title}</span>
                            {tx.type === 'transfer' && linkedCard && toCard ? (
                              <span className="text-xs font-normal text-sky-600 dark:text-sky-400">
                                · {linkedCard.nickname} → {toCard.nickname}
                              </span>
                            ) : (
                              linkedCard && (
                                <span className="text-xs font-normal text-slate-400 dark:text-zinc-500">
                                  · {linkedCard.nickname}
                                </span>
                              )
                            )}
                            {tx.splitInfo && (
                              <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                                · {tx.splitInfo.mode === 'host' ? 'ออกให้เพื่อนก่อน' : 'ร่วมหาร'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-400 dark:text-zinc-500">
                          <div className="flex items-center gap-2">
                            {(tx.attachment || tx.receiptThumb) && (
                              <button
                                type="button"
                                onClick={() => onPreviewReceipt(tx)}
                                title="ดูสลิป"
                                className="inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity shrink-0"
                              >
                                {tx.attachment?.thumbnailDataUrl || tx.receiptThumb ? (
                                  <img
                                    src={tx.attachment?.thumbnailDataUrl || tx.receiptThumb}
                                    alt="สลิป"
                                    className="w-7 h-7 rounded-md object-cover border border-slate-200 dark:border-zinc-700"
                                  />
                                ) : (
                                  <Receipt className="w-4 h-4 text-slate-500" />
                                )}
                              </button>
                            )}
                            <span className="truncate max-w-[200px]">
                              {tx.note || (tx.attachment || tx.receiptThumb ? 'แนบสลิป' : '—')}
                            </span>
                          </div>
                        </td>
                        <td
                          className={`py-3 px-3 text-right tabular-nums font-semibold whitespace-nowrap ${
                            tx.type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : tx.type === 'receivable_settlement'
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : tx.type === 'card_bill_payment'
                                  ? 'text-teal-600 dark:text-teal-400'
                                  : tx.type === 'transfer'
                                    ? 'text-sky-600 dark:text-sky-400'
                                    : 'text-slate-900 dark:text-zinc-100'
                          }`}
                        >
                          <div>
                            {tx.type === 'income' || tx.type === 'receivable_settlement'
                              ? '+'
                              : tx.type === 'card_bill_payment' || tx.type === 'transfer'
                                ? ''
                                : '-'}
                            {maskMoney(
                              tx.type === 'expense' ? tx.myShareAmount ?? tx.amount : tx.amount
                            )}
                          </div>
                          {tx.type === 'expense' &&
                            tx.splitInfo?.mode === 'host' &&
                            tx.splitInfo.totalPaidOut !== tx.splitInfo.myActualShare && (
                              <div className="text-xs font-normal text-slate-400 dark:text-zinc-500">
                                จ่ายจริง {maskMoney(tx.splitInfo.totalPaidOut)}
                              </div>
                            )}
                          {tx.type === 'receivable_settlement' && (
                            <div className="text-xs font-normal text-indigo-500/80 dark:text-indigo-400/80">
                              คืนเข้ากระเป๋า
                            </div>
                          )}
                          {tx.type === 'card_bill_payment' && (
                            <div className="text-xs font-normal text-teal-600/80 dark:text-teal-400/80">
                              คืนวงเงินบัตร
                            </div>
                          )}
                          {tx.type === 'transfer' && (
                            <div className="text-xs font-normal text-sky-600/80 dark:text-sky-400/80">
                              โยกย้ายบัญชี
                            </div>
                          )}
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`แก้ไข ${tx.title}`}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-800 dark:text-zinc-500 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTransaction(tx.id)}
                              aria-label={`ลบ ${tx.title}`}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:text-zinc-500 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
