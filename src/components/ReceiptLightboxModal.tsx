import { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  CloudCheck,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { Transaction } from '../types/finance';
import { formatBaht, formatFullThaiDate } from '../utils/format';
import { getMediaObjectUrl } from '../services/idbStorage';

interface ReceiptLightboxModalProps {
  transaction: Transaction | null;
  onClose: () => void;
}

export function ReceiptLightboxModal({
  transaction,
  onClose,
}: ReceiptLightboxModalProps) {
  const [fullResUrl, setFullResUrl] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<'idb' | 'drive' | 'thumb'>('thumb');
  const [driveLoadFailed, setDriveLoadFailed] = useState(false);

  const attachment = transaction?.attachment;
  const fallbackThumb = attachment?.thumbnailDataUrl || transaction?.receiptThumb || null;

  useEffect(() => {
    setDriveLoadFailed(false);
    if (!attachment && !fallbackThumb) {
      setFullResUrl(null);
      return;
    }

    let cancelled = false;

    const loadImage = async () => {
      // 1. Try IndexedDB LRU Cache first (0ms local full-res)
      if (attachment?.localBlobKey) {
        const objUrl = await getMediaObjectUrl(attachment.localBlobKey);
        if (!cancelled && objUrl) {
          setFullResUrl(objUrl);
          setSourceLabel('idb');
          return;
        }
      }
      // 2. Fall back to Google Drive URL if uploaded from another device
      if (attachment?.driveFileUrl) {
        if (!cancelled) {
          setFullResUrl(attachment.driveFileUrl);
          setSourceLabel('drive');
        }
        return;
      }
      // 3. Inline <= 16KB thumbnail fallback
      if (!cancelled) {
        setFullResUrl(fallbackThumb);
        setSourceLabel('thumb');
      }
    };

    void loadImage();

    return () => {
      cancelled = true;
    };
  }, [attachment, fallbackThumb]);

  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [transaction, onClose]);

  if (!transaction || (!attachment && !fallbackThumb)) return null;

  const displaySrc = fullResUrl || fallbackThumb;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`สลิปของ ${transaction.title}`}
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
              {transaction.title} ·{' '}
              <span className="tabular-nums">{formatBaht(transaction.amount)}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums mt-0.5">
              {formatFullThaiDate(transaction.date)}
              {attachment?.sizeBytes
                ? ` · ${Math.round(attachment.sizeBytes / 1024)} KB`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดตัวอย่างสลิป"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Full-Res Image Viewport */}
        <div className="flex-1 overflow-auto bg-slate-100 dark:bg-zinc-950 flex flex-col items-center justify-center p-4 min-h-[260px] gap-3">
          {displaySrc ? (
            <img
              src={displaySrc}
              alt={`ใบเสร็จหรือสลิปของ ${transaction.title}`}
              referrerPolicy="no-referrer"
              onError={() => {
                if (sourceLabel === 'drive') {
                  setDriveLoadFailed(true);
                  setFullResUrl(fallbackThumb);
                  setSourceLabel('thumb');
                }
              }}
              className="max-h-[60vh] w-auto rounded-xl object-contain shadow-sm"
            />
          ) : (
            <p className="text-xs text-slate-400 dark:text-zinc-500">
              ไม่พบไฟล์ภาพในเครื่องหรือบนคลาวด์
            </p>
          )}

          {driveLoadFailed && attachment?.driveFileUrl && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-center gap-2 text-center">
              <span>แสดงภาพย่อแทนเนื่องจากเบราว์เซอร์จำกัดสิทธิ์โหลดรูปตรงจาก Google Drive</span>
              <a
                href={attachment.driveFileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
              >
                เปิดดูไฟล์ต้นฉบับบน Google Drive
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Footer Metadata & Drive Link */}
        <div className="px-5 py-3 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-500 dark:text-zinc-400">
            {attachment?.driveFileUrl ? (
              <>
                <CloudCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>สำรองบน Google Drive แล้ว</span>
              </>
            ) : attachment?.uploadStatus === 'error' ? (
              <>
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>รออัปโหลดซ้ำเข้า Drive</span>
              </>
            ) : (
              <>
                <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                <span>บันทึกไว้ในเครื่องแล้ว</span>
              </>
            )}
          </div>

          {attachment?.driveFileUrl && (
            <a
              href={attachment.driveFileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-zinc-100 hover:underline underline-offset-2"
            >
              เปิดดูไฟล์ต้นฉบับบน Google Drive
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
