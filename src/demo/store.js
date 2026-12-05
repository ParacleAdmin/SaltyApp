/** Tiny IndexedDB key-value store for the demo database file. */
const DB_NAME = 'saltybank-demo';
const STORE = 'kv';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const idb = await open();
  return new Promise((resolve, reject) => {
    const t = idb.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      idb.close();
      resolve(r?.result);
    };
    t.onerror = () => reject(t.error);
  });
}

export const loadBytes = (key) => run('readonly', (s) => s.get(key)).catch(() => null);
export const saveBytes = (key, bytes) => run('readwrite', (s) => s.put(bytes, key));
export const clearAll = () => run('readwrite', (s) => s.clear());
