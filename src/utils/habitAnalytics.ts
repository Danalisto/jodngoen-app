import { CategoryConfig, StreakState, Transaction } from '../types/finance';
import { formatBaht, roundSatang, shiftYearMonth } from './format';

export interface BehavioralHabitInsight {
  id: string;
  emoji: string;
  badge: string;
  title: string;
  detail: string;
  tone: 'emerald' | 'amber' | 'indigo' | 'rose' | 'sky';
}

const THAI_WEEKDAYS_FULL = [
  'วันอาทิตย์',
  'วันจันทร์',
  'วันอังคาร',
  'วันพุธ',
  'วันพฤหัสบดี',
  'วันศุกร์',
  'วันเสาร์',
];

function classifyDrinkOrHabit(title: string): {
  groupKey: string;
  emoji: string;
  label: string;
  unit: string;
} | null {
  const lower = title.toLowerCase();
  if (
    lower.includes('กาแฟ') ||
    lower.includes('ลาเต้') ||
    lower.includes('อเมริกาโน่') ||
    lower.includes('เอสเปรสโซ') ||
    lower.includes('คาปู') ||
    lower.includes('มอคค่า') ||
    lower.includes('coffee') ||
    lower.includes('amazon') ||
    lower.includes('starbucks')
  ) {
    return { groupKey: 'coffee', emoji: '☕', label: 'ดื่มกาแฟ', unit: 'แก้ว' };
  }
  if (
    lower.includes('ชานม') ||
    lower.includes('ชาเขียว') ||
    lower.includes('มัทฉะ') ||
    lower.includes('ขนม') ||
    lower.includes('เค้ก') ||
    lower.includes('ไอติม') ||
    lower.includes('บิงซู') ||
    lower.includes('เบเกอรี่')
  ) {
    return { groupKey: 'dessert', emoji: '🧋', label: 'ชานม/ของหวาน', unit: 'ครั้ง' };
  }
  if (
    lower.includes('ยิม') ||
    lower.includes('ฟิตเนส') ||
    lower.includes('วิ่ง') ||
    lower.includes('แบด') ||
    lower.includes('พิลาทิส')
  ) {
    return { groupKey: 'fitness', emoji: '🏋️', label: 'ออกกำลังกาย/ยิม', unit: 'ครั้ง' };
  }
  if (
    lower.includes('grab') ||
    lower.includes('lineman') ||
    lower.includes('ส่งอาหาร') ||
    lower.includes('เดลิเวอรี่')
  ) {
    return { groupKey: 'delivery', emoji: '🛵', label: 'สั่งเดลิเวอรี่', unit: 'ครั้ง' };
  }
  return null;
}

/**
 * Analyze transactions of the selected month vs previous month to produce fun,
 * encouraging Thai behavioral spending insights for HabitInsightsCard.
 */
