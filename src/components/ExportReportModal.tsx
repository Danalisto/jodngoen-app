import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Printer,
  X,
} from 'lucide-react';
import { TransactionType } from '../types/finance';
import { SyncableAppState } from '../types/sync';
import {
  buildPrintablePdfHtml,
  downloadExcelReport,
  downloadPortableBackupZip,
  downloadPrintableHtml,
  filterTransactionsForReport,
  printReportToPdf,
  ReportDatePreset,
  ReportExportOptions,
} from '../utils/reportExporter';

interface ExportReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: SyncableAppState;
  activeYearMonth: string;
  e2eeEnabled?: boolean;
  e2eePassphrase?: string | null;
  onNotify?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type ExportFormat = 'pdf' | 'xlsx' | 'zip';

const DATE_PRESETS: Array<{ id: ReportDatePreset; label: string }> = [
  { id: 'this_month', label: 'เดือนนี้' },
  { id: 'last_month', label: 'เดือนก่อน' },
  { id: 'last_3_months', label: '3 เดือนล่าสุด' },
  { id: 'this_year', label: 'ทั้งปีนี้' },
  { id: 'all_time', label: 'ทั้งหมด' },
  { id: 'custom', label: 'กำหนดเอง' },
];

const TX_TYPE_OPTIONS: Array<{ id: TransactionType; label: string }> = [
  { id: 'expense', label: 'รายจ่าย' },
  { id: 'income', label: 'รายรับ' },
  { id: 'receivable_settlement', label: 'เพื่อนคืนเงิน' },
  { id: 'card_bill_payment', label: 'จ่ายบิลบัตร' },
  { id: 'transfer', label: 'ย้ายเงิน / กดเงินสด' },
];

