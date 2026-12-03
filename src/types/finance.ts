export type TransactionType =
  | 'income'
  | 'expense'
  | 'receivable_settlement'
  | 'card_bill_payment'
  | 'transfer';

export type LifeStage = 'student' | 'salaried' | 'freelance' | 'business_owner';

export type PaydayRule =
  | 'end_of_month'
  | 'start_of_month'
  | 'mid_of_month'
  | 'specific_day'
  | 'flexible_unknown';

export type FinancialStatusMood =
  | 'comfortable'
  | 'paycheck_to_paycheck'
  | 'paying_off_debt'
  | 'building_safety_net';

export type TrackingStartMode =
  | 'full_current_month'
  | 'mid_month_catchup'
  | 'start_next_month';

export interface PrimaryIncomeSource {
  id: string;
  title: string;
  amount: number;
  paydayRule: PaydayRule;
  paydayDay?: number;
  /** Linked deposit account ID where salary/income is credited */
  targetAccountId?: string;
  /** Setup helper: whether this month's income has already been received (included in carry-forward balance) */
  receivedThisMonth?: boolean;
}

export type EmailDigestFrequency = 'daily' | 'weekly' | 'monthly';

export interface EmailDigestConfig {
  email?: string;
  enabled: boolean;
  frequency: EmailDigestFrequency;
  /** Optional multi-frequency selection (e.g. both daily & monthly) */
  frequencies?: EmailDigestFrequency[];
  preferredHourLocal: number; // 0-23, default 21
  lastSentAt?: string;
}

export interface StreakState {
  /** YYYY-MM-DD dates when user checked in or logged a transaction */
  loggedDates: string[];
  /** YYYY-MM-DD dates explicitly confirmed as No-Spend Days */
  noSpendDates: string[];
  /** Auto-shields protecting streak when missing 1 day (starts at 1, +1 per 7-day streak, max 2) */
  freezeShields: number;
  /** YYYY-MM-DD dates automatically saved by a Freeze Shield */
  usedFreezeDates: string[];
  longestStreak: number;
  updatedAt: string;
}

export interface UserProfile {
  name: string;
  lifeStage: LifeStage;
  currency: 'THB';
  primaryIncomeTitle: string;
  primaryMonthlyIncome: number;
  paydayRule: PaydayRule;
  paydayDay?: number;
  /** Phase 8: Multiple primary income sources */
  primaryIncomes?: PrimaryIncomeSource[];
  /** Phase 8: Emotional/behavioral financial context */
  financialStatusMood?: FinancialStatusMood;
  /** Phase 8: User's top selected financial goals */
  primaryGoals?: string[];
  /** Phase 8: Flexible onboarding start mode */
  trackingStartMode?: TrackingStartMode;
  /** YYYY-MM when trackingStartMode === 'start_next_month' */
  scheduledStartYearMonth?: string;
  /** Remaining cash from mid-month until month end/payday when trackingStartMode === 'mid_month_catchup' */
  midMonthCatchupBalance?: number;
  /** YYYY-MM that midMonthCatchupBalance applies to (automatically switches to full mode next month) */
  midMonthCatchupYearMonth?: string;
  /** Phase 8: Auto-Pilot default OFF (false) — never force users to set category envelopes */
  envelopesEnabled?: boolean;
  /** Phase 12: Automated email expense digest configuration */
  emailDigest?: EmailDigestConfig;
  variableIncomeTags: string[];
  /** Protected Monthly Savings Lock subtracted BEFORE spendable cash */
  monthlySavingsTarget: number;
  /** Per-month custom savings target overrides (YYYY-MM -> THB) */
  monthlySavingsOverrides?: Record<string, number>;
  /** Learned title-to-category overrides from user corrections (normalized title -> categoryId) */
  learnedCategoryRules?: Record<string, string>;
  onboardingCompleted: boolean;
  tourCompleted: boolean;
  updatedAt: string;
}

export interface ReceiptAttachment {
  id: string;
  /** Ultra-fast inline thumbnail strictly <= 16KB */
  thumbnailDataUrl?: string;
  mimeType: string;
  sizeBytes?: number;
  /** Key referencing full-res blob stored in IndexedDB */
  localBlobKey: string;
  /** Patched asynchronously after UPLOAD_FILE succeeds */
  driveFileId?: string;
  driveFileUrl?: string;
  uploadStatus: 'pending' | 'uploading' | 'uploaded' | 'error';
  updatedAt: string;
}

export interface BillSplitReceivable {
  id: string;
  personName: string;
  amount: number;
  /** Supports partial repayments; remaining = max(0, amount - paidAmount) */
  paidAmount?: number;
  note?: string;
  settled: boolean;
  settledAt?: string;
}

export type BillSplitMode = 'guest' | 'host';
export type BillSplitMethod = 'equal' | 'percent' | 'custom';

export interface BillSplitInfo {
  mode: BillSplitMode;
  splitMethod?: BillSplitMethod;
  /** Full reference bill amount (e.g. Shabu 1,600 THB) */
  totalBillAmount?: number;
  /** Actual cash/card outflow paid by user (Host = full bill; Guest = myActualShare) */
  totalPaidOut: number;
  /** Personal spending impact charged against category budget */
  myActualShare: number;
  participantCount?: number;
  receivables: BillSplitReceivable[];
}

