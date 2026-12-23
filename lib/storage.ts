import type { StudioChatSession, StudioProject } from './types';

const DB_NAME = 'dodo-studio-db';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_CHATS = 'chat_sessions';

function openDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_CHATS)) {
          db.createObjectStore(STORE_CHATS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveProjectLocal(project: StudioProject): Promise<void> {
  const db = await openDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put({ ...project, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadAllProjectsLocal(): Promise<StudioProject[]> {
  const db = await openDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StudioProject[]) ?? [];
        rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteProjectLocal(id: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Persists full chat sessions (including pasted reference images & generated images)
 * inside IndexedDB so large base64 images survive browser reloads without hitting
 * localStorage's 5 MB cap.
 */
export async function saveChatSessionsIdb(sessions: StudioChatSession[]): Promise<boolean> {
  const db = await openDB();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_CHATS, 'readwrite');
      const store = tx.objectStore(STORE_CHATS);
      const keepIds = new Set(sessions.slice(0, 25).map((s) => s.id));
      for (const s of sessions.slice(0, 25)) {
        const clean: StudioChatSession = {
          ...s,
          messages: s.messages.slice(-60).map((m) => ({
            ...m,
            isStreaming: false,
          })),
        };
        store.put(clean);
      }
      // Remove deleted sessions cleanly
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = (keysReq.result as IDBValidKey[]) ?? [];
        for (const k of keys) {
          if (typeof k === 'string' && !keepIds.has(k)) {
            store.delete(k);
          }
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadAllChatSessionsIdb(): Promise<StudioChatSession[]> {
  const db = await openDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHATS, 'readonly');
      const req = tx.objectStore(STORE_CHATS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StudioChatSession[]) ?? [];
        rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}
