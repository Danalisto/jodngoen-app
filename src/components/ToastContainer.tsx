import { Check, Info, RotateCcw, X, AlertCircle } from 'lucide-react';
import { ToastMessage } from '../types/finance';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  hasOpenModal?: boolean;
}

export function ToastContainer({
  toasts,
  onDismiss,
  hasOpenModal = false,
}: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className={`fixed right-4 left-4 md:left-auto md:w-96 z-[80] flex flex-col gap-2 pointer-events-none ${
        hasOpenModal
          ? 'top-[calc(1rem+env(safe-area-inset-top))] md:top-5 md:right-5'
          : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 md:right-6'
      }`}
    >
      {toasts.map((toast) => {
        const Icon =
          toast.type === 'error'
            ? AlertCircle
            : toast.type === 'info'
              ? Info
              : Check;

        const iconColor =
          toast.type === 'error'
            ? 'text-rose-500'
            : toast.type === 'info'
              ? 'text-sky-500'
              : 'text-emerald-500';

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-4 py-3 shadow-lg border border-slate-800 dark:border-zinc-200 transition-all duration-200"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
              <p className="text-sm font-medium truncate">{toast.message}</p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {toast.undoAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.undoAction?.();
                    onDismiss(toast.id);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-white/15 dark:bg-zinc-900/10 hover:bg-white/25 dark:hover:bg-zinc-900/20 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  เลิกทำ
                </button>
              )}
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="ปิดการแจ้งเตือน"
                className="p-1 rounded-md opacity-70 hover:opacity-100 transition-opacity"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
