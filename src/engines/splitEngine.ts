import { BillSplitReceivable, Transaction } from '../types/finance';
import { formatBaht, formatShortThaiDate, roundSatang } from '../utils/format';

export interface ReceivableItemDetail {
  transactionId: string;
  receivableId: string;
  date: string;
  billTitle: string;
  category: string;
  personName: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  note?: string;
  settled: boolean;
  settledAt?: string;
}

export interface PersonReceivableGroup {
  personName: string;
  pendingTotal: number;
  settledTotal: number;
  pendingCount: number;
  totalItemsCount: number;
  items: ReceivableItemDetail[];
}

export interface BillReceivableGroup {
  transaction: Transaction;
  totalBillAmount: number;
  totalPaidOut: number;
  myActualShare: number;
  totalReceivableAmount: number;
  pendingAmount: number;
  settledAmount: number;
  items: ReceivableItemDetail[];
}

export interface ReceivablesBoardSummary {
  totalPending: number;
  totalSettledAllTime: number;
  pendingPeopleCount: number;
  pendingItemsCount: number;
  byPerson: PersonReceivableGroup[];
  byBill: BillReceivableGroup[];
}

export function getReceivablePaidAmount(rec: BillSplitReceivable): number {
  if (typeof rec.paidAmount === 'number') {
    return roundSatang(Math.min(rec.amount, Math.max(0, rec.paidAmount)));
  }
  return rec.settled ? roundSatang(rec.amount) : 0;
}

export function getReceivableRemainingAmount(rec: BillSplitReceivable): number {
  if (rec.settled) return 0;
  return roundSatang(Math.max(0, rec.amount - getReceivablePaidAmount(rec)));
}

export function computeReceivablesBoard(
  transactions: Transaction[]
): ReceivablesBoardSummary {
  const byPersonMap = new Map<string, PersonReceivableGroup>();
  const byBill: BillReceivableGroup[] = [];

  let totalPending = 0;
  let totalSettledAllTime = 0;
  let pendingItemsCount = 0;

  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.splitInfo) continue;
    const isHost =
      tx.splitInfo.mode === 'host' ||
      (!tx.splitInfo.mode && tx.splitInfo.receivables.length > 0);
    if (!isHost || tx.splitInfo.receivables.length === 0) continue;

    const billItems: ReceivableItemDetail[] = [];
    let billPending = 0;
    let billSettled = 0;
    let billTotalRec = 0;

    for (const rec of tx.splitInfo.receivables) {
      const paid = getReceivablePaidAmount(rec);
      const remaining = getReceivableRemainingAmount(rec);
      const settled = rec.settled || remaining <= 0;

      const detail: ReceivableItemDetail = {
        transactionId: tx.id,
        receivableId: rec.id,
        date: tx.date,
        billTitle: tx.title,
        category: tx.category,
        personName: rec.personName.trim() || 'เพื่อน',
        totalAmount: roundSatang(rec.amount),
        paidAmount: settled ? roundSatang(rec.amount) : paid,
        remainingAmount: settled ? 0 : remaining,
        note: rec.note,
        settled,
        settledAt: rec.settledAt,
      };

      billItems.push(detail);
      billTotalRec = roundSatang(billTotalRec + rec.amount);
      billPending = roundSatang(billPending + detail.remainingAmount);
      billSettled = roundSatang(billSettled + detail.paidAmount);

      totalPending = roundSatang(totalPending + detail.remainingAmount);
      totalSettledAllTime = roundSatang(totalSettledAllTime + detail.paidAmount);
      if (!settled) pendingItemsCount += 1;

      const key = detail.personName.toLowerCase();
      const group = byPersonMap.get(key) ?? {
        personName: detail.personName,
        pendingTotal: 0,
        settledTotal: 0,
        pendingCount: 0,
        totalItemsCount: 0,
        items: [],
      };
      group.pendingTotal = roundSatang(group.pendingTotal + detail.remainingAmount);
      group.settledTotal = roundSatang(group.settledTotal + detail.paidAmount);
      if (!settled) group.pendingCount += 1;
      group.totalItemsCount += 1;
      group.items.push(detail);
      byPersonMap.set(key, group);
    }

    byBill.push({
      transaction: tx,
      totalBillAmount: roundSatang(tx.splitInfo.totalBillAmount ?? tx.splitInfo.totalPaidOut),
      totalPaidOut: roundSatang(tx.splitInfo.totalPaidOut),
      myActualShare: roundSatang(tx.splitInfo.myActualShare),
      totalReceivableAmount: billTotalRec,
      pendingAmount: billPending,
      settledAmount: billSettled,
      items: billItems,
    });
  }

  const byPerson = Array.from(byPersonMap.values()).sort((a, b) => {
    if (b.pendingTotal !== a.pendingTotal) return b.pendingTotal - a.pendingTotal;
    return b.totalItemsCount - a.totalItemsCount;
  });

  byBill.sort((a, b) => {
    if (a.pendingAmount > 0 && b.pendingAmount === 0) return -1;
    if (a.pendingAmount === 0 && b.pendingAmount > 0) return 1;
    return b.transaction.date.localeCompare(a.transaction.date);
  });

  const pendingPeopleCount = byPerson.filter((p) => p.pendingTotal > 0).length;

  return {
    totalPending: roundSatang(totalPending),
    totalSettledAllTime: roundSatang(totalSettledAllTime),
    pendingPeopleCount,
    pendingItemsCount,
    byPerson,
    byBill,
  };
}

