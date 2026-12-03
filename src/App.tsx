import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Plus,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  Cloud,
  Timer,
  HelpCircle,
  QrCode,
  Lock,
  Unlock,
  X,
  Palette,
  Eye,
  EyeOff,
  FileDown,
  UserCircle2,
  ShieldAlert,
  Send,
} from 'lucide-react';
import { appealAccountDeletion } from './services/authService';
import { ActiveTab, Transaction } from './types/finance';
import { useFinanceStore } from './hooks/useFinanceStore';
import { computeMonthlyAnalytics } from './utils/analytics';
import {
  formatThaiMonthYear,
  getCurrentYearMonth,
  getTodayISO,
  shiftYearMonth,
  THAI_MONTHS_SHORT,
} from './utils/format';
import {
  isCloudSyncConfigured,
  resolveActiveSyncTransport,
} from './services/syncEngine';
import { Sidebar, formatSyncStatusLabel } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { DashboardView } from './components/DashboardView';
import { SummaryTableView } from './components/SummaryTableView';
import { BudgetsView } from './components/BudgetsView';
import { SettingsSyncView } from './components/SettingsSyncView';
import { QuickAddModal } from './components/QuickAddModal';
import { BulkImportModal } from './components/BulkImportModal';
import { ReceiptLightboxModal } from './components/ReceiptLightboxModal';
import { OnboardingWizard } from './components/OnboardingWizard';
import { SpotlightTour } from './components/SpotlightTour';
import { ToastContainer } from './components/ToastContainer';
import { ThemePickerBar, getAppThemeMeta } from './components/ThemePickerBar';
import { QuickCaptureLaunchModal } from './components/QuickCaptureLaunchModal';
import { ExportReportModal } from './components/ExportReportModal';
import { AuthModal } from './components/AuthModal';
import { PostSetupAccountModal } from './components/PostSetupAccountModal';
import { PinLockModal } from './components/PinLockModal';
import { WhyBestModal } from './components/WhyBestModal';
import { HubSubTab, RecurringSplitHubView } from './views/RecurringSplitHubView';
import {
  CardsInstallmentsView,
  CardsStudioSubTab,
} from './views/CardsInstallmentsView';
import {
  ForecastSavingsView,
  ForecastStudioSubTab,
} from './views/ForecastSavingsView';
import { YearlySummaryView } from './views/YearlySummaryView';
import { AdminConsoleView } from './views/AdminConsoleView';
import { computeReceivablesBoard } from './engines/splitEngine';
import {
  computeProtectedSavingsPlan,
  ForecastHorizon,
} from './engines/cashflowForecastEngine';
import { evaluateStreakStatus } from './engines/streakNudgeEngine';

const PAGE_TITLES: Record<ActiveTab, string> = {
  dashboard: 'หน้าแรก',
  table: 'รายการ',
  recurring: 'บิล & หารเงิน',
  cards: 'บัญชี & บัตร',
  forecast: 'วางแผน & เป้าออม',
  yearly: 'สรุปรายปี',
  budgets: 'งบรายหมวด',
  settings: 'ตั้งค่า & ซิงก์',
  admin: 'ผู้ดูแลระบบ',
};

function formatCompactThaiYM(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10) - 1;
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 0 || m > 11) return yearMonth;
  return `${THAI_MONTHS_SHORT[m]} ${String(y + 543).slice(-2)}`;
}

