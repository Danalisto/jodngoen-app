import {
  CategoryConfig,
  InstallmentPlan,
  PaymentCard,
  PlannedExpense,
  PresetItem,
  RecurringRule,
  SavingsGoal,
  Transaction,
} from '../types/finance';
import { getCurrentYearMonth, shiftYearMonth } from '../utils/format';

const DEFAULT_TS = '2026-11-01T00:00:00.000Z';

export const DEFAULT_CATEGORIES: CategoryConfig[] = [
  {
    id: 'food',
    name: 'ค่ากิน',
    type: 'expense',
    color: '#F59E0B',
    budget: 5000,
    isDefault: true,
    updatedAt: DEFAULT_TS,
    keywords: [
      'นม',
      'กาแฟ',
      'ข้าว',
      'ยำ',
      'สเต็ก',
      'ก๋วยเตี๋ยว',
      'ผลไม้',
      'อกไก่',
      'ไข่',
      'น้ำ',
      'ชาบู',
      'ขนม',
      'ชานม',
      'หมูกระทะ',
      'อาหาร',
      'ส้มตำ',
      'ผัดไทย',
      'เบเกอรี่',
      'ลาเต้',
      'อเมริกาโน่',
    ],
  },
  {
    id: 'essentials',
    name: 'จำเป็น',
    type: 'expense',
    color: '#0D9488',
    budget: 2000,
    isDefault: true,
    updatedAt: DEFAULT_TS,
    keywords: [
      'รถ',
      'เดินทาง',
      'น้ำไฟ',
      'ค่าน้ำ',
      'ค่าไฟ',
      'เน็ต',
      'ยาดม',
      'ตัดผม',
      'กันแดด',
      'เซรั่ม',
      'เครื่องปรุง',
      'ล้างจาน',
      'สบู่',
      'แชมพู',
      'ยาสีฟัน',
      'ซักผ้า',
      'วิน',
      'bts',
      'mrt',
      'น้ำมัน',
      'ยา',
      'ค่าโทรศัพท์',
    ],
  },
  {
    id: 'lifestyle',
    name: 'จิปาถะ',
    type: 'expense',
    color: '#6366F1',
    budget: 1500,
    isDefault: true,
    updatedAt: DEFAULT_TS,
    keywords: [
      'ยิม',
      'ฟิตเนส',
      'youtube',
      'netflix',
      'spotify',
      'ดูหนัง',
      'ซื้อของ',
      'ปาร์ตี้',
      'เสื้อผ้า',
      'หนังสือ',
      'เกม',
      'ของขวัญ',
      'ช้อปปิ้ง',
      'icloud',
    ],
  },
  {
    id: 'income',
    name: 'รายรับ',
    type: 'income',
    color: '#10B981',
    budget: 0,
    isDefault: true,
    updatedAt: DEFAULT_TS,
    keywords: [
      'เงินเดือน',
      'รายได้',
      'โอนเข้า',
      'ขายของ',
      'โบนัส',
      'ฟรีแลนซ์',
      'ปันผล',
      'รับเงิน',
      'คืนเงิน',
      'ค่าขนม',
    ],
  },
];

export const DEFAULT_PRESETS: PresetItem[] = [
  { id: 'preset_milk', title: 'นม', amount: 49, type: 'expense', category: 'food', emoji: '🥛', updatedAt: DEFAULT_TS },
  { id: 'preset_coffee', title: 'กาแฟ', amount: 17, type: 'expense', category: 'food', emoji: '☕', updatedAt: DEFAULT_TS },
  { id: 'preset_gym', title: 'ยิม', amount: 20, type: 'expense', category: 'lifestyle', emoji: '🏋️', updatedAt: DEFAULT_TS },
  { id: 'preset_commute', title: 'ค่ารถ', amount: 70, type: 'expense', category: 'essentials', emoji: '🚌', updatedAt: DEFAULT_TS },
  { id: 'preset_rice', title: 'ข้าว', amount: 50, type: 'expense', category: 'food', emoji: '🍛', updatedAt: DEFAULT_TS },
];