function getMonthEndDate(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;
  const lastDay = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function ExportReportModal({
  isOpen,
  onClose,
  state,
  activeYearMonth,
  e2eeEnabled = false,
  e2eePassphrase = null,
  onNotify,
}: ExportReportModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('pdf');
  const [preset, setPreset] = useState<ReportDatePreset>('this_month');
  const [startDate, setStartDate] = useState(`${activeYearMonth}-01`);
  const [endDate, setEndDate] = useState(() => getMonthEndDate(activeYearMonth));
  const [types, setTypes] = useState<TransactionType[]>([
    'expense',
    'income',
    'receivable_settlement',
    'card_bill_payment',
    'transfer',
  ]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [onlyWithAttachment, setOnlyWithAttachment] = useState(false);
  const [reportTitle, setReportTitle] = useState('รายงานสรุปการเงิน · จดเงิน');
  const [sections, setSections] = useState({
    executiveSummary: true,
    categoryBreakdown: true,
    transactionTable: true,
    recurringAndSplits: true,
    cardsAndInstallments: true,
    savingsGoals: true,
    receiptThumbnails: false,
  });
  const [busyAction, setBusyAction] = useState<ExportFormat | null>(null);

  useEffect(() => {
    setStartDate(`${activeYearMonth}-01`);
    setEndDate(getMonthEndDate(activeYearMonth));
  }, [activeYearMonth]);

  const options: ReportExportOptions = useMemo(
    () => ({
      preset,
      startDate,
      endDate,
      types,
      categoryIds,
      onlyWithAttachment,
      reportTitle,
      sections,
    }),
    [preset, startDate, endDate, types, categoryIds, onlyWithAttachment, reportTitle, sections]
  );

  const { filtered, rangeLabel } = useMemo(
    () => filterTransactionsForReport(state.transactions, options, activeYearMonth),
    [state.transactions, options, activeYearMonth]
  );

  if (!isOpen) return null;

  const toggleType = (t: TransactionType) => {
    setTypes((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]
    );
  };

  const toggleCategory = (id: string) => {
    setCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePrimaryExport = async () => {
    setBusyAction(selectedFormat);
    try {
      if (selectedFormat === 'pdf') {
        try {
          const html = buildPrintablePdfHtml(state, options, activeYearMonth);
          await printReportToPdf(html);
          onNotify?.('เปิดหน้าพิมพ์ / บันทึก PDF แล้ว', 'success');
        } catch {
          const html = buildPrintablePdfHtml(state, options, activeYearMonth);
          downloadPrintableHtml(html);
          onNotify?.('ดาวน์โหลดไฟล์รายงาน HTML สำหรับพิมพ์แล้ว', 'info');
        }
      } else if (selectedFormat === 'xlsx') {
        downloadExcelReport(state, options, activeYearMonth);
        onNotify?.(`ส่งออก Excel 5 ชีต (${filtered.length} รายการ) แล้ว`, 'success');
      } else {
        const { receiptCount, encryptedVault } = await downloadPortableBackupZip(
          state,
          options,
          activeYearMonth,
          { enabled: e2eeEnabled, passphrase: e2eePassphrase }
        );
        onNotify?.(
          encryptedVault
            ? `ดาวน์โหลดไฟล์ ZIP สำรองพร้อมเข้ารหัสแล้ว (สลิป ${receiptCount} รูป)`
            : `ดาวน์โหลดไฟล์ ZIP สำรองแล้ว (สลิป ${receiptCount} รูป)`,
          'success'
        );
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'ไม่สามารถส่งออกไฟล์ได้',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadHtmlFallback = () => {
    const html = buildPrintablePdfHtml(state, options, activeYearMonth);
    downloadPrintableHtml(html);
    onNotify?.('ดาวน์โหลดไฟล์รายงาน HTML แล้ว', 'success');
  };

  const SECTION_ITEMS: Array<{ key: keyof typeof sections; label: string }> = [
    { key: 'executiveSummary', label: 'สรุปภาพรวม' },
    { key: 'categoryBreakdown', label: 'สรุปแยกหมวดหมู่' },
    { key: 'transactionTable', label: 'ตารางรายการทั้งหมด' },
    { key: 'recurringAndSplits', label: 'บิลประจำและหารบิล' },
    { key: 'cardsAndInstallments', label: 'บัตรและรายการผ่อน' },
    { key: 'savingsGoals', label: 'เป้าหมายออม' },
    { key: 'receiptThumbnails', label: 'ภาพย่อสลิป (สูงสุด 24 รูป)' },
  ];

  const primaryLabel =
    busyAction === 'pdf'
      ? 'กำลังเตรียมพิมพ์...'
      : busyAction === 'xlsx'
        ? 'กำลังสร้าง Excel...'
        : busyAction === 'zip'
          ? 'กำลังแพ็กไฟล์ ZIP...'
          : selectedFormat === 'pdf'
            ? 'พิมพ์ / บันทึก PDF'
            : selectedFormat === 'xlsx'
              ? 'ดาวน์โหลด Excel (.xlsx)'
              : 'ดาวน์โหลดสำรอง ZIP';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
              ส่งออกรายงาน
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {rangeLabel} · {filtered.length} รายการ
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Format Selector Cards */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'pdf', label: 'PDF', sub: 'พิมพ์ / แชร์', icon: Printer },
                { id: 'xlsx', label: 'Excel', sub: '5 ชีตพร้อมสูตร', icon: FileSpreadsheet },
                { id: 'zip', label: 'สำรอง ZIP', sub: 'ครบพร้อมสลิป', icon: Archive },
              ] as const
            ).map((fmt) => {
              const Icon = fmt.icon;
              const active = selectedFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setSelectedFormat(fmt.id)}
                  className={`p-3 rounded-2xl border text-left transition-all flex flex-col gap-1 ${
                    active
                      ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                      : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <div className="text-sm font-bold leading-tight">{fmt.label}</div>
                  <div className="text-xs opacity-75 leading-tight">{fmt.sub}</div>
                </button>
              );
            })}
          </div>

          {/* Date Range Presets */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
              ช่วงเวลา
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DATE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    preset === p.id
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {preset === 'custom' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm"
                />
              </div>
            )}
          </div>

          {/* Types & Attachment Filter */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
              ประเภทรายการ
            </label>
            <div className="flex flex-wrap gap-1.5">
              {TX_TYPE_OPTIONS.map((t) => {
                const active = types.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleType(t.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border ${
                      active
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-zinc-700 text-slate-500'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {t.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setOnlyWithAttachment((v) => !v)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1 ${
                  onlyWithAttachment
                    ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300'
                }`}
              >
                <Paperclip className="w-3 h-3" />
                มีสลิปเท่านั้น
              </button>
            </div>
          </div>

          {/* Optional Category Filter */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                หมวดหมู่ ({categoryIds.length === 0 ? 'ทุกหมวด' : `เลือก ${categoryIds.length} หมวด`})
              </label>
              {categoryIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCategoryIds([])}
                  className="text-xs font-semibold text-emerald-600 hover:underline"
                >
                  เลือกทั้งหมด
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {state.categories.map((c) => {
                const active = categoryIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCategory(c.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                      active
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* PDF-Specific Options */}
          {selectedFormat === 'pdf' && (
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                  ชื่อหัวกระดาษ
                </label>
                <input
                  type="text"
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  className="mt-1 w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                    หัวข้อในเอกสาร PDF
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadHtmlFallback}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-zinc-400 inline-flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    โหลด HTML
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {SECTION_ITEMS.map((item) => {
                    const checked = sections[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          setSections((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                        }
                        className={`p-2 rounded-xl border text-left text-xs flex items-center gap-2 transition-colors ${
                          checked
                            ? 'border-emerald-300 dark:border-emerald-800 bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100'
                            : 'border-transparent bg-transparent text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-300 dark:border-zinc-600'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Single Primary CTA Footer */}
        <div className="sticky bottom-0 px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-zinc-800 bg-white/95 dark:bg-[#141418]/95 backdrop-blur-sm pb-[max(0.875rem,env(safe-area-inset-bottom))] shrink-0">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handlePrimaryExport()}
            className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-50 text-white dark:text-zinc-900 text-sm font-bold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
          >
            {selectedFormat === 'pdf' ? (
              <Printer className="w-4 h-4" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{primaryLabel}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