export interface CategoryConfig {
  id: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
  budget: number; // Monthly budget in THB (0 for income)
  keywords: string[];
  sortOrder?: number;
  isDefault?: boolean;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: TransactionType;
  /** Canonical category ID */
  category: string;
  /** Optional alias matching upcoming multi-module schema */
  categoryId?: string;
  title: string;
  /** Cash/card outflow or inflow amount */
  amount: number;
  /** Personal budget share (defaults to amount; differs on bill splits) */
  myShareAmount?: number;
  paymentMethodId?: string;
  /** Destination account/wallet ID when type === 'transfer' */
  toPaymentMethodId?: string;
  note?: string;
  tags?: string[];
  splitInfo?: BillSplitInfo;
  /** Tombstone timestamp when user explicitly disables bill splitting on an existing tx */
  splitRemovedAt?: string;
  recurringSourceId?: string;
  /** YYYY-MM deduplication key paired with recurringSourceId */
  recurringYearMonth?: string;
  /** Link metadata when type === 'receivable_settlement' */
  settlementTargetTxId?: string;
  settlementReceivableId?: string;
  settlementPersonName?: string;
  /** Granular allocation map for rolling back multi-bill settlements on delete/edit */
  settlementAllocations?: Array<{
    targetTxId: string;
    receivableId: string;
    amount: number;
  }>;
  /** Link metadata for Phase 3 installments & credit card statement payments */
  installmentId?: string;
  installmentYearMonth?: string;
  cardBillCycleKey?: string;
  /** Legacy inline receipt thumb alias (<= 16KB); new writes store solely in attachment.thumbnailDataUrl */
  receiptThumb?: string;
  attachment?: ReceiptAttachment;
  /** Tombstone timestamp when user explicitly removes a receipt attachment from a tx */
  attachmentRemovedAt?: string;
  updatedAt: string; // ISO 8601 timestamp
  createdByDeviceId?: string;
  isDemo?: boolean;
}

export interface PresetItem {
  id: string;
  title: string;
  amount: number;
  type: 'income' | 'expense';
  category: string;
  emoji: string;
  updatedAt: string;
}

export interface MonthlyNote {
  yearMonth: string;
  content: string;
  updatedAt: string;
}

export type RecurringTimingType =
  | 'on_payday'
  | 'start_of_month'
  | 'mid_of_month'
  | 'end_of_month'
  | 'specific_day'
  | 'annual'
  | 'every_n_months'
  | 'flexible_unknown';

export type RecurringIncomeKind = 'fixed' | 'variable';

export type RecurringFrequency = 'monthly' | 'every_n_months' | 'annual';

export type RecurringAmountMode = 'fixed' | 'variable_estimate';

export interface RecurringMonthOverride {
  amount?: number;
  skipped?: boolean;
  /** True when user indicates this month's income/bill already happened prior to carry-forward balance */
  alreadyPaidBeforeCarryover?: boolean;
  /** Custom YYYY-MM-DD due date when user postpones this month's item */
  postponedToDate?: string;
  /** YYYY-MM-DD date until which the due-date reminder banner is snoozed ("ถามซ้ำพรุ่งนี้") */
  snoozedUntilDate?: string;
  note?: string;
  updatedAt: string;
}

export interface RecurringSplitParticipantTemplate {
  personName: string;
  amount: number;
  note?: string;
}

export interface RecurringSplitTemplate {
  mode: BillSplitMode;
  splitMethod?: BillSplitMethod;
  totalBillAmount: number;
  myActualShare: number;
  participantCount?: number;
  participants: RecurringSplitParticipantTemplate[];
}

/**
 * Smart Recurring Income & Expense Engine (Monthly, Every N Months, Variable Utilities & Annual Sinking Funds)
 */
export interface RecurringRule {
  id: string;
  title: string;
  type: 'income' | 'expense';
  /** Fixed Guaranteed vs Variable / Seasonal (for income rules) */
  incomeKind?: RecurringIncomeKind;
  /** Monthly, Every N Months (2, 3, 4, 6, 12), or Annual Subscription / Yearly Bill */
  frequency?: RecurringFrequency;
  /** Interval in months when frequency === 'every_n_months' (e.g. 2, 3, 4, 6, 12) */
  intervalMonths?: number;
  /** YYYY-MM of the most recently paid cycle (for every_n_months schedule anchoring) */
  lastPaidYearMonth?: string;
  /** YYYY-MM of the next due cycle (auto-derived from lastPaidYearMonth + intervalMonths or custom) */
  nextDueYearMonth?: string;
  /** Fixed bill vs Variable Utility Estimate (e.g. water/electricity bills) */
  amountMode?: RecurringAmountMode;
  amount: number;
  category: string;
  dayOfMonth: number;
  /** Month 1-12 when frequency === 'annual' */
  annualMonth?: number;
  /** Legacy Phase 1 payday rule alias */
  timingRule?: PaydayRule;
  /** Granular Phase 2/8 timing rule */
  timingType?: RecurringTimingType;
  /** Annual or Every-N-Months Sinking Fund toggle: reserve amount / N every month */
  sinkingFundEnabled?: boolean;
  /** Linked card or wallet label (e.g. เงินสด / บัตรเครดิต) */
  paymentMethodLabel?: string;
  paymentMethodId?: string;
  /** Destination account/wallet ID when type === 'transfer' */
  toPaymentMethodId?: string;
  note?: string;
  /** Optional shared recurring bill split template (e.g. YouTube Family, ค่าหอ) */
  splitTemplate?: RecurringSplitTemplate;
  /** Single-month overrides (YYYY-MM -> custom amount or skip) */
  monthlyOverrides?: Record<string, RecurringMonthOverride>;
  active: boolean;
  updatedAt: string;
  isDemo?: boolean;
}

