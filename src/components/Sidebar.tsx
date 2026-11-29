import {
  LayoutGrid,
  TableProperties,
  Wallet,
  Cloud,
  Plus,
  Moon,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  FileSpreadsheet,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  Timer,
  HelpCircle,
  Repeat,
  CreditCard,
  Compass,
  Lock,
  CalendarRange,
  ShieldCheck,
  FileDown,
} from 'lucide-react';
import { ActiveTab } from '../types/finance';
import { AppThemeId, SyncTelemetry } from '../types/sync';
import { getAppThemeMeta } from './ThemePickerBar';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  darkMode: boolean;
  themeId?: AppThemeId;
  onToggleDarkMode: () => void;
  onOpenQuickAdd: () => void;
  onOpenBulkImport: () => void;
  onOpenExportModal?: () => void;
  onOpenWhyBest?: () => void;
  onStartTour: () => void;
  isAdmin?: boolean;
  recurringBadgeCount?: number;
  telemetry: SyncTelemetry;
  hasScriptUrl: boolean;
  onSyncNow: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'dashboard', label: 'หน้าแรก', icon: LayoutGrid },
  { id: 'table', label: 'รายการ', icon: TableProperties },
  { id: 'recurring', label: 'บิล & หารเงิน', icon: Repeat },
  { id: 'cards', label: 'บัตร & ผ่อนชำระ', icon: CreditCard },
  { id: 'forecast', label: 'วางแผน & เป้าออม', icon: Compass },
  { id: 'yearly', label: 'สรุปรายปี', icon: CalendarRange },
  { id: 'budgets', label: 'งบรายหมวด', icon: Wallet },
  { id: 'settings', label: 'ตั้งค่า & ซิงก์', icon: Cloud },
];

export function formatSyncStatusLabel(
  telemetry: SyncTelemetry,
  hasCloudConfigured: boolean
): string {
  const queued = telemetry.pendingAuditCount + telemetry.mediaOutboxCount;
  if (telemetry.phase === 'offline') {
    return queued > 0 ? `ออฟไลน์ (${queued})` : 'ออฟไลน์';
  }
  if (telemetry.phase === 'needs_e2ee_unlock') {
    return 'รอปลดล็อกคลาวด์';
  }
  if (telemetry.phase === 'waiting_idle_gate') {
    const sec = Math.max(1, telemetry.idleGateCountdownSec);
    return `กำลังรอซิงก์ (${sec} วิ)`;
  }
  if (telemetry.phase === 'pulling') return 'กำลังโหลดข้อมูล...';
  if (telemetry.phase === 'reconciling') return 'กำลังรวมข้อมูล...';
  if (telemetry.phase === 'pushing') return 'กำลังซิงก์...';
  if (telemetry.phase === 'uploading_media') return 'กำลังอัปโหลดสลิป...';
  if (telemetry.phase === 'error') return 'ซิงก์ไม่สำเร็จ';
  if (hasCloudConfigured && (telemetry.phase === 'synced' || telemetry.lastSyncedAt)) {
    return 'ซิงก์แล้ว';
  }
  if (hasCloudConfigured) {
    if (telemetry.activeMode === 'google_drive' && !telemetry.googleConnected) {
      return 'เชื่อมต่อ Google';
    }
    return 'พร้อมซิงก์';
  }
  return 'เก็บในเครื่อง';
}

