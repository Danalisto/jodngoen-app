import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  GraduationCap,
  Laptop,
  Lock,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  CardColorTheme,
  CategoryConfig,
  LifeStage,
  PaydayRule,
  PaymentCard,
  PrimaryIncomeSource,
  RecurringAmountMode,
  RecurringFrequency,
  TrackingStartMode,
  UserProfile,
} from '../types/finance';
import { AppThemeId } from '../types/sync';
import {
  OnboardingBillInput,
  OnboardingCardInput,
  OnboardingDepositAccountInput,
  OnboardingInstallmentInput,
  OnboardingPayload,
} from '../hooks/useFinanceStore';
import { formatBaht, generateId, getCurrentYearMonth, roundSatang } from '../utils/format';
import { APP_THEMES } from './ThemePickerBar';
import { formatShortThaiYM, resolveMultiMonthSchedule } from '../engines/recurringEngine';

interface OnboardingWizardProps {
  isOpen: boolean;
  isRevisit: boolean;
  initialProfile: UserProfile;
  existingCards?: PaymentCard[];
  categories: CategoryConfig[];
  themeId?: AppThemeId;
  darkMode?: boolean;
  onSelectTheme?: (themeId: AppThemeId) => void;
  onToggleDarkMode?: () => void;
  onOpenAuthModal?: () => void;
  onComplete: (payload: OnboardingPayload) => void;
  onSkipWithDemo: () => void;
  onCloseRevisit?: () => void;
}

const BANK_QUICK_PRESETS: Array<{
  bankName: string;
  nickname: string;
  type: 'bank_account' | 'debit_wallet' | 'cash';
  colorTheme: CardColorTheme;
}> = [
  { bankName: 'กสิกรไทย', nickname: 'บัญชีกสิกรไทย', type: 'bank_account', colorTheme: 'emerald' },
  { bankName: 'ไทยพาณิชย์', nickname: 'บัญชีไทยพาณิชย์', type: 'bank_account', colorTheme: 'violet' },
  { bankName: 'กรุงไทย', nickname: 'บัญชีกรุงไทย', type: 'bank_account', colorTheme: 'ocean' },
  { bankName: 'กรุงเทพ', nickname: 'บัญชีกรุงเทพ', type: 'bank_account', colorTheme: 'obsidian' },
  { bankName: 'กรุงศรี', nickname: 'บัญชีกรุงศรี', type: 'bank_account', colorTheme: 'rose_gold' },
  { bankName: 'ทีทีบี', nickname: 'บัญชีทีทีบี', type: 'bank_account', colorTheme: 'titanium' },
  { bankName: 'TrueMoney', nickname: 'TrueMoney Wallet', type: 'debit_wallet', colorTheme: 'rose_gold' },
  { bankName: 'เงินสด', nickname: 'เงินสดติดตัว', type: 'cash', colorTheme: 'titanium' },
];

const LIFE_STAGE_PRESETS: Record<
  LifeStage,
  {
    label: string;
    incomeTitle: string;
    defaultIncome: number;
    paydayRule: PaydayRule;
    defaultSavings: number;
    icon: typeof Briefcase;
  }
> = {
  student: {
    label: 'นักศึกษา',
    incomeTitle: 'ค่าขนมรายเดือน',
    defaultIncome: 12000,
    paydayRule: 'start_of_month',
    defaultSavings: 2000,
    icon: GraduationCap,
  },
  salaried: {
    label: 'พนักงานประจำ',
    incomeTitle: 'เงินเดือนประจำ',
    defaultIncome: 32000,
    paydayRule: 'end_of_month',
    defaultSavings: 6000,
    icon: Briefcase,
  },
  freelance: {
    label: 'ฟรีแลนซ์',
    incomeTitle: 'รายได้ฟรีแลนซ์เฉลี่ย',
    defaultIncome: 35000,
    paydayRule: 'flexible_unknown',
    defaultSavings: 7000,
    icon: Laptop,
  },
  business_owner: {
    label: 'ธุรกิจส่วนตัว',
    incomeTitle: 'เงินเดือนจ่ายตัวเอง',
    defaultIncome: 50000,
    paydayRule: 'start_of_month',
    defaultSavings: 10000,
    icon: Building2,
  },
};

const PAYDAY_OPTIONS: Array<{ id: PaydayRule; label: string }> = [
  { id: 'start_of_month', label: 'ต้นเดือน' },
  { id: 'mid_of_month', label: 'กลางเดือน' },
  { id: 'end_of_month', label: 'สิ้นเดือน' },
  { id: 'specific_day', label: 'ระบุวันที่' },
  { id: 'flexible_unknown', label: 'ไม่แน่นอน' },
];

const STREAMING_CHIPS: Array<{ title: string; amount: number; category: string }> = [
  { title: 'YouTube Premium', amount: 179, category: 'entertainment' },
  { title: 'Netflix', amount: 169, category: 'entertainment' },
  { title: 'Spotify', amount: 139, category: 'entertainment' },
  { title: 'iCloud+', amount: 35, category: 'essentials' },
  { title: 'Disney+ Hotstar', amount: 199, category: 'entertainment' },
  { title: 'ChatGPT Plus', amount: 700, category: 'essentials' },
];

const GOAL_CHIPS = [
  'เงินสำรอง 6 เดือน',
  'ทริปเที่ยว',
  'ปิดผ่อนให้หมด',
  'ลงทุนระยะยาว',
  'ดาวน์บ้าน/รถ',
  'ซื้อของขวัญให้ตัวเอง',
];

function getNextYearMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

interface EditableBill extends OnboardingBillInput {
  id: string;
  enabled: boolean;
}

function createDefaultBills(defaultCatId: string): EditableBill[] {
  return [
    {
      id: 'bill_rent',
      title: 'ค่าเช่าห้อง / ผ่อนบ้าน',
      amount: 6500,
      category: defaultCatId,
      dayOfMonth: 1,
      frequency: 'monthly',
      amountMode: 'fixed',
      enabled: true,
    },
    {
      id: 'bill_elec',
      title: 'ค่าน้ำ + ค่าไฟ',
      amount: 1500,
      category: defaultCatId,
      dayOfMonth: 18,
      frequency: 'monthly',
      amountMode: 'variable_estimate',
      enabled: true,
    },
    {
      id: 'bill_mobile',
      title: 'ค่าเน็ตมือถือ / เน็ตบ้าน',
      amount: 599,
      category: defaultCatId,
      dayOfMonth: 10,
      frequency: 'monthly',
      amountMode: 'fixed',
      enabled: true,
    },
  ];
}