export type CardAccountType =
  | 'bank_account'
  | 'debit_wallet'
  | 'cash'
  | 'credit_card'
  | 'paylater';

export type CardColorTheme =
  | 'obsidian'
  | 'titanium'
  | 'emerald'
  | 'ocean'
  | 'rose_gold'
  | 'violet';

export type CardDueMode = 'fixed_day' | 'days_after_cutoff';

/** Privacy-First Card & Wallet Vault Metadata (NEVER stores 16-digit PAN, CVV, PIN, or full account numbers) */
export interface PaymentCard {
  id: string;
  nickname: string;
  type: CardAccountType;
  colorTheme: CardColorTheme;
  /** Accent swatch hex for subtle indicators */
  color: string;
  bankName?: string;
  purposeNote?: string;
  /** Carry-forward / starting balance ("ยอดยกมา") for bank_account, debit_wallet, and cash */
  openingBalance?: number;
  /** YYYY-MM-DD anchor date from which transactions adjust openingBalance */
  openingBalanceDate?: string;
  creditLimit: number;
  cutoffDay: number;
  dueDay: number;
  dueMode?: CardDueMode;
  dueDaysAfterCutoff?: number;
  /** Latest statement cycle key paid in full (e.g. "2026-11-15") */
  lastPaidCycleKey?: string;
  updatedAt: string;
  isDemo?: boolean;
}

export type InstallmentKind = 'credit_card' | 'platform' | 'asset_loan';

export interface InstallmentPlan {
  id: string;
  title: string;
  kind: InstallmentKind;
  /** Linked card/wallet ID in PaymentCard vault (optional for external loans) */
  cardId?: string;
  /** Free-text provider/method when not linked to a card (e.g. กรุงศรี ออโต้, กยศ.) */
  methodLabel?: string;
  category: string;
  /** Total installment amount across all months (principal + interest) */
  totalAmount: number;
  /** Original item price / principal before interest */
  principalAmount?: number;
  /** Monthly interest rate in % (0 for 0% installments) */
  interestRateMonthly?: number;
  monthlyAmount: number;
  totalMonths: number;
  paidMonths: number;
  /** YYYY-MM list toggled paid via in-app tracker */
  paidYearMonths?: string[];
  /** Day of month billed / deducted (1-31) */
  billingDay: number;
  startDate: string;
  /** Auto-deduct / active tracking switch */
  active: boolean;
  /** True when paid off naturally or via Early Payoff */
  isPaidOff?: boolean;
  paidOffAt?: string;
  note?: string;
  /** Optional split installment template if shared with someone */
  splitTemplate?: RecurringSplitTemplate;
  updatedAt: string;
  isDemo?: boolean;
}

export interface SavingsGoal {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  monthlyLockAmount: number;
  targetDate?: string;
  color: string;
  active?: boolean;
  note?: string;
  updatedAt: string;
  isDemo?: boolean;
}

export type PlannedPaymentMode = 'cash' | 'installment';

export interface PlannedExpense {
  id: string;
  title: string;
  /** 'expense' (default) or 'income' (e.g. expected bonus / freelance windfall) */
  type?: 'expense' | 'income';
  amount: number;
  category: string;
  /** YYYY-MM-DD or YYYY-MM */
  targetDate: string;
  /** Linked card or wallet ID */
  paymentMethodId?: string;
  /** Simulate lump-sum cash vs 0% installment spread */
  paymentMode?: PlannedPaymentMode;
  /** Number of installment months when paymentMode === 'installment' */
  installmentMonths?: number;
  /** Remembers user's chosen installment count when toggling back and forth from cash */
  preferredInstallmentMonths?: number;
  /** What-If Simulation Switch (default true) */
  enabled?: boolean;
  note?: string;
  completed: boolean;
  updatedAt: string;
  isDemo?: boolean;
}

export type ActiveTab =
  | 'dashboard'
  | 'table'
  | 'yearly'
  | 'recurring'
  | 'cards'
  | 'forecast'
  | 'budgets'
  | 'settings'
  | 'admin';

export interface ToastMessage {
  id: string;
  message: string;
  type?: 'success' | 'error' | 'info';
  undoAction?: () => void;
}
