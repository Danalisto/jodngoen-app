import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Check,
  Zap,
  Tag,
  Wallet,
  Lock,
  ArrowUp,
  ArrowDown,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { CategoryConfig, PresetItem } from '../types/finance';
import { MonthlyAnalytics } from '../utils/analytics';
import { formatBaht, generateId, roundSatang } from '../utils/format';

function parseBahtInput(rawVal: string): number {
  const cleaned = rawVal.replace(/,/g, '').trim();
  const parsed = parseFloat(cleaned);
  return Math.max(0, roundSatang(Number.isFinite(parsed) ? parsed : 0));
}

interface BudgetsViewProps {
  categories: CategoryConfig[];
  presets: PresetItem[];
  analytics: MonthlyAnalytics;
  monthlySavingsTarget: number;
  envelopesEnabled?: boolean;
  onToggleEnvelopesEnabled?: (enabled: boolean) => void;
  onAutoSuggestBudgets?: () => void;
  onUpdateSavingsTarget: (amount: number) => void;
  onUpdateCategories: (next: CategoryConfig[]) => void;
  onUpdatePresets: (next: PresetItem[]) => void;
  onNotify: (msg: string) => void;
}

const COLOR_SWATCHES = [
  '#F59E0B',
  '#0D9488',
  '#6366F1',
  '#EC4899',
  '#3B82F6',
  '#10B981',
  '#8B5CF6',
  '#F97316',
];

const PRESET_EMOJIS = ['🥛', '☕', '🍛', '🏋️', '🚌', '🍜', '🧃', '🛒', '🎬', '💊', '⛽', '💰'];

