import { CategoryConfig, Transaction } from '../types/finance';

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

export const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/**
 * Exact 2-decimal satang rounding for THB financial math.
 */
export function roundSatang(n: number): number {
  const safe = Number.isFinite(n) ? n : 0;
  const rounded = Math.round(safe * 100) / 100;
  return Object.is(rounded, -0) || Math.abs(rounded) < 0.0001 ? 0 : rounded;
}

/**
 * Format Thai Baht consistently without unnecessary ".00" for whole integers.
 * Guards against NaN, Infinity, and negative zero ("-฿0").
 */
export function formatBaht(
  amount: number,
  options?: { showSymbol?: boolean; showSign?: boolean }
): string {
  const showSymbol = options?.showSymbol ?? true;
  const showSign = options?.showSign ?? false;
  const symbol = showSymbol ? '฿' : '';

  if (!Number.isFinite(amount)) {
    return `${symbol}0`;
  }

  const normalized = roundSatang(amount);
  if (Math.abs(normalized) < 0.005) {
    return `${symbol}0`;
  }

  const abs = Math.abs(normalized);
  const isWhole = Math.abs(abs - Math.round(abs)) < 0.001;

  const formatted = abs.toLocaleString('th-TH', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  });

  const sign =
    normalized < 0 ? '-' : showSign && normalized > 0 ? '+' : '';

  return `${sign}${symbol}${formatted}`;
}

/**
 * Generate a deterministic-safe unique ID for cross-device idempotent syncing.
 */
export function generateId(prefix = 'tx'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Format YYYY-MM-DD into "15 พ.ย."
 */
export function formatShortThaiDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(monthIdx) || isNaN(day) || monthIdx < 0 || monthIdx > 11) {
    return dateStr;
  }
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]}`;
}

export const formatThaiDateShort = formatShortThaiDate;

/**
 * Format YYYY-MM-DD into "15 พ.ย. 2569"
 */
export function formatFullThaiDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(monthIdx) || isNaN(day)) return dateStr;
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]} ${year + 543}`;
}

/**
 * Format YYYY-MM into "พฤศจิกายน 2569"
 */
export function formatThaiMonthYear(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const monthIdx = parseInt(mStr, 10) - 1;
  if (isNaN(year) || isNaN(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return yearMonth;
  }
  return `${THAI_MONTHS_FULL[monthIdx]} ${year + 543}`;
}

/**
 * Get today's local date as YYYY-MM-DD
 */
export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Get current YYYY-MM
 */
export function getCurrentYearMonth(): string {
  return getTodayISO().slice(0, 7);
}

/**
 * Shift YYYY-MM by delta months (-1, +1)
 */
export function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Format relative time in concise Thai ("เมื่อสักครู่", "3 นาทีที่แล้ว")
 */
export function formatRelativeThaiTime(iso: string | null): string {
  if (!iso) return 'ยังไม่เคยซิงก์';
  const then = new Date(iso).getTime();
  if (isNaN(then)) return 'ยังไม่เคยซิงก์';
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 45) return 'เมื่อสักครู่';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} นาทีที่แล้ว`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ชม. ที่แล้ว`;
  return formatShortThaiDate(iso.slice(0, 10));
}

/**
 * Export transactions to UTF-8 BOM CSV file (Excel Thai-friendly)
 */
export function exportTransactionsToCSV(
  transactions: Transaction[],
  categories: CategoryConfig[],
  filename: string
): void {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const headers = [
    'วันที่',
    'ประเภท',
    'หมวดหมู่',
    'รายการ',
    'ยอดเงินสดรับ-จ่ายจริง (บาท)',
    'ยอดใช้จริงส่วนตัว',
    'หมายเหตุ',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const getTypeLabel = (tx: Transaction): string => {
    if (tx.type === 'income') return 'รายรับ';
    if (tx.type === 'receivable_settlement') return 'รับเงินคืน (หารบิล)';
    if (tx.type === 'card_bill_payment') return 'ชำระบิลบัตรเครดิต';
    if (tx.type === 'transfer') return 'ย้ายเงิน / กดเงินสด';
    return 'รายจ่าย';
  };

  const getCashflowAmount = (tx: Transaction): number => {
    const amt = roundSatang(tx.amount);
    if (tx.type === 'income' || tx.type === 'receivable_settlement') {
      return amt;
    }
    if (tx.type === 'transfer') {
      return 0;
    }
    return -amt;
  };

  const getMyShareColumn = (tx: Transaction): number => {
    if (tx.type === 'expense') {
      return -roundSatang(tx.myShareAmount ?? tx.amount);
    }
    return 0;
  };

  const rows = transactions
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((tx) => [
      tx.date,
      getTypeLabel(tx),
      catMap.get(tx.category) ?? tx.category,
      tx.title,
      getCashflowAmount(tx),
      getMyShareColumn(tx),
      tx.note ?? '',
    ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