export default function App() {
  const store = useFinanceStore();

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>(getCurrentYearMonth);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const themePopoverRef = useRef<HTMLDivElement>(null);

  // Modals & contextual filters
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialMode, setQuickAddInitialMode] = useState<'shorthand' | 'form'>('shorthand');
  const [quickAddDate, setQuickAddDate] = useState<string | undefined>(undefined);
  const [quickAddCardId, setQuickAddCardId] = useState<string | undefined>(undefined);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [previewReceiptTx, setPreviewReceiptTx] = useState<Transaction | null>(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [tableFilterDate, setTableFilterDate] = useState<string | null>(null);
  const [showWizardRevisit, setShowWizardRevisit] = useState(false);
  const [manualTourOpen, setManualTourOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalInitialRegister, setAuthModalInitialRegister] = useState(false);
  const [postSetupAccountOpen, setPostSetupAccountOpen] = useState(false);
  const [missingAccountPopupOpen, setMissingAccountPopupOpen] = useState(false);
  const [whyBestOpen, setWhyBestOpen] = useState(false);
  const [e2eeBannerPass, setE2eeBannerPass] = useState('');
  const [appealFormOpen, setAppealFormOpen] = useState(false);
  const [appealDraft, setAppealDraft] = useState('');
  const [appealBusy, setAppealBusy] = useState(false);
  const [pinChallenge, setPinChallenge] = useState<{
    title: string;
    subtitle: string;
    allowCancel: boolean;
    onPassed: () => void;
  } | null>(() =>
    store.devicePrefs.pinEnabled && store.devicePrefs.pinScope === 'app_launch_and_sensitive'
      ? {
          title: 'ปลดล็อกแอปจดเงิน',
          subtitle: 'กรอกรหัส PIN ส่วนตัวเพื่อเข้าดูข้อมูลการเงินของคุณ',
          allowCancel: false,
          onPassed: () => {},
        }
      : null
  );

  // Controlled sub-tab & horizon states (persist cleanly across tab switches)
  const [recurringSubTab, setRecurringSubTab] = useState<HubSubTab>('expenses');
  const [cardsSubTab, setCardsSubTab] = useState<CardsStudioSubTab>('cards');
  const [forecastSubTab, setForecastSubTab] = useState<ForecastStudioSubTab>('timeline');
  const [forecastHorizon, setForecastHorizon] = useState<ForecastHorizon>(6);

  // Instant Capture-First Launch Modal (only once on initial page load/refresh)
  const [launchCaptureOpen, setLaunchCaptureOpen] = useState<boolean>(
    () =>
      store.userProfile.onboardingCompleted &&
      store.devicePrefs.instantCaptureOnOpen !== false &&
      !store.pendingPairing &&
      !(store.devicePrefs.pinEnabled && store.devicePrefs.pinScope === 'app_launch_and_sensitive')
  );

  const isWizardOpen = !store.userProfile.onboardingCompleted || showWizardRevisit;
  const isTourOpen =
    !isWizardOpen &&
    !postSetupAccountOpen &&
    (manualTourOpen ||
      (store.userProfile.onboardingCompleted && !store.userProfile.tourCompleted));

  // Dismiss launch capture modal if wizard, post-setup account prompt, missing-account popup, tour, or pairing modal becomes active
  useEffect(() => {
    if (
      isWizardOpen ||
      postSetupAccountOpen ||
      missingAccountPopupOpen ||
      isTourOpen ||
      Boolean(store.pendingPairing) ||
      Boolean(pinChallenge)
    ) {
      setLaunchCaptureOpen(false);
    }
  }, [
    isWizardOpen,
    postSetupAccountOpen,
    missingAccountPopupOpen,
    isTourOpen,
    store.pendingPairing,
    pinChallenge,
  ]);

  // Notify every user who is not logged in / has no username yet and send them to Sign-Up
  useEffect(() => {
    if (!store.authSessionChecked) return;
    if (!store.userProfile.onboardingCompleted) return;
    const hasUsernameAccount = Boolean(
      store.authSession?.authenticated && store.authSession?.username
    );
    if (hasUsernameAccount) {
      setMissingAccountPopupOpen(false);
      return;
    }
    if (
      isWizardOpen ||
      postSetupAccountOpen ||
      authModalOpen ||
      Boolean(store.pendingPairing) ||
      Boolean(pinChallenge)
    ) {
      return;
    }
    try {
      if (window.sessionStorage.getItem('jodngoen_missing_account_notified') === '1') {
        return;
      }
      window.sessionStorage.setItem('jodngoen_missing_account_notified', '1');
    } catch {
      // Ignore storage restrictions
    }
    setMissingAccountPopupOpen(true);
  }, [
    store.authSessionChecked,
    store.userProfile.onboardingCompleted,
    store.authSession?.authenticated,
    store.authSession?.username,
    isWizardOpen,
    postSetupAccountOpen,
    authModalOpen,
    store.pendingPairing,
    pinChallenge,
  ]);

  // Phase 12: 5-minute idle auto-lock when app_launch_and_sensitive PIN scope is enabled
  useEffect(() => {
    if (!store.devicePrefs.pinEnabled || store.devicePrefs.pinScope !== 'app_launch_and_sensitive') {
      return;
    }
    let idleTimer: number | null = null;
    const resetIdle = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setPinChallenge({
          title: 'ล็อกหน้าจออัตโนมัติ',
          subtitle: 'กรอกรหัส PIN เพื่อใช้งานต่อ',
          allowCancel: false,
          onPassed: () => {},
        });
      }, 5 * 60 * 1000);
    };
    resetIdle();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetIdle, { passive: true }));
    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      events.forEach((ev) => window.removeEventListener(ev, resetIdle));
    };
  }, [store.devicePrefs.pinEnabled, store.devicePrefs.pinScope]);

  const runPinProtected = (title: string, subtitle: string, action: () => void) => {
    if (!store.devicePrefs.pinEnabled) {
      action();
      return;
    }
    setPinChallenge({
      title,
      subtitle,
      allowCancel: true,
      onPassed: action,
    });
  };

  const handleTogglePrivacyBlur = () => {
    if (store.isPrivacyBlurred) {
      runPinProtected(
        'ยืนยันรหัส PIN เพื่อแสดงตัวเลขเงิน',
        'กรอกรหัสผ่านเพื่อปิดโหมดซ่อนตัวเลขชั่วคราว',
        () => store.setIsPrivacyBlurred(false)
      );
    } else {
      store.setIsPrivacyBlurred(true);
    }
  };

  const handleOpenExportModal = () => {
    runPinProtected(
      'ยืนยันรหัส PIN ก่อนส่งออกรายงาน',
      'ปกป้องข้อมูลส่วนตัวก่อนสร้างไฟล์ PDF / Excel / ZIP',
      () => setExportModalOpen(true)
    );
  };

  // Close theme popover on outside click or Escape
  useEffect(() => {
    if (!themePopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        themePopoverRef.current &&
        !themePopoverRef.current.contains(e.target as Node)
      ) {
        setThemePopoverOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemePopoverOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [themePopoverOpen]);

  // Auto-collapse sidebar to compact rail on iPad tablet widths (768px - 1023px)
  useEffect(() => {
    const syncViewport = () => {
      if (window.innerWidth >= 768 && window.innerWidth < 1024) {
        setSidebarCollapsed(true);
      } else if (window.innerWidth >= 1280) {
        setSidebarCollapsed(false);
      }
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  // Global keyboard shortcut: Cmd+K / Ctrl+K to Quick Add (blocked during onboarding/tour/pairing)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (isWizardOpen || isTourOpen || Boolean(store.pendingPairing)) {
          return;
        }
        e.preventDefault();
        setLaunchCaptureOpen(false);
        setThemePopoverOpen(false);
        setEditingTx(null);
        setQuickAddDate(undefined);
        setQuickAddCardId(undefined);
        setQuickAddInitialMode('shorthand');
        setQuickAddOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isWizardOpen, isTourOpen, store.pendingPairing]);

  const pendingReceivablesCount = useMemo(
    () => computeReceivablesBoard(store.transactions).pendingItemsCount,
    [store.transactions]
  );

  const protectedPlan = useMemo(
    () =>
      computeProtectedSavingsPlan({
        yearMonth: selectedYearMonth,
        userProfile: store.userProfile,
        transactions: store.transactions,
        recurringRules: store.recurringRules,
        installments: store.installments,
        cards: store.cards,
        savingsGoals: store.savingsGoals,
        plannedExpenses: store.plannedExpenses,
      }),
    [
      selectedYearMonth,
      store.userProfile,
      store.transactions,
      store.recurringRules,
      store.installments,
      store.cards,
      store.savingsGoals,
      store.plannedExpenses,
    ]
  );

  const analytics = useMemo(
    () =>
      computeMonthlyAnalytics(
        store.transactions,
        store.categories,
        selectedYearMonth,
        store.userProfile,
        store.recurringRules,
        protectedPlan
      ),
    [
      store.transactions,
      store.categories,
      selectedYearMonth,
      store.userProfile,
      store.recurringRules,
      protectedPlan,
    ]
  );

  const streakEval = useMemo(
    () => evaluateStreakStatus(store.streak, store.transactions),
    [store.streak, store.transactions]
  );

  const openRecurringHub = (subTab: HubSubTab = 'expenses') => {
    setRecurringSubTab(subTab);
    setActiveTab('recurring');
  };

  const openCardsStudio = (subTab: CardsStudioSubTab = 'cards') => {
    setCardsSubTab(subTab);
    setActiveTab('cards');
  };

  const openForecastStudio = (subTab: ForecastStudioSubTab = 'timeline') => {
    setForecastSubTab(subTab);
    setActiveTab('forecast');
  };

  const isManagedAuthenticated = Boolean(store.authSession?.authenticated);
  const hasCloudConfigured = isCloudSyncConfigured(store.devicePrefs, isManagedAuthenticated);
  const canSyncImmediately =
    resolveActiveSyncTransport(store.devicePrefs, isManagedAuthenticated) !== 'none';
  const currentYearMonth = getCurrentYearMonth();
  const activeThemeMeta = getAppThemeMeta(store.devicePrefs.themeId);
  const isLaunchLocked = Boolean(pinChallenge && !pinChallenge.allowCancel);
  const showMonthSwitcher =
    activeTab !== 'yearly' && activeTab !== 'settings' && activeTab !== 'admin';

  const openQuickAdd = (
    dateOverride?: string,
    cardIdOverride?: string,
    modeOverride?: 'shorthand' | 'form'
  ) => {
    setEditingTx(null);
    const today = getTodayISO();
    const fallbackDate = today.startsWith(selectedYearMonth)
      ? today
      : `${selectedYearMonth}-01`;
    setQuickAddDate(dateOverride ?? fallbackDate);
    setQuickAddCardId(cardIdOverride);
    setQuickAddInitialMode(modeOverride ?? (cardIdOverride ? 'form' : 'shorthand'));
    setQuickAddOpen(true);
  };

  const openEditTransaction = (tx: Transaction) => {
    setEditingTx(tx);
    setQuickAddCardId(undefined);
    setQuickAddInitialMode('form');
    setQuickAddOpen(true);
  };

  const handleJumpToDayInTable = (date: string) => {
    setTableFilterDate(date);
    setActiveTab('table');
  };

  const handleMonthShift = (delta: number) => {
    setSelectedYearMonth((prev) => shiftYearMonth(prev, delta));
    setTableFilterDate(null);
  };

  const syncLabel = formatSyncStatusLabel(store.telemetry, hasCloudConfigured);
  const isBusy =
    store.telemetry.phase === 'pulling' ||
    store.telemetry.phase === 'reconciling' ||
    store.telemetry.phase === 'pushing' ||
    store.telemetry.phase === 'uploading_media';

  const SyncBadgeIcon =
    store.telemetry.phase === 'offline'
      ? WifiOff
      : store.telemetry.phase === 'needs_e2ee_unlock'
        ? Lock
        : isBusy
          ? RefreshCw
          : store.telemetry.phase === 'waiting_idle_gate'
            ? Timer
            : store.telemetry.phase === 'error'
              ? AlertTriangle
              : hasCloudConfigured
                ? CheckCircle2
                : Cloud;

  const syncIconColorClass = isBusy
    ? 'animate-spin text-amber-500'
    : store.telemetry.phase === 'waiting_idle_gate' ||
        store.telemetry.phase === 'needs_e2ee_unlock'
      ? 'text-amber-500'
      : store.telemetry.phase === 'error'
        ? 'text-rose-500'
        : hasCloudConfigured
          ? 'text-emerald-500'
          : 'text-slate-400 dark:text-zinc-500';

  const hasOpenModal =
    quickAddOpen ||
    bulkImportOpen ||
    exportModalOpen ||
    authModalOpen ||
    whyBestOpen ||
    Boolean(pinChallenge) ||
    isWizardOpen ||
    launchCaptureOpen ||
    Boolean(previewReceiptTx) ||
    Boolean(store.pendingPairing) ||
    Boolean(store.pendingAccountSwitch);

  return (
    <div className="min-h-screen flex app-canvas text-slate-900 dark:text-zinc-100 transition-colors duration-200">
      {/* Desktop Collapsible Sidebar & iPad Rail */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        darkMode={store.devicePrefs.darkMode}
        themeId={store.devicePrefs.themeId}
        onToggleDarkMode={store.toggleDarkMode}
        onOpenQuickAdd={() => openQuickAdd()}
        onOpenBulkImport={() => setBulkImportOpen(true)}
        onOpenExportModal={handleOpenExportModal}
        onOpenWhyBest={() => setWhyBestOpen(true)}
        onStartTour={() => {
          setActiveTab('dashboard');
          setManualTourOpen(true);
        }}
        isAdmin={store.authSession?.role === 'admin'}
        recurringBadgeCount={pendingReceivablesCount}
        telemetry={store.telemetry}
        hasScriptUrl={canSyncImmediately}
        onSyncNow={() =>
          canSyncImmediately && store.telemetry.phase !== 'needs_e2ee_unlock'
            ? void store.handleForceSync()
            : setActiveTab('settings')
        }
      />

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (1-Row Mobile 52px Bar + Clean Desktop/iPad Bar) */}
        <header className="sticky top-0 z-30 app-header-bar backdrop-blur-xl border-b pt-safe">
          {/* Mobile (< 768px): Single Compact 52px Row */}
          <div className="md:hidden min-h-[52px] px-3 flex items-center justify-between gap-2">
            {showMonthSwitcher ? (
              <div className="flex items-center gap-0.5 bg-white/95 dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 rounded-xl p-0.5 shadow-2xs min-w-0">
                <button
                  type="button"
                  onClick={() => handleMonthShift(-1)}
                  aria-label="เดือนก่อนหน้า"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedYearMonth(currentYearMonth);
                    setTableFilterDate(null);
                  }}
                  title="กลับไปเดือนปัจจุบัน"
                  className="px-2 h-8 rounded-lg text-xs font-bold text-slate-900 dark:text-zinc-100 whitespace-nowrap tabular-nums"
                >
                  {formatCompactThaiYM(selectedYearMonth)}
                </button>
                <button
                  type="button"
                  onClick={() => handleMonthShift(1)}
                  aria-label="เดือนถัดไป"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100 truncate pl-1">
                {PAGE_TITLES[activeTab]}
              </h1>
            )}

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleTogglePrivacyBlur}
                aria-label={store.isPrivacyBlurred ? 'แสดงตัวเลขเงิน' : 'ซ่อนตัวเลขเงิน'}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  store.isPrivacyBlurred
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                {store.isPrivacyBlurred ? (
                  <EyeOff className="w-[18px] h-[18px]" />
                ) : (
                  <Eye className="w-[18px] h-[18px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setThemePopoverOpen((open) => !open)}
                aria-label="เลือกธีมสี"
                aria-expanded={themePopoverOpen}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  themePopoverOpen
                    ? 'app-accent-soft'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Palette className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                aria-label="ตั้งค่าและซิงก์"
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  activeTab === 'settings'
                    ? 'app-accent-btn'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                <SyncBadgeIcon
                  className={`w-[18px] h-[18px] ${
                    activeTab === 'settings' ? '' : syncIconColorClass
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Desktop & iPad (>= 768px): Single-Row App Bar (overflow-safe at 820px) */}
          <div className="hidden md:flex h-16 px-4 lg:px-8 items-center justify-between gap-2 lg:gap-4">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100 truncate">
                {PAGE_TITLES[activeTab]}
              </h1>
            </div>

            {showMonthSwitcher && (
              <div className="flex items-center gap-0.5 bg-white/95 dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 rounded-xl p-0.5 shadow-2xs shrink-0">
                <button
                  type="button"
                  onClick={() => handleMonthShift(-1)}
                  aria-label="เดือนก่อนหน้า"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedYearMonth(currentYearMonth);
                    setTableFilterDate(null);
                  }}
                  title="กลับไปเดือนปัจจุบัน"
                  className="px-2.5 h-8 rounded-lg text-xs lg:text-[13px] font-semibold text-slate-900 dark:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800/80 transition-colors whitespace-nowrap tabular-nums"
                >
                  <span className="lg:hidden">{formatCompactThaiYM(selectedYearMonth)}</span>
                  <span className="hidden lg:inline">{formatThaiMonthYear(selectedYearMonth)}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleMonthShift(1)}
                  aria-label="เดือนถัดไป"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex items-center justify-end gap-1 lg:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleTogglePrivacyBlur}
                aria-label={store.isPrivacyBlurred ? 'แสดงตัวเลขเงิน' : 'ซ่อนตัวเลขเงิน'}
                title={store.isPrivacyBlurred ? 'แสดงตัวเลขเงิน' : 'ซ่อนตัวเลขเงิน'}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  store.isPrivacyBlurred
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800'
                }`}
              >
                {store.isPrivacyBlurred ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={handleOpenExportModal}
                aria-label="ส่งออกรายงาน"
                title="ส่งออกรายงาน"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800 transition-colors"
              >
                <FileDown className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => (store.authSession ? setActiveTab('settings') : setAuthModalOpen(true))}
                title={store.authSession ? `@${store.authSession.username}` : 'เข้าสู่ระบบ'}
                className="inline-flex items-center gap-1.5 h-9 px-2 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800/80 transition-colors whitespace-nowrap"
              >
                <UserCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="hidden xl:inline">
                  {store.authSession ? `@${store.authSession.username}` : 'เข้าสู่ระบบ'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  canSyncImmediately && store.telemetry.phase !== 'needs_e2ee_unlock'
                    ? void store.handleForceSync()
                    : setActiveTab('settings')
                }
                title={syncLabel}
                className="inline-flex items-center gap-1.5 h-9 px-2 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800/80 transition-colors whitespace-nowrap tabular-nums"
              >
                <SyncBadgeIcon className={`w-4 h-4 ${syncIconColorClass}`} />
                <span className="hidden xl:inline">{syncLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => setThemePopoverOpen((open) => !open)}
                aria-label="เปลี่ยนธีมสี"
                aria-expanded={themePopoverOpen}
                title={`ธีม: ${activeThemeMeta.name}`}
                className={`h-9 px-2 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  themePopoverOpen
                    ? 'app-accent-soft'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800'
                }`}
              >
                <span aria-hidden="true" className="text-sm leading-none">
                  {activeThemeMeta.mascot}
                </span>
                <span className="hidden xl:inline">{activeThemeMeta.name}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('dashboard');
                  setManualTourOpen(true);
                }}
                aria-label="วิธีใช้งาน"
                title="วิธีใช้งาน"
                className="hidden lg:flex w-9 h-9 rounded-xl items-center justify-center text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/80 dark:hover:bg-zinc-800 transition-colors"
              >
                <HelpCircle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => openQuickAdd()}
                className="h-9 px-3 rounded-xl app-accent-btn text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shadow-xs shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                จดรายการ
              </button>
            </div>
          </div>

          {/* Floating Theme Picker Popover */}
          {themePopoverOpen && (
            <div
              ref={themePopoverRef}
              className="absolute right-3 md:right-6 lg:right-8 top-full mt-2 z-50 w-[min(308px,calc(100vw-24px))] rounded-2xl bg-white dark:bg-[#151519] border border-slate-200/90 dark:border-zinc-800 shadow-2xl p-3.5"
            >
              <ThemePickerBar
                variant="popover"
                themeId={store.devicePrefs.themeId}
                darkMode={store.devicePrefs.darkMode}
                onSelectTheme={(themeId) => store.updateDevicePrefs({ themeId })}
                onToggleDarkMode={store.toggleDarkMode}
                onAfterSelect={() => setThemePopoverOpen(false)}
              />
            </div>
          )}
        </header>

        {/* Active View Content (hidden behind Launch PIN Lock so sensitive numbers never render behind modal) */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-3.5 sm:pt-5 pb-24 md:pb-10">
          {isLaunchLocked ? (
            <div className="py-24 flex flex-col items-center justify-center text-center gap-2 text-slate-400 dark:text-zinc-500">
              <Lock className="w-6 h-6" />
              <span className="text-xs font-medium">กรุณายืนยันรหัส PIN</span>
            </div>
          ) : (
            <>
              {/* Global Cloud Passphrase Unlock Banner */}
              {store.telemetry.phase === 'needs_e2ee_unlock' && activeTab !== 'settings' && (
                <div className="mb-4 p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100">
                    <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">ข้อมูลคลาวด์ล็อกด้วยรหัสผ่าน</div>
                      <p className="text-xs opacity-85 mt-0.5">
                        กรอกรหัสผ่านคลาวด์เพื่อปลดล็อกและซิงก์ข้อมูลล่าสุด
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="password"
                      value={e2eeBannerPass}
                      onChange={(e) => setE2eeBannerPass(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e2eeBannerPass.trim().length >= 4) {
                          void store.unlockE2EE(e2eeBannerPass).then((ok) => {
                            if (ok) setE2eeBannerPass('');
                          });
                        }
                      }}
                      placeholder="รหัสผ่านคลาวด์"
                      className="h-9 px-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-950 text-base sm:text-xs w-40"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void store.unlockE2EE(e2eeBannerPass).then((ok) => {
                          if (ok) setE2eeBannerPass('');
                        })
                      }
                      className="h-9 px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      ปลดล็อก
                    </button>
                  </div>
                </div>
              )}

          {activeTab === 'dashboard' &&
            store.authSession?.accountDeletion?.status === 'pending_deletion' && (() => {
              const del = store.authSession.accountDeletion!;
              const dueMs = del.scheduledDeleteAt ? Date.parse(del.scheduledDeleteAt) : 0;
              const daysLeft = dueMs
                ? Math.max(0, Math.ceil((dueMs - Date.now()) / (24 * 60 * 60 * 1000)))
                : 15;
              const dueText = dueMs
                ? new Date(dueMs).toLocaleDateString('th-TH', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })
                : '';
              return (
                <div className="mb-4 rounded-2xl border border-rose-300 dark:border-rose-800/80 bg-rose-50/90 dark:bg-rose-950/35 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-5 h-5" />
                      </span>
                      <div className="space-y-1">
                        <div className="text-sm font-bold text-rose-900 dark:text-rose-100">
                          แจ้งเตือนสำคัญ: บัญชีของคุณถูกกำหนดให้ลบในอีก {daysLeft} วัน
                          {dueText ? ` (${dueText})` : ''}
                        </div>
                        <p className="text-xs text-rose-800/90 dark:text-rose-200/90">
                          เหตุผล: {del.reason || 'ผู้ดูแลระบบกำหนดลบบัญชี'} — คุณสามารถยื่นอุทธรณ์ภายใน 15 วันเพื่อให้ผู้ดูแลระบบพิจารณายกเลิกการลบได้
                        </p>
                        {del.appealedAt && (
                          <div className="mt-2 p-2.5 rounded-xl bg-white/80 dark:bg-zinc-900/80 border border-rose-200 dark:border-rose-800/60 text-xs space-y-1">
                            <div className="font-semibold text-indigo-700 dark:text-indigo-300">
                              ยื่นอุทธรณ์แล้วเมื่อ {new Date(del.appealedAt).toLocaleString('th-TH')} (รอผู้ดูแลระบบพิจารณา)
                            </div>
                            <div className="text-slate-700 dark:text-zinc-300">
                              ข้อความอุทธรณ์: &ldquo;{del.appealMessage}&rdquo;
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {!del.appealedAt && (
                      <button
                        type="button"
                        onClick={() => setAppealFormOpen((v) => !v)}
                        className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        ยื่นอุทธรณ์ขอยกเลิกการลบ
                      </button>
                    )}
                  </div>

                  {appealFormOpen && !del.appealedAt && (
                    <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/60 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={appealDraft}
                        onChange={(e) => setAppealDraft(e.target.value)}
                        placeholder="ระบุเหตุผลหรือคำชี้แจงเพื่อขอให้ผู้ดูแลระบบยกเลิกการลบบัญชี..."
                        className="flex-1 h-10 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={appealBusy || !appealDraft.trim()}
                          onClick={async () => {
                            setAppealBusy(true);
                            try {
                              const updated = await appealAccountDeletion(appealDraft.trim());
                              store.setAuthSession(updated);
                              setAppealFormOpen(false);
                              setAppealDraft('');
                              store.showToast('ส่งคำร้องอุทธรณ์ไปยังผู้ดูแลระบบแล้ว', {
                                type: 'success',
                              });
                            } catch (err) {
                              store.showToast(
                                err instanceof Error ? err.message : 'ส่งคำร้องอุทธรณ์ไม่สำเร็จ',
                                { type: 'error' }
                              );
                            } finally {
                              setAppealBusy(false);
                            }
                          }}
                          className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                        >
                          {appealBusy ? 'กำลังส่ง...' : 'ส่งคำร้องอุทธรณ์'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAppealFormOpen(false)}
                          className="h-10 px-3 rounded-xl border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
                        >
                          ยกเลิก
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

          {activeTab === 'dashboard' && (
            <DashboardView
              yearMonth={selectedYearMonth}
              userProfile={store.userProfile}
              recurringRules={store.recurringRules}
              cards={store.cards}
              installments={store.installments}
              savingsGoals={store.savingsGoals}
              plannedExpenses={store.plannedExpenses}
              protectedPlan={protectedPlan}
              analytics={analytics}
              transactions={store.transactions}
              categories={store.categories}
              presets={store.presets}
              streak={store.streak}
              isPrivacyBlurred={store.isPrivacyBlurred}
              darkMode={store.devicePrefs.darkMode}
              hasDemoData={store.hasDemoData}
              walDraft={store.walDraft}
              onUpdateWalDraft={store.updateWalDraft}
              onSetUserEditing={store.setUserEditing}
              onClearDemoData={store.clearDemoData}
              onAddTransactions={store.addTransactions}
              onEditTransaction={openEditTransaction}
              onPreviewReceipt={setPreviewReceiptTx}
              onJumpToDayInTable={handleJumpToDayInTable}
              onOpenBudgets={() => setActiveTab('budgets')}
              onOpenQuickAdd={() => openQuickAdd()}
              onOpenQuickAddForDate={(dateIso) => openQuickAdd(dateIso)}
              onOpenRecurringHub={openRecurringHub}
              onOpenCardsStudio={openCardsStudio}
              onOpenForecastStudio={openForecastStudio}
              onMaterializeRecurringItem={store.materializeRecurringItem}
              onRecordVariableUtilityBill={store.recordVariableUtilityBill}
              onPostponeRecurringDueDate={store.postponeRecurringDueDate}
              onSnoozeRecurringReminderTomorrow={store.snoozeRecurringReminderTomorrow}
              onMarkNoSpendDay={store.markNoSpendDay}
              onRecoverYesterdayStreak={store.recoverYesterdayStreak}
              onOpenWhyBest={() => setWhyBestOpen(true)}
              onSettleAllForPerson={store.settleAllForPerson}
              onNotify={(msg) => store.showToast(msg)}
            />
          )}

          {activeTab === 'table' && (
            <SummaryTableView
              yearMonth={selectedYearMonth}
              transactions={store.transactions}
              categories={store.categories}
              cards={store.cards}
              streak={store.streak}
              dailySafeAllowance={Math.max(100, analytics.safeToSpendToday)}
              isPrivacyBlurred={store.isPrivacyBlurred}
              filterDate={tableFilterDate}
              onClearFilterDate={() => setTableFilterDate(null)}
              onEditTransaction={openEditTransaction}
              onDeleteTransaction={store.deleteTransaction}
              onPreviewReceipt={setPreviewReceiptTx}
              onMarkNoSpendDay={store.markNoSpendDay}
              onOpenExportModal={handleOpenExportModal}
              onOpenBulkImport={() => setBulkImportOpen(true)}
              onOpenQuickAddForDate={(date) => openQuickAdd(date)}
            />
          )}

          {activeTab === 'recurring' && (
            <RecurringSplitHubView
              yearMonth={selectedYearMonth}
              subTab={recurringSubTab}
              onSubTabChange={setRecurringSubTab}
              userProfile={store.userProfile}
              recurringRules={store.recurringRules}
              transactions={store.transactions}
              categories={store.categories}
              savedFriends={store.savedFriends}
              cards={store.cards}
              onAddRecurringRule={store.addRecurringRule}
              onUpdateRecurringRule={store.updateRecurringRule}
              onToggleRecurringRule={store.toggleRecurringRule}
              onDeleteRecurringRule={store.deleteRecurringRule}
              onOverrideRecurringMonth={store.overrideRecurringMonth}
              onMaterializeRecurringItem={store.materializeRecurringItem}
              onRecordVariableUtilityBill={store.recordVariableUtilityBill}
              onAddSavedFriend={store.addSavedFriend}
              onSettleReceivable={store.settleReceivable}
              onSettleAllForPerson={store.settleAllForPerson}
              onEditTransaction={openEditTransaction}
              onNotify={(msg) => store.showToast(msg)}
            />
          )}

          {activeTab === 'cards' && (
            <CardsInstallmentsView
              yearMonth={selectedYearMonth}
              subTab={cardsSubTab}
              onSubTabChange={setCardsSubTab}
              cards={store.cards}
              installments={store.installments}
              transactions={store.transactions}
              recurringRules={store.recurringRules}
              categories={store.categories}
              savedFriends={store.savedFriends}
              isPrivacyBlurred={store.isPrivacyBlurred}
              onAddCard={store.addCard}
              onUpdateCard={store.updateCard}
              onDeleteCard={store.deleteCard}
              onPayCardBillInFull={store.payCardBillInFull}
              onAddInstallment={store.addInstallment}
              onUpdateInstallment={store.updateInstallment}
              onToggleInstallmentActive={store.toggleInstallmentActive}
              onToggleInstallmentPaidForMonth={store.toggleInstallmentPaidForMonth}
              onEarlyPayoffInstallment={store.earlyPayoffInstallment}
              onDeleteInstallment={store.deleteInstallment}
              onAddSavedFriend={store.addSavedFriend}
              onEditTransaction={openEditTransaction}
              onOpenQuickAddForCard={(cardId) => openQuickAdd(undefined, cardId)}
            />
          )}

          {activeTab === 'forecast' && (
            <ForecastSavingsView
              yearMonth={selectedYearMonth}
              subTab={forecastSubTab}
              onSubTabChange={setForecastSubTab}
              horizon={forecastHorizon}
              onHorizonChange={setForecastHorizon}
              userProfile={store.userProfile}
              transactions={store.transactions}
              recurringRules={store.recurringRules}
              cards={store.cards}
              installments={store.installments}
              categories={store.categories}
              savingsGoals={store.savingsGoals}
              plannedExpenses={store.plannedExpenses}
              protectedPlan={protectedPlan}
              isPrivacyBlurred={store.isPrivacyBlurred}
              darkMode={store.devicePrefs.darkMode}
              onUpdateDefaultSavingsTarget={(amount) =>
                store.updateUserProfile({ monthlySavingsTarget: amount })
              }
              onSetMonthSavingsOverride={store.setMonthSavingsOverride}
              onAddSavingsGoal={store.addSavingsGoal}
              onUpdateSavingsGoal={store.updateSavingsGoal}
              onDeleteSavingsGoal={store.deleteSavingsGoal}
              onAddPlannedExpense={store.addPlannedExpense}
              onUpdatePlannedExpense={store.updatePlannedExpense}
              onTogglePlannedExpenseEnabled={store.togglePlannedExpenseEnabled}
              onTogglePlannedExpensePaymentMode={store.togglePlannedExpensePaymentMode}
              onDeletePlannedExpense={store.deletePlannedExpense}
            />
          )}

          {activeTab === 'yearly' && (
            <YearlySummaryView
              transactions={store.transactions}
              categories={store.categories}
              activeYearMonth={selectedYearMonth}
              isPrivacyBlurred={store.isPrivacyBlurred}
              onSelectMonth={(ym) => {
                setSelectedYearMonth(ym);
                setActiveTab('dashboard');
              }}
              onOpenExportModal={handleOpenExportModal}
            />
          )}

          {activeTab === 'budgets' && (
            <BudgetsView
              categories={store.categories}
              presets={store.presets}
              analytics={analytics}
              monthlySavingsTarget={protectedPlan.lockedSavings}
              envelopesEnabled={Boolean(store.userProfile.envelopesEnabled)}
              onToggleEnvelopesEnabled={(enabled) =>
                store.updateUserProfile({ envelopesEnabled: enabled })
              }
              onAutoSuggestBudgets={store.autoSuggestCategoryBudgets}
              onUpdateSavingsTarget={(amount) => {
                const nextOverrides = { ...(store.userProfile.monthlySavingsOverrides ?? {}) };
                if (selectedYearMonth in nextOverrides) {
                  delete nextOverrides[selectedYearMonth];
                }
                store.updateUserProfile({
                  monthlySavingsTarget: amount,
                  monthlySavingsOverrides: nextOverrides,
                });
              }}
              onUpdateCategories={store.updateCategories}
              onUpdatePresets={store.updatePresets}
              onNotify={(msg) => store.showToast(msg)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsSyncView
              userProfile={store.userProfile}
              devicePrefs={store.devicePrefs}
              telemetry={store.telemetry}
              transactions={store.transactions}
              connectedDevices={store.connectedDevicesList}
              auditLog={store.auditLog}
              mediaOutboxItems={store.mediaOutboxItems}
              googleSession={store.googleSession}
              isGoogleConnecting={store.isGoogleConnecting}
              e2eePassphrase={store.e2eePassphrase}
              authSession={store.authSession}
              canClaimInitialAdmin={store.canClaimInitialAdmin}
              hasDemoData={store.hasDemoData}
              yearMonth={selectedYearMonth}
              isPrivacyBlurred={store.isPrivacyBlurred}
              onReopenOnboarding={() => setShowWizardRevisit(true)}
              onStartTour={() => {
                setActiveTab('dashboard');
                setManualTourOpen(true);
              }}
              onOpenAuthModal={() => setAuthModalOpen(true)}
              onAuthSessionChanged={store.setAuthSession}
              onConfigurePinLock={async (pin, scope, autoMaskAmounts) => {
                if (store.devicePrefs.pinEnabled) {
                  return new Promise<boolean>((resolve) => {
                    runPinProtected(
                      'ยืนยันรหัส PIN เดิม',
                      'กรอกรหัส PIN ปัจจุบันก่อนเปลี่ยนรหัสใหม่',
                      () => {
                        void store.configurePinLock(pin, scope, autoMaskAmounts).then(resolve);
                      }
                    );
                  });
                }
                return store.configurePinLock(pin, scope, autoMaskAmounts);
              }}
              onDisablePinLock={() =>
                runPinProtected(
                  'ยืนยันรหัส PIN ก่อนปิดการล็อก',
                  'กรอกรหัส PIN ปัจจุบันเพื่อปิดล็อกหน้าจอ',
                  () => store.disablePinLock()
                )
              }
              onUpdateEmailDigest={store.updateEmailDigestConfig}
              onOpenExportModal={handleOpenExportModal}
              onOpenWhyBest={() => setWhyBestOpen(true)}
              onUpdateDevicePrefs={store.updateDevicePrefs}
              onTestConnection={store.handleTestConnection}
              onForceSync={store.handleForceSync}
              onConnectGoogleWorkspace={store.connectGoogleWorkspace}
              onDisconnectGoogleWorkspace={store.disconnectGoogleWorkspace}
              onConfigureE2EE={store.configureE2EE}
              onUnlockE2EE={store.unlockE2EE}
              onLockE2EE={store.lockE2EE}
              onImportPairingCode={store.importPairingCode}
              onExportVaultFile={async (useE2EE, overridePassphrase) => {
                if (store.devicePrefs.pinEnabled) {
                  return new Promise<boolean>((resolve) => {
                    runPinProtected(
                      'ยืนยันรหัส PIN ก่อนส่งออกไฟล์สำรอง',
                      'กรอกรหัส PIN เพื่อดาวน์โหลดไฟล์สำรองข้อมูล',
                      () => {
                        void store
                          .exportEncryptedVaultFile(useE2EE, overridePassphrase)
                          .then(resolve);
                      }
                    );
                  });
                }
                return store.exportEncryptedVaultFile(useE2EE, overridePassphrase);
              }}
              onImportVaultFile={store.importEncryptedVaultFile}
              onClearDemoData={store.clearDemoData}
              onLoadDemoData={store.loadDemoData}
              onClearAllLocalData={store.clearAllLocalData}
              onNotify={(msg) => store.showToast(msg)}
            />
          )}

          {activeTab === 'admin' && (
            <AdminConsoleView
              authSession={store.authSession}
              onNotify={(msg, type) => store.showToast(msg, { type })}
            />
          )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar with Full-Reachability Bottom Sheet */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenQuickAdd={() => openQuickAdd()}
        onOpenExportModal={handleOpenExportModal}
        onOpenBulkImport={() => setBulkImportOpen(true)}
        isAdmin={store.authSession?.role === 'admin'}
        recurringBadgeCount={pendingReceivablesCount}
      />

      {/* Instant Capture-First Launch Modal (0ms on initial open) */}
      <QuickCaptureLaunchModal
        isOpen={
          launchCaptureOpen &&
          !isWizardOpen &&
          !isTourOpen &&
          !store.pendingPairing &&
          !pinChallenge
        }
        userName={store.userProfile.name}
        themeId={store.devicePrefs.themeId}
        instantCaptureEnabled={store.devicePrefs.instantCaptureOnOpen !== false}
        categories={store.categories}
        presets={store.presets}
        cards={store.cards}
        currentStreak={streakEval.currentStreak}
        isNoSpendToday={streakEval.isNoSpendToday}
        safeToSpendToday={analytics.safeToSpendToday}
        lockedSavings={analytics.lockedSavings}
        onMarkNoSpendDay={() => store.markNoSpendDay()}
        onClose={() => setLaunchCaptureOpen(false)}
        onToggleInstantCapture={(enabled) =>
          store.updateDevicePrefs({ instantCaptureOnOpen: enabled })
        }
        onOpenDetailedForm={(draftText, paymentMethodId) => {
          setLaunchCaptureOpen(false);
          if (draftText && draftText.trim()) {
            store.updateWalDraft({ shorthandText: draftText.trim() });
            openQuickAdd(undefined, paymentMethodId, 'shorthand');
          } else {
            openQuickAdd(undefined, paymentMethodId, 'form');
          }
        }}
        onAddTransactions={store.addTransactions}
      />

      {/* Quick Add / Edit Modal (WAL-Protected + Receipt Slip Pipeline + Bill Splitting + Card Vault) */}
      <QuickAddModal
        isOpen={quickAddOpen}
        initialMode={quickAddInitialMode}
        isLightboxOpen={Boolean(previewReceiptTx)}
        onClose={() => {
          setQuickAddOpen(false);
          setEditingTx(null);
          setQuickAddCardId(undefined);
        }}
        categories={store.categories}
        presets={store.presets}
        savedFriends={store.savedFriends}
        cards={store.cards}
        learnedCategoryRules={store.userProfile.learnedCategoryRules}
        protectedPlan={protectedPlan}
        defaultDate={quickAddDate}
        defaultPaymentMethodId={quickAddCardId}
        editingTransaction={editingTx}
        walDraft={store.walDraft}
        onUpdateWalDraft={store.updateWalDraft}
        onSetUserEditing={store.setUserEditing}
        onAddSavedFriend={store.addSavedFriend}
        onLearnCategoryRules={(updates) => {
          store.updateUserProfile({
            learnedCategoryRules: {
              ...(store.userProfile.learnedCategoryRules ?? {}),
              ...updates,
            },
          });
        }}
        onCreateCashAccount={() =>
          store.addCard({
            nickname: 'เงินสด',
            type: 'cash',
            colorTheme: 'emerald',
            color: '#10B981',
            openingBalance: 0,
            creditLimit: 0,
            cutoffDay: 1,
            dueDay: 1,
          })
        }
        onAddTransactions={store.addTransactions}
        onUpdateTransaction={store.updateTransaction}
        onDeleteTransaction={store.deleteTransaction}
        onPreviewReceipt={setPreviewReceiptTx}
      />

      {/* Apple Notes / Excel TSV Bulk Importer Modal */}
      <BulkImportModal
        isOpen={bulkImportOpen}
        onClose={() => setBulkImportOpen(false)}
        yearMonth={selectedYearMonth}
        categories={store.categories}
        onImport={(entries) => {
          store.addTransactions(entries);
          setActiveTab('table');
        }}
      />

      {/* Full-Res Receipt Lightbox Viewer (IndexedDB LRU Cache + Drive Fallback) */}
      <ReceiptLightboxModal
        transaction={previewReceiptTx}
        onClose={() => setPreviewReceiptTx(null)}
      />

      {/* Apple-Style First-Time Unboxing & Setup Wizard 2.0 ("เลขาบัญชีส่วนตัว") */}
      <OnboardingWizard
        isOpen={isWizardOpen}
        isRevisit={showWizardRevisit}
        initialProfile={store.userProfile}
        existingCards={store.cards}
        categories={store.categories}
        themeId={store.devicePrefs.themeId}
        darkMode={store.devicePrefs.darkMode}
        onSelectTheme={(themeId) => store.updateDevicePrefs({ themeId })}
        onToggleDarkMode={store.toggleDarkMode}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onComplete={(payload) => {
          const wasRevisit = showWizardRevisit;
          store.completeOnboarding(payload, selectedYearMonth, wasRevisit);
          setShowWizardRevisit(false);
          if (payload.openCloudSyncAfter) {
            store.updateUserProfile({ tourCompleted: true });
            setActiveTab('settings');
          } else {
            setActiveTab('dashboard');
          }
          if (!wasRevisit && !store.authSession?.authenticated) {
            setPostSetupAccountOpen(true);
          }
        }}
        onSkipWithDemo={() => {
          store.skipOnboardingWithDemo(selectedYearMonth);
          setShowWizardRevisit(false);
          setActiveTab('dashboard');
        }}
        onCloseRevisit={() => setShowWizardRevisit(false)}
      />

      {/* Immediate Post-Setup Username & Password Creation (Cross-Device Cloud Sync) */}
      <PostSetupAccountModal
        isOpen={postSetupAccountOpen}
        defaultDisplayName={store.userProfile.name}
        onAuthenticated={(session, mode) => {
          store.setAuthSession(session);
          setPostSetupAccountOpen(false);
          store.showToast(
            mode === 'register'
              ? `สร้างบัญชี @${session.username} และเริ่มซิงก์ทุกอุปกรณ์แล้ว (ดูหรือแก้ไขได้ที่ การตั้งค่า)`
              : `ยินดีต้อนรับ @${session.username} กำลังซิงก์ข้อมูล...`
          );
        }}
        onSkipForNow={() => {
          setPostSetupAccountOpen(false);
          store.showToast('บันทึกข้อมูลในเครื่องแล้ว สามารถตั้งบัญชีเพื่อซิงก์ภายหลังได้ที่เมนู การตั้งค่า');
        }}
      />

      {/* Interactive 5-Step Spotlight Guided Product Tour */}
      <SpotlightTour
        isOpen={isTourOpen}
        activeTab={activeTab}
        onSwitchTab={setActiveTab}
        onFinish={() => {
          setManualTourOpen(false);
          if (!store.userProfile.tourCompleted) {
            store.updateUserProfile({ tourCompleted: true });
          }
        }}
      />

      {/* Export Report Modal */}
      <ExportReportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        state={store.state}
        activeYearMonth={selectedYearMonth}
        e2eeEnabled={Boolean(store.devicePrefs.e2eeEnabled)}
        e2eePassphrase={store.e2eePassphrase}
        onNotify={(msg, type) => store.showToast(msg, { type })}
      />

      {/* Friendly Auth Modal */}
      <AuthModal
        isOpen={authModalOpen}
        initialRegisterMode={authModalInitialRegister}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalInitialRegister(false);
        }}
        onAuthenticated={(session) => {
          store.setAuthSession(session);
          setAuthModalOpen(false);
          setAuthModalInitialRegister(false);
          setShowWizardRevisit(false);
          store.showToast(`ยินดีต้อนรับ @${session.username} กำลังดึงข้อมูลเดิม...`);
        }}
      />

      {/* Pop-up Notification for Unauthenticated / No-Username Users */}
      {missingAccountPopupOpen && (
        <div
          className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="แจ้งเตือนให้เข้าสู่ระบบและตั้งชื่อผู้ใช้"
        >
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131316] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
            <div className="px-5 pt-5 pb-3.5 border-b border-slate-100 dark:border-zinc-800 bg-gradient-to-br from-amber-50/90 via-white to-emerald-50/60 dark:from-amber-950/25 dark:via-[#131316] dark:to-zinc-900">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    แจ้งเตือนสำคัญ · บัญชีผู้ใช้งาน
                  </span>
                  <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                    ยังไม่ได้เข้าสู่ระบบและตั้ง Username
                  </h3>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-3.5">
              <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                ขณะนี้ข้อมูลของคุณถูกเก็บไว้เฉพาะในเครื่องนี้เท่านั้น ยังไม่มีชื่อผู้ใช้ (Username) สำหรับซิงก์ข้อมูล กรุณาเข้าสู่ระบบหรือสมัครสมาชิกเพื่อตั้ง Username &amp; Password ทันที:
              </p>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-900/70 p-3 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
                <li>• <strong>ซิงก์ได้ทุกอุปกรณ์</strong> (มือถือ แท็บเล็ต คอมพิวเตอร์)</li>
                <li>• <strong>ประหยัดพื้นที่โทรศัพท์</strong> ไม่ต้องแบกข้อมูลทั้งหมดไว้ในเครื่อง</li>
                <li>• <strong>ดูหรือแก้ไขภายหลังได้ที่เมนู การตั้งค่า</strong></li>
              </ul>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMissingAccountPopupOpen(false);
                    setAuthModalInitialRegister(true);
                    setAuthModalOpen(true);
                  }}
                  className="w-full h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition-colors"
                >
                  ไปหน้าสมัครสมาชิก (Sign Up) ทันที
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMissingAccountPopupOpen(false);
                    setAuthModalInitialRegister(false);
                    setAuthModalOpen(true);
                  }}
                  className="w-full h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-zinc-900 transition-colors"
                >
                  เข้าสู่ระบบ (มีบัญชีอยู่แล้ว)
                </button>
                <button
                  type="button"
                  onClick={() => setMissingAccountPopupOpen(false)}
                  className="w-full py-1.5 text-xs font-medium text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                >
                  ไว้ภายหลัง
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cross-Account Switch Confirmation Modal */}
      {store.pendingAccountSwitch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) store.dismissAccountSwitch();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="สลับบัญชีผู้ใช้งาน"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131316] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="p-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                พบข้อมูลของบัญชีเดิมในเครื่อง
              </h3>
              <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                คุณกำลังเข้าสู่ระบบด้วยบัญชี <strong>@{store.pendingAccountSwitch.incomingSession.username}</strong> ต้องการจัดการข้อมูลเดิมในเครื่องนี้อย่างไร?
              </p>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => store.resolveAccountSwitch('replace')}
                  className="w-full h-11 px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold"
                >
                  ล้างข้อมูลเก่าในเครื่องแล้วดึงบัญชีใหม่
                </button>
                <button
                  type="button"
                  onClick={() => store.resolveAccountSwitch('merge')}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 text-xs font-semibold"
                >
                  รวมข้อมูลในเครื่องเข้ากับบัญชีใหม่
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* About App Modal */}
      <WhyBestModal isOpen={whyBestOpen} onClose={() => setWhyBestOpen(false)} />

      {/* PIN Lock Modal */}
      <PinLockModal
        isOpen={Boolean(pinChallenge)}
        title={pinChallenge?.title}
        subtitle={pinChallenge?.subtitle}
        pinLength={store.devicePrefs.pinLength ?? 4}
        allowCancel={pinChallenge?.allowCancel ?? true}
        onVerify={store.verifyPin}
        onSuccess={() => {
          const cb = pinChallenge?.onPassed;
          setPinChallenge(null);
          cb?.();
        }}
        onCancel={() => setPinChallenge(null)}
      />

      {/* QR Device Pairing Modal */}
      {store.pendingPairing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) store.dismissPendingPairing();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="เชื่อมต่ออุปกรณ์"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131316] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <QrCode className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                      เชื่อมต่อกับอุปกรณ์อื่น
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      จาก {store.pendingPairing.sourceDeviceName || 'อุปกรณ์ของคุณ'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={store.dismissPendingPairing}
                  aria-label="ปิด"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/80 border border-slate-100 dark:border-zinc-800 text-xs space-y-1.5 text-slate-700 dark:text-zinc-300">
                <div>
                  ช่องทางซิงก์:{' '}
                  <strong>
                    {store.pendingPairing.syncMode === 'google_drive'
                      ? 'Google Drive ส่วนตัว'
                      : store.pendingPairing.syncMode === 'apps_script'
                        ? 'Google Sheets ส่วนตัว'
                        : 'เก็บในเครื่อง'}
                  </strong>
                </div>
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-500" />
                  <span>
                    ล็อกรหัสผ่านคลาวด์:{' '}
                    <strong>
                      {store.pendingPairing.e2eeEnabled
                        ? store.pendingPairing.e2eeKey
                          ? 'เปิดอยู่ (พร้อมปลดล็อกอัตโนมัติ)'
                          : 'เปิดอยู่ (ต้องกรอกรหัสผ่านเอง)'
                        : 'ไม่ได้เปิด'}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-zinc-900/50 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={store.dismissPendingPairing}
                className="h-10 px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  void store.applyPendingPairing().then(() => {
                    setActiveTab('settings');
                  });
                }}
                className="h-10 px-4 rounded-xl app-accent-btn text-xs font-semibold"
              >
                ยืนยันเชื่อมต่อ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimalist Thai Toasts with Undo */}
      <ToastContainer
        toasts={store.toasts}
        onDismiss={store.dismissToast}
        hasOpenModal={hasOpenModal}
      />
    </div>
  );
}