export function createDemoTransactions(yearMonth = getCurrentYearMonth()): Transaction[] {
  const [yearStr, monthStr] = yearMonth.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const maxDay = Math.min(28, new Date(year, month, 0).getDate());

  const d = (day: number) => {
    const safeDay = Math.min(day, maxDay);
    return `${yearStr}-${monthStr}-${String(safeDay).padStart(2, '0')}`;
  };

  const baseUpdatedAt = new Date().toISOString();

  const raw: Array<Omit<Transaction, 'id' | 'updatedAt' | 'isDemo'>> = [
    // Income (linked to recurringSourceId + recurringYearMonth so never double-counted)
    { date: d(1), type: 'income', category: 'income', title: 'เงินเดือน', amount: 26500, note: 'โอนเข้าบัญชีหลัก', recurringSourceId: 'demo_rec_salary', recurringYearMonth: yearMonth },
    { date: d(15), type: 'income', category: 'income', title: 'งานฟรีแลนซ์ออกแบบ', amount: 4200, note: 'งวดปิดโปรเจกต์', recurringSourceId: 'demo_rec_freelance', recurringYearMonth: yearMonth },
    { date: d(22), type: 'income', category: 'income', title: 'ขายของมือสอง', amount: 850, note: 'เสื้อแจ็กเก็ต' },

    // Day 1
    { date: d(1), type: 'expense', category: 'food', title: 'กาแฟ', amount: 20 },
    { date: d(1), type: 'expense', category: 'food', title: 'ข้าวผัดกะเพราไข่ดาว', amount: 60 },
    { date: d(1), type: 'expense', category: 'essentials', title: 'ค่าน้ำไฟ', amount: 720, note: 'บิลประจำเดือน', recurringSourceId: 'demo_rec_utilities', recurringYearMonth: yearMonth },
    { date: d(1), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 2
    { date: d(2), type: 'expense', category: 'food', title: 'นม', amount: 49 },
    { date: d(2), type: 'expense', category: 'food', title: 'ก๋วยเตี๋ยวเรือ', amount: 55 },
    { date: d(2), type: 'expense', category: 'essentials', title: 'รถไปกลับเซ็น', amount: 70 },

    // Day 3
    { date: d(3), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17 },
    { date: d(3), type: 'expense', category: 'food', title: 'อกไก่และไข่', amount: 115 },
    { date: d(3), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 5
    { date: d(5), type: 'expense', category: 'food', title: 'กาแฟ', amount: 20, paymentMethodId: 'demo_card_cash' },
    { date: d(5), type: 'expense', category: 'food', title: 'สเต็ก', amount: 90, paymentMethodId: 'demo_card_salary' },
    { date: d(5), type: 'expense', category: 'essentials', title: 'เน็ตมือถือ', amount: 399, paymentMethodId: 'demo_card_kbank', recurringSourceId: 'demo_rec_mobile', recurringYearMonth: yearMonth },
    {
      date: d(5),
      type: 'expense',
      category: 'lifestyle',
      title: 'YouTube Premium Family',
      amount: 359,
      myShareAmount: 79,
      paymentMethodId: 'demo_card_kbank',
      note: 'หารบ้าน YouTube 5 คน (เราออกให้ก่อน)',
      recurringSourceId: 'demo_rec_yt_family',
      recurringYearMonth: yearMonth,
      splitInfo: {
        mode: 'host',
        splitMethod: 'custom',
        totalBillAmount: 359,
        totalPaidOut: 359,
        myActualShare: 79,
        participantCount: 5,
        receivables: [
          { id: `demo_rcv_${yearMonth}_yt1`, personName: 'แฟน', amount: 70, paidAmount: 70, settled: true, settledAt: baseUpdatedAt },
          { id: `demo_rcv_${yearMonth}_yt2`, personName: 'ภูมิ', amount: 70, paidAmount: 0, settled: false, note: 'รอบเดือนนี้' },
          { id: `demo_rcv_${yearMonth}_yt3`, personName: 'เอ', amount: 70, paidAmount: 0, settled: false },
          { id: `demo_rcv_${yearMonth}_yt4`, personName: 'รูมเมท', amount: 70, paidAmount: 70, settled: true, settledAt: baseUpdatedAt },
        ],
      },
    },

    // Day 6
    { date: d(6), type: 'expense', category: 'food', title: 'นม', amount: 49, paymentMethodId: 'demo_card_salary' },
    { date: d(6), type: 'expense', category: 'food', title: 'ข้าวมันไก่', amount: 50, paymentMethodId: 'demo_card_cash' },
    { date: d(6), type: 'expense', category: 'essentials', title: 'รถไปกลับมอ', amount: 70, paymentMethodId: 'demo_card_cash' },
    { date: d(6), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20, paymentMethodId: 'demo_card_cash' },

    // Day 7
    { date: d(7), type: 'expense', category: 'food', title: 'ยำแซ่บ', amount: 85, paymentMethodId: 'demo_card_salary' },
    { date: d(7), type: 'expense', category: 'food', title: 'ผลไม้สด', amount: 45, paymentMethodId: 'demo_card_cash' },

    // Day 8
    { date: d(8), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17, paymentMethodId: 'demo_card_cash' },
    {
      date: d(8),
      type: 'expense',
      category: 'food',
      title: 'ชาบูกับเพื่อน',
      amount: 1600,
      myShareAmount: 400,
      paymentMethodId: 'demo_card_kbank',
      note: 'มื้อเย็นวันเสาร์ (เราเป็น Host ออกให้ก่อน)',
      splitInfo: {
        mode: 'host',
        splitMethod: 'equal',
        totalBillAmount: 1600,
        totalPaidOut: 1600,
        myActualShare: 400,
        participantCount: 4,
        receivables: [
          { id: `demo_rcv_${yearMonth}_sb1`, personName: 'ภูมิ', amount: 400, paidAmount: 0, settled: false, note: 'รวมน้ำรีฟิล' },
          { id: `demo_rcv_${yearMonth}_sb2`, personName: 'เอ', amount: 400, paidAmount: 200, settled: false, note: 'โอนมัดจำแล้ว 200' },
          { id: `demo_rcv_${yearMonth}_sb3`, personName: 'บี', amount: 400, paidAmount: 400, settled: true, settledAt: baseUpdatedAt },
        ],
      },
    },
    { date: d(8), type: 'expense', category: 'essentials', title: 'ตัดผม', amount: 150, paymentMethodId: 'demo_card_cash' },

    // Day 10
    { date: d(10), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17 },
    { date: d(10), type: 'expense', category: 'food', title: 'ข้าวหมูกรอบ', amount: 65 },
    { date: d(10), type: 'expense', category: 'essentials', title: 'รถไปกลับมอ', amount: 70 },
    { date: d(10), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 11
    { date: d(11), type: 'expense', category: 'food', title: 'นม', amount: 49 },
    { date: d(11), type: 'expense', category: 'food', title: 'ข้าวแกง', amount: 50 },
    { date: d(11), type: 'expense', category: 'essentials', title: 'น้ำยาล้างจานและเครื่องปรุง', amount: 118 },

    // Day 12
    { date: d(12), type: 'expense', category: 'food', title: 'กาแฟ', amount: 20 },
    { date: d(12), type: 'expense', category: 'food', title: 'สเต็ก', amount: 90 },
    { date: d(12), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 13
    { date: d(13), type: 'expense', category: 'food', title: 'ก๋วยเตี๋ยวต้มยำ', amount: 55 },
    { date: d(13), type: 'expense', category: 'essentials', title: 'รถไปกลับเซ็น', amount: 70 },

    // Day 14
    { date: d(14), type: 'expense', category: 'food', title: 'นม', amount: 49 },
    { date: d(14), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17 },
    { date: d(14), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },
    { date: d(14), type: 'expense', category: 'lifestyle', title: 'ดูหนัง', amount: 220 },

    // Day 15
    { date: d(15), type: 'expense', category: 'food', title: 'บุฟเฟต์ปิ้งย่าง', amount: 399, paymentMethodId: 'demo_card_firstchoice', note: 'ฉลองปิดโปรเจกต์' },
    { date: d(15), type: 'expense', category: 'essentials', title: 'กันแดด', amount: 245, paymentMethodId: 'demo_card_kbank' },

    // Day 17
    { date: d(17), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17, paymentMethodId: 'demo_card_cash' },
    { date: d(17), type: 'expense', category: 'food', title: 'ข้าว', amount: 50, paymentMethodId: 'demo_card_cash' },
    { date: d(17), type: 'expense', category: 'food', title: 'อกไก่และไข่', amount: 120, paymentMethodId: 'demo_card_salary' },
    { date: d(17), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20, paymentMethodId: 'demo_card_cash' },

    // Day 18
    { date: d(18), type: 'expense', category: 'food', title: 'นม', amount: 49, paymentMethodId: 'demo_card_salary' },
    { date: d(18), type: 'expense', category: 'food', title: 'ผัดไทย', amount: 60, paymentMethodId: 'demo_card_cash' },
    { date: d(18), type: 'expense', category: 'essentials', title: 'รถไปกลับมอ', amount: 70, paymentMethodId: 'demo_card_cash' },

    // Day 19
    { date: d(19), type: 'expense', category: 'food', title: 'กาแฟ', amount: 20, paymentMethodId: 'demo_card_cash' },
    { date: d(19), type: 'expense', category: 'food', title: 'ข้าวผัดหมู', amount: 55, paymentMethodId: 'demo_card_cash' },
    { date: d(19), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20, paymentMethodId: 'demo_card_cash' },

    // Day 20
    { date: d(20), type: 'expense', category: 'food', title: 'ส้มตำไก่ย่าง', amount: 135, paymentMethodId: 'demo_card_salary' },
    { date: d(20), type: 'expense', category: 'essentials', title: 'ยาดมและของใช้ส่วนตัว', amount: 65, paymentMethodId: 'demo_card_cash' },

    // Day 21
    { date: d(21), type: 'expense', category: 'food', title: 'นม', amount: 49, paymentMethodId: 'demo_card_salary' },
    { date: d(21), type: 'expense', category: 'food', title: 'ข้าว', amount: 50, paymentMethodId: 'demo_card_cash' },
    { date: d(21), type: 'expense', category: 'lifestyle', title: 'ซื้อหนังสือ', amount: 285, paymentMethodId: 'demo_card_kbank' },

    // Day 22
    { date: d(22), type: 'expense', category: 'food', title: 'กาแฟ', amount: 20 },
    { date: d(22), type: 'expense', category: 'food', title: 'สเต็ก', amount: 90 },
    { date: d(22), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 24
    { date: d(24), type: 'expense', category: 'food', title: 'นม', amount: 49 },
    { date: d(24), type: 'expense', category: 'food', title: 'ข้าว', amount: 50 },
    { date: d(24), type: 'expense', category: 'essentials', title: 'รถไปกลับเซ็น', amount: 70 },

    // Day 25
    { date: d(25), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17 },
    { date: d(25), type: 'expense', category: 'food', title: 'ก๋วยเตี๋ยวเนื้อ', amount: 70 },
    { date: d(25), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 26
    { date: d(26), type: 'expense', category: 'food', title: 'ผลไม้', amount: 60 },
    { date: d(26), type: 'expense', category: 'food', title: 'ข้าวแกง', amount: 55 },

    // Day 27
    { date: d(27), type: 'expense', category: 'food', title: 'นม', amount: 49 },
    { date: d(27), type: 'expense', category: 'food', title: 'ยำวุ้นเส้น', amount: 75 },
    { date: d(27), type: 'expense', category: 'lifestyle', title: 'ยิม', amount: 20 },

    // Day 28
    { date: d(28), type: 'expense', category: 'food', title: 'กาแฟ', amount: 17 },
    { date: d(28), type: 'expense', category: 'food', title: 'ข้าว', amount: 50 },
    { date: d(28), type: 'expense', category: 'essentials', title: 'รถไปกลับมอ', amount: 70 },
  ];

  return raw.map((item, idx) => ({
    ...item,
    id: `demo_${yearMonth}_${String(idx + 1).padStart(3, '0')}`,
    myShareAmount: item.myShareAmount ?? item.amount,
    updatedAt: baseUpdatedAt,
    isDemo: true,
  }));
}

export function createDemoRecurringRules(): RecurringRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo_rec_salary',
      title: 'เงินเดือนประจำ',
      type: 'income',
      incomeKind: 'fixed',
      frequency: 'monthly',
      amount: 26500,
      category: 'income',
      dayOfMonth: 1,
      timingType: 'start_of_month',
      paymentMethodLabel: 'บัญชีเงินเดือนหลัก',
      note: 'รายได้ประจำแน่นอนทุกเดือน',
      active: true,
      updatedAt: now,
    },
    {
      id: 'demo_rec_freelance',
      title: 'งานฟรีแลนซ์ออกแบบ',
      type: 'income',
      incomeKind: 'variable',
      frequency: 'monthly',
      amount: 4200,
      category: 'income',
      dayOfMonth: 15,
      timingType: 'mid_of_month',
      paymentMethodLabel: 'PromptPay',
      note: 'แก้ไขยอดจริงได้ตามโปรเจกต์ในแต่ละเดือน',
      active: true,
      updatedAt: now,
    },
    {
      id: 'demo_rec_bonus',
      title: 'โบนัส / ค่าคอมมิชชัน',
      type: 'income',
      incomeKind: 'variable',
      frequency: 'monthly',
      amount: 8000,
      category: 'income',
      dayOfMonth: 25,
      timingType: 'end_of_month',
      note: 'เปิดสวิตช์เฉพาะเดือนที่มีโบนัสเข้า',
      active: false,
      updatedAt: now,
    },
    {
      id: 'demo_rec_utilities',
      title: 'ค่าน้ำค่าไฟ',
      type: 'expense',
      frequency: 'monthly',
      amountMode: 'variable_estimate',
      amount: 720,
      category: 'essentials',
      dayOfMonth: 1,
      timingType: 'on_payday',
      paymentMethodId: 'demo_card_salary',
      paymentMethodLabel: 'บัญชีเงินเดือนหลัก',
      note: 'ปรับยอดจริงตามบิลแต่ละเดือนได้',
      active: true,
      updatedAt: now,
      isDemo: true,
    },
    {
      id: 'demo_rec_mobile',
      title: 'เน็ตมือถือรายเดือน',
      type: 'expense',
      frequency: 'monthly',
      amount: 399,
      category: 'essentials',
      dayOfMonth: 5,
      timingType: 'specific_day',
      paymentMethodId: 'demo_card_kbank',
      paymentMethodLabel: 'KBank Shopee',
      active: true,
      updatedAt: now,
    },
    {
      id: 'demo_rec_yt_family',
      title: 'YouTube Premium Family',
      type: 'expense',
      frequency: 'monthly',
      amount: 359,
      category: 'lifestyle',
      dayOfMonth: 5,
      timingType: 'specific_day',
      paymentMethodId: 'demo_card_kbank',
      paymentMethodLabel: 'KBank Shopee',
      note: 'หารบ้าน 5 คน (เราเป็น Host)',
      splitTemplate: {
        mode: 'host',
        splitMethod: 'custom',
        totalBillAmount: 359,
        myActualShare: 79,
        participantCount: 5,
        participants: [
          { personName: 'แฟน', amount: 70 },
          { personName: 'ภูมิ', amount: 70 },
          { personName: 'เอ', amount: 70 },
          { personName: 'รูมเมท', amount: 70 },
        ],
      },
      active: true,
      updatedAt: now,
    },
    {
      id: 'demo_rec_insurance',
      title: 'ประกันชีวิตและสุขภาพรายปี',
      type: 'expense',
      frequency: 'annual',
      amount: 12000,
      category: 'essentials',
      dayOfMonth: 15,
      annualMonth: 11,
      timingType: 'annual',
      sinkingFundEnabled: true,
      paymentMethodId: 'demo_card_firstchoice',
      paymentMethodLabel: 'FirstChoice ผ่อนของ',
      note: 'เฉลี่ยกันเงินเก็บสะสมเดือนละ ฿1,000',
      active: true,
      updatedAt: now,
    },
    {
      id: 'demo_rec_car_tax',
      title: 'ต่อภาษีและ พ.ร.บ. รถยนต์',
      type: 'expense',
      frequency: 'annual',
      amount: 3600,
      category: 'essentials',
      dayOfMonth: 20,
      annualMonth: 3,
      timingType: 'annual',
      sinkingFundEnabled: true,
      paymentMethodId: 'demo_card_salary',
      paymentMethodLabel: 'บัญชีเงินเดือนหลัก',
      note: 'เฉลี่ยเก็บสะสมล่วงหน้า ฿300/เดือน',
      active: true,
      updatedAt: now,
    },
  ];
}

export function createDemoCards(): PaymentCard[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo_card_kbank',
      nickname: 'KBank Shopee',
      type: 'credit_card',
      colorTheme: 'emerald',
      color: '#059669',
      bankName: 'KBank',
      purposeNote: 'ใช้ผูก Subscription รายเดือน + ซื้อของออนไลน์ได้ Coins คืน',
      creditLimit: 50000,
      cutoffDay: 15,
      dueDay: 2,
      dueMode: 'fixed_day',
      updatedAt: now,
    },
    {
      id: 'demo_card_firstchoice',
      nickname: 'FirstChoice ผ่อนของ',
      type: 'credit_card',
      colorTheme: 'ocean',
      color: '#0284C7',
      bankName: 'Krungsri FirstChoice',
      purposeNote: 'ใช้ผ่อนสินค้า 0% และรูดเติมน้ำมันได้เครดิตเงินคืน 3%',
      creditLimit: 60000,
      cutoffDay: 20,
      dueDay: 5,
      dueMode: 'days_after_cutoff',
      dueDaysAfterCutoff: 15,
      updatedAt: now,
    },
    {
      id: 'demo_card_spaylater',
      nickname: 'SPayLater',
      type: 'paylater',
      colorTheme: 'rose_gold',
      color: '#BE123C',
      bankName: 'Shopee',
      purposeNote: 'วงเงินสำรองซื้อของออนไลน์ คุมยอดไม่เกิน ฿3,000/เดือน',
      creditLimit: 15000,
      cutoffDay: 25,
      dueDay: 10,
      dueMode: 'fixed_day',
      updatedAt: now,
    },
    {
      id: 'demo_card_salary',
      nickname: 'บัญชีกสิกร (รับเงินเดือน)',
      type: 'bank_account',
      colorTheme: 'emerald',
      color: '#059669',
      bankName: 'กสิกรไทย',
      purposeNote: 'บัญชีหลักรับเงินเดือนและเก็บเงินสำรอง',
      creditLimit: 0,
      openingBalance: 18500,
      openingBalanceDate: '2026-11-01',
      cutoffDay: 1,
      dueDay: 1,
      updatedAt: now,
    },
    {
      id: 'demo_card_scb',
      nickname: 'บัญชีไทยพาณิชย์ (ใช้จ่าย)',
      type: 'bank_account',
      colorTheme: 'violet',
      color: '#4F46E5',
      bankName: 'ไทยพาณิชย์',
      purposeNote: 'บัญชีโอนจ่ายบิลและสแกนจ่ายประจำวัน',
      creditLimit: 0,
      openingBalance: 6400,
      openingBalanceDate: '2026-11-01',
      cutoffDay: 1,
      dueDay: 1,
      updatedAt: now,
    },
    {
      id: 'demo_card_cash',
      nickname: 'เงินสดติดกระเป๋า',
      type: 'cash',
      colorTheme: 'titanium',
      color: '#475569',
      purposeNote: 'ค่าข้าว ค่ารถ วินมอเตอร์ไซค์ และร้านค้าทั่วไป',
      creditLimit: 0,
      openingBalance: 1200,
      openingBalanceDate: '2026-11-01',
      cutoffDay: 1,
      dueDay: 1,
      updatedAt: now,
    },
  ];
}

export function createDemoInstallments(): InstallmentPlan[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo_ins_macbook',
      title: 'MacBook Air M4',
      kind: 'credit_card',
      cardId: 'demo_card_firstchoice',
      category: 'lifestyle',
      principalAmount: 32900,
      interestRateMonthly: 0,
      totalAmount: 32900,
      monthlyAmount: 3290,
      totalMonths: 10,
      paidMonths: 3,
      paidYearMonths: [],
      billingDay: 20,
      startDate: '2026-08-20',
      active: true,
      note: 'ผ่อน 0% 10 เดือน สำหรับทำงาน',
      updatedAt: now,
    },
    {
      id: 'demo_ins_iphone',
      title: 'iPhone 16 Pro',
      kind: 'credit_card',
      cardId: 'demo_card_kbank',
      category: 'lifestyle',
      principalAmount: 39900,
      interestRateMonthly: 0,
      totalAmount: 39900,
      monthlyAmount: 3990,
      totalMonths: 10,
      paidMonths: 7,
      paidYearMonths: [],
      billingDay: 15,
      startDate: '2026-04-15',
      active: true,
      note: 'ใกล้ผ่อนหมดแล้ว เหลืออีกแค่ 3 งวด',
      updatedAt: now,
    },
    {
      id: 'demo_ins_airpods_split',
      title: 'AirPods Pro (หารกับแฟน)',
      kind: 'platform',
      cardId: 'demo_card_spaylater',
      methodLabel: 'SPayLater',
      category: 'lifestyle',
      principalAmount: 9000,
      interestRateMonthly: 0,
      totalAmount: 9000,
      monthlyAmount: 1500,
      totalMonths: 6,
      paidMonths: 2,
      paidYearMonths: [],
      billingDay: 25,
      startDate: '2026-09-25',
      active: true,
      note: 'ผ่อน 0% 6 เดือน หารครึ่งคนละ ฿750',
      splitTemplate: {
        mode: 'host',
        splitMethod: 'equal',
        totalBillAmount: 1500,
        myActualShare: 750,
        participantCount: 2,
        participants: [{ personName: 'แฟน', amount: 750, note: 'หารครึ่งค่างวด' }],
      },
      updatedAt: now,
    },
    {
      id: 'demo_ins_ev_bike',
      title: 'ผ่อนมอเตอร์ไซค์ไฟฟ้า',
      kind: 'asset_loan',
      methodLabel: 'กรุงศรี ออโต้',
      category: 'essentials',
      principalAmount: 65000,
      interestRateMonthly: 0.45,
      totalAmount: 72000,
      monthlyAmount: 3000,
      totalMonths: 24,
      paidMonths: 10,
      paidYearMonths: [],
      billingDay: 5,
      startDate: '2026-01-05',
      active: true,
      note: 'ตัดบัญชีอัตโนมัติทุกวันที่ 5',
      updatedAt: now,
    },
  ];
}

