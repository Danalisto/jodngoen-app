import { PresetItem, StreakState, Transaction } from '../types/finance';
import { getTodayISO } from '../utils/format';

export const MAX_FREEZE_SHIELDS = 2;

export function createInitialStreakState(now = new Date().toISOString()): StreakState {
  return {
    loggedDates: [],
    noSpendDates: [],
    freezeShields: 1,
    usedFreezeDates: [],
    longestStreak: 0,
    updatedAt: now,
  };
}

export function shiftDateISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export interface StreakEvaluation {
  currentStreak: number;
  longestStreak: number;
  loggedToday: boolean;
  isNoSpendToday: boolean;
  freezeShields: number;
  usedFreezeDates: string[];
  /** True when yesterday has no check-in/tx AND user can rescue streak in 1 tap */
  yesterdayRecoverable: boolean;
  yesterdayISO: string;
  /** Next milestone (7, 14, 21, 30, 60, 100...) */
  nextMilestone: number;
  daysToNextShield: number;
  /** Last 7 days mini-calendar badges for visual momentum */
  last7Days: Array<{
    dateISO: string;
    dayShort: string;
    status: 'logged' | 'no_spend' | 'frozen' | 'missed' | 'today_pending';
  }>;
}

const THAI_WEEKDAYS_MINI = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/**
 * Compute Duolingo/TikTok Behavioral Streak 2.0 status from StreakState + real Transactions.
 */
export function evaluateStreakStatus(
  streakState: StreakState | undefined,
  transactions: Transaction[],
  todayISO = getTodayISO()
): StreakEvaluation {
  const safe = streakState ?? createInitialStreakState();

  const txDates = new Set<string>();
  for (const tx of transactions) {
    if (!tx.isDemo && tx.date && /^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
      txDates.add(tx.date);
    }
  }

  const noSpendSet = new Set(safe.noSpendDates ?? []);
  const activeDates = new Set<string>([
    ...(safe.loggedDates ?? []),
    ...noSpendSet,
    ...txDates,
  ]);
  const frozenSet = new Set(safe.usedFreezeDates ?? []);

  const loggedToday = activeDates.has(todayISO);
  const isNoSpendToday = noSpendSet.has(todayISO);
  const yesterdayISO = shiftDateISO(todayISO, -1);

  // Walk backwards from today (or yesterday if today not yet logged) allowing freeze shields
  let cursor = loggedToday ? todayISO : yesterdayISO;
  let currentStreak = 0;
  let shieldsAvailable = Math.max(0, Math.min(MAX_FREEZE_SHIELDS, safe.freezeShields ?? 1));
  const autoUsedFreezes = new Set<string>(frozenSet);

  for (let i = 0; i < 400; i++) {
    if (activeDates.has(cursor)) {
      currentStreak += 1;
      cursor = shiftDateISO(cursor, -1);
    } else if (autoUsedFreezes.has(cursor)) {
      // Already frozen day bridges streak without consuming a second shield
      cursor = shiftDateISO(cursor, -1);
    } else if (shieldsAvailable > 0 && currentStreak > 0 && activeDates.has(shiftDateISO(cursor, -1))) {
      // Auto-freeze single missed day when there is an active streak behind it
      shieldsAvailable -= 1;
      autoUsedFreezes.add(cursor);
      cursor = shiftDateISO(cursor, -1);
    } else {
      break;
    }
  }

  const longestStreak = Math.max(safe.longestStreak ?? 0, currentStreak);
  const yesterdayRecoverable =
    !activeDates.has(yesterdayISO) &&
    !autoUsedFreezes.has(yesterdayISO) &&
    (activeDates.has(shiftDateISO(yesterdayISO, -1)) || loggedToday);

  const milestones = [3, 7, 14, 21, 30, 50, 100, 180, 365];
  const nextMilestone = milestones.find((m) => m > currentStreak) ?? currentStreak + 30;
  const daysToNextShield = 7 - (currentStreak % 7);

  const last7Days: StreakEvaluation['last7Days'] = [];
  for (let offset = -6; offset <= 0; offset++) {
    const dISO = shiftDateISO(todayISO, offset);
    const [yy, mm, dd] = dISO.split('-').map((n) => parseInt(n, 10));
    const wd = new Date(yy, (mm || 1) - 1, dd || 1).getDay();
    let status: StreakEvaluation['last7Days'][number]['status'] = 'missed';
    if (noSpendSet.has(dISO)) {
      status = 'no_spend';
    } else if (activeDates.has(dISO)) {
      status = 'logged';
    } else if (autoUsedFreezes.has(dISO)) {
      status = 'frozen';
    } else if (dISO === todayISO) {
      status = 'today_pending';
    }
    last7Days.push({
      dateISO: dISO,
      dayShort: THAI_WEEKDAYS_MINI[wd] ?? '',
      status,
    });
  }

  return {
    currentStreak,
    longestStreak,
    loggedToday,
    isNoSpendToday,
    freezeShields: Math.max(0, Math.min(MAX_FREEZE_SHIELDS, safe.freezeShields ?? 1)),
    usedFreezeDates: Array.from(autoUsedFreezes).sort(),
    yesterdayRecoverable,
    yesterdayISO,
    nextMilestone,
    daysToNextShield,
    last7Days,
  };
}

/**
 * Time-of-Day Contextual Smart Chips (Nudge Theory):
 * Re-ranks user presets & adds gentle contextual suggestions based on current hour.
 */
