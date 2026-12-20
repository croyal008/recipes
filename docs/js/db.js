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

// Photos are kept as raw bytes, not Blobs. iPhone Safari can lose a Blob that is read
// from the database and saved again (for example when a recipe is favorited).
async function pack(r) {
  if (!(r && r.image instanceof Blob)) return r;
  const { image, ...rest } = r;
  try { return { ...rest, image: { bytes: await image.arrayBuffer(), type: image.type || 'image/jpeg' } }; }
  catch { return rest; } // unreadable photo: save the recipe without it
}
function unpack(r) {
  if (r && r.image && r.image.bytes instanceof ArrayBuffer) {
    return { ...r, image: new Blob([r.image.bytes], { type: r.image.type || 'image/jpeg' }) };
  }
  return r;
}

export const db = {
  all: async () => (await tx('readonly', s => s.getAll())).map(unpack),
  get: async (id) => unpack(await tx('readonly', s => s.get(id))),
  put: async (r) => { const rec = await pack(r); return tx('readwrite', s => s.put(rec)); },
  // Older installs stored Blobs. Rewrite them as bytes; report any photo that could not be read.
  migratePhotos: async () => {
    const raw = await tx('readonly', s => s.getAll());
    const lost = [];
    for (const r of raw) {
      if (!(r.image instanceof Blob)) continue;
      let ok = false;
      try { ok = (await r.image.arrayBuffer()).byteLength > 0; } catch { /* unreadable */ }
      if (!ok) { delete r.image; lost.push(r.id); }
      await db.put(r);
    }
    return lost;
  },
  remove: (id) => tx('readwrite', s => s.delete(id)),
  clear: () => tx('readwrite', s => s.clear()),
};

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