export function computeBehavioralHabitInsights(params: {
  transactions: Transaction[];
  categories: CategoryConfig[];
  yearMonth: string;
  streakState?: StreakState;
  averageDailyExpense?: number;
  noSpendDaysCount?: number;
}): BehavioralHabitInsight[] {
  const {
    transactions,
    categories,
    yearMonth,
    streakState,
    averageDailyExpense = 0,
    noSpendDaysCount = 0,
  } = params;

  const monthExpenses = transactions.filter(
    (t) => t.type === 'expense' && t.date.startsWith(yearMonth)
  );
  const prevYM = shiftYearMonth(yearMonth, -1);
  const prevMonthExpenses = transactions.filter(
    (t) => t.type === 'expense' && t.date.startsWith(prevYM)
  );

  const insights: BehavioralHabitInsight[] = [];

  // 1. Recurring daily habit clusters (Coffee, Boba/Sweets, Gym, Delivery)
  const clusterMap = new Map<
    string,
    { emoji: string; label: string; unit: string; count: number; total: number; weekdays: number[] }
  >();

  for (const tx of monthExpenses) {
    const info = classifyDrinkOrHabit(tx.title);
    if (!info) continue;
    const share = roundSatang(tx.myShareAmount ?? tx.amount);
    const [yy, mm, dd] = tx.date.split('-').map((n) => parseInt(n, 10));
    const wd = new Date(yy, (mm || 1) - 1, dd || 1).getDay();
    const existing = clusterMap.get(info.groupKey);
    if (existing) {
      existing.count += 1;
      existing.total = roundSatang(existing.total + share);
      existing.weekdays.push(wd);
    } else {
      clusterMap.set(info.groupKey, {
        emoji: info.emoji,
        label: info.label,
        unit: info.unit,
        count: 1,
        total: share,
        weekdays: [wd],
      });
    }
  }

  const sortedClusters = Array.from(clusterMap.entries()).sort((a, b) => b[1].count - a[1].count);
  for (const [key, item] of sortedClusters.slice(0, 2)) {
    const avg = Math.round(item.total / Math.max(1, item.count));
    if (key === 'fitness' && item.count >= 2) {
      const wdCounts = new Array<number>(7).fill(0);
      item.weekdays.forEach((d) => {
        wdCounts[d] += 1;
      });
      const favWd = wdCounts.indexOf(Math.max(...wdCounts));
      insights.push({
        id: `habit_${key}`,
        emoji: item.emoji,
        badge: 'สุขภาพ',
        title: `${item.label} ${item.count} ${item.unit}เดือนนี้`,
        detail: `รวม ${formatBaht(item.total)} · บ่อยสุด${THAI_WEEKDAYS_FULL[favWd]}`,
        tone: 'emerald',
      });
    } else {
      insights.push({
        id: `habit_${key}`,
        emoji: item.emoji,
        badge: 'ใช้จ่ายบ่อย',
        title: `${item.label} ${item.count} ${item.unit}เดือนนี้`,
        detail: `รวม ${formatBaht(item.total)} · เฉลี่ย ${formatBaht(avg)}/${item.unit}`,
        tone: key === 'coffee' ? 'amber' : 'indigo',
      });
    }
  }

  // Fallback frequent exact title if fewer than 2 clusters matched
  if (insights.length < 2 && monthExpenses.length > 0) {
    const byTitle = new Map<string, { title: string; count: number; total: number }>();
    for (const tx of monthExpenses) {
      const k = tx.title.trim().toLowerCase();
      if (!k) continue;
      const share = roundSatang(tx.myShareAmount ?? tx.amount);
      const prev = byTitle.get(k);
      if (prev) {
        prev.count += 1;
        prev.total = roundSatang(prev.total + share);
      } else {
        byTitle.set(k, { title: tx.title.trim(), count: 1, total: share });
      }
    }
    const topExact = Array.from(byTitle.values())
      .filter((x) => x.count >= 2)
      .sort((a, b) => b.count - a.count)[0];
    if (topExact) {
      insights.push({
        id: 'habit_top_exact',
        emoji: '⭐',
        badge: 'ซื้อซ้ำบ่อยสุด',
        title: `${topExact.title} · ${topExact.count} ครั้งเดือนนี้`,
        detail: `รวม ${formatBaht(topExact.total)} · เฉลี่ย ${formatBaht(Math.round(topExact.total / topExact.count))}/ครั้ง`,
        tone: 'sky',
      });
    }
  }

  // 2. Weekday Peak Spending Pattern
  if (monthExpenses.length >= 4) {
    const wdTotals = new Array<number>(7).fill(0);
    const wdCounts = new Array<number>(7).fill(0);
    for (const tx of monthExpenses) {
      if (tx.recurringSourceId || tx.installmentId) continue;
      const [yy, mm, dd] = tx.date.split('-').map((n) => parseInt(n, 10));
      const wd = new Date(yy, (mm || 1) - 1, dd || 1).getDay();
      wdTotals[wd] = roundSatang(wdTotals[wd] + (tx.myShareAmount ?? tx.amount));
      wdCounts[wd] += 1;
    }
    const maxWdAmt = Math.max(...wdTotals);
    if (maxWdAmt > 0) {
      const peakWd = wdTotals.indexOf(maxWdAmt);
      insights.push({
        id: 'habit_peak_weekday',
        emoji: '🛍️',
        badge: 'วันจ่ายสูงสุด',
        title: `ใช้จ่ายสูงสุดใน${THAI_WEEKDAYS_FULL[peakWd]}`,
        detail: `รวม ${formatBaht(maxWdAmt)} (${wdCounts[peakWd]} รายการ)`,
        tone: 'rose',
      });
    }
  }

  // 3. No-Spend Day Savings Insight
  const confirmedNoSpendInMonth = (streakState?.noSpendDates ?? []).filter((d) =>
    d.startsWith(yearMonth)
  ).length;
  const totalNoSpend = Math.max(confirmedNoSpendInMonth, noSpendDaysCount);
  if (totalNoSpend > 0) {
    const estSaved = Math.round(totalNoSpend * Math.max(150, averageDailyExpense));
    insights.push({
      id: 'habit_no_spend',
      emoji: '🌿',
      badge: 'วันไม่ใช้เงิน',
      title: `ไม่ใช้เงินเลย ${totalNoSpend} วันเดือนนี้`,
      detail: `ประหยัดไปราว ${formatBaht(estSaved)}`,
      tone: 'emerald',
    });
  }

  // 4. Month-over-Month Trend Comparison
  if (prevMonthExpenses.length > 0 && monthExpenses.length > 0) {
    const curTotal = roundSatang(
      monthExpenses.reduce((s, t) => s + (t.myShareAmount ?? t.amount), 0)
    );
    const prevTotal = roundSatang(
      prevMonthExpenses.reduce((s, t) => s + (t.myShareAmount ?? t.amount), 0)
    );
    if (prevTotal > 0) {
      const diff = roundSatang(curTotal - prevTotal);
      const pct = Math.round((Math.abs(diff) / prevTotal) * 100);
      if (diff <= 0) {
        insights.push({
          id: 'habit_mom_down',
          emoji: '📉',
          badge: 'เทียบเดือนก่อน',
          title: `ใช้จ่ายลดลง ${pct}%`,
          detail: `น้อยกว่าเดือนก่อน ${formatBaht(Math.abs(diff))}`,
          tone: 'emerald',
        });
      } else {
        const catDelta = new Map<string, number>();
        for (const tx of monthExpenses) {
          catDelta.set(tx.category, (catDelta.get(tx.category) ?? 0) + (tx.myShareAmount ?? tx.amount));
        }
        for (const tx of prevMonthExpenses) {
          catDelta.set(tx.category, (catDelta.get(tx.category) ?? 0) - (tx.myShareAmount ?? tx.amount));
        }
        let topCatId = '';
        let topInc = 0;
        for (const [cid, d] of catDelta.entries()) {
          if (d > topInc) {
            topInc = d;
            topCatId = cid;
          }
        }
        const topCatName = categories.find((c) => c.id === topCatId)?.name ?? 'รายจ่ายทั่วไป';
        insights.push({
          id: 'habit_mom_up',
          emoji: '📊',
          badge: 'เทียบเดือนก่อน',
          title: `ใช้จ่ายเพิ่มขึ้น +${pct}%`,
          detail: `เพิ่มหลัก ๆ ในหมวด${topCatName} (+${formatBaht(roundSatang(topInc))})`,
          tone: 'amber',
        });
      }
    }
  }

  return insights.slice(0, 4);
}