export interface ContextualSmartChip {
  id: string;
  title: string;
  amount: number;
  category: string;
  emoji: string;
  periodTag: string;
}

export function getTimeOfDaySmartChips(
  presets: PresetItem[],
  now = new Date()
): {
  periodLabel: string;
  periodGreeting: string;
  chips: ContextualSmartChip[];
} {
  const hour = now.getHours();

  let periodLabel = 'ช่วงเช้า';
  let periodGreeting = 'จดรายการช่วงเช้า';
  let priorityKeywords: string[] = ['กาแฟ', 'นม', 'ข้าวเช้า', 'อาหารเช้า', 'รถ', 'เดินทาง', 'bts', 'mrt'];
  let fallbackChips: ContextualSmartChip[] = [
    { id: 'ctx_coffee', title: 'กาแฟเช้า', amount: 55, category: 'food', emoji: '☕', periodTag: 'เช้า' },
    { id: 'ctx_breakfast', title: 'อาหารเช้า', amount: 60, category: 'food', emoji: '🥪', periodTag: 'เช้า' },
    { id: 'ctx_commute', title: 'ค่าเดินทาง', amount: 45, category: 'essentials', emoji: '🚆', periodTag: 'เช้า' },
  ];

  if (hour >= 10 && hour < 15) {
    periodLabel = 'ช่วงกลางวัน';
    periodGreeting = 'จดรายการมื้อเที่ยง';
    priorityKeywords = ['ข้าว', 'ก๋วยเตี๋ยว', 'อาหาร', 'ชานม', 'กาแฟ', 'น้ำ', 'ส้มตำ'];
    fallbackChips = [
      { id: 'ctx_lunch', title: 'มื้อกลางวัน', amount: 70, category: 'food', emoji: '🍛', periodTag: 'เที่ยง' },
      { id: 'ctx_tea', title: 'ชานม', amount: 50, category: 'food', emoji: '🧋', periodTag: 'เที่ยง' },
      { id: 'ctx_fruit', title: 'ของว่าง', amount: 40, category: 'food', emoji: '🍉', periodTag: 'เที่ยง' },
    ];
  } else if (hour >= 15 && hour < 21) {
    periodLabel = 'ช่วงเย็น';
    periodGreeting = 'จดรายการช่วงเย็น';
    priorityKeywords = ['ยิม', 'ฟิตเนส', 'ข้าว', 'สเต็ก', 'ยำ', 'ชาบู', 'รถ', 'ของใช้'];
    fallbackChips = [
      { id: 'ctx_dinner', title: 'มื้อเย็น', amount: 85, category: 'food', emoji: '🍜', periodTag: 'เย็น' },
      { id: 'ctx_gym', title: 'ฟิตเนส', amount: 40, category: 'lifestyle', emoji: '🏋️', periodTag: 'เย็น' },
      { id: 'ctx_mart', title: 'ของใช้เข้าบ้าน', amount: 120, category: 'essentials', emoji: '🛒', periodTag: 'เย็น' },
    ];
  } else if (hour >= 21 || hour < 5) {
    periodLabel = 'ช่วงค่ำ';
    periodGreeting = 'เช็กยอดก่อนนอน';
    priorityKeywords = ['นม', 'ขนม', 'น้ำ', 'ข้าว'];
    fallbackChips = [
      { id: 'ctx_snack', title: 'ของว่าง', amount: 45, category: 'food', emoji: '🥛', periodTag: 'ดึก' },
      { id: 'ctx_delivery', title: 'สั่งอาหาร', amount: 110, category: 'food', emoji: '🛵', periodTag: 'ดึก' },
    ];
  }

  const scoredPresets = presets
    .filter((p) => p.type === 'expense')
    .map((p) => {
      const lower = p.title.toLowerCase();
      const score = priorityKeywords.some((kw) => lower.includes(kw)) ? 2 : 1;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ p }) => ({
      id: p.id,
      title: p.title,
      amount: p.amount,
      category: p.category,
      emoji: p.emoji,
      periodTag: periodLabel,
    }));

  const seen = new Set<string>();
  const combined: ContextualSmartChip[] = [];
  for (const item of [...scoredPresets, ...fallbackChips]) {
    const key = item.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
    if (combined.length >= 6) break;
  }

  return { periodLabel, periodGreeting, chips: combined };
}

export function generateMicroRewardMessage(params: {
  title?: string;
  amount?: number;
  safeToSpendToday: number;
  lockedSavings: number;
  currentStreak: number;
  isNoSpendDay?: boolean;
}): string {
  const { safeToSpendToday, currentStreak, isNoSpendDay } = params;
  const seed = Math.floor(Math.random() * 1000);

  if (isNoSpendDay) {
    const noSpendPool = [
      `เช็กอินวันไม่ใช้เงินแล้ว · ต่อเนื่อง ${Math.max(1, currentStreak)} วัน`,
      `ยอดเยี่ยม! วันนี้ไม่ใช้เงิน · ต่อเนื่อง ${Math.max(1, currentStreak)} วัน`,
    ];
    return noSpendPool[seed % noSpendPool.length];
  }

  if (safeToSpendToday > 0) {
    return `บันทึกแล้ว · วันนี้เหลือใช้ได้ ฿${Math.round(safeToSpendToday).toLocaleString('th-TH')}`;
  }

  return `บันทึกแล้ว · ต่อเนื่อง ${Math.max(1, currentStreak)} วัน`;
}
