import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  CategoryConfig,
  InstallmentPlan,
  PaymentCard,
  RecurringRule,
  SavingsGoal,
  Transaction,
  TransactionType,
} from '../types/finance';
import { SyncableAppState } from '../types/sync';
import { formatBaht, formatThaiDateShort, roundSatang } from './format';
import { listAllMediaBlobEntries } from '../services/idbStorage';
import { encryptPayloadAESGCM } from '../services/cryptoVault';
import { sanitizeStateForQuota } from '../services/localPersistence';

export type ReportDatePreset =
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'this_year'
  | 'all_time'
  | 'custom';

export interface ReportExportOptions {
  preset: ReportDatePreset;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  types: TransactionType[];
  categoryIds: string[]; // empty = all
  onlyWithAttachment: boolean;
  reportTitle: string;
  sections: {
    executiveSummary: boolean;
    categoryBreakdown: boolean;
    transactionTable: boolean;
    recurringAndSplits: boolean;
    cardsAndInstallments: boolean;
    savingsGoals: boolean;
    receiptThumbnails: boolean;
  };
}

export function escapeHtml(input: string | number | undefined | null): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveDateRangeFromPreset(
  preset: ReportDatePreset,
  activeYearMonth: string,
  customStart: string,
  customEnd: string
): { startDate: string; endDate: string; label: string } {
  const [yStr, mStr] = activeYearMonth.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;

  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = (year: number, month: number) => new Date(year, month, 0).getDate();

  if (preset === 'this_month') {
    return {
      startDate: `${y}-${pad(m)}-01`,
      endDate: `${y}-${pad(m)}-${pad(lastDay(y, m))}`,
      label: `เดือน ${pad(m)}/${y + 543}`,
    };
  }
  if (preset === 'last_month') {
    const prev = new Date(y, m - 2, 1);
    const py = prev.getFullYear();
    const pm = prev.getMonth() + 1;
    return {
      startDate: `${py}-${pad(pm)}-01`,
      endDate: `${py}-${pad(pm)}-${pad(lastDay(py, pm))}`,
      label: `เดือน ${pad(pm)}/${py + 543}`,
    };
  }
  if (preset === 'last_3_months') {
    const start = new Date(y, m - 3, 1);
    const sy = start.getFullYear();
    const sm = start.getMonth() + 1;
    return {
      startDate: `${sy}-${pad(sm)}-01`,
      endDate: `${y}-${pad(m)}-${pad(lastDay(y, m))}`,
      label: `ย้อนหลัง 3 เดือน (${pad(sm)}/${sy + 543} - ${pad(m)}/${y + 543})`,
    };
  }
  if (preset === 'this_year') {
    return {
      startDate: `${y}-01-01`,
      endDate: `${y}-12-31`,
      label: `ตลอดปี ${y + 543}`,
    };
  }
  if (preset === 'all_time') {
    return {
      startDate: '1970-01-01',
      endDate: '2099-12-31',
      label: 'ข้อมูลทั้งหมดตั้งแต่เริ่มต้น',
    };
  }
  return {
    startDate: customStart || `${y}-${pad(m)}-01`,
    endDate: customEnd || `${y}-${pad(m)}-${pad(lastDay(y, m))}`,
    label: `${customStart} ถึง ${customEnd}`,
  };
}

