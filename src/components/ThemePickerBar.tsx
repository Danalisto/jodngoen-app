import { Check, Moon, Palette, Sun } from 'lucide-react';
import { AppThemeId } from '../types/sync';

export interface AppThemeMeta {
  id: AppThemeId;
  name: string;
  tagline: string;
  mascot: string;
  lightBg: string;
  lightAccent: string;
  darkBg: string;
  darkAccent: string;
}

export const APP_THEMES: AppThemeMeta[] = [
  {
    id: 'minimal',
    name: 'มินิมอลคลีน',
    tagline: 'ขาวสว่าง สบายตา',
    mascot: '🐻‍❄️',
    lightBg: '#F8FAFC',
    lightAccent: '#0F172A',
    darkBg: '#09090B',
    darkAccent: '#F4F4F5',
  },
  {
    id: 'matcha',
    name: 'มัทฉะลาเต้',
    tagline: 'เขียวละมุนโทนชาเขียว',
    mascot: '🍵',
    lightBg: '#F4F7F2',
    lightAccent: '#2F6F4E',
    darkBg: '#0C120E',
    darkAccent: '#6EE7B7',
  },
  {
    id: 'sakura',
    name: 'ซากุระมิลค์',
    tagline: 'ชมพูพาสเทลสดใส',
    mascot: '🌸',
    lightBg: '#FDF5F7',
    lightAccent: '#C84B78',
    darkBg: '#130C10',
    darkAccent: '#F9A8D4',
  },
  {
    id: 'sky_soda',
    name: 'สกายโซดา',
    tagline: 'ฟ้าโปร่งสดชื่น',
    mascot: '🫧',
    lightBg: '#F2F8FD',
    lightAccent: '#0284C7',
    darkBg: '#0A1016',
    darkAccent: '#7DD3FC',
  },
  {
    id: 'butter',
    name: 'บัตเตอร์ครีม',
    tagline: 'ครีมอบอุ่นสบายตา',
    mascot: '🥐',
    lightBg: '#FCF9F0',
    lightAccent: '#B45309',
    darkBg: '#13100B',
    darkAccent: '#FCD34D',
  },
  {
    id: 'lavender',
    name: 'ลาเวนเดอร์',
    tagline: 'ม่วงพาสเทลนุ่มละมุน',
    mascot: '🪻',
    lightBg: '#F6F4FC',
    lightAccent: '#6D28D9',
    darkBg: '#0E0C15',
    darkAccent: '#C4B5FD',
  },
];

export function getAppThemeMeta(themeId?: AppThemeId): AppThemeMeta {
  return APP_THEMES.find((t) => t.id === themeId) ?? APP_THEMES[0];
}

export function formatThaiGreetingName(rawName?: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/^(คุณ\s*)+/, '').trim();
  if (!cleaned) return '';
  return `คุณ${cleaned}`;
}

interface ThemePickerBarProps {
  themeId?: AppThemeId;
  darkMode: boolean;
  onSelectTheme: (themeId: AppThemeId) => void;
  onToggleDarkMode: () => void;
  variant?: 'studio' | 'popover';
  onAfterSelect?: () => void;
}

export function ThemePickerBar({
  themeId = 'minimal',
  darkMode,
  onSelectTheme,
  onToggleDarkMode,
  variant = 'studio',
  onAfterSelect,
}: ThemePickerBarProps) {
  const activeMeta = getAppThemeMeta(themeId);

  if (variant === 'popover') {
    return (
      <div className="w-full space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
            <Palette className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
            <span>ธีมสี</span>
          </div>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {darkMode ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                โหมดสว่าง
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-indigo-500" />
                โหมดมืด
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {APP_THEMES.map((theme) => {
            const selected = theme.id === themeId;
            const bg = darkMode ? theme.darkBg : theme.lightBg;
            const accent = darkMode ? theme.darkAccent : theme.lightAccent;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => {
                  onSelectTheme(theme.id);
                  onAfterSelect?.();
                }}
                className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left transition-all flex items-center gap-2 ${
                  selected
                    ? 'border-slate-900 dark:border-zinc-100 ring-1 ring-slate-900/20 dark:ring-zinc-100/25 bg-slate-50/90 dark:bg-zinc-900'
                    : 'border-slate-200/80 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-900/60'
                }`}
              >
                <span
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-sm shrink-0 border border-black/10 dark:border-white/15 relative"
                  style={{ backgroundColor: bg }}
                >
                  <span aria-hidden="true">{theme.mascot}</span>
                  <span
                    className="w-2.5 h-2.5 rounded-full absolute -bottom-0.5 -right-0.5 border border-white dark:border-zinc-900"
                    style={{ backgroundColor: accent }}
                  />
                </span>
                <span className="min-w-0 flex-1 text-xs font-semibold text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                  {theme.name}
                </span>
                {selected && (
                  <Check className="w-3.5 h-3.5 text-slate-900 dark:text-zinc-100 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg leading-none" aria-hidden="true">
            {activeMeta.mascot}
          </span>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            ธีมสี · {activeMeta.name}
          </h3>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          {darkMode ? (
            <>
              <Sun className="w-4 h-4 text-amber-400" />
              โหมดสว่าง
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-indigo-500" />
              โหมดมืด
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {APP_THEMES.map((theme) => {
          const selected = theme.id === themeId;
          const previewBg = darkMode ? theme.darkBg : theme.lightBg;
          const previewAccent = darkMode ? theme.darkAccent : theme.lightAccent;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => onSelectTheme(theme.id)}
              className={`group p-3 rounded-2xl border text-left transition-all flex flex-col gap-2 ${
                selected
                  ? 'border-slate-900 dark:border-zinc-100 ring-2 ring-slate-900/12 dark:ring-zinc-100/20 bg-slate-50/70 dark:bg-zinc-900/80'
                  : 'border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-[#121215] hover:border-slate-300 dark:hover:border-zinc-700'
              }`}
            >
              <div
                className="h-10 rounded-xl border border-black/8 dark:border-white/10 px-2.5 flex items-center justify-between"
                style={{ backgroundColor: previewBg }}
              >
                <span className="text-base leading-none" aria-hidden="true">
                  {theme.mascot}
                </span>
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-4.5 h-4.5 rounded-full border border-white/80 dark:border-black/40 shadow-xs"
                    style={{ backgroundColor: previewAccent }}
                  />
                  {selected && (
                    <span className="w-4.5 h-4.5 rounded-full bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
              </div>

              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {theme.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                  {theme.tagline}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
