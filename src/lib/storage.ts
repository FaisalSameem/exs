/**
 * IndexedDB persistence for the single JSON document.
 *
 * Two slots: the live document and one previous generation. A write that gets
 * interrupted mid-flight therefore falls back to a known-good copy on boot
 * instead of handing back a half-written object.
 */

import type { Doc } from '../types';

const DB_NAME = 'exs';
const DB_VERSION = 1;
const STORE = 'kv';
const KEY_DOC = 'doc';
const KEY_PREV = 'doc.prev';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
  });
  return dbPromise;
}

function readKey<T>(key: string): Promise<T | undefined> {
  return openDB().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error ?? new Error('Read failed'));
      }),
  );
}

function writeKey(key: string, value: unknown): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('Write aborted'));
      }),
  );
}

/** Returns null only when nothing has ever been saved. Caller seeds defaults. */
export async function loadDoc(): Promise<Doc | null> {
  try {
    const current = await readKey<Doc>(KEY_DOC);
    if (current && typeof current === 'object') return current;
  } catch {
    // fall through to the backup slot
  }
  try {
    const previous = await readKey<Doc>(KEY_PREV);
    if (previous && typeof previous === 'object') return previous;
  } catch {
    // nothing recoverable
  }
  return null;
}

export async function saveDoc(doc: Doc, previous: Doc | null): Promise<void> {
  if (previous) {
    try {
      await writeKey(KEY_PREV, previous);
    } catch {
      // The backup slot is best-effort; never block the real save on it.
    }
  }
  await writeKey(KEY_DOC, doc);
}

export async function clearStorage(): Promise<void> {
  await Promise.allSettled([writeKey(KEY_DOC, undefined), writeKey(KEY_PREV, undefined)]);
}

/* ── backup credentials ───────────────────────────────────────────────────────
 * Kept in their own slot, deliberately OUTSIDE the document: anything inside the
 * document would be copied into every manual export and every cloud backup, which
 * is the one way this feature could leak a write token.
 */

const KEY_BACKUP = 'backup';

export interface StoredBackupTarget {
  repo: string;
  token: string;
}

export async function loadBackupTarget(): Promise<StoredBackupTarget | null> {
  try {
    const stored = await readKey<StoredBackupTarget>(KEY_BACKUP);
    if (!stored || typeof stored.repo !== 'string' || typeof stored.token !== 'string') return null;
    return stored;
  } catch {
    return null;
  }
}

export async function saveBackupTarget(target: StoredBackupTarget | null): Promise<void> {
  await writeKey(KEY_BACKUP, target ?? undefined);
}

export interface StorageInfo {
  persisted: boolean;
  usage: number | null;
  quota: number | null;
}

export async function storageInfo(): Promise<StorageInfo> {
  const info: StorageInfo = { persisted: false, usage: null, quota: null };
  try {
    if (navigator.storage?.persisted) info.persisted = await navigator.storage.persisted();
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      info.usage = typeof est.usage === 'number' ? est.usage : null;
      info.quota = typeof est.quota === 'number' ? est.quota : null;
    }
  } catch {
    // Storage APIs are advisory; the UI degrades to "unknown".
  }
  return info;
}

/** Ask the browser to keep our data instead of evicting it under pressure. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    // ignore
  }
  return false;
}
