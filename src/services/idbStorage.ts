import { MediaOutboxItem } from '../types/sync';

const DB_NAME = 'JodNgoenLocalDB';
const DB_VERSION = 1;
const STORE_BLOBS = 'media_blobs';
const STORE_OUTBOX = 'media_outbox';
const MAX_LRU_ENTRIES = 40;

interface StoredBlobRecord {
  key: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  updatedAt: string;
}

/**
 * In-memory LRU Cache for Object URLs capped strictly at 40 entries
 * to keep RAM footprint bounded across long sessions.
 */
class MediaUrlLruCache {
  private map = new Map<string, string>();
  private readonly maxEntries: number;

  constructor(maxEntries = MAX_LRU_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get(key: string): string | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, objectUrl: string): void {
    if (this.map.has(key)) {
      const existing = this.map.get(key);
      if (existing && existing !== objectUrl && existing.startsWith('blob:')) {
        URL.revokeObjectURL(existing);
      }
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestUrl = this.map.get(oldestKey);
        if (oldestUrl && oldestUrl.startsWith('blob:')) {
          URL.revokeObjectURL(oldestUrl);
        }
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, objectUrl);
  }

  delete(key: string): void {
    const existing = this.map.get(key);
    if (existing && existing.startsWith('blob:')) {
      URL.revokeObjectURL(existing);
    }
    this.map.delete(key);
  }

  clear(): void {
    for (const url of this.map.values()) {
      if (url && url.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
    }
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  get capacity(): number {
    return this.maxEntries;
  }
}

const objectUrlCache = new MediaUrlLruCache(MAX_LRU_ENTRIES);
/** Phase 10: In-flight Promise deduplication to prevent concurrent revokeObjectURL races */
const inFlightUrlPromises = new Map<string, Promise<string | null>>();

const fallbackBlobs = new Map<string, StoredBlobRecord>();
const fallbackOutbox = new Map<string, MediaOutboxItem>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openDatabase().then((db) => {
    if (!db) return null;
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (err) {
        reject(err);
      }
    });
  });
}

export async function putMediaBlob(key: string, blob: Blob): Promise<void> {
  const record: StoredBlobRecord = {
    key,
    blob,
    mimeType: blob.type || 'image/jpeg',
    sizeBytes: blob.size,
    updatedAt: new Date().toISOString(),
  };

  inFlightUrlPromises.delete(key);
  const objUrl = URL.createObjectURL(blob);
  objectUrlCache.set(key, objUrl);

  try {
    const db = await openDatabase();
    if (!db) {
      fallbackBlobs.set(key, record);
      return;
    }
    await runTx(STORE_BLOBS, 'readwrite', (store) => store.put(record));
  } catch {
    fallbackBlobs.set(key, record);
  }
}

export async function getMediaBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openDatabase();
    if (!db) {
      return fallbackBlobs.get(key)?.blob ?? null;
    }
    const rec = await runTx<StoredBlobRecord | undefined>(
      STORE_BLOBS,
      'readonly',
      (store) => store.get(key)
    );
    return rec?.blob ?? fallbackBlobs.get(key)?.blob ?? null;
  } catch {
    return fallbackBlobs.get(key)?.blob ?? null;
  }
}

export async function listAllMediaBlobEntries(): Promise<
  Array<{ key: string; blob: Blob; mimeType: string; sizeBytes: number }>
> {
  try {
    const db = await openDatabase();
    if (!db) {
      return Array.from(fallbackBlobs.values()).map((r) => ({
        key: r.key,
        blob: r.blob,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
      }));
    }
    const records =
      (await runTx<StoredBlobRecord[]>(STORE_BLOBS, 'readonly', (store) => store.getAll())) ?? [];
    return records.map((r) => ({
      key: r.key,
      blob: r.blob,
      mimeType: r.mimeType,
      sizeBytes: r.sizeBytes,
    }));
  } catch {
    return Array.from(fallbackBlobs.values()).map((r) => ({
      key: r.key,
      blob: r.blob,
      mimeType: r.mimeType,
      sizeBytes: r.sizeBytes,
    }));
  }
}

export function getMediaObjectUrl(key: string): Promise<string | null> {
  const cached = objectUrlCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existingPromise = inFlightUrlPromises.get(key);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<string | null> => {
    try {
      const blob = await getMediaBlob(key);
      if (!blob) return null;
      const againCached = objectUrlCache.get(key);
      if (againCached) return againCached;
      const url = URL.createObjectURL(blob);
      objectUrlCache.set(key, url);
      return url;
    } finally {
      inFlightUrlPromises.delete(key);
    }
  })();

  inFlightUrlPromises.set(key, task);
  return task;
}

export async function deleteMediaBlob(key: string): Promise<void> {
  inFlightUrlPromises.delete(key);
  objectUrlCache.delete(key);
  fallbackBlobs.delete(key);
  try {
    await runTx(STORE_BLOBS, 'readwrite', (store) => store.delete(key));
  } catch {
    // Ignore IDB cleanup failures
  }
}

export async function enqueueMediaOutbox(item: MediaOutboxItem): Promise<void> {
  try {
    const db = await openDatabase();
    if (!db) {
      fallbackOutbox.set(item.id, item);
      return;
    }
    await runTx(STORE_OUTBOX, 'readwrite', (store) => store.put(item));
  } catch {
    fallbackOutbox.set(item.id, item);
  }
}

export async function listMediaOutbox(): Promise<MediaOutboxItem[]> {
  try {
    const db = await openDatabase();
    if (!db) {
      return Array.from(fallbackOutbox.values()).sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    }
    const items =
      (await runTx<MediaOutboxItem[]>(STORE_OUTBOX, 'readonly', (store) =>
        store.getAll()
      )) ?? [];
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return Array.from(fallbackOutbox.values()).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt)
    );
  }
}

export async function updateMediaOutboxItem(item: MediaOutboxItem): Promise<void> {
  await enqueueMediaOutbox(item);
}

export async function removeMediaOutboxItem(id: string): Promise<void> {
  fallbackOutbox.delete(id);
  try {
    await runTx(STORE_OUTBOX, 'readwrite', (store) => store.delete(id));
  } catch {
    // Ignore
  }
}

export async function removeMediaOutboxByBlobKey(blobKey: string): Promise<void> {
  if (!blobKey) return;
  const items = await listMediaOutbox();
  const matching = items.filter((item) => item.blobKey === blobKey);
  await Promise.all(matching.map((item) => removeMediaOutboxItem(item.id)));
}

export async function clearAllMediaStorage(): Promise<void> {
  inFlightUrlPromises.clear();
  objectUrlCache.clear();
  fallbackBlobs.clear();
  fallbackOutbox.clear();
  try {
    await runTx(STORE_BLOBS, 'readwrite', (store) => store.clear());
    await runTx(STORE_OUTBOX, 'readwrite', (store) => store.clear());
  } catch {
    // Ignore cleanup errors
  }
}

export async function countMediaOutbox(): Promise<number> {
  const items = await listMediaOutbox();
  return items.length;
}

export function getMediaLruStats(): { entries: number; capacity: number } {
  return {
    entries: objectUrlCache.size,
    capacity: objectUrlCache.capacity,
  };
}