export function Sidebar({
  activeTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  darkMode,
  themeId = 'minimal',
  onToggleDarkMode,
  onOpenQuickAdd,
  onOpenBulkImport,
  onOpenExportModal,
  onStartTour,
  isAdmin = false,
  recurringBadgeCount = 0,
  telemetry,
  hasScriptUrl,
  onSyncNow,
}: SidebarProps) {
  const themeMeta = getAppThemeMeta(themeId);
  const statusLabel = formatSyncStatusLabel(telemetry, hasScriptUrl);
  const isBusy =
    telemetry.phase === 'pulling' ||
    telemetry.phase === 'reconciling' ||
    telemetry.phase === 'pushing' ||
    telemetry.phase === 'uploading_media';

  const SyncIcon =
    telemetry.phase === 'offline'
      ? WifiOff
      : telemetry.phase === 'needs_e2ee_unlock'
        ? Lock
        : isBusy
          ? RefreshCw
          : telemetry.phase === 'waiting_idle_gate'
            ? Timer
            : telemetry.phase === 'error'
              ? AlertTriangle
              : hasScriptUrl
                ? CheckCircle2
                : Cloud;

  const syncIconColor =
    telemetry.phase === 'offline'
      ? 'text-slate-400 dark:text-zinc-500'
      : telemetry.phase === 'needs_e2ee_unlock'
        ? 'text-amber-500'
        : isBusy
          ? 'text-amber-500 animate-spin'
          : telemetry.phase === 'waiting_idle_gate'
            ? 'text-amber-500'
            : telemetry.phase === 'error'
              ? 'text-rose-500'
              : hasScriptUrl
                ? 'text-emerald-500'
                : 'text-slate-400 dark:text-zinc-500';

  const pendingTotal = telemetry.pendingAuditCount + telemetry.mediaOutboxCount;

  return (
    <aside
      className={`hidden md:flex flex-col shrink-0 h-screen sticky top-0 border-r app-sidebar-surface backdrop-blur-xl transition-all duration-200 select-none ${
        collapsed ? 'w-[76px]' : 'w-[244px]'
      }`}
    >
      {/* Top Brand & Collapse */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200/60 dark:border-zinc-800/80">
        {!collapsed && (
          <button
            type="button"
            onClick={() => onSelectTab('dashboard')}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <span className="w-8 h-8 rounded-xl app-accent-btn flex items-center justify-center font-bold text-sm shrink-0">
              {themeId === 'minimal' ? '฿' : themeMeta.mascot}
            </span>
            <span className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-zinc-100 whitespace-nowrap truncate">
              จดเงิน
            </span>
          </button>
        )}

        {collapsed && (
          <button
            type="button"
            onClick={() => onSelectTab('dashboard')}
            aria-label="จดเงิน"
            className="mx-auto w-9 h-9 rounded-xl app-accent-btn flex items-center justify-center font-bold text-sm"
          >
            {themeId === 'minimal' ? '฿' : themeMeta.mascot}
          </button>
        )}

        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="ย่อแถบข้าง"
            className="hidden lg:flex w-8 h-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary Quick Add CTA */}
      <div className="p-3">
        <button
          type="button"
          onClick={onOpenQuickAdd}
          className={`w-full h-11 rounded-xl app-accent-btn font-medium text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-sm ${
            collapsed ? 'px-0' : 'px-3.5 justify-between'
          }`}
          title="จดรายการด่วน"
        >
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Plus className="w-4 h-4 shrink-0" />
            {!collapsed && <span>จดรายการ</span>}
          </span>
          {!collapsed && (
            <kbd className="hidden lg:inline-block text-xs font-mono-code px-1.5 py-0.5 rounded bg-white/18 dark:bg-black/15 opacity-85">
              ⌘K
            </kbd>
          )}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
        {NAV_ITEMS.slice(0, 2).map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-tour={item.id === 'table' ? 'summary-table' : undefined}
              onClick={() => onSelectTab(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full h-10 rounded-xl flex items-center gap-3 transition-colors text-sm font-medium whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3'
              } ${
                isActive
                  ? 'bg-slate-100 dark:bg-zinc-800/90 text-slate-900 dark:text-zinc-100 font-semibold'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-50 dark:hover:bg-zinc-800/50'
              }`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </button>
          );
        })}

        <div data-tour="cfo-modules" className="space-y-1">
          {NAV_ITEMS.slice(2).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showBadge = item.id === 'recurring' && recurringBadgeCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={collapsed ? item.label : undefined}
                className={`relative w-full h-10 rounded-xl flex items-center gap-3 transition-colors text-sm font-medium whitespace-nowrap ${
                  collapsed ? 'justify-center px-0' : 'px-3 justify-between'
                } ${
                  isActive
                    ? 'app-accent-soft font-semibold'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100/70 dark:hover:bg-zinc-800/50'
                }`}
              >
                <span className="relative flex items-center gap-3 min-w-0">
                  <span className="relative shrink-0">
                    <Icon className="w-[18px] h-[18px]" />
                    {collapsed && showBadge && (
                      <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                        {recurringBadgeCount > 9 ? '9+' : recurringBadgeCount}
                      </span>
                    )}
                  </span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && showBadge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-xs font-bold tabular-nums">
                    {recurringBadgeCount}
                  </span>
                )}
              </button>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() => onSelectTab('admin')}
              title={collapsed ? 'ผู้ดูแลระบบ' : undefined}
              className={`w-full h-10 rounded-xl flex items-center gap-3 transition-colors text-sm font-medium whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3'
              } ${
                activeTab === 'admin'
                  ? 'app-accent-soft font-semibold'
                  : 'text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30'
              }`}
            >
              <ShieldCheck className="w-[18px] h-[18px] shrink-0" />
              {!collapsed && <span className="truncate">ผู้ดูแลระบบ</span>}
            </button>
          )}
        </div>

        <div className="pt-3 mt-3 border-t border-slate-100 dark:border-zinc-800/80 space-y-1">
          {onOpenExportModal && (
            <button
              type="button"
              onClick={onOpenExportModal}
              title={collapsed ? 'ส่งออกรายงาน' : undefined}
              className={`w-full h-10 rounded-xl flex items-center gap-3 text-sm font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3'
              }`}
            >
              <FileDown className="w-[18px] h-[18px] shrink-0" />
              {!collapsed && <span>ส่งออกรายงาน</span>}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenBulkImport}
            title={collapsed ? 'นำเข้าข้อมูล' : undefined}
            className={`w-full h-10 rounded-xl flex items-center gap-3 text-sm font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors whitespace-nowrap ${
              collapsed ? 'justify-center px-0' : 'px-3'
            }`}
          >
            <FileSpreadsheet className="w-[18px] h-[18px] shrink-0" />
            {!collapsed && <span>นำเข้าข้อมูล</span>}
          </button>

          <button
            type="button"
            onClick={onStartTour}
            title={collapsed ? 'วิธีใช้งาน' : undefined}
            className={`w-full h-10 rounded-xl flex items-center gap-3 text-sm font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors whitespace-nowrap ${
              collapsed ? 'justify-center px-0' : 'px-3'
            }`}
          >
            <HelpCircle className="w-[18px] h-[18px] shrink-0" />
            {!collapsed && <span>วิธีใช้งาน</span>}
          </button>
        </div>
      </nav>

      {/* Bottom Controls */}
      <div className="p-3 border-t border-slate-100 dark:border-zinc-800/80 space-y-1.5">
        <button
          type="button"
          onClick={() => {
            if (telemetry.phase === 'needs_e2ee_unlock' || !hasScriptUrl) {
              onSelectTab('settings');
            } else {
              onSyncNow();
            }
          }}
          title={statusLabel}
          className={`w-full h-10 rounded-xl flex items-center gap-2.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100/80 dark:hover:bg-zinc-800/70 transition-colors ${
            collapsed ? 'justify-center px-0' : 'px-3 justify-between'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <SyncIcon className={`w-4 h-4 shrink-0 ${syncIconColor}`} />
            {!collapsed && <span className="truncate">{statusLabel}</span>}
          </span>
          {!collapsed && pendingTotal > 0 && hasScriptUrl && (
            <span className="tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400">
              {pendingTotal}
            </span>
          )}
        </button>

        <div className={`flex items-center gap-1.5 ${collapsed ? 'flex-col' : ''}`}>
          <button
            type="button"
            onClick={onToggleDarkMode}
            title={darkMode ? 'โหมดสว่าง' : 'โหมดมืด'}
            className={`h-10 rounded-xl flex items-center gap-2.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100/80 dark:hover:bg-zinc-800/70 transition-colors ${
              collapsed ? 'w-full justify-center px-0' : 'flex-1 px-3'
            }`}
          >
            {darkMode ? (
              <Sun className="w-4 h-4 shrink-0 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 shrink-0 text-slate-500" />
            )}
            {!collapsed && <span>{darkMode ? 'โหมดสว่าง' : 'โหมดมืด'}</span>}
          </button>

          {collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="ขยายแถบข้าง"
              className="hidden lg:flex w-full h-9 items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