export function filterTransactionsForReport(
  transactions: Transaction[],
  options: ReportExportOptions,
  activeYearMonth: string
): { filtered: Transaction[]; rangeLabel: string } {
  const { startDate, endDate, label } = resolveDateRangeFromPreset(
    options.preset,
    activeYearMonth,
    options.startDate,
    options.endDate
  );

  const typeSet = new Set(options.types);
  const catSet = new Set(options.categoryIds);

  const filtered = transactions
    .filter((tx) => {
      if (tx.date < startDate || tx.date > endDate) return false;
      if (typeSet.size > 0 && !typeSet.has(tx.type)) return false;
      if (catSet.size > 0 && !catSet.has(tx.category)) return false;
      if (options.onlyWithAttachment) {
        const hasAtt = Boolean(
          tx.attachment?.thumbnailDataUrl ||
            tx.attachment?.driveFileUrl ||
            tx.attachment?.localBlobKey ||
            tx.receiptThumb
        );
        if (!hasAtt) return false;
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));

  return { filtered, rangeLabel: label };
}

function getTxTypeLabelThai(type: TransactionType): string {
  switch (type) {
    case 'income':
      return 'รายรับ';
    case 'expense':
      return 'รายจ่าย';
    case 'receivable_settlement':
      return 'เพื่อนคืนเงิน (หารบิล)';
    case 'card_bill_payment':
      return 'จ่ายบิลบัตรเครดิต';
    case 'transfer':
      return 'ย้ายเงิน / กดเงินสด';
  }
}

function computeReportMetrics(filtered: Transaction[], categories: CategoryConfig[]) {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  let totalIncome = 0;
  let totalExpense = 0;
  let totalFriendRepaid = 0;
  let totalCardPayments = 0;
  const byCategory = new Map<string, { id: string; name: string; amount: number; count: number }>();

  for (const tx of filtered) {
    if (tx.type === 'income') {
      totalIncome = roundSatang(totalIncome + tx.amount);
    } else if (tx.type === 'expense') {
      const share = roundSatang(tx.myShareAmount ?? tx.amount);
      totalExpense = roundSatang(totalExpense + share);
      const cat = catMap.get(tx.category);
      const existing = byCategory.get(tx.category) || {
        id: tx.category,
        name: cat?.name || tx.category,
        amount: 0,
        count: 0,
      };
      existing.amount = roundSatang(existing.amount + share);
      existing.count += 1;
      byCategory.set(tx.category, existing);
    } else if (tx.type === 'receivable_settlement') {
      totalFriendRepaid = roundSatang(totalFriendRepaid + tx.amount);
    } else if (tx.type === 'card_bill_payment') {
      totalCardPayments = roundSatang(totalCardPayments + tx.amount);
    }
  }

  const netSavings = roundSatang(totalIncome - totalExpense);
  const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 1000) / 10 : 0;
  const categoryBreakdown = Array.from(byCategory.values()).sort((a, b) => b.amount - a.amount);

  return {
    totalIncome,
    totalExpense,
    netSavings,
    savingsRate,
    totalFriendRepaid,
    totalCardPayments,
    categoryBreakdown,
    catMap,
  };
}

function autoFitColumns(rows: Array<Record<string, unknown>>): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    let maxLen = key.length + 4;
    for (const row of rows.slice(0, 200)) {
      const len = String(row[key] ?? '').length;
      if (len + 3 > maxLen) maxLen = Math.min(48, len + 3);
    }
    return { wch: maxLen };
  });
}

/**
 * Build a multi-sheet .xlsx workbook (5 structured sheets with numeric cells ready for Excel SUM/Pivot).
 */
