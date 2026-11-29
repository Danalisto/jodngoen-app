import { useState } from 'react';
import {
  LayoutGrid,
  TableProperties,
  Plus,
  CreditCard,
  Repeat,
  MoreHorizontal,
  Compass,
  Wallet,
  CalendarRange,
  FileDown,
  FileSpreadsheet,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ActiveTab } from '../types/finance';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenQuickAdd: () => void;
  onOpenExportModal?: () => void;
  onOpenBulkImport?: () => void;
  isAdmin?: boolean;
  recurringBadgeCount?: number;
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  onOpenQuickAdd,
  onOpenExportModal,
  onOpenBulkImport,
  isAdmin = false,
  recurringBadgeCount = 0,
}: MobileBottomNavProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const isMenuTabActive =
    activeTab === 'forecast' ||
    activeTab === 'budgets' ||
    activeTab === 'yearly' ||
    activeTab === 'settings' ||
    activeTab === 'admin';

  const isBillsCardsActive = activeTab === 'recurring' || activeTab === 'cards';

  const navBtnClass = (isActive: boolean) =>
    `relative flex flex-col items-center justify-center min-h-[48px] gap-0.5 transition-colors ${
      isActive
        ? 'text-slate-900 dark:text-zinc-100'
        : 'text-slate-400 dark:text-zinc-500 active:text-slate-700 dark:active:text-zinc-300'
    }`;

  const go = (tab: ActiveTab) => {
    setMenuOpen(false);
    onSelectTab(tab);
  };

  return (
    <>
      {/* Full-Reachability Mobile Menu Bottom Sheet */}
      {menuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="เมนูทั้งหมด"
            className="w-full rounded-t-3xl bg-white dark:bg-[#141418] border-t border-slate-200 dark:border-zinc-800 shadow-2xl px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3"
          >
            <div className="flex justify-center">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
            </div>

            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                เมนูทั้งหมด
              </h2>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="ปิดเมนู"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => go('recurring')}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-colors ${
                  activeTab === 'recurring'
                    ? 'app-accent-soft border-transparent font-semibold'
                    : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200'
                }`}
              >
                <Repeat className="w-4 h-4 shrink-0 text-indigo-500" />
                <span className="text-xs font-semibold truncate">บิล & หารเงิน</span>
              </button>

              <button
                type="button"
                onClick={() => go('cards')}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-colors ${
                  activeTab === 'cards'
                    ? 'app-accent-soft border-transparent font-semibold'
                    : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200'
                }`}
              >
                <CreditCard className="w-4 h-4 shrink-0 text-sky-500" />
                <span className="text-xs font-semibold truncate">บัตร & ผ่อนชำระ</span>
              </button>

              <button
                type="button"
                onClick={() => go('forecast')}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-colors ${
                  activeTab === 'forecast'
                    ? 'app-accent-soft border-transparent font-semibold'
                    : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200'
                }`}
              >
                <Compass className="w-4 h-4 shrink-0 text-emerald-500" />
                <span className="text-xs font-semibold truncate">วางแผน & เป้าออม</span>
              </button>

              <button
                type="button"
                onClick={() => go('budgets')}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-colors ${
                  activeTab === 'budgets'
                    ? 'app-accent-soft border-transparent font-semibold'
                    : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200'
                }`}
              >
                <Wallet className="w-4 h-4 shrink-0 text-amber-500" />
                <span className="text-xs font-semibold truncate">งบรายหมวด</span>
              </button>

              <button
                type="button"
                onClick={() => go('yearly')}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-colors ${
                  activeTab === 'yearly'
                    ? 'app-accent-soft border-transparent font-semibold'
                    : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200'
                }`}
              >
                <CalendarRange className="w-4 h-4 shrink-0 text-violet-500" />
                <span className="text-xs font-semibold truncate">สรุปรายปี 12 เดือน</span>
              </button>

              {onOpenExportModal && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenExportModal();
                  }}
                  className="p-3 rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200 text-left flex items-center gap-2.5 transition-colors"
                >
                  <FileDown className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span className="text-xs font-semibold truncate">ส่งออก PDF / Excel</span>
                </button>
              )}

              {onOpenBulkImport && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenBulkImport();
                  }}
                  className="p-3 rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200 text-left flex items-center gap-2.5 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0 text-slate-600 dark:text-zinc-400" />
                  <span className="text-xs font-semibold truncate">นำเข้าข้อมูล</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => go('settings')}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-colors ${
                  activeTab === 'settings'
                    ? 'app-accent-soft border-transparent font-semibold'
                    : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-200'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0 text-slate-600 dark:text-zinc-400" />
                <span className="text-xs font-semibold truncate">ตั้งค่า & ซิงก์ข้อมูล</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => go('admin')}
                  className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 col-span-2 transition-colors ${
                    activeTab === 'admin'
                      ? 'app-accent-soft border-transparent font-semibold'
                      : 'border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-semibold truncate">ผู้ดูแลระบบ</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fixed 5-Slot Bottom Navigation */}
      <nav
        aria-label="แถบนำทางหลัก"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 app-sidebar-surface backdrop-blur-xl border-t pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-15 px-1">
          <button
            type="button"
            onClick={() => onSelectTab('dashboard')}
            className={navBtnClass(activeTab === 'dashboard')}
          >
            <LayoutGrid
              className="w-[21px] h-[21px]"
              strokeWidth={activeTab === 'dashboard' ? 2.3 : 1.8}
            />
            <span className="text-xs font-medium tracking-tight whitespace-nowrap">
              หน้าแรก
            </span>
          </button>

          <button
            type="button"
            data-tour="summary-table"
            onClick={() => onSelectTab('table')}
            className={navBtnClass(activeTab === 'table')}
          >
            <TableProperties
              className="w-[21px] h-[21px]"
              strokeWidth={activeTab === 'table' ? 2.3 : 1.8}
            />
            <span className="text-xs font-medium tracking-tight whitespace-nowrap">
              รายการ
            </span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              data-tour="quick-add"
              onClick={onOpenQuickAdd}
              aria-label="จดรายการ"
              className="w-12 h-11 rounded-2xl app-accent-btn flex items-center justify-center shadow-md active:scale-95 transition-transform"
            >
              <Plus className="w-5 h-5" strokeWidth={2.5} />
            </button>
          </div>

          <button
            type="button"
            data-tour="cfo-modules"
            onClick={() => onSelectTab(activeTab === 'recurring' ? 'cards' : 'recurring')}
            className={navBtnClass(isBillsCardsActive)}
          >
            <div className="relative">
              {activeTab === 'cards' ? (
                <CreditCard className="w-[21px] h-[21px]" strokeWidth={2.3} />
              ) : (
                <Repeat
                  className="w-[21px] h-[21px]"
                  strokeWidth={isBillsCardsActive ? 2.3 : 1.8}
                />
              )}
              {recurringBadgeCount > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {recurringBadgeCount > 9 ? '9+' : recurringBadgeCount}
                </span>
              )}
            </div>
            <span className="text-xs font-medium tracking-tight whitespace-nowrap">
              บิล/บัตร
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            className={navBtnClass(menuOpen || isMenuTabActive)}
          >
            <MoreHorizontal
              className="w-[21px] h-[21px]"
              strokeWidth={menuOpen || isMenuTabActive ? 2.3 : 1.8}
            />
            <span className="text-xs font-medium tracking-tight whitespace-nowrap">
              เมนู
            </span>
          </button>
        </div>
      </nav>
    </>
  );
}
