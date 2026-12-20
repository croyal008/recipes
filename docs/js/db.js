// Tiny IndexedDB store. Everything stays on this device.
const DB_NAME = 'mise';
const STORE = 'recipes';
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  // Ask the browser not to clear our data when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  return dbp;
}

function tx(mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const out = fn(store);
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
  }));
}

export const db = {
  all: () => tx('readonly', s => s.getAll()),
  get: (id) => tx('readonly', s => s.get(id)),
  put: (r) => tx('readwrite', s => s.put(r)),
  remove: (id) => tx('readwrite', s => s.delete(id)),
  clear: () => tx('readwrite', s => s.clear()),
};

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