export function OnboardingWizard({
  isOpen,
  isRevisit,
  initialProfile,
  existingCards = [],
  categories,
  themeId = 'minimal',
  darkMode = false,
  onSelectTheme,
  onToggleDarkMode,
  onOpenAuthModal,
  onComplete,
  onSkipWithDemo,
  onCloseRevisit,
}: OnboardingWizardProps) {
  const currentYM = useMemo(() => getCurrentYearMonth(), []);
  const nextYM = useMemo(() => getNextYearMonth(currentYM), [currentYM]);
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.id !== 'income' && c.type === 'expense'),
    [categories]
  );
  const defaultBillCategory = useMemo(() => {
    const ess = expenseCategories.find((c) => c.id === 'essentials');
    return ess?.id ?? expenseCategories[0]?.id ?? 'essentials';
  }, [expenseCategories]);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(initialProfile.name || '');
  const [lifeStage, setLifeStage] = useState<LifeStage>(initialProfile.lifeStage || 'salaried');
  const [trackingStartMode, setTrackingStartMode] = useState<TrackingStartMode>(
    initialProfile.trackingStartMode || 'full_current_month'
  );
  const [midMonthBalance, setMidMonthBalance] = useState<string>(
    initialProfile.midMonthCatchupBalance ? String(initialProfile.midMonthCatchupBalance) : ''
  );

  // Step 1: Bank / Wallet Deposit Accounts ("ยอดยกมา")
  const [depositAccounts, setDepositAccounts] = useState<OnboardingDepositAccountInput[]>(() => {
    const existingDeposits = existingCards.filter(
      (c) => c.type === 'bank_account' || c.type === 'debit_wallet' || c.type === 'cash'
    );
    if (existingDeposits.length > 0) {
      return existingDeposits.map((c) => ({
        id: c.id,
        nickname: c.nickname,
        bankName: c.bankName,
        type: c.type as 'bank_account' | 'debit_wallet' | 'cash',
        openingBalance: c.openingBalance ?? 0,
        colorTheme: c.colorTheme,
      }));
    }
    return [
      {
        id: 'acc_primary',
        nickname: 'บัญชีหลัก (รับเงินเดือน)',
        bankName: 'กสิกรไทย',
        type: 'bank_account',
        openingBalance: 0,
        colorTheme: 'emerald',
      },
    ];
  });

  // Step 1: Primary Incomes
  const [incomes, setIncomes] = useState<PrimaryIncomeSource[]>(() =>
    initialProfile.primaryIncomes && initialProfile.primaryIncomes.length > 0
      ? initialProfile.primaryIncomes
      : [
          {
            id: generateId('inc'),
            title: initialProfile.primaryIncomeTitle || 'เงินเดือนประจำ',
            amount: initialProfile.primaryMonthlyIncome || 32000,
            paydayRule: initialProfile.paydayRule || 'end_of_month',
            paydayDay: initialProfile.paydayDay || 25,
            targetAccountId: 'acc_primary',
            receivedThisMonth: false,
          },
        ]
  );
  const [seedCurrentMonthIncome, setSeedCurrentMonthIncome] = useState(true);

  // Step 2: Fixed Bills + Collapsible Cards/Installments
  const [bills, setBills] = useState<EditableBill[]>(() => createDefaultBills(defaultBillCategory));
  const [envelopesEnabled, setEnvelopesEnabled] = useState(false);
  const [cardsOpen, setCardsOpen] = useState(false);
  const [cards, setCards] = useState<OnboardingCardInput[]>([]);
  const [installments, setInstallments] = useState<OnboardingInstallmentInput[]>([]);

  // Step 3: Goals, Monthly Savings Target & Theme
  const [primaryGoals, setPrimaryGoals] = useState<string[]>(
    initialProfile.primaryGoals?.length ? initialProfile.primaryGoals : ['เงินสำรอง 6 เดือน']
  );
  const [monthlySavingsTarget, setMonthlySavingsTarget] = useState<number>(
    initialProfile.monthlySavingsTarget || 6000
  );
  const [selectedTheme, setSelectedTheme] = useState<AppThemeId>(themeId);

  // Keep latest initial props in a ref so only `[isOpen]` controls wizard reset
  const latestInitRef = useRef({
    initialProfile,
    existingCards,
    isRevisit,
    themeId,
    defaultBillCategory,
  });
  latestInitRef.current = {
    initialProfile,
    existingCards,
    isRevisit,
    themeId,
    defaultBillCategory,
  };

  useEffect(() => {
    if (!isOpen) return;
    const {
      initialProfile: prof,
      existingCards: curCards,
      isRevisit: revisit,
      themeId: curTheme,
      defaultBillCategory: billCat,
    } = latestInitRef.current;

    setStep(1);
    setSelectedTheme(curTheme);
    setCardsOpen(false);
    if (revisit) {
      setName(prof.name || '');
      setLifeStage(prof.lifeStage || 'salaried');
      setTrackingStartMode(prof.trackingStartMode || 'full_current_month');
      setMidMonthBalance(prof.midMonthCatchupBalance ? String(prof.midMonthCatchupBalance) : '');
      const existingDeposits = curCards.filter(
        (c) => c.type === 'bank_account' || c.type === 'debit_wallet' || c.type === 'cash'
      );
      if (existingDeposits.length > 0) {
        setDepositAccounts(
          existingDeposits.map((c) => ({
            id: c.id,
            nickname: c.nickname,
            bankName: c.bankName,
            type: c.type as 'bank_account' | 'debit_wallet' | 'cash',
            openingBalance: c.openingBalance ?? 0,
            colorTheme: c.colorTheme,
          }))
        );
      }
      if (prof.primaryIncomes?.length) {
        setIncomes(prof.primaryIncomes);
      } else {
        setIncomes([
          {
            id: generateId('inc'),
            title: prof.primaryIncomeTitle || 'เงินเดือนประจำ',
            amount: prof.primaryMonthlyIncome || 32000,
            paydayRule: prof.paydayRule || 'end_of_month',
            paydayDay: prof.paydayDay || 25,
            targetAccountId: existingDeposits[0]?.id,
          },
        ]);
      }
      setPrimaryGoals(prof.primaryGoals?.length ? prof.primaryGoals : ['เงินสำรอง 6 เดือน']);
      setMonthlySavingsTarget(prof.monthlySavingsTarget || 0);
      setEnvelopesEnabled(Boolean(prof.envelopesEnabled));
    } else {
      setBills(createDefaultBills(billCat));
    }
  }, [isOpen]);

  const totalPrimaryIncome = useMemo(
    () => roundSatang(incomes.reduce((s, inc) => s + (Number(inc.amount) || 0), 0)),
    [incomes]
  );

  const totalDepositOpeningBalance = useMemo(
    () => roundSatang(depositAccounts.reduce((s, a) => s + Math.max(0, Number(a.openingBalance) || 0), 0)),
    [depositAccounts]
  );

  const pendingIncomeThisMonth = useMemo(
    () =>
      roundSatang(
        incomes
          .filter((inc) => inc.receivedThisMonth === false)
          .reduce((s, inc) => s + (Number(inc.amount) || 0), 0)
      ),
    [incomes]
  );

  const monthlyBillsCommitment = useMemo(() => {
    return roundSatang(
      bills
        .filter((b) => b.enabled && b.amount > 0)
        .reduce((sum, b) => {
          if (b.frequency === 'annual') {
            return sum + (b.sinkingFundEnabled !== false ? b.amount / 12 : 0);
          }
          if (b.frequency === 'every_n_months') {
            const iv = Math.max(2, b.intervalMonths || 2);
            return sum + (b.sinkingFundEnabled !== false ? b.amount / iv : 0);
          }
          return sum + b.amount;
        }, 0)
    );
  }, [bills]);

  const unpaidBillsCommitmentThisMonth = useMemo(() => {
    return roundSatang(
      bills
        .filter((b) => b.enabled && b.amount > 0 && !b.alreadyPaidThisMonth)
        .reduce((sum, b) => {
          if (b.frequency === 'annual') {
            return sum + (b.sinkingFundEnabled !== false ? b.amount / 12 : 0);
          }
          if (b.frequency === 'every_n_months') {
            const iv = Math.max(2, b.intervalMonths || 2);
            return sum + (b.sinkingFundEnabled !== false ? b.amount / iv : 0);
          }
          return sum + b.amount;
        }, 0)
    );
  }, [bills]);

  const monthlyInstallmentCommitment = useMemo(
    () => roundSatang(installments.reduce((s, ins) => s + (Number(ins.monthlyInstallment) || 0), 0)),
    [installments]
  );

  const estimatedDailySafe = useMemo(() => {
    const hasCarryoverPool =
      totalDepositOpeningBalance > 0 ||
      incomes.some((inc) => inc.receivedThisMonth === true) ||
      (trackingStartMode === 'mid_month_catchup' && Number(midMonthBalance) > 0);

    const carryoverCash =
      totalDepositOpeningBalance > 0
        ? totalDepositOpeningBalance
        : trackingStartMode === 'mid_month_catchup'
          ? Number(midMonthBalance) || 0
          : 0;

    const basePool = hasCarryoverPool
      ? carryoverCash + pendingIncomeThisMonth
      : totalPrimaryIncome;

    const billsToDeduct = hasCarryoverPool
      ? unpaidBillsCommitmentThisMonth
      : monthlyBillsCommitment;

    const remaining = Math.max(
      0,
      basePool - billsToDeduct - monthlyInstallmentCommitment - monthlySavingsTarget
    );
    const today = new Date();
    const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const divisor =
      trackingStartMode === 'start_next_month'
        ? 30
        : hasCarryoverPool
          ? Math.max(1, daysInMonth - today.getDate() + 1)
          : Math.max(1, daysInMonth - today.getDate() + 1);
    return Math.round(remaining / divisor);
  }, [
    trackingStartMode,
    midMonthBalance,
    totalDepositOpeningBalance,
    pendingIncomeThisMonth,
    incomes,
    totalPrimaryIncome,
    unpaidBillsCommitmentThisMonth,
    monthlyBillsCommitment,
    monthlyInstallmentCommitment,
    monthlySavingsTarget,
  ]);

  if (!isOpen) return null;

  const handleSelectLifeStage = (stage: LifeStage) => {
    setLifeStage(stage);
    const preset = LIFE_STAGE_PRESETS[stage];
    if (!isRevisit && incomes.length === 1) {
      setIncomes([
        {
          ...incomes[0],
          title: preset.incomeTitle,
          amount: preset.defaultIncome,
          paydayRule: preset.paydayRule,
        },
      ]);
      setMonthlySavingsTarget(preset.defaultSavings);
    }
  };

  const addIncomeSource = () => {
    setIncomes((prev) => [
      ...prev,
      {
        id: generateId('inc'),
        title: `รายรับที่ ${prev.length + 1}`,
        amount: 5000,
        paydayRule: 'flexible_unknown',
        targetAccountId: depositAccounts[0]?.id,
        receivedThisMonth: false,
      },
    ]);
  };

  const addDepositAccount = (preset?: (typeof BANK_QUICK_PRESETS)[number]) => {
    const nextId = generateId('acc');
    setDepositAccounts((prev) => [
      ...prev,
      {
        id: nextId,
        nickname: preset?.nickname || `บัญชีที่ ${prev.length + 1}`,
        bankName: preset?.bankName || '',
        type: preset?.type || 'bank_account',
        openingBalance: 0,
        colorTheme: preset?.colorTheme || 'ocean',
      },
    ]);
  };

  const resolveChipCategory = (preferred: string) =>
    expenseCategories.some((c) => c.id === preferred) ? preferred : defaultBillCategory;

  const toggleStreamingChip = (chip: { title: string; amount: number; category: string }) => {
    setBills((prev) => {
      const exists = prev.find((b) => b.title.toLowerCase() === chip.title.toLowerCase());
      if (exists) {
        return prev.filter((b) => b.id !== exists.id);
      }
      return [
        ...prev,
        {
          id: generateId('bill'),
          title: chip.title,
          amount: chip.amount,
          category: resolveChipCategory(chip.category),
          dayOfMonth: 15,
          frequency: 'monthly',
          amountMode: 'fixed',
          enabled: true,
        },
      ];
    });
  };

  const addCustomBill = () => {
    setBills((prev) => [
      ...prev,
      {
        id: generateId('bill'),
        title: 'บิลประจำใหม่',
        amount: 500,
        category: defaultBillCategory,
        dayOfMonth: 1,
        frequency: 'monthly',
        amountMode: 'fixed',
        enabled: true,
      },
    ]);
  };

  const handleFinish = () => {
    const validIncomes = incomes
      .map((i) => ({
        ...i,
        title: i.title.trim() || 'รายรับหลัก',
        amount: Math.max(0, Number(i.amount) || 0),
      }))
      .filter((i) => i.amount > 0);
    const lead = validIncomes[0];
    const activeBills = bills.filter((b) => b.enabled && b.title.trim() && b.amount > 0);

    const validDepositAccounts = depositAccounts
      .map((a) => ({
        ...a,
        nickname: a.nickname.trim() || a.bankName?.trim() || 'บัญชีหลัก',
        openingBalance: Math.max(0, Number(a.openingBalance) || 0),
      }))
      .filter((a) => a.nickname.trim().length > 0);

    const hasExplicitAccounts = validDepositAccounts.some((a) => a.openingBalance > 0);
    const effectiveStartMode: TrackingStartMode =
      trackingStartMode === 'start_next_month'
        ? 'start_next_month'
        : hasExplicitAccounts || validIncomes.some((i) => i.receivedThisMonth === true)
          ? 'mid_month_catchup'
          : trackingStartMode;

    onComplete({
      name: name.trim() || '',
      lifeStage,
      financialStatusMood: initialProfile.financialStatusMood || 'paycheck_to_paycheck',
      primaryGoals,
      trackingStartMode: effectiveStartMode,
      scheduledStartYearMonth: effectiveStartMode === 'start_next_month' ? nextYM : undefined,
      midMonthCatchupBalance: hasExplicitAccounts
        ? totalDepositOpeningBalance
        : effectiveStartMode === 'mid_month_catchup'
          ? Number(midMonthBalance) || 0
          : undefined,
      primaryIncomeTitle: lead?.title || 'เงินเดือนประจำ',
      primaryMonthlyIncome: totalPrimaryIncome,
      primaryIncomes: validIncomes,
      paydayRule: lead?.paydayRule || 'end_of_month',
      paydayDay: lead?.paydayDay,
      variableIncomeTags: initialProfile.variableIncomeTags || [],
      variableIncomeThisMonth: 0,
      fixedBills: activeBills,
      envelopeBudgets: {},
      envelopesEnabled,
      monthlySavingsTarget: Math.max(0, monthlySavingsTarget),
      seedCurrentMonthIncome:
        !hasExplicitAccounts &&
        validIncomes.every((i) => i.receivedThisMonth !== true) &&
        seedCurrentMonthIncome,
      openCloudSyncAfter: false,
      depositAccounts: validDepositAccounts,
      cards: cards.filter((c) => c.name.trim()),
      installments: installments.filter((i) => i.title.trim() && i.monthlyInstallment > 0),
      themeId: selectedTheme,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        className="w-full max-w-xl bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-3xl border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]"
      >
        {/* Top Progress Header */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100 dark:border-zinc-800/80 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100 truncate">
                {isRevisit ? 'แก้ไขข้อมูลพื้นฐาน' : 'ตั้งค่าเริ่มต้น'}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 mt-2">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={`h-1.5 rounded-full transition-all ${
                    n === step
                      ? 'w-10 bg-emerald-500'
                      : n < step
                        ? 'w-5 bg-emerald-300 dark:bg-emerald-700'
                        : 'w-5 bg-slate-200 dark:bg-zinc-800'
                  }`}
                />
              ))}
              <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 ml-1.5">
                {step} / 3
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isRevisit && onOpenAuthModal && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 px-2.5 py-1.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 inline-flex items-center gap-1 transition-colors"
              >
                <UserCheck className="w-3.5 h-3.5" />
                เข้าสู่ระบบ
              </button>
            )}
            {!isRevisit && (
              <button
                type="button"
                onClick={onSkipWithDemo}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 px-2.5 py-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
              >
                ลองตัวอย่าง
              </button>
            )}
            {isRevisit && onCloseRevisit && (
              <button
                type="button"
                onClick={onCloseRevisit}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
                aria-label="ปิด"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Returning User Login Banner (Device 2 Quick Pull) */}
        {!isRevisit && onOpenAuthModal && (
          <div className="px-4 sm:px-5 py-2.5 bg-emerald-50/80 dark:bg-emerald-950/35 border-b border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-between gap-2">
            <div className="min-w-0 text-xs text-emerald-950 dark:text-emerald-200">
              <span className="font-bold">มีบัญชีอยู่แล้วจากเครื่องอื่น?</span>{' '}
              <span className="text-emerald-800 dark:text-emerald-300">
                เข้าสู่ระบบเพื่อดึงข้อมูลเดิมมาใช้ได้ทันที
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="shrink-0 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap transition-colors"
            >
              ฉันมีบัญชีแล้ว
            </button>
          </div>
        )}

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          <AnimatePresence mode="wait">
            {/* STEP 1: Name, Lifestyle, Primary Income & Start Mode */}
            {step === 1 && (
              <motion.div
                key="step1"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-4"
              >
                {/* Name */}
                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200 mb-1.5">
                    ชื่อเรียกของคุณ
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="เช่น มิ้นท์, บอส, พีช"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Lifestyle 2x2 */}
                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200 mb-1.5">
                    รูปแบบงาน
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(LIFE_STAGE_PRESETS) as LifeStage[]).map((key) => {
                      const item = LIFE_STAGE_PRESETS[key];
                      const Icon = item.icon;
                      const active = lifeStage === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectLifeStage(key)}
                          className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                            active
                              ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10 ring-1 ring-emerald-500/30'
                              : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                            {item.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Bank Accounts & Real Carryover Balances ("ยอดยกมา") */}
                <div className="p-3.5 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <Wallet className="w-4 h-4 text-emerald-600" />
                        <span>บัญชีที่ใช้ & ยอดเงินเหลือจริงตอนนี้ (ยอดยกมา)</span>
                      </label>
                      <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                        เริ่มใช้วันไหนของเดือนก็ได้ แค่กรอกยอดที่เหลือจริงในแต่ละบัญชี ระบบจะยกยอดมาคำนวณต่อทันทีโดยไม่นับซ้ำ
                      </p>
                    </div>
                  </div>

                  {/* Quick Add Bank Chips */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {BANK_QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.bankName}
                        type="button"
                        onClick={() => addDepositAccount(preset)}
                        className="shrink-0 h-7 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:border-emerald-500 transition-colors"
                      >
                        + {preset.bankName}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {depositAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={acc.nickname}
                            onChange={(e) =>
                              setDepositAccounts((prev) =>
                                prev.map((x) =>
                                  x.id === acc.id ? { ...x, nickname: e.target.value } : x
                                )
                              )
                            }
                            placeholder="ชื่อบัญชี เช่น กสิกรเงินเดือน"
                            className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-base sm:text-xs font-semibold text-slate-900 dark:text-zinc-100"
                          />
                          <div className="relative w-32 sm:w-36 shrink-0">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                              ฿
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={acc.openingBalance || ''}
                              onChange={(e) =>
                                setDepositAccounts((prev) =>
                                  prev.map((x) =>
                                    x.id === acc.id
                                      ? {
                                          ...x,
                                          openingBalance: Math.max(0, Number(e.target.value) || 0),
                                        }
                                      : x
                                  )
                                )
                              }
                              placeholder="ยอดตอนนี้"
                              className="w-full h-9 pl-6 pr-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 text-base sm:text-xs font-bold text-right text-emerald-700 dark:text-emerald-300 tabular-nums"
                            />
                          </div>
                          {depositAccounts.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDepositAccounts((prev) => prev.filter((x) => x.id !== acc.id))
                              }
                              className="w-8 h-8 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center shrink-0"
                              aria-label="ลบบัญชี"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <button
                      type="button"
                      onClick={() => addDepositAccount()}
                      className="font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      เพิ่มบัญชีอื่น
                    </button>
                    <span className="font-bold text-slate-800 dark:text-zinc-200 tabular-nums">
                      ยอดยกมารวม: {formatBaht(totalDepositOpeningBalance)}
                    </span>
                  </div>
                </div>

                {/* Primary Income(s) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                      รายรับหลักต่อเดือน
                    </label>
                    <button
                      type="button"
                      onClick={addIncomeSource}
                      className="h-8 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      เพิ่มช่องทาง
                    </button>
                  </div>

                  {incomes.map((inc) => (
                    <div
                      key={inc.id}
                      className="p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 space-y-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={inc.title}
                          onChange={(e) =>
                            setIncomes((prev) =>
                              prev.map((x) =>
                                x.id === inc.id ? { ...x, title: e.target.value } : x
                              )
                            )
                          }
                          placeholder="เช่น เงินเดือน"
                          className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm"
                        />
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={inc.amount || ''}
                          onChange={(e) =>
                            setIncomes((prev) =>
                              prev.map((x) =>
                                x.id === inc.id
                                  ? { ...x, amount: Number(e.target.value) || 0 }
                                  : x
                              )
                            )
                          }
                          placeholder="0"
                          className="w-28 sm:w-32 h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold text-right text-emerald-700 dark:text-emerald-400 tabular-nums"
                        />
                        {incomes.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setIncomes((prev) => prev.filter((x) => x.id !== inc.id))
                            }
                            className="h-10 w-9 rounded-xl border border-rose-200 dark:border-rose-900/50 text-rose-500 flex items-center justify-center shrink-0"
                            aria-label="ลบรายรับ"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {PAYDAY_OPTIONS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setIncomes((prev) =>
                                prev.map((x) =>
                                  x.id === inc.id ? { ...x, paydayRule: p.id } : x
                                )
                              )
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              inc.paydayRule === p.id
                                ? 'border-emerald-500 bg-emerald-600 text-white'
                                : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                        {inc.paydayRule === 'specific_day' && (
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={inc.paydayDay === 0 ? '' : (inc.paydayDay ?? 25)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const parsed = raw === '' ? 0 : parseInt(raw, 10);
                              if (raw !== '' && Number.isNaN(parsed)) return;
                              setIncomes((prev) =>
                                prev.map((x) =>
                                  x.id === inc.id
                                    ? {
                                        ...x,
                                        paydayDay: raw === '' ? 0 : Math.min(31, Math.max(0, parsed)),
                                      }
                                    : x
                                )
                              );
                            }}
                            onBlur={() =>
                              setIncomes((prev) =>
                                prev.map((x) =>
                                  x.id === inc.id
                                    ? {
                                        ...x,
                                        paydayDay: Math.min(31, Math.max(1, x.paydayDay || 1)),
                                      }
                                    : x
                                )
                              )
                            }
                            className="w-16 h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm text-center"
                          />
                        )}
                      </div>

                      {/* Target Account + Received This Month Status */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200/70 dark:border-zinc-800">
                        <div className="space-y-1">
                          <span className="text-xs text-slate-500 dark:text-zinc-400">
                            เข้าบัญชีไหน
                          </span>
                          <select
                            value={inc.targetAccountId || ''}
                            onChange={(e) =>
                              setIncomes((prev) =>
                                prev.map((x) =>
                                  x.id === inc.id
                                    ? { ...x, targetAccountId: e.target.value || undefined }
                                    : x
                                )
                              )
                            }
                            className="w-full h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs font-medium text-slate-900 dark:text-zinc-100"
                          >
                            <option value="">ไม่ระบุบัญชี</option>
                            {depositAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.nickname}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <span className="text-xs text-slate-500 dark:text-zinc-400">
                            ของเดือนนี้ได้รับหรือยัง?
                          </span>
                          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-200/70 dark:bg-zinc-800">
                            <button
                              type="button"
                              onClick={() =>
                                setIncomes((prev) =>
                                  prev.map((x) =>
                                    x.id === inc.id ? { ...x, receivedThisMonth: true } : x
                                  )
                                )
                              }
                              className={`h-8 px-2 rounded-lg text-xs font-semibold transition-colors ${
                                inc.receivedThisMonth === true
                                  ? 'bg-emerald-600 text-white shadow-xs'
                                  : 'text-slate-600 dark:text-zinc-300'
                              }`}
                            >
                              ได้รับแล้ว
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setIncomes((prev) =>
                                  prev.map((x) =>
                                    x.id === inc.id ? { ...x, receivedThisMonth: false } : x
                                  )
                                )
                              }
                              className={`h-8 px-2 rounded-lg text-xs font-semibold transition-colors ${
                                inc.receivedThisMonth !== true
                                  ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                                  : 'text-slate-600 dark:text-zinc-300'
                              }`}
                            >
                              ยังไม่ได้รับ
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Start Mode (Compact Option to Defer Until Next Month) */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-zinc-200">
                    <CalendarClock className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>เริ่มวางแผนงบตั้งแต่</span>
                  </div>
                  <div className="inline-flex p-0.5 rounded-xl bg-slate-200/70 dark:bg-zinc-800">
                    <button
                      type="button"
                      onClick={() => setTrackingStartMode('full_current_month')}
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold ${
                        trackingStartMode !== 'start_next_month'
                          ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      วันนี้เลย
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrackingStartMode('start_next_month')}
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold ${
                        trackingStartMode === 'start_next_month'
                          ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      เดือนหน้า ({formatShortThaiYM(nextYM)})
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STEP 2: Fixed Bills & Optional Cards/Installments Accordion */}
            {step === 2 && (
              <motion.div
                key="step2"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                    บิลประจำ
                  </h3>
                  <button
                    type="button"
                    onClick={addCustomBill}
                    className="h-8 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่มบิล
                  </button>
                </div>

                {/* Streaming quick-toggle chips */}
                <div className="flex flex-wrap gap-1.5">
                  {STREAMING_CHIPS.map((chip) => {
                    const active = bills.some(
                      (b) => b.title.toLowerCase() === chip.title.toLowerCase()
                    );
                    return (
                      <button
                        key={chip.title}
                        type="button"
                        onClick={() => toggleStreamingChip(chip)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                          active
                            ? 'border-violet-500 bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300'
                            : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {chip.title} ฿{chip.amount}
                      </button>
                    );
                  })}
                </div>

                {/* 2-Row Mobile-Safe Bill Cards */}
                <div className="space-y-2.5">
                  {bills.map((bill) => {
                    const sched =
                      bill.frequency === 'every_n_months'
                        ? resolveMultiMonthSchedule(
                            {
                              frequency: 'every_n_months',
                              intervalMonths: bill.intervalMonths || 2,
                              lastPaidYearMonth: bill.lastPaidYearMonth,
                            },
                            currentYM
                          )
                        : null;
                    return (
                      <div
                        key={bill.id}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 space-y-2"
                      >
                        {/* Row 1: Checkbox + Title + Delete */}
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={bill.enabled}
                            onChange={(e) =>
                              setBills((prev) =>
                                prev.map((x) =>
                                  x.id === bill.id ? { ...x, enabled: e.target.checked } : x
                                )
                              )
                            }
                            className="w-4 h-4 rounded text-emerald-600 shrink-0"
                          />
                          <input
                            type="text"
                            value={bill.title}
                            onChange={(e) =>
                              setBills((prev) =>
                                prev.map((x) =>
                                  x.id === bill.id ? { ...x, title: e.target.value } : x
                                )
                              )
                            }
                            className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setBills((prev) => prev.filter((x) => x.id !== bill.id))
                            }
                            className="w-9 h-9 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center justify-center shrink-0"
                            aria-label="ลบบิล"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Row 2: Amount + Category + Frequency */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <div className="relative">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                              ฿
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={bill.amount || ''}
                              onChange={(e) =>
                                setBills((prev) =>
                                  prev.map((x) =>
                                    x.id === bill.id
                                      ? { ...x, amount: Number(e.target.value) || 0 }
                                      : x
                                  )
                                )
                              }
                              placeholder="0"
                              className="w-full h-9 pl-6 pr-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm font-bold text-right tabular-nums"
                            />
                          </div>

                          <select
                            value={bill.category}
                            onChange={(e) =>
                              setBills((prev) =>
                                prev.map((x) =>
                                  x.id === bill.id ? { ...x, category: e.target.value } : x
                                )
                              )
                            }
                            className="h-9 px-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                          >
                            {expenseCategories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>

                          <select
                            value={bill.frequency || 'monthly'}
                            onChange={(e) => {
                              const nextFreq = e.target.value as RecurringFrequency;
                              setBills((prev) =>
                                prev.map((x) =>
                                  x.id === bill.id
                                    ? {
                                        ...x,
                                        frequency: nextFreq,
                                        intervalMonths:
                                          nextFreq === 'every_n_months'
                                            ? x.intervalMonths || 3
                                            : undefined,
                                        sinkingFundEnabled:
                                          nextFreq === 'annual' || nextFreq === 'every_n_months',
                                      }
                                    : x
                                )
                              );
                            }}
                            className="col-span-2 sm:col-span-1 h-9 px-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                          >
                            <option value="monthly">ทุกเดือน</option>
                            <option value="every_n_months">ทุกหลายเดือน</option>
                            <option value="annual">รายปี</option>
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                setBills((prev) =>
                                  prev.map((x) =>
                                    x.id === bill.id
                                      ? {
                                          ...x,
                                          amountMode:
                                            x.amountMode === 'variable_estimate'
                                              ? ('fixed' as RecurringAmountMode)
                                              : ('variable_estimate' as RecurringAmountMode),
                                        }
                                      : x
                                  )
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg border text-xs font-medium ${
                                bill.amountMode === 'variable_estimate'
                                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                  : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
                              }`}
                            >
                              {bill.amountMode === 'variable_estimate'
                                ? 'ยอดเปลี่ยนตามจริง'
                                : 'ยอดเท่าเดิมทุกงวด'}
                            </button>

                            <div className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-zinc-300">
                              <span>วันที่</span>
                              <input
                                type="number"
                                min={1}
                                max={31}
                                value={bill.dayOfMonth === 0 ? '' : (bill.dayOfMonth ?? 1)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const parsed = raw === '' ? 0 : parseInt(raw, 10);
                                  if (raw !== '' && Number.isNaN(parsed)) return;
                                  setBills((prev) =>
                                    prev.map((x) =>
                                      x.id === bill.id
                                        ? {
                                            ...x,
                                            dayOfMonth:
                                              raw === '' ? 0 : Math.min(31, Math.max(0, parsed)),
                                          }
                                        : x
                                    )
                                  );
                                }}
                                onBlur={() =>
                                  setBills((prev) =>
                                    prev.map((x) =>
                                      x.id === bill.id
                                        ? {
                                            ...x,
                                            dayOfMonth: Math.min(
                                              31,
                                              Math.max(1, x.dayOfMonth || 1)
                                            ),
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="w-12 h-7 px-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center font-semibold tabular-nums"
                              />
                            </div>
                          </div>

                          {/* Paid Status Toggle for Mid-Month Accuracy */}
                          <button
                            type="button"
                            onClick={() =>
                              setBills((prev) =>
                                prev.map((x) =>
                                  x.id === bill.id
                                    ? { ...x, alreadyPaidThisMonth: !x.alreadyPaidThisMonth }
                                    : x
                                )
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                              bill.alreadyPaidThisMonth
                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
                            }`}
                          >
                            {bill.alreadyPaidThisMonth
                              ? '✓ เดือนนี้จ่ายไปแล้ว'
                              : 'เดือนนี้ยังไม่จ่าย'}
                          </button>
                        </div>

                        {depositAccounts.length > 0 && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-zinc-800/80 text-xs">
                            <span className="text-slate-500 dark:text-zinc-400">ตัดจ่ายจาก</span>
                            <select
                              value={bill.paymentMethodId || ''}
                              onChange={(e) =>
                                setBills((prev) =>
                                  prev.map((x) =>
                                    x.id === bill.id
                                      ? { ...x, paymentMethodId: e.target.value || undefined }
                                      : x
                                  )
                                )
                              }
                              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-800 dark:text-zinc-200"
                            >
                              <option value="">ไม่ระบุบัญชี</option>
                              {depositAccounts.map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                  {acc.nickname}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {bill.frequency === 'every_n_months' && (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300">
                            <select
                              value={bill.intervalMonths || 3}
                              onChange={(e) =>
                                setBills((prev) =>
                                  prev.map((x) =>
                                    x.id === bill.id
                                      ? { ...x, intervalMonths: Number(e.target.value) || 3 }
                                      : x
                                  )
                                )
                              }
                              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            >
                              {[2, 3, 4, 6].map((n) => (
                                <option key={n} value={n}>
                                  ทุก {n} เดือน
                                </option>
                              ))}
                            </select>
                            <input
                              type="month"
                              value={bill.lastPaidYearMonth || currentYM}
                              onChange={(e) =>
                                setBills((prev) =>
                                  prev.map((x) =>
                                    x.id === bill.id
                                      ? { ...x, lastPaidYearMonth: e.target.value }
                                      : x
                                  )
                                )
                              }
                              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            {sched && (
                              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                รอบหน้า {formatShortThaiYM(sched.nextDueYM)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Collapsible Cards & Installments Accordion */}
                <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setCardsOpen((v) => !v)}
                    className="w-full px-3.5 py-3 flex items-center justify-between text-left bg-slate-50/70 dark:bg-zinc-900/50"
                  >
                    <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-zinc-200 inline-flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-sky-600" />
                      บัตรเครดิตและรายการผ่อน (เพิ่มทีหลังได้)
                      {(cards.length > 0 || installments.length > 0) && (
                        <span className="px-1.5 py-0.5 rounded-md bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-bold">
                          {cards.length + installments.length}
                        </span>
                      )}
                    </span>
                    {cardsOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </button>

                  {cardsOpen && (
                    <div className="p-3.5 space-y-3 bg-white dark:bg-[#141418]">
                      {/* Cards */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                            บัตรเครดิต
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCards((prev) => [
                                ...prev,
                                {
                                  name: `บัตร #${prev.length + 1}`,
                                  creditLimit: 50000,
                                  statementCloseDay: 25,
                                  paymentDueDay: 10,
                                },
                              ])
                            }
                            className="text-xs font-semibold text-sky-600 inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> เพิ่มบัตร
                          </button>
                        </div>

                        {cards.map((c, idx) => (
                          <div key={idx} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={c.name}
                              onChange={(e) =>
                                setCards((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, name: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="ชื่อบัตร"
                              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={c.creditLimit || ''}
                              onChange={(e) =>
                                setCards((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? { ...x, creditLimit: Number(e.target.value) || 0 }
                                      : x
                                  )
                                )
                              }
                              placeholder="วงเงิน"
                              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            <input
                              type="number"
                              min={1}
                              max={28}
                              value={c.statementCloseDay || ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const parsed = raw === '' ? 0 : parseInt(raw, 10);
                                if (raw !== '' && Number.isNaN(parsed)) return;
                                setCards((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          statementCloseDay:
                                            raw === '' ? 0 : Math.min(28, Math.max(0, parsed)),
                                        }
                                      : x
                                  )
                                );
                              }}
                              onBlur={() =>
                                setCards((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          statementCloseDay: Math.min(
                                            28,
                                            Math.max(1, x.statementCloseDay || 25)
                                          ),
                                        }
                                      : x
                                  )
                                )
                              }
                              placeholder="วันตัดรอบ"
                              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setCards((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-9 px-2.5 rounded-xl border border-rose-200 text-rose-500 text-xs"
                            >
                              ลบ
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Installments */}
                      <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-700 dark:text-zinc-300 inline-flex items-center gap-1">
                            <Wallet className="w-3.5 h-3.5 text-violet-600" /> รายการผ่อน
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setInstallments((prev) => [
                                ...prev,
                                {
                                  title: 'ผ่อนมือถือ',
                                  monthlyInstallment: 2500,
                                  totalMonths: 10,
                                  paidMonths: 2,
                                },
                              ])
                            }
                            className="text-xs font-semibold text-violet-600 inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> เพิ่มรายการผ่อน
                          </button>
                        </div>

                        {installments.map((ins, idx) => (
                          <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            <input
                              type="text"
                              value={ins.title}
                              onChange={(e) =>
                                setInstallments((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, title: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="ชื่อรายการ"
                              className="col-span-2 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={ins.monthlyInstallment || ''}
                              onChange={(e) =>
                                setInstallments((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? { ...x, monthlyInstallment: Number(e.target.value) || 0 }
                                      : x
                                  )
                                )
                              }
                              placeholder="งวดละ"
                              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={ins.totalMonths || ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const parsed = raw === '' ? 0 : parseInt(raw, 10);
                                if (raw !== '' && Number.isNaN(parsed)) return;
                                setInstallments((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          totalMonths:
                                            raw === '' ? 0 : Math.min(60, Math.max(0, parsed)),
                                        }
                                      : x
                                  )
                                );
                              }}
                              onBlur={() =>
                                setInstallments((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          totalMonths: Math.min(
                                            60,
                                            Math.max(1, x.totalMonths || 10)
                                          ),
                                        }
                                      : x
                                  )
                                )
                              }
                              placeholder="กี่เดือน"
                              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setInstallments((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="h-9 px-2.5 rounded-xl border border-rose-200 text-rose-500 text-xs"
                            >
                              ลบ
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Simple Category Budget Checkbox */}
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={envelopesEnabled}
                    onChange={(e) => setEnvelopesEnabled(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600"
                  />
                  <span>กำหนดงบแยกตามหมวดหมู่ด้วยตัวเอง</span>
                </label>
              </motion.div>
            )}

            {/* STEP 3: Monthly Savings Target + Live Preview + 1-Row Theme Circles */}
            {step === 3 && (
              <motion.div
                key="step3"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-4"
              >
                {/* Monthly Savings Target */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50/60 dark:from-emerald-950/40 dark:to-zinc-900 border border-emerald-200/80 dark:border-emerald-800/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-200">
                      <Lock className="w-4 h-4 text-emerald-600" />
                      <span>เป้าออมต่อเดือน</span>
                    </div>
                    <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatBaht(monthlySavingsTarget)}
                    </span>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={Math.max(20000, Math.round(totalPrimaryIncome * 0.6))}
                    step={500}
                    value={monthlySavingsTarget}
                    onChange={(e) => setMonthlySavingsTarget(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />

                  <div className="grid grid-cols-3 gap-2 text-center pt-1">
                    <div className="p-2.5 rounded-xl bg-white/85 dark:bg-zinc-900/85 border border-emerald-100 dark:border-zinc-800">
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {totalDepositOpeningBalance > 0 ? 'ยอดยกมา+รอรับ' : 'รายรับรวม'}
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-zinc-100 tabular-nums mt-0.5">
                        {formatBaht(
                          totalDepositOpeningBalance > 0
                            ? totalDepositOpeningBalance + pendingIncomeThisMonth
                            : totalPrimaryIncome
                        )}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/85 dark:bg-zinc-900/85 border border-emerald-100 dark:border-zinc-800">
                      <div className="text-xs text-slate-500 dark:text-zinc-400">บิลรอจ่าย+ผ่อน</div>
                      <div className="text-sm font-bold text-rose-600 tabular-nums mt-0.5">
                        {formatBaht(
                          (totalDepositOpeningBalance > 0
                            ? unpaidBillsCommitmentThisMonth
                            : monthlyBillsCommitment) + monthlyInstallmentCommitment
                        )}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-600 text-white">
                      <div className="text-xs text-emerald-100">วันนี้ใช้ได้</div>
                      <div className="text-sm font-extrabold tabular-nums mt-0.5">
                        {formatBaht(estimatedDailySafe)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Goals */}
                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200 mb-2">
                    เป้าหมายที่อยากเก็บ
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {GOAL_CHIPS.map((goal) => {
                      const active = primaryGoals.includes(goal);
                      return (
                        <button
                          key={goal}
                          type="button"
                          onClick={() =>
                            setPrimaryGoals((prev) =>
                              prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                            active
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300'
                          }`}
                        >
                          {goal}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1-Row 6-Color Theme Circles */}
                {onSelectTheme && onToggleDarkMode && (
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                        สีธีมแอป
                      </span>
                      <button
                        type="button"
                        onClick={onToggleDarkMode}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                        {darkMode ? 'โหมดสว่าง' : 'โหมดมืด'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {APP_THEMES.map((t) => {
                        const active = selectedTheme === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setSelectedTheme(t.id);
                              onSelectTheme(t.id);
                            }}
                            title={t.name}
                            aria-label={t.name}
                            className={`flex-1 flex flex-col items-center gap-1 py-2 rounded-xl border transition-all ${
                              active
                                ? 'border-slate-900 dark:border-zinc-100 bg-white dark:bg-zinc-800 shadow-xs'
                                : 'border-transparent hover:bg-white/70 dark:hover:bg-zinc-800/60'
                            }`}
                          >
                            <span
                              className="w-7 h-7 rounded-full flex items-center justify-center shadow-xs"
                              style={{ backgroundColor: darkMode ? t.darkAccent : t.lightAccent }}
                            >
                              {active && <Check className="w-3.5 h-3.5 text-white" />}
                            </span>
                            <span className="text-xs font-medium text-slate-700 dark:text-zinc-300 truncate max-w-[54px]">
                              {t.name.split(' ')[0]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Sticky Footer Controls */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-zinc-800/80 bg-slate-50/70 dark:bg-zinc-900/60 flex items-center justify-between gap-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3)}
              className="h-11 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              ย้อนกลับ
            </button>
          ) : (
            <span className="text-xs text-slate-400 dark:text-zinc-500">
              แก้ไขทีหลังได้เสมอ
            </span>
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(3, s + 1) as 1 | 2 | 3)}
              className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-sm ml-auto"
            >
              ถัดไป
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-sm ml-auto"
            >
              <Check className="w-4 h-4" />
              เริ่มใช้งาน
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
