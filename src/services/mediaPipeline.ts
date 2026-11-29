import { ReceiptAttachment } from '../types/finance';
import { MediaOutboxItem } from '../types/sync';
import { generateId } from '../utils/format';
import { enqueueMediaOutbox, putMediaBlob } from './idbStorage';
import { estimateDataUrlBytes, MAX_THUMBNAIL_BYTES } from './localPersistence';

const FULL_RES_MAX_DIM = 1400;
const THUMB_INITIAL_DIM = 240;

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function drawResizedCanvas(
  img: HTMLImageElement,
  maxDimension: number
): HTMLCanvasElement {
  let { naturalWidth: w, naturalHeight: h } = img;
  if (w > maxDimension || h > maxDimension) {
    const scale = maxDimension / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode image blob'));
      },
      mimeType,
      quality
    );
  });
}

/**
 * Tier 1: Generate an ultra-fast inline thumbnail strictly <= 16KB.
 * Checks WebP support on first encode to avoid futile quality loops on browsers that fall back to PNG.
 */
function encodeCompactThumbnail(img: HTMLImageElement): string {
  const dims = [THUMB_INITIAL_DIM, 180, 140, 100];
  const qualities = [0.72, 0.56, 0.42, 0.3];
  let webpSupported: boolean | null = null;

  for (const dim of dims) {
    const canvas = drawResizedCanvas(img, dim);

    if (webpSupported !== false) {
      for (const q of qualities) {
        const dataUrl = canvas.toDataURL('image/webp', q);
        if (webpSupported === null) {
          webpSupported = dataUrl.startsWith('data:image/webp');
          if (!webpSupported) break;
        }
        if (estimateDataUrlBytes(dataUrl) <= MAX_THUMBNAIL_BYTES) {
          return dataUrl;
        }
      }
    }

    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (estimateDataUrlBytes(dataUrl) <= MAX_THUMBNAIL_BYTES) {
        return dataUrl;
      }
    }
  }

  const tinyCanvas = drawResizedCanvas(img, 80);
  return tinyCanvas.toDataURL('image/jpeg', 0.35);
}

/**
 * Tier 2: Compress full-resolution slip image (max 1400px) into a compact Blob.
 */
async function encodeFullResBlob(img: HTMLImageElement): Promise<Blob> {
  const canvas = drawResizedCanvas(img, FULL_RES_MAX_DIM);
  return canvasToBlob(canvas, 'image/jpeg', 0.82);
}

export interface StagedReceiptPreview {
  thumbnailDataUrl: string;
  thumbnailBytes: number;
  fullBlob: Blob;
  fullResBytes: number;
  mimeType: string;
}

export interface PreparedReceiptMedia {
  attachment: ReceiptAttachment;
  outboxItem: MediaOutboxItem;
  thumbnailBytes: number;
  fullResBytes: number;
}

/**
 * Phase 10 Privacy Fix — Stage 1 (Memory-only):
 * Resize & encode image strictly in RAM so cancelling a modal NEVER writes orphan blobs to IndexedDB
 * or leaks cancelled receipts to Google Drive outbox!
 */
export async function prepareReceiptImagePreview(
  file: File
): Promise<StagedReceiptPreview> {
  const img = await loadImageFromFile(file);
  const thumbnailDataUrl = encodeCompactThumbnail(img);
  const thumbnailBytes = estimateDataUrlBytes(thumbnailDataUrl);
  const fullBlob = await encodeFullResBlob(img);

  return {
    thumbnailDataUrl,
    thumbnailBytes,
    fullBlob,
    fullResBytes: fullBlob.size,
    mimeType: fullBlob.type || 'image/jpeg',
  };
}

/**
 * Phase 10 Privacy Fix — Stage 2 (Commit on actual Transaction Save):
 * Persist full-res blob to IndexedDB + enqueue UPLOAD_FILE outbox ONLY when user submits the form.
 */
export async function commitPreparedReceiptMedia(
  preview: StagedReceiptPreview,
  transactionId: string
): Promise<PreparedReceiptMedia> {
  const now = new Date().toISOString();
  const attachmentId = generateId('att');
  const blobKey = `slip_${transactionId}_${attachmentId}`;

  await putMediaBlob(blobKey, preview.fullBlob);

  const safeExt = preview.mimeType === 'image/webp' ? 'webp' : 'jpg';
  const fileName = `slip_${transactionId}_${Date.now()}.${safeExt}`;

  const outboxItem: MediaOutboxItem = {
    id: generateId('outbox'),
    transactionId,
    attachmentId,
    blobKey,
    fileName,
    mimeType: preview.mimeType,
    sizeBytes: preview.fullResBytes,
    status: 'pending',
    attempts: 0,
    createdAt: now,
  };

  await enqueueMediaOutbox(outboxItem);

  const attachment: ReceiptAttachment = {
    id: attachmentId,
    thumbnailDataUrl: preview.thumbnailDataUrl,
    mimeType: preview.mimeType,
    sizeBytes: preview.fullResBytes,
    localBlobKey: blobKey,
    uploadStatus: 'pending',
    updatedAt: now,
  };

  return {
    attachment,
    outboxItem,
    thumbnailBytes: preview.thumbnailBytes,
    fullResBytes: preview.fullResBytes,
  };
}

/**
 * Convenience 1-step pipeline for immediate commit contexts.
 */
export async function processReceiptImageFile(
  file: File,
  transactionId: string
): Promise<PreparedReceiptMedia> {
  const preview = await prepareReceiptImagePreview(file);
  return commitPreparedReceiptMedia(preview, transactionId);
}

/**
 * Convert a Blob to pure Base64 string (without data:... prefix) for Apps Script / Managed upload.
 */
export function blobToPureBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read blob as Base64'));
    reader.readAsDataURL(blob);
  });
}