export function createDemoSavingsGoals(): SavingsGoal[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo_goal_emergency',
      title: 'เงินสำรองฉุกเฉิน 6 เดือน',
      targetAmount: 100000,
      currentAmount: 42000,
      monthlyLockAmount: 3000,
      targetDate: '2027-12-31',
      color: '#10B981',
      active: true,
      note: 'กันไว้อุ่นใจเผื่อเหตุฉุกเฉิน ห้ามแตะเด็ดขาด',
      updatedAt: now,
    },
    {
      id: 'demo_goal_year_end_trip',
      title: 'เก็บเที่ยวปลายปี (ญี่ปุ่น / เชียงใหม่)',
      targetAmount: 24000,
      currentAmount: 10000,
      monthlyLockAmount: 2000,
      targetDate: '2027-06-30',
      color: '#0284C7',
      active: true,
      note: 'แยกกระปุกเที่ยวไว้ชัดเจน จะได้เที่ยวแบบไม่เครียด',
      updatedAt: now,
    },
  ];
}

export function createDemoPlannedExpenses(
  baseYearMonth = getCurrentYearMonth()
): PlannedExpense[] {
  const now = new Date().toISOString();
  const mPlus1 = shiftYearMonth(baseYearMonth, 1);
  const mPlus2 = shiftYearMonth(baseYearMonth, 2);
  const mPlus3 = shiftYearMonth(baseYearMonth, 3);
  const mPlus5 = shiftYearMonth(baseYearMonth, 5);

  return [
    {
      id: 'demo_plan_chiangmai',
      title: 'ทริปเชียงใหม่รับลมหนาว',
      type: 'expense',
      amount: 8000,
      category: 'lifestyle',
      targetDate: `${mPlus1}-15`,
      paymentMethodId: 'demo_card_kbank',
      paymentMode: 'cash',
      installmentMonths: 1,
      enabled: true,
      note: 'ค่าตั๋วเครื่องบิน + ที่พัก + ค่ากิน (ลองปิดสวิตช์เพื่อจำลองไม่ไป)',
      completed: false,
      updatedAt: now,
    },
    {
      id: 'demo_plan_bonus',
      title: 'โบนัสคาดการณ์ประจำปี',
      type: 'income',
      amount: 30000,
      category: 'income',
      targetDate: `${mPlus2}-25`,
      paymentMethodId: 'demo_card_salary',
      paymentMode: 'cash',
      enabled: true,
      note: 'คาดการณ์โบนัสปลายปี (ปรับเปิด/ปิดจำลองได้)',
      completed: false,
      updatedAt: now,
    },
    {
      id: 'demo_plan_ergo_chair',
      title: 'เก้าอี้ทำงาน Ergonomic (ลองจำลองผ่อน 0%)',
      type: 'expense',
      amount: 15000,
      category: 'lifestyle',
      targetDate: `${mPlus3}-10`,
      paymentMethodId: 'demo_card_firstchoice',
      paymentMode: 'installment',
      installmentMonths: 10,
      enabled: true,
      note: 'ลองสลับ "จ่ายสด vs ผ่อน 0% 10 เดือน" เพื่อเทียบผลกระทบกระแสเงินสด',
      completed: false,
      updatedAt: now,
    },
    {
      id: 'demo_plan_insurance_tuition',
      title: 'ซื้อประกันเสริม / คอร์สอัปสกิล',
      type: 'expense',
      amount: 18000,
      category: 'essentials',
      targetDate: `${mPlus5}-05`,
      paymentMethodId: 'demo_card_salary',
      paymentMode: 'cash',
      installmentMonths: 1,
      enabled: true,
      note: 'แผนรายจ่ายก้อนใหญ่ล่วงหน้า เตรียมกันเงินไว้ตั้งแต่เนิ่นๆ',
      completed: false,
      updatedAt: now,
    },
  ];
}

