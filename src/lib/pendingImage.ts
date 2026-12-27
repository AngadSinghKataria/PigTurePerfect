const DB_NAME = 'pigture-perfect-transfer';
const STORE_NAME = 'pending';
const KEY = 'active-image';

export interface PendingImageRecord {
  name: string;
  type: string;
  blob: Blob;
  timestamp: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePendingImage(file: File | Blob, name = 'image.png'): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const record: PendingImageRecord = {
        name: file instanceof File ? file.name : name,
        type: file.type || 'image/png',
        blob: file,
        timestamp: Date.now(),
      };
      tx.objectStore(STORE_NAME).put(record, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful no-op in restricted browsing contexts
  }
}

export async function consumePendingImage(): Promise<PendingImageRecord | null> {
  try {
    const db = await openDb();
    const record = await new Promise<PendingImageRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(KEY);
      getReq.onsuccess = () => {
        const val = (getReq.result as PendingImageRecord | undefined) ?? null;
        if (val) {
          store.delete(KEY);
        }
        resolve(val);
      };
      getReq.onerror = () => reject(getReq.error);
    });
    db.close();
    if (!record) return null;
    if (Date.now() - record.timestamp > 10 * 60 * 1000) return null;
    return record;
  } catch {
    return null;
  }
}