/**
 * Generates a polite, itemized Thai LINE chat message for a single person.
 */
export function generatePersonLineSummary(
  group: PersonReceivableGroup,
  hostName?: string
): string {
  const pendingItems = group.items.filter((i) => !i.settled && i.remainingAmount > 0);
  if (pendingItems.length === 0) {
    return `คุณ${group.personName} เคลียร์ยอดหารบิลครบเรียบร้อยแล้วครับ ขอบคุณมากครับ 🙏`;
  }

  const lines: string[] = [
    `สวัสดีคุณ${group.personName} 🙏 ขออนุญาตส่งสรุปยอดหารบิลนะครับ`,
    '',
  ];

  pendingItems.forEach((item, idx) => {
    const partialNote =
      item.paidAmount > 0
        ? ` (จ่ายแล้ว ${formatBaht(item.paidAmount)} เหลือ ${formatBaht(item.remainingAmount)})`
        : '';
    const extraNote = item.note ? ` — ${item.note}` : '';
    lines.push(
      `${idx + 1}. ${item.billTitle} (${formatShortThaiDate(item.date)}): ${formatBaht(item.remainingAmount)}${partialNote}${extraNote}`
    );
  });

  lines.push('');
  lines.push(`รวมยอดทั้งหมด: ${formatBaht(group.pendingTotal)}`);
  lines.push(
    hostName
      ? `สะดวกโอนเมื่อไหร่แจ้ง${hostName}ได้เลยนะครับ ขอบคุณมากครับ 😊`
      : 'สะดวกโอนเมื่อไหร่แจ้งได้เลยนะครับ ขอบคุณมากครับ 😊'
  );

  return lines.join('\n');
}

/**
 * Generates a polite Thai LINE group chat summary for a single bill.
 */
export function generateBillLineSummary(
  bill: BillReceivableGroup,
  hostName?: string
): string {
  const pendingItems = bill.items.filter((i) => !i.settled && i.remainingAmount > 0);
  const lines: string[] = [
    `🧾 สรุปยอดหาร "${bill.transaction.title}" (${formatShortThaiDate(bill.transaction.date)})`,
    `ยอดบิลรวม ${formatBaht(bill.totalBillAmount)}`,
    '',
  ];

  if (pendingItems.length === 0) {
    lines.push('ทุกคนโอนครบเรียบร้อยแล้วครับ ขอบคุณมากครับ 🙏');
  } else {
    bill.items.forEach((item) => {
      const status = item.settled
        ? '✅ โอนแล้ว'
        : item.paidAmount > 0
          ? `⏳ เหลือ ${formatBaht(item.remainingAmount)}`
          : `⏳ ${formatBaht(item.remainingAmount)}`;
      lines.push(`• ${item.personName}: ${status}${item.note ? ` (${item.note})` : ''}`);
    });
    lines.push('');
    lines.push(
      hostName
        ? `สะดวกโอนแจ้ง${hostName}ได้เลยนะครับ ขอบคุณครับ 🙏`
        : 'สะดวกโอนแจ้งได้เลยนะครับ ขอบคุณครับ 🙏'
    );
  }

  return lines.join('\n');
}

/**
 * Generates an all-pending group chat summary across all friends.
 */
export function generateAllPendingLineSummary(
  board: ReceivablesBoardSummary,
  hostName?: string
): string {
  const pendingGroups = board.byPerson.filter((g) => g.pendingTotal > 0);
  if (pendingGroups.length === 0) {
    return 'ตอนนี้ไม่มียอดหารบิลค้างเรียกเก็บแล้วครับ 🎉';
  }

  const lines: string[] = ['🧾 สรุปยอดหารบิลที่รอเคลียร์นะครับ', ''];
  for (const g of pendingGroups) {
    const titles = g.items
      .filter((i) => !i.settled && i.remainingAmount > 0)
      .map((i) => i.billTitle)
      .join(', ');
    lines.push(`• ${g.personName}: ${formatBaht(g.pendingTotal)} (${titles})`);
  }
  lines.push('');
  lines.push(`ยอดรอเคลียร์รวม: ${formatBaht(board.totalPending)}`);
  lines.push(
    hostName
      ? `สะดวกโอนเมื่อไหร่ทัก${hostName}ได้เลยนะครับ ขอบคุณมากครับ 🙏`
      : 'สะดวกโอนเมื่อไหร่แจ้งได้เลยนะครับ ขอบคุณมากครับ 🙏'
  );
  return lines.join('\n');
}
