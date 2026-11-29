import { useEffect, useMemo, useState } from 'react';
import { X, FileSpreadsheet, Upload, CheckSquare, Square } from 'lucide-react';
import { CategoryConfig, Transaction } from '../types/finance';
import { formatBaht, formatShortThaiDate } from '../utils/format';
import { parseBulkNotesOrTSV } from '../utils/parser';

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  yearMonth: string;
  categories: CategoryConfig[];
  onImport: (entries: Array<Omit<Transaction, 'id' | 'updatedAt'>>) => void;
}

const SAMPLE_TSV = `วันที่\tค่ากิน\tจำเป็น\tจิปาถะ\tรายรับ
1 พ.ย.\tนม 49, กาแฟ 20, ข้าวผัด 55\tรถไปกลับมอ 70\tยิม 20\tเงินเดือน 25000
2 พ.ย.\tสเต็ก 90, ผลไม้ 40\tค่าน้ำไฟ 680\t-\t-
3 พ.ย.\tกาแฟ 17, ก๋วยเตี๋ยว 55\tตัดผม 150\tดูหนัง 220\t-`;

export function BulkImportModal({
  isOpen,
  onClose,
  yearMonth,
  categories,
  onImport,
}: BulkImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [baseMonth, setBaseMonth] = useState(yearMonth);
  const [excludedIdx, setExcludedIdx] = useState<Set<number>>(new Set());
  const [categoryOverrides, setCategoryOverrides] = useState<Record<number, string>>({});

  useEffect(() => {
    if (isOpen) {
      setBaseMonth(yearMonth);
      setExcludedIdx(new Set());
      setCategoryOverrides({});
    }
  }, [isOpen, yearMonth]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const parsedEntries = useMemo(() => {
    if (!rawText.trim()) return [];
    const list = parseBulkNotesOrTSV(rawText, baseMonth, categories);
    return list.map((item, idx) => {
      const overrideId = categoryOverrides[idx];
      if (!overrideId) return item;
      const cat = categories.find((c) => c.id === overrideId);
      return {
        ...item,
        category: overrideId,
        type: cat?.type ?? item.type,
      };
    });
  }, [rawText, baseMonth, categories, categoryOverrides]);

  const selectedEntries = useMemo(
    () => parsedEntries.filter((_, idx) => !excludedIdx.has(idx)),
    [parsedEntries, excludedIdx]
  );

  if (!isOpen) return null;

  const toggleRow = (idx: number) => {
    setExcludedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleConfirmImport = () => {
    if (selectedEntries.length === 0) return;
    onImport(
      selectedEntries.map((e) => ({
        date: e.date,
        type: e.type,
        category: e.category,
        title: e.title,
        amount: e.amount,
        note: e.note,
      }))
    );
    setRawText('');
    setExcludedIdx(new Set());
    setCategoryOverrides({});
    onClose();
  };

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
        aria-label="นำเข้าตารางจาก Notes หรือ Excel"
        className="w-full md:max-w-3xl max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden pb-safe md:pb-0"
      >
        <div className="md:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 pt-3 md:pt-5 pb-3.5 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-slate-700 dark:text-zinc-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 truncate">
                นำเข้าจากโน้ตหรือตาราง
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="bulk-base-month"
                className="text-xs font-medium text-slate-600 dark:text-zinc-400 whitespace-nowrap"
              >
                เดือนอ้างอิง
              </label>
              <input
                id="bulk-base-month"
                type="month"
                value={baseMonth}
                onChange={(e) => setBaseMonth(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-800 dark:text-zinc-200 tabular-nums"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setRawText(SAMPLE_TSV);
                setExcludedIdx(new Set());
                setCategoryOverrides({});
              }}
              className="text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-2 transition-colors"
            >
              วางตัวอย่าง
            </button>
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setExcludedIdx(new Set());
              setCategoryOverrides({});
            }}
            placeholder={`วางข้อมูลที่คัดลอกจาก Apple Notes, Google Sheets หรือ Excel ที่นี่...\n\nตัวอย่างแบบตาราง:\nวันที่\tค่ากิน\tจำเป็น\tจิปาถะ\n1 พ.ย.\tนม 49, กาแฟ 20\tค่ารถ 70\tยิม 20\n\nหรือแบบโน้ตเรียงวัน:\n1 พ.ย.\nนม 49\nกาแฟ 20`}
            className="w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/60 p-3.5 text-base sm:text-xs font-mono-code text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20 leading-relaxed"
          />

          {/* Preview Table */}
          {parsedEntries.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-zinc-900/80 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-zinc-300">
                  ตัวอย่างรายการที่ตรวจพบ ({selectedEntries.length}/{parsedEntries.length} รายการ)
                </span>
                <span className="tabular-nums text-slate-500 dark:text-zinc-400">
                  รายจ่าย{' '}
                  <strong className="text-slate-900 dark:text-zinc-100">
                    {formatBaht(
                      selectedEntries
                        .filter((e) => e.type === 'expense')
                        .reduce((s, e) => s + e.amount, 0)
                    )}
                  </strong>
                  {' · '}รายรับ{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatBaht(
                      selectedEntries
                        .filter((e) => e.type === 'income')
                        .reduce((s, e) => s + e.amount, 0)
                    )}
                  </strong>
                </span>
              </div>

              <div className="max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-white dark:bg-[#141417] border-b border-slate-100 dark:border-zinc-800 text-xs font-medium text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-2 pl-3 pr-2 w-8"></th>
                      <th className="py-2 px-2">วันที่</th>
                      <th className="py-2 px-2">รายการ</th>
                      <th className="py-2 px-2">หมวดหมู่</th>
                      <th className="py-2 pl-2 pr-4 text-right">จำนวน</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/70 text-xs">
                    {parsedEntries.map((entry, idx) => {
                      const checked = !excludedIdx.has(idx);
                      return (
                        <tr
                          key={entry.tempId}
                          className={`transition-colors ${
                            checked
                              ? 'hover:bg-slate-50/70 dark:hover:bg-zinc-900/50'
                              : 'opacity-45 bg-slate-50/40 dark:bg-zinc-950/40'
                          }`}
                        >
                          <td className="py-2 pl-3 pr-2">
                            <button
                              type="button"
                              onClick={() => toggleRow(idx)}
                              aria-label="เลือกรายการ"
                              className="text-slate-600 dark:text-zinc-300 flex items-center"
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-slate-900 dark:text-zinc-100" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-2 tabular-nums whitespace-nowrap text-slate-600 dark:text-zinc-400">
                            {formatShortThaiDate(entry.date)}
                          </td>
                          <td className="py-2 px-2 font-medium text-slate-900 dark:text-zinc-100">
                            {entry.title}
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={entry.category}
                              onChange={(e) =>
                                setCategoryOverrides((prev) => ({
                                  ...prev,
                                  [idx]: e.target.value,
                                }))
                              }
                              className="h-8 px-2 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs text-slate-700 dark:text-zinc-200"
                            >
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td
                            className={`py-2 pl-2 pr-4 text-right tabular-nums font-semibold whitespace-nowrap ${
                              entry.type === 'income'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {entry.type === 'income' ? '+' : '-'}
                            {formatBaht(entry.amount, { showSymbol: false })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-zinc-800/80 flex items-center justify-end gap-2.5 bg-slate-50/50 dark:bg-zinc-900/40">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={selectedEntries.length === 0}
            onClick={handleConfirmImport}
            className="h-10 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 dark:bg-zinc-100 dark:hover:bg-white dark:disabled:bg-zinc-800 text-white disabled:text-slate-400 dark:text-zinc-950 dark:disabled:text-zinc-600 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            นำเข้าทั้งหมด ({selectedEntries.length} รายการ)
          </button>
        </div>
      </div>
    </div>
  );
}