export function buildExcelWorkbook(
  state: SyncableAppState,
  options: ReportExportOptions,
  activeYearMonth: string
): XLSX.WorkBook {
  const { filtered, rangeLabel } = filterTransactionsForReport(
    state.transactions,
    options,
    activeYearMonth
  );
  const metrics = computeReportMetrics(filtered, state.categories);
  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive Overview
  const overviewRows = [
    { หัวข้อ: 'ชื่อรายงาน', ค่า: options.reportTitle || 'รายงานสรุปการเงินส่วนบุคคล (จดเงิน)' },
    { หัวข้อ: 'ช่วงเวลา', ค่า: rangeLabel },
    { หัวข้อ: 'จำนวนรายการที่กรอง', ค่า: filtered.length },
    { หัวข้อ: 'รายรับรวม (บาท)', ค่า: metrics.totalIncome },
    { หัวข้อ: 'รายจ่ายส่วนตัวรวม (บาท)', ค่า: metrics.totalExpense },
    { หัวข้อ: 'คงเหลือสุทธิ (บาท)', ค่า: metrics.netSavings },
    { หัวข้อ: 'อัตราการออม (%)', ค่า: metrics.savingsRate },
    { หัวข้อ: 'เงินที่เพื่อนโอนคืน (หารบิล · ไม่นับเป็นรายได้)', ค่า: metrics.totalFriendRepaid },
    { หัวข้อ: 'ยอดชำระบิลบัตรเครดิต (ไม่นับรายจ่ายซ้ำ)', ค่า: metrics.totalCardPayments },
    { หัวข้อ: 'สร้างรายงานเมื่อ', ค่า: new Date().toLocaleString('th-TH') },
  ];
  const ws1 = XLSX.utils.json_to_sheet(overviewRows);
  ws1['!cols'] = [{ wch: 42 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, ws1, '1_สรุปภาพรวม');

  // Sheet 2: Full Transaction Ledger (strict accounting invariants: friend settlement = positive inflow)
  const ledgerRows = filtered.map((tx) => {
    const catName = metrics.catMap.get(tx.category)?.name || tx.category;
    const myShare = tx.type === 'expense' ? roundSatang(tx.myShareAmount ?? tx.amount) : tx.amount;
    const cashFlowAmount =
      tx.type === 'income' || tx.type === 'receivable_settlement'
        ? roundSatang(tx.amount)
        : -roundSatang(tx.amount);
    return {
      วันที่: tx.date,
      ประเภท: getTxTypeLabelThai(tx.type),
      หมวดหมู่: catName,
      รายการ: tx.title,
      กระแสเงินสดเข้าออก: cashFlowAmount,
      ยอดจ่ายจริงหรือรับจริง: roundSatang(tx.amount),
      ส่วนของฉัน: tx.type === 'expense' ? myShare : 0,
      หมายเหตุ: tx.note || '',
      สลิปหรือลิงก์: tx.attachment?.driveFileUrl || (tx.attachment ? 'แนบสลิปในเครื่อง' : ''),
    };
  });
  const ws2 = XLSX.utils.json_to_sheet(
    ledgerRows.length > 0
      ? ledgerRows
      : [{ วันที่: '-', ประเภท: '-', หมวดหมู่: '-', รายการ: 'ไม่มีรายการในช่วงเวลานี้', กระแสเงินสดเข้าออก: 0 }]
  );
  ws2['!cols'] = autoFitColumns(ledgerRows);
  XLSX.utils.book_append_sheet(wb, ws2, '2_รายการเดินบัญชี');

  // Sheet 3: Category Summary
  const catRows = metrics.categoryBreakdown.map((c) => ({
    หมวดหมู่: c.name,
    จำนวนครั้ง: c.count,
    ยอดรวมรายจ่าย: c.amount,
    สัดส่วนเปอร์เซ็นต์:
      metrics.totalExpense > 0
        ? Math.round((c.amount / metrics.totalExpense) * 1000) / 10
        : 0,
  }));
  const ws3 = XLSX.utils.json_to_sheet(
    catRows.length > 0 ? catRows : [{ หมวดหมู่: 'ไม่มีรายจ่าย', จำนวนครั้ง: 0, ยอดรวมรายจ่าย: 0, สัดส่วนเปอร์เซ็นต์: 0 }]
  );
  ws3['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 18 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, ws3, '3_สรุปรายหมวดหมู่');

  // Sheet 4: Recurring & Bill Splits
  const recRows = [
    ...state.recurringRules.map((r: RecurringRule) => ({
      ประเภทข้อมูล: 'บิลประจำ',
      ชื่อรายการ: r.title,
      ความถี่:
        r.frequency === 'annual'
          ? 'รายปี'
          : r.frequency === 'every_n_months'
            ? `ทุก ${r.intervalMonths || 2} เดือน`
            : 'รายเดือน',
      ยอดเต็ม: r.amount,
      ส่วนของฉัน: r.splitTemplate?.myActualShare ?? r.amount,
      สถานะ: r.active ? 'เปิดใช้งาน' : 'หยุดชั่วคราว',
    })),
    ...state.transactions
      .filter((t) => Boolean(t.splitInfo?.receivables?.length))
      .flatMap((t) =>
        (t.splitInfo?.receivables || [])
          .filter((p) => !p.settled)
          .map((p) => {
            const paid = roundSatang(p.paidAmount ?? 0);
            const remaining = roundSatang(Math.max(0, p.amount - paid));
            return {
              ประเภทข้อมูล: 'หารบิลค้างรับ',
              ชื่อรายการ: `${t.title} (${p.personName})`,
              ความถี่: t.date,
              ยอดเต็ม: p.amount,
              ส่วนของฉัน: remaining,
              สถานะ: paid > 0 ? 'คืนบางส่วน' : 'รอเพื่อนโอนคืน',
            };
          })
      ),
  ];
  const ws4 = XLSX.utils.json_to_sheet(
    recRows.length > 0 ? recRows : [{ ประเภทข้อมูล: '-', ชื่อรายการ: 'ไม่มีบิลประจำหรือหารบิลค้างรับ', ความถี่: '-', ยอดเต็ม: 0, ส่วนของฉัน: 0, สถานะ: '-' }]
  );
  ws4['!cols'] = [{ wch: 22 }, { wch: 30 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, ws4, '4_บิลประจำและหารบิล');

  // Sheet 5: Cards & Installments
  const cardRows = [
    ...state.cards.map((c: PaymentCard) => ({
      ประเภท: c.type === 'credit_card' ? 'บัตรเครดิต' : c.type === 'debit_wallet' ? 'บัตรเดบิต/วอลเล็ต' : c.type === 'paylater' ? 'PayLater' : 'เงินสด',
      ชื่อ: c.nickname,
      วงเงินหรือยอด: c.creditLimit || 0,
      วันตัดรอบหรือจ่าย: c.cutoffDay ? `ตัดรอบวันที่ ${c.cutoffDay} / จ่ายวันที่ ${c.dueDay || '-'}` : '-',
      รายละเอียด: c.bankName || '',
    })),
    ...state.installments.map((inst: InstallmentPlan) => ({
      ประเภท: 'ผ่อนชำระ',
      ชื่อ: inst.title,
      วงเงินหรือยอด: inst.totalAmount,
      วันตัดรอบหรือจ่าย: `งวดละ ${inst.monthlyAmount} (${inst.paidMonths}/${inst.totalMonths} งวด)`,
      รายละเอียด: inst.isPaidOff ? 'ผ่อนครบแล้ว' : inst.active ? 'กำลังผ่อน' : 'พักชั่วคราว',
    })),
    ...state.savingsGoals.map((g: SavingsGoal) => ({
      ประเภท: 'เป้าหมายเงินออม',
      ชื่อ: g.title,
      วงเงินหรือยอด: g.targetAmount,
      วันตัดรอบหรือจ่าย: g.targetDate || 'ประจำทุกเดือน',
      รายละเอียด: g.monthlyLockAmount > 0 ? `ล็อกเงินออมเดือนละ ${formatBaht(g.monthlyLockAmount)}` : 'เป้าหมายทั่วไป',
    })),
  ];
  const ws5 = XLSX.utils.json_to_sheet(
    cardRows.length > 0 ? cardRows : [{ ประเภท: '-', ชื่อ: 'ยังไม่มีข้อมูลบัตร ผ่อนชำระ หรือเป้าหมายออม', วงเงินหรือยอด: 0, วันตัดรอบหรือจ่าย: '-', รายละเอียด: '-' }]
  );
  ws5['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 18 }, { wch: 28 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, ws5, '5_บัตรและเงินผ่อน');

  return wb;
}

export function downloadExcelReport(
  state: SyncableAppState,
  options: ReportExportOptions,
  activeYearMonth: string
): void {
  const wb = buildExcelWorkbook(state, options, activeYearMonth);
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `jodngoen-report-${stamp}.xlsx`);
}

/**
 * Build a clean, Thai-safe, HTML-escaped Print-to-PDF HTML document.
 */
export function buildPrintablePdfHtml(
  state: SyncableAppState,
  options: ReportExportOptions,
  activeYearMonth: string
): string {
  const { filtered, rangeLabel } = filterTransactionsForReport(
    state.transactions,
    options,
    activeYearMonth
  );
  const metrics = computeReportMetrics(filtered, state.categories);
  const title = escapeHtml(options.reportTitle || 'รายงานสรุปการเงินส่วนบุคคล · จดเงิน');
  const ownerName = escapeHtml(state.userProfile.name || 'ผู้ใช้งาน');

  const summaryHtml = options.sections.executiveSummary
    ? `
      <section class="section card-grid">
        <div class="stat-box"><div class="label">รายรับรวม</div><div class="val inc">+${escapeHtml(formatBaht(metrics.totalIncome))}</div></div>
        <div class="stat-box"><div class="label">รายจ่ายส่วนตัว</div><div class="val exp">-${escapeHtml(formatBaht(metrics.totalExpense))}</div></div>
        <div class="stat-box"><div class="label">คงเหลือสุทธิ</div><div class="val net">${escapeHtml(formatBaht(metrics.netSavings))}</div></div>
        <div class="stat-box"><div class="label">อัตราการออม</div><div class="val">${escapeHtml(metrics.savingsRate)}%</div></div>
      </section>`
    : '';

  const categoryHtml =
    options.sections.categoryBreakdown && metrics.categoryBreakdown.length > 0
      ? `
      <section class="section">
        <h2>สรุปรายจ่ายแยกหมวดหมู่</h2>
        <table>
          <thead><tr><th>หมวดหมู่</th><th class="num">จำนวนครั้ง</th><th class="num">ยอดรวม</th><th class="num">สัดส่วน</th></tr></thead>
          <tbody>
            ${metrics.categoryBreakdown
              .map((c) => {
                const pct =
                  metrics.totalExpense > 0
                    ? Math.round((c.amount / metrics.totalExpense) * 1000) / 10
                    : 0;
                return `<tr><td>${escapeHtml(c.name)}</td><td class="num">${c.count}</td><td class="num">${escapeHtml(formatBaht(c.amount))}</td><td class="num">${pct}%</td></tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

  const txTableHtml = options.sections.transactionTable
    ? `
      <section class="section">
        <h2>รายการเดินบัญชี (${filtered.length} รายการ)</h2>
        <table>
          <thead><tr><th>วันที่</th><th>ประเภท</th><th>หมวดหมู่</th><th>รายการ</th><th class="num">จำนวนเงิน</th></tr></thead>
          <tbody>
            ${
              filtered.length === 0
                ? '<tr><td colspan="5" style="text-align:center;color:#64748b">ไม่มีรายการในช่วงเวลานี้</td></tr>'
                : filtered
                    .map((tx) => {
                      const catName = metrics.catMap.get(tx.category)?.name || tx.category;
                      const amt = tx.type === 'expense' ? tx.myShareAmount ?? tx.amount : tx.amount;
                      const sign =
                        tx.type === 'income' || tx.type === 'receivable_settlement' ? '+' : '-';
                      const cls =
                        tx.type === 'income' || tx.type === 'receivable_settlement' ? 'inc' : 'exp';
                      return `<tr>
                        <td>${escapeHtml(formatThaiDateShort(tx.date))}</td>
                        <td>${escapeHtml(getTxTypeLabelThai(tx.type))}</td>
                        <td>${escapeHtml(catName)}</td>
                        <td>${escapeHtml(tx.title)}${tx.note ? `<div class="sub">${escapeHtml(tx.note)}</div>` : ''}</td>
                        <td class="num ${cls}">${sign}${escapeHtml(formatBaht(amt))}</td>
                      </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </section>`
    : '';

  const recurringHtml =
    options.sections.recurringAndSplits && state.recurringRules.length > 0
      ? `
      <section class="section">
        <h2>บิลประจำและรายจ่ายรอบระยะเวลา (${state.recurringRules.filter((r) => r.active).length} รายการ)</h2>
        <table>
          <thead><tr><th>รายการ</th><th>ความถี่</th><th class="num">ยอดส่วนของฉัน</th></tr></thead>
          <tbody>
            ${state.recurringRules
              .filter((r) => r.active)
              .map(
                (r) => `<tr>
                  <td>${escapeHtml(r.title)}</td>
                  <td>${r.frequency === 'annual' ? 'รายปี' : r.frequency === 'every_n_months' ? `ทุก ${r.intervalMonths || 2} เดือน` : 'รายเดือน'}</td>
                  <td class="num">${escapeHtml(formatBaht(r.splitTemplate?.myActualShare ?? r.amount))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

  const cardsHtml =
    options.sections.cardsAndInstallments &&
    (state.cards.length > 0 || state.installments.length > 0)
      ? `
      <section class="section">
        <h2>บัตรเครดิตและรายการผ่อนชำระ</h2>
        <table>
          <thead><tr><th>รายการ</th><th>ประเภท</th><th class="num">วงเงิน / ค่างวด</th></tr></thead>
          <tbody>
            ${state.cards
              .map(
                (c) => `<tr>
                  <td>${escapeHtml(c.nickname)}</td>
                  <td>${c.type === 'credit_card' ? 'บัตรเครดิต' : 'บัตร/กระเป๋าเงิน'}</td>
                  <td class="num">${c.creditLimit ? escapeHtml(formatBaht(c.creditLimit)) : '-'}</td>
                </tr>`
              )
              .join('')}
            ${state.installments
              .filter((i) => i.active && !i.isPaidOff)
              .map(
                (i) => `<tr>
                  <td>${escapeHtml(i.title)} (${i.paidMonths}/${i.totalMonths} งวด)</td>
                  <td>ผ่อนชำระ</td>
                  <td class="num">${escapeHtml(formatBaht(i.monthlyAmount))}/เดือน</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

  const goalsHtml =
    options.sections.savingsGoals && state.savingsGoals.length > 0
      ? `
      <section class="section">
        <h2>เป้าหมายเงินออม</h2>
        <table>
          <thead><tr><th>เป้าหมาย</th><th class="num">ออมแล้ว</th><th class="num">เป้าหมาย</th></tr></thead>
          <tbody>
            ${state.savingsGoals
              .map(
                (g) => `<tr>
                  <td>${escapeHtml(g.title)}</td>
                  <td class="num">${escapeHtml(formatBaht(g.currentAmount))}</td>
                  <td class="num">${escapeHtml(formatBaht(g.targetAmount))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

  const receiptItems = options.sections.receiptThumbnails
    ? filtered
        .map((tx) => ({
          tx,
          thumb: tx.attachment?.thumbnailDataUrl || tx.receiptThumb,
        }))
        .filter((item) => Boolean(item.thumb && item.thumb.startsWith('data:image/')))
        .slice(0, 24)
    : [];

  const receiptsHtml =
    receiptItems.length > 0
      ? `
      <section class="section">
        <h2>แนบภาพใบเสร็จ / สลิป (${receiptItems.length} รายการ)</h2>
        <div class="slip-grid">
          ${receiptItems
            .map(
              ({ tx, thumb }) => `
            <div class="slip-card">
              <img src="${escapeHtml(thumb)}" alt="receipt" />
              <div class="slip-meta"><strong>${escapeHtml(tx.title)}</strong><span>${escapeHtml(formatThaiDateShort(tx.date))} · ${escapeHtml(formatBaht(tx.amount))}</span></div>
            </div>`
            )
            .join('')}
        </div>
      </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: 'IBM Plex Sans Thai', 'Plus Jakarta Sans', sans-serif; color: #0f172a; margin: 0; padding: 16px; background: #fff; font-size: 12px; line-height: 1.5; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #059669; padding-bottom: 10px; margin-bottom: 16px; }
    h1 { margin: 0; font-size: 18px; color: #0f172a; }
    h2 { font-size: 13px; margin: 0 0 8px; color: #0f172a; border-left: 3px solid #059669; padding-left: 8px; }
    .meta { color: #64748b; font-size: 11px; text-align: right; }
    .section { margin-bottom: 16px; break-inside: avoid; }
    .card-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .stat-box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px; background: #f8fafc; }
    .stat-box .label { font-size: 10px; color: #64748b; }
    .stat-box .val { font-size: 15px; font-weight: 700; margin-top: 2px; }
    .inc { color: #059669; }
    .exp { color: #e11d48; }
    .net { color: #0284c7; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sub { font-size: 10px; color: #64748b; }
    .slip-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .slip-card { border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; break-inside: avoid; }
    .slip-card img { width: 100%; height: 130px; object-fit: cover; display: block; background: #f8fafc; }
    .slip-meta { padding: 6px; font-size: 10px; display: flex; flex-direction: column; gap: 2px; }
    footer { margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 8px; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${title}</h1>
      <div style="font-size:11px;color:#475569;margin-top:2px">เจ้าของบัญชี: ${ownerName} · ช่วงเวลา: ${escapeHtml(rangeLabel)}</div>
    </div>
    <div class="meta">จัดทำโดยแอปจดเงิน<br/>${escapeHtml(new Date().toLocaleString('th-TH'))}</div>
  </header>
  ${summaryHtml}
  ${categoryHtml}
  ${txTableHtml}
  ${recurringHtml}
  ${cardsHtml}
  ${goalsHtml}
  ${receiptsHtml}
  <footer>
    <span>เอกสารสรุปการเงินส่วนบุคคล · สร้างจากเครื่องของผู้ใช้โดยตรง</span>
    <span>จำนวนรายการ: ${filtered.length}</span>
  </footer>
</body>
</html>`;
}

/**
 * Trigger Print-to-PDF via hidden iframe (AI Studio iframe-safe — NEVER calls window.open or window.alert).
 */
export function printReportToPdf(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    let cleaned = false;
    let fallbackTimer: number | null = null;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        resolve();
      }, 300);
    };

    iframe.onload = () => {
      void (async () => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            cleanup();
            return;
          }
          win.addEventListener('afterprint', cleanup, { once: true });
          // Wait for Thai web fonts to finish loading so iOS Safari / AirPrint renders cleanly
          try {
            if (win.document?.fonts?.ready) {
              await Promise.race([
                win.document.fonts.ready,
                new Promise((r) => window.setTimeout(r, 2500)),
              ]);
            }
          } catch {
            // Proceed with system fonts if font loading check fails
          }
          window.setTimeout(() => {
            try {
              win.focus();
              win.print();
            } catch {
              cleanup();
              return;
            }
            // Long 60s fallback so iOS Safari AirPrint preview sheet isn't torn down prematurely
            fallbackTimer = window.setTimeout(cleanup, 60_000);
          }, 150);
        } catch {
          cleanup();
        }
      })();
    };

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
    } else {
      cleanup();
    }
  });
}

export function downloadPrintableHtml(html: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `jodngoen-report-${new Date().toISOString().slice(0, 10)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Build & download a Portable Backup ZIP Bundle:
 * - vault_snapshot.cfo.json (full SyncableAppState)
 * - financial_report.xlsx (5-sheet workbook)
 * - transactions.csv (UTF-8 BOM CSV)
 * - receipts/* (all IndexedDB receipt blobs)
 * - antigravity_handoff_manifest.json
 */
export async function downloadPortableBackupZip(
  state: SyncableAppState,
  options: ReportExportOptions,
  activeYearMonth: string,
  e2eeOptions?: { enabled: boolean; passphrase: string | null }
): Promise<{ fileCount: number; receiptCount: number; encryptedVault: boolean }> {
  const zip = new JSZip();
  const stamp = new Date().toISOString().slice(0, 10);

  // 1. Full vault JSON (encrypted when E2EE is enabled and passphrase is unlocked)
  const cleanState = sanitizeStateForQuota(state);
  let encryptedVault = false;
  if (e2eeOptions?.enabled && e2eeOptions.passphrase && e2eeOptions.passphrase.trim().length >= 4) {
    const envelope = await encryptPayloadAESGCM(
      JSON.stringify(cleanState),
      e2eeOptions.passphrase.trim()
    );
    zip.file(
      'vault_snapshot.cfo.json',
      JSON.stringify(
        {
          format: 'cfo-vault-backup',
          encrypted: true,
          exportedAt: new Date().toISOString(),
          payload: envelope,
        },
        null,
        2
      )
    );
    encryptedVault = true;
  } else {
    zip.file('vault_snapshot.cfo.json', JSON.stringify(cleanState, null, 2));
  }

  // 2. Multi-sheet Excel
  const wb = buildExcelWorkbook(state, options, activeYearMonth);
  const xlsxArray = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  zip.file(`financial_report_${stamp}.xlsx`, xlsxArray);

  // 3. UTF-8 BOM CSV
  const { filtered } = filterTransactionsForReport(state.transactions, options, activeYearMonth);
  const catMap = new Map(state.categories.map((c) => [c.id, c.name]));
  const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csvLines = [
    ['Date', 'Type', 'Category', 'Title', 'CashflowTHB', 'MyShareTHB', 'Note'].join(','),
    ...filtered.map((tx) => {
      const cashflow =
        tx.type === 'income' || tx.type === 'receivable_settlement'
          ? roundSatang(tx.amount)
          : -roundSatang(tx.amount);
      const myShare = tx.type === 'expense' ? roundSatang(tx.myShareAmount ?? tx.amount) : 0;
      return [
        csvCell(tx.date),
        csvCell(getTxTypeLabelThai(tx.type)),
        csvCell(catMap.get(tx.category) || tx.category),
        csvCell(tx.title),
        cashflow,
        myShare,
        csvCell(tx.note || ''),
      ].join(',');
    }),
  ];
  zip.file(`transactions_${stamp}.csv`, `\uFEFF${csvLines.join('\n')}`);

  // 4. All local receipt image files
  let receiptCount = 0;
  try {
    const blobs = await listAllMediaBlobEntries();
    const folder = zip.folder('receipts');
    if (folder) {
      for (const entry of blobs) {
        const ext = entry.blob.type.includes('webp')
          ? 'webp'
          : entry.blob.type.includes('png')
            ? 'png'
            : 'jpg';
        const safeName = entry.key.replace(/[^a-zA-Z0-9_-]/g, '_');
        folder.file(`${safeName}.${ext}`, entry.blob);
        receiptCount += 1;
      }
    }
  } catch {
    // Storage may be unavailable in restricted mode
  }

  // 5. Handoff Manifest
  zip.file(
    'antigravity_handoff_manifest.json',
    JSON.stringify(
      {
        app: 'JodNgoen (จดเงิน)',
        exportedAt: new Date().toISOString(),
        schemaVersion: state.schemaVersion,
        transactionsCount: state.transactions.length,
        receiptsIncluded: receiptCount,
        encryptedVault,
        restoreInstructions: encryptedVault
          ? 'นำเข้าไฟล์ vault_snapshot.cfo.json ผ่านหน้าตั้งค่า -> นำเข้าข้อมูลสำรอง (ใช้รหัสผ่านคลาวด์ที่ตั้งไว้เพื่อปลดล็อก)'
          : 'นำเข้าไฟล์ vault_snapshot.cfo.json ผ่านหน้าตั้งค่า -> นำเข้าข้อมูลสำรอง เพื่อกู้คืนข้อมูลครบ 100%',
      },
      null,
      2
    )
  );

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `jodngoen-portable-backup-${stamp}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);

  return { fileCount: 4 + receiptCount, receiptCount, encryptedVault };
}