export function BudgetsView({
  categories,
  presets,
  analytics,
  monthlySavingsTarget,
  envelopesEnabled = false,
  onToggleEnvelopesEnabled,
  onAutoSuggestBudgets,
  onUpdateSavingsTarget,
  onUpdateCategories,
  onUpdatePresets,
  onNotify,
}: BudgetsViewProps) {
  // New category form state
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatBudget, setNewCatBudget] = useState('1000');
  const [newCatColor, setNewCatColor] = useState('#EC4899');
  const [newCatKeywords, setNewCatKeywords] = useState('');

  // Keyword draft & collapsible state per category
  const [keywordInputs, setKeywordInputs] = useState<Record<string, string>>({});
  const [expandedKeywordCats, setExpandedKeywordCats] = useState<Set<string>>(() => new Set());

  const toggleKeywordSection = (catId: string) => {
    setExpandedKeywordCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  // New preset form state
  const [presetEmoji, setPresetEmoji] = useState('☕');
  const [presetTitle, setPresetTitle] = useState('');
  const [presetAmount, setPresetAmount] = useState('');
  const [presetCategory, setPresetCategory] = useState('food');

  // Local draft inputs so typing doesn't spam store mutations/audit log on every keystroke
  const [savingsDraft, setSavingsDraft] = useState<string>(String(monthlySavingsTarget));
  const [catNameDrafts, setCatNameDrafts] = useState<Record<string, string>>({});
  const [catBudgetDrafts, setCatBudgetDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setSavingsDraft(String(monthlySavingsTarget));
  }, [monthlySavingsTarget]);

  useEffect(() => {
    const names: Record<string, string> = {};
    const budgets: Record<string, string> = {};
    for (const c of categories) {
      names[c.id] = c.name;
      budgets[c.id] = String(c.budget);
    }
    setCatNameDrafts(names);
    setCatBudgetDrafts(budgets);
  }, [categories]);

  const commitSavingsDraft = (rawVal?: string) => {
    const num = parseBahtInput(rawVal ?? savingsDraft);
    setSavingsDraft(String(num));
    if (num !== monthlySavingsTarget) {
      onUpdateSavingsTarget(num);
    }
  };

  const pacingMap = new Map(analytics.budgetPacings.map((p) => [p.category.id, p]));
  const expenseCategories = categories.filter((c) => c.type === 'expense');

  const handleMoveExpenseCategory = (expenseIdx: number, direction: -1 | 1) => {
    const targetIdx = expenseIdx + direction;
    if (targetIdx < 0 || targetIdx >= expenseCategories.length) return;
    const reorderedExpenses = [...expenseCategories];
    const [moved] = reorderedExpenses.splice(expenseIdx, 1);
    reorderedExpenses.splice(targetIdx, 0, moved);
    const nonExpense = categories.filter((c) => c.type !== 'expense');
    onUpdateCategories([...reorderedExpenses, ...nonExpense]);
  };

  const commitRenameCategory = (catId: string) => {
    const current = categories.find((c) => c.id === catId);
    if (!current) return;
    const trimmed = (catNameDrafts[catId] ?? '').trim();
    if (!trimmed) {
      // Guard against saving empty category name
      setCatNameDrafts((prev) => ({ ...prev, [catId]: current.name }));
      return;
    }
    if (trimmed !== current.name) {
      onUpdateCategories(
        categories.map((c) => (c.id === catId ? { ...c, name: trimmed } : c))
      );
    }
  };

  const commitBudgetChange = (catId: string) => {
    const current = categories.find((c) => c.id === catId);
    if (!current) return;
    const num = parseBahtInput(catBudgetDrafts[catId] ?? String(current.budget));
    setCatBudgetDrafts((prev) => ({ ...prev, [catId]: String(num) }));
    if (num !== current.budget) {
      onUpdateCategories(
        categories.map((c) => (c.id === catId ? { ...c, budget: num } : c))
      );
    }
  };

  const handleAddKeyword = (catId: string) => {
    const kw = (keywordInputs[catId] ?? '').trim();
    if (!kw) return;
    onUpdateCategories(
      categories.map((c) => {
        if (c.id !== catId) return c;
        if (c.keywords.includes(kw)) return c;
        return { ...c, keywords: [...c.keywords, kw] };
      })
    );
    setKeywordInputs((prev) => ({ ...prev, [catId]: '' }));
  };

  const handleRemoveKeyword = (catId: string, kw: string) => {
    onUpdateCategories(
      categories.map((c) =>
        c.id === catId
          ? { ...c, keywords: c.keywords.filter((k) => k !== kw) }
          : c
      )
    );
  };

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const budget = parseBahtInput(newCatBudget);
    const keywords = newCatKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const created: CategoryConfig = {
      id: generateId('cat'),
      name: newCatName.trim(),
      type: 'expense',
      color: newCatColor,
      budget,
      keywords,
      updatedAt: new Date().toISOString(),
    };

    onUpdateCategories([...categories, created]);
    setNewCatName('');
    setNewCatBudget('1000');
    setNewCatKeywords('');
    setShowAddCat(false);
    onNotify(`เพิ่มหมวด "${created.name}" แล้ว`);
  };

  const handleDeleteCategory = (catId: string) => {
    const target = categories.find((c) => c.id === catId);
    if (!target || target.isDefault) return;
    onUpdateCategories(categories.filter((c) => c.id !== catId));
    onNotify(`ลบหมวด "${target.name}" แล้ว`);
  };

  const handleAddPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(presetAmount);
    if (!presetTitle.trim() || isNaN(amount) || amount <= 0) return;

    const cat = categories.find((c) => c.id === presetCategory);
    const created: PresetItem = {
      id: generateId('preset'),
      title: presetTitle.trim(),
      amount,
      type: cat?.type ?? 'expense',
      category: presetCategory,
      emoji: presetEmoji,
      updatedAt: new Date().toISOString(),
    };

    onUpdatePresets([...presets, created]);
    setPresetTitle('');
    setPresetAmount('');
    onNotify(`เพิ่มปุ่มกดด่วน "${created.title}" แล้ว`);
  };

  const handleRemovePreset = (id: string) => {
    onUpdatePresets(presets.filter((p) => p.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* Monthly Savings Lock Card */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-500" />
            ล็อกเงินเก็บรายเดือน
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-zinc-400">ล็อกเดือนละ</span>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                ฿
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={savingsDraft}
                onChange={(e) => setSavingsDraft(e.target.value)}
                onBlur={() => commitSavingsDraft()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
                aria-label="เป้าเงินเก็บประจำเดือนที่ล็อกไว้"
                className="w-32 h-10 pl-7 pr-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-right text-base sm:text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-zinc-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400 dark:text-zinc-500 mr-1">ตั้งเร็ว:</span>
            {[0, 2000, 3000, 5000, 10000].map((presetAmt) => (
              <button
                key={presetAmt}
                type="button"
                onClick={() => onUpdateSavingsTarget(presetAmt)}
                className={`h-7 px-2.5 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                  monthlySavingsTarget === presetAmt
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                }`}
              >
                {presetAmt === 0 ? 'ไม่ล็อก' : formatBaht(presetAmt)}
              </button>
            ))}
          </div>

          <div className="text-slate-600 dark:text-zinc-300 tabular-nums">
            เงินใช้ได้จริงคงเหลือเดือนนี้:{' '}
            <strong
              className={
                analytics.spendableFreeCash < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {formatBaht(analytics.spendableFreeCash)}
            </strong>{' '}
            · วันนี้ใช้ได้ {formatBaht(analytics.safeToSpendToday)}
          </div>
        </div>
      </section>

      {/* Compact Envelope Toggle Bar */}
      {(onToggleEnvelopesEnabled || onAutoSuggestBudgets) && (
        <section className="px-4 py-3 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          {onToggleEnvelopesEnabled && (
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <button
                type="button"
                role="switch"
                aria-checked={envelopesEnabled}
                onClick={() => onToggleEnvelopesEnabled(!envelopesEnabled)}
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  envelopesEnabled
                    ? 'bg-emerald-500 justify-end'
                    : 'bg-slate-300 dark:bg-zinc-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </button>
              <span className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                ตั้งงบแยกตามหมวดหมู่
              </span>
            </label>
          )}

          {onAutoSuggestBudgets && (
            <button
              type="button"
              onClick={onAutoSuggestBudgets}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              แนะนำงบอัตโนมัติ
            </button>
          )}
        </section>
      )}

      {/* Monthly Budget Envelopes Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-slate-500 dark:text-zinc-400" />
              หมวดหมู่และงบประมาณ
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              {envelopesEnabled
                ? `งบรวม ${formatBaht(analytics.totalBudget)} · เหลือ ${analytics.remainingDays} วันในเดือนนี้`
                : `ปรับชื่อหมวด สี และคำค้นจัดหมวดได้ตามต้องการ`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddCat((v) => !v)}
            className="h-10 px-3.5 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            เพิ่มหมวดหมู่
          </button>
        </div>

        {/* Add Category Form */}
        {showAddCat && (
          <form
            onSubmit={handleCreateCategory}
            className="p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200 dark:border-zinc-700 space-y-4"
          >
            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              สร้างหมวดรายจ่ายใหม่
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                  ชื่อหมวดหมู่
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="เช่น สุขภาพ, ท่องเที่ยว"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                  งบต่อเดือน (บาท)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={newCatBudget}
                  onChange={(e) => setNewCatBudget(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm tabular-nums text-slate-900 dark:text-zinc-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                  คำค้นจัดหมวด (คั่นด้วยลูกน้ำ)
                </label>
                <input
                  type="text"
                  value={newCatKeywords}
                  onChange={(e) => setNewCatKeywords(e.target.value)}
                  placeholder="เช่น คลินิก, วิตามิน, หาหมอ"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-zinc-400">สีประจำหมวด:</span>
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setNewCatColor(swatch)}
                    aria-label={`เลือกสี ${swatch}`}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                      newCatColor === swatch ? 'scale-110 ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-zinc-950' : ''
                    }`}
                    style={{ backgroundColor: swatch }}
                  >
                    {newCatColor === swatch && <Check className="w-3 h-3 text-white" />}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCat(false)}
                  className="h-9 px-3.5 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium"
                >
                  บันทึกหมวดหมู่
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Category Budget Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {expenseCategories.map((cat, idx) => {
            const pacing = pacingMap.get(cat.id);
            const spent = pacing?.spent ?? 0;
            const pct = cat.budget > 0 ? Math.min(100, (spent / cat.budget) * 100) : 0;
            const remaining = cat.budget - spent;
            const barColor =
              cat.budget > 0 && spent > cat.budget
                ? '#EF4444'
                : pct >= 75
                  ? '#F59E0B'
                  : '#10B981';

            const keywordsExpanded = expandedKeywordCats.has(cat.id);

            return (
              <div
                key={cat.id}
                className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5"
              >
                {/* 2-Row Mobile-Friendly Category Header */}
                <div className="space-y-2.5">
                  {/* Row 1: Color dot + Full-width Category Name + Reorder/Delete */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <input
                        type="text"
                        value={catNameDrafts[cat.id] ?? cat.name}
                        onChange={(e) =>
                          setCatNameDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))
                        }
                        onBlur={() => commitRenameCategory(cat.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        aria-label={`ชื่อหมวด ${cat.name}`}
                        className="w-full min-w-0 text-base sm:text-sm font-semibold text-slate-900 dark:text-zinc-100 bg-transparent border-b border-transparent hover:border-slate-200 dark:hover:border-zinc-700 focus:border-slate-900 dark:focus:border-zinc-200 focus:outline-none truncate"
                      />
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveExpenseCategory(idx, -1)}
                        aria-label={`เลื่อนหมวด ${cat.name} ขึ้น`}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === expenseCategories.length - 1}
                        onClick={() => handleMoveExpenseCategory(idx, 1)}
                        aria-label={`เลื่อนหมวด ${cat.name} ลง`}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {!cat.isDefault && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(cat.id)}
                          aria-label={`ลบหมวด ${cat.name}`}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Remaining status + Budget input */}
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums min-w-0 truncate">
                      {cat.budget > 0
                        ? remaining >= 0
                          ? `เหลือ ${formatBaht(remaining)} · วันละ ${formatBaht(pacing?.dailyAllowance ?? 0)}`
                          : `เกินงบ ${formatBaht(Math.abs(remaining))}`
                        : 'ไม่จำกัดงบ'}
                    </p>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-slate-400 dark:text-zinc-500">฿</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={catBudgetDrafts[cat.id] ?? String(cat.budget)}
                        onChange={(e) =>
                          setCatBudgetDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))
                        }
                        onBlur={() => commitBudgetChange(cat.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        aria-label={`งบประมาณของ ${cat.name}`}
                        className="w-24 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-right text-base sm:text-sm font-semibold tabular-nums text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20"
                      />
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: barColor }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                    <span>ใช้ไปแล้ว {formatBaht(spent)}</span>
                    <span>{pacing?.paceLabel}</span>
                  </div>
                </div>

                {/* Collapsible Auto-Categorization Keywords */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800/80 space-y-2">
                  <button
                    type="button"
                    onClick={() => toggleKeywordSection(cat.id)}
                    className="w-full flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 transition-colors py-0.5"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5" />
                      คำค้น ({cat.keywords.length})
                    </span>
                    {keywordsExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {keywordsExpanded && (
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap gap-1.5">
                        {cat.keywords.map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => handleRemoveKeyword(cat.id, kw)}
                            title="แตะเพื่อลบคำค้นนี้"
                            className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-300 text-xs hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors"
                          >
                            {kw} ×
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={keywordInputs[cat.id] ?? ''}
                          onChange={(e) =>
                            setKeywordInputs((prev) => ({ ...prev, [cat.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddKeyword(cat.id);
                            }
                          }}
                          placeholder="เพิ่มคำค้น เช่น ชานม, grab..."
                          className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddKeyword(cat.id)}
                          className="h-9 px-3 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 transition-colors whitespace-nowrap"
                        >
                          เพิ่มคำ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Frequent Presets Editor */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          ปุ่มรายการประจำ
        </h2>

        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <div
              key={preset.id}
              className="inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-sm"
            >
              <span>{preset.emoji}</span>
              <span className="font-medium text-slate-900 dark:text-zinc-100">
                {preset.title}
              </span>
              <span className="tabular-nums text-xs text-slate-500 dark:text-zinc-400">
                {formatBaht(preset.amount)}
              </span>
              <button
                type="button"
                onClick={() => handleRemovePreset(preset.id)}
                aria-label={`ลบปุ่มด่วน ${preset.title}`}
                className="w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleAddPreset}
          className="pt-3 border-t border-slate-100 dark:border-zinc-800/80 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
        >
          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              ไอคอน
            </label>
            <select
              value={presetEmoji}
              onChange={(e) => setPresetEmoji(e.target.value)}
              className="w-full h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm"
            >
              {PRESET_EMOJIS.map((em) => (
                <option key={em} value={em}>
                  {em}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4 space-y-1">
            <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              ชื่อรายการ
            </label>
            <input
              type="text"
              required
              value={presetTitle}
              onChange={(e) => setPresetTitle(e.target.value)}
              placeholder="เช่น อเมริกาโน่, ค่า BTS"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              ราคา (บาท)
            </label>
            <input
              type="number"
              inputMode="decimal"
              required
              min="0.01"
              step="any"
              value={presetAmount}
              onChange={(e) => setPresetAmount(e.target.value)}
              placeholder="55"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm tabular-nums text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              หมวดหมู่
            </label>
            <select
              value={presetCategory}
              onChange={(e) => setPresetCategory(e.target.value)}
              className="w-full h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-800 dark:text-zinc-200"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full h-10 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              เพิ่มปุ่ม
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
