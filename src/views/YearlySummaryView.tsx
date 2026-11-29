import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, CalendarRange, ChevronLeft, ChevronRight, Download, Sparkles } from 'lucide-react';
import { CategoryConfig, Transaction } from '../types/finance';
import { formatBaht, roundSatang } from '../utils/format';

interface YearlySummaryViewProps {
  transactions: Transaction[];
  categories: CategoryConfig[];
  activeYearMonth: string;
  isPrivacyBlurred?: boolean;
  onSelectMonth: (yearMonth: string) => void;
  onOpenExportModal?: () => void;
}

const THAI_MONTH_SHORT = [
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

const FALLBACK_CATEGORY_LABELS: Record<string, string> = {
  food: 'ค่ากิน',
  essentials: 'จำเป็น',
  bills: 'บิลและค่าสาธารณูปโภค',
  lifestyle: 'ไลฟ์สไตล์',
  misc: 'จิปาถะ',
  entertainment: 'บันเทิง',
  shopping: 'ช้อปปิ้ง',
  transport: 'เดินทาง',
  health: 'สุขภาพ',
  income: 'รายรับ',
  other: 'อื่นๆ',
};

export function YearlySummaryView({
  transactions,
  categories,
  activeYearMonth,
  isPrivacyBlurred = false,
  onSelectMonth,
  onOpenExportModal,
}: YearlySummaryViewProps) {
  const initialYear = Number(activeYearMonth.slice(0, 4)) || new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(initialYear);

  const mask = (n: number) => (isPrivacyBlurred ? '฿ •••' : formatBaht(n));

  const {
    monthlyRows,
    totalIncome,
    totalExpense,
    totalSavings,
    avgSavingsRate,
    topCategories,
  } = useMemo(() => {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const rows = Array.from({ length: 12 }, (_, idx) => {
      const monthNum = idx + 1;
      const ym = `${selectedYear}-${String(monthNum).padStart(2, '0')}`;
      return {
        ym,
        monthLabel: THAI_MONTH_SHORT[idx],
        income: 0,
        expense: 0,
        net: 0,
        txCount: 0,
      };
    });

    const catTotals = new Map<string, { id: string; name: string; color: string; amount: number; count: number }>();

    for (const tx of transactions) {
      if (!tx.date.startsWith(`${selectedYear}-`)) continue;
      const mIdx = Number(tx.date.slice(5, 7)) - 1;
      if (mIdx < 0 || mIdx > 11) continue;
      const row = rows[mIdx];
      row.txCount += 1;
      if (tx.type === 'income') {
        row.income = roundSatang(row.income + tx.amount);
      } else if (tx.type === 'expense') {
        const share = roundSatang(tx.myShareAmount ?? tx.amount);
        row.expense = roundSatang(row.expense + share);
        const cat = catMap.get(tx.category);
        const curr = catTotals.get(tx.category) || {
          id: tx.category,
          name: cat?.name || FALLBACK_CATEGORY_LABELS[tx.category] || tx.category,
          color: cat?.color || '#64748b',
          amount: 0,
          count: 0,
        };
        curr.amount = roundSatang(curr.amount + share);
        curr.count += 1;
        catTotals.set(tx.category, curr);
      }
    }

    let sumInc = 0;
    let sumExp = 0;
    for (const r of rows) {
      r.net = roundSatang(r.income - r.expense);
      sumInc = roundSatang(sumInc + r.income);
      sumExp = roundSatang(sumExp + r.expense);
    }

    const net = roundSatang(sumInc - sumExp);
    const rate = sumInc > 0 ? Math.round((net / sumInc) * 1000) / 10 : 0;
    const topCats = Array.from(catTotals.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);

    return {
      monthlyRows: rows,
      totalIncome: sumInc,
      totalExpense: sumExp,
      totalSavings: net,
      avgSavingsRate: rate,
      topCategories: topCats,
    };
  }, [transactions, categories, selectedYear]);

  return (
    <div className="space-y-5">
      {/* Compact Single-Row Header & Year Switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141418] p-1">
          <button
            type="button"
            onClick={() => setSelectedYear((y) => y - 1)}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300"
            aria-label="ปีก่อนหน้า"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2.5 sm:px-3 text-sm font-bold text-slate-900 dark:text-zinc-100 tabular-nums inline-flex items-center gap-1.5">
            <CalendarRange className="w-4 h-4 text-emerald-600 dark:text-emerald-400 hidden sm:inline" />
            พ.ศ. {selectedYear + 543}
          </span>
          <button
            type="button"
            onClick={() => setSelectedYear((y) => y + 1)}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300"
            aria-label="ปีถัดไป"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {onOpenExportModal && (
          <button
            type="button"
            onClick={onOpenExportModal}
            className="h-10 px-3.5 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            ส่งออก
          </button>
        )}
      </div>

      {/* 4 Annual KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">รายรับรวมทั้งปี</div>
          <div className="text-lg sm:text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            +{mask(totalIncome)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">รายจ่ายส่วนตัวทั้งปี</div>
          <div className="text-lg sm:text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            -{mask(totalExpense)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">เงินออมสุทธิทั้งปี</div>
          <div
            className={`text-lg sm:text-xl font-extrabold mt-1 tabular-nums ${
              totalSavings >= 0 ? 'text-sky-600 dark:text-sky-400' : 'text-rose-600'
            }`}
          >
            {mask(totalSavings)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">อัตราการออมเฉลี่ย</div>
          <div className="text-lg sm:text-xl font-extrabold text-violet-600 dark:text-violet-400 mt-1 tabular-nums">
            {isPrivacyBlurred ? '••%' : `${avgSavingsRate}%`}
          </div>
        </div>
      </div>

      {/* 12-Month Composed Chart */}
      <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            รายรับ-รายจ่าย 12 เดือน
          </h2>
          <span className="text-xs text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            เส้นสีฟ้าคือยอดสุทธิ
          </span>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={monthlyRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
              <XAxis dataKey="monthLabel" tick={{ fontSize: 11 }} />
              <YAxis
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) =>
                  isPrivacyBlurred ? '••' : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                }
              />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  isPrivacyBlurred ? '฿ •••' : formatBaht(Number(value) || 0),
                  String(name),
                ]}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="income" name="รายรับ" fill="#10b981" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expense" name="รายจ่าย" fill="#f43f5e" radius={[6, 6, 0, 0]} />
              <Line
                type="monotone"
                dataKey="net"
                name="คงเหลือสุทธิ"
                stroke="#0284c7"
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Top Categories of the Year + Clickable Month Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Top 6 Categories */}
        <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            หมวดที่ใช้จ่ายมากที่สุดในปีนี้
          </h2>
          {topCategories.length === 0 ? (
            <p className="text-xs text-slate-400">ยังไม่มีรายจ่ายในปี {selectedYear + 543}</p>
          ) : (
            <div className="space-y-3">
              {topCategories.map((c) => {
                const pct =
                  totalExpense > 0 ? Math.round((c.amount / totalExpense) * 100) : 0;
                return (
                  <div key={c.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-zinc-200">
                        {c.name} <span className="text-slate-400">({c.count} ครั้ง)</span>
                      </span>
                      <span className="font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                        {mask(c.amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${Math.min(100, pct)}%`, backgroundColor: c.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 12 Clickable Month Cards */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            สรุปรายเดือน
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {monthlyRows.map((m) => {
              const isActive = m.ym === activeYearMonth;
              return (
                <button
                  key={m.ym}
                  type="button"
                  onClick={() => onSelectMonth(m.ym)}
                  className={`p-3 rounded-2xl border text-left transition-all hover:border-emerald-400 ${
                    isActive
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/15'
                      : 'border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                      {m.monthLabel} {selectedYear + 543}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  </div>
                  <div className="mt-2 space-y-0.5 text-xs tabular-nums">
                    <div className="text-emerald-600 dark:text-emerald-400">
                      รับ +{mask(m.income)}
                    </div>
                    <div className="text-rose-600 dark:text-rose-400">
                      จ่าย -{mask(m.expense)}
                    </div>
                    <div className="font-bold text-slate-800 dark:text-zinc-200 pt-0.5 border-t border-slate-200/60 dark:border-zinc-800">
                      สุทธิ {mask(m.net)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
