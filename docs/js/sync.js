// Sync recipes to a private GitHub repository you own, so they survive a deleted
// Home Screen icon or a new phone. Your token and repo name stay on this device;
// nothing personal is stored in the public app.
//
// Layout in the data repo:
//   recipes/<id>.json   one file per recipe (without the photo)
//   photos/<id>.jpg     the recipe photo
//   settings.json       your categories
import { db } from './db.js';
import { settings } from './settings.js';

const STATE_KEY = 'scraps.sync';
const API = 'https://api.github.com';

function state() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY) || '{}'); } catch { return {}; }
}
function saveState(s) { localStorage.setItem(STATE_KEY, JSON.stringify(s)); }

export function syncConfig() {
  const { syncRepo = '', syncToken = '' } = settings.get();
  return { repo: syncRepo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, ''), token: syncToken.trim() };
}
export const syncEnabled = () => { const c = syncConfig(); return !!(c.repo.includes('/') && c.token); };
export const lastSynced = () => state().last || 0;

async function gh(path, opts = {}) {
  const { repo, token } = syncConfig();
  const res = await fetch(`${API}/repos/${repo}${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    cache: 'no-store',
  });
  return res;
}

function b64FromText(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function blobToB64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

// Fingerprint of what we upload, to skip unchanged files.
function stamp(r) { return String(r.updatedAt || 0); }

function recipeJson(r) {
  const { image, ...rest } = r;
  return JSON.stringify({ ...rest, hasPhoto: image instanceof Blob }, null, 1);
}

async function putFile(path, contentB64, message, sha) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await gh(`/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content: contentB64, ...(sha ? { sha } : {}) }) });
    if (res.ok) return (await res.json()).content.sha;
    if ((res.status === 409 || res.status === 422) && attempt === 0) {
      // Our copy of the file's version is out of date: look it up and try again.
      const cur = await gh(`/contents/${path}`);
      sha = cur.ok ? (await cur.json()).sha : undefined;
      continue;
    }
    throw await apiError(res);
  }
}

async function deleteFile(path, message, sha) {
  if (!sha) {
    const cur = await gh(`/contents/${path}`);
    if (cur.status === 404) return;
    sha = (await cur.json()).sha;
  }
  const res = await gh(`/contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message, sha }) });
  if (!res.ok && res.status !== 404) throw await apiError(res);
}

async function apiError(res) {
  let msg = '';
  try { msg = (await res.json()).message || ''; } catch { /* ignore */ }
  const e = new Error(
    res.status === 401 ? 'GitHub did not accept the access token. Check it in Settings.'
      : res.status === 404 ? "Couldn't find that repository. Check the name, and that the token can access it."
        : res.status === 403 ? 'The token is missing permission to change files (Contents: Read and write).'
          : `GitHub error ${res.status}${msg ? `: ${msg}` : ''}`);
  e.status = res.status;
  return e;
}

// List every file in the data repo with its version id.
async function remoteTree() {
  const repoRes = await gh('');
  if (!repoRes.ok) throw await apiError(repoRes);
  const branch = (await repoRes.json()).default_branch || 'main';
  const res = await gh(`/git/trees/${branch}?recursive=1`);
  if (res.status === 409) return { branch, files: {} }; // empty repository
  if (!res.ok) throw await apiError(res);
  const files = {};
  for (const t of (await res.json()).tree) if (t.type === 'blob') files[t.path] = t.sha;
  return { branch, files };
}

async function getRaw(path, asBlob) {
  const res = await gh(`/contents/${path}`, { headers: { Accept: 'application/vnd.github.raw' } });
  if (!res.ok) throw await apiError(res);
  return asBlob ? res.blob() : res.text();
}

let running = null;
let queued = false;

// Two-way sync. Safe to call any time; calls made while one is running are merged.
export function syncNow(onStatus = () => {}) {
  if (!syncEnabled()) return Promise.resolve({ skipped: true });
  if (running) { queued = true; return running; }
  running = (async () => {
    try {
      let result;
      do { queued = false; result = await doSync(onStatus); } while (queued);
      return result;
    } finally { running = null; }
  })();
  return running;
}

async function doSync(onStatus) {
  const st = state();
  st.files = st.files || {};   // path -> sha we last saw on GitHub
  st.pushed = st.pushed || {}; // recipe id -> stamp we last uploaded or downloaded
  st.deleted = st.deleted || []; // ids deleted here, waiting to be removed on GitHub
  const { files: remote } = await remoteTree();
  const local = await db.all();
  const localById = new Map(local.map(r => [r.id, r]));
  let pulled = 0, pushed = 0, removed = 0;

  // 1. Deletions made on this phone.
  for (const id of [...st.deleted]) {
    for (const path of [`recipes/${id}.json`, `photos/${id}.jpg`]) {
      if (remote[path]) { await deleteFile(path, `Delete recipe ${id}`, remote[path]); delete remote[path]; }
      delete st.files[path];
    }
    delete st.pushed[id];
    st.deleted = st.deleted.filter(x => x !== id);
    removed++;
    saveState(st);
  }

  // 2. Changes made elsewhere (another install, or restored history): download them.
  for (const [path, sha] of Object.entries(remote)) {
    const m = path.match(/^recipes\/(.+)\.json$/);
    if (!m || st.files[path] === sha) continue;
    const id = m[1];
    const remoteRecipe = JSON.parse(await getRaw(path));
    const mine = localById.get(id);
    if (mine && (mine.updatedAt || 0) > (remoteRecipe.updatedAt || 0)) { st.files[path] = sha; continue; } // ours is newer; pushed below
    const { hasPhoto, ...r } = remoteRecipe;
    const photoPath = `photos/${id}.jpg`;
    if (hasPhoto && remote[photoPath]) {
      try { r.image = await getRaw(photoPath, true); st.files[photoPath] = remote[photoPath]; } catch { /* keep going without it */ }
    }
    await db.put(r);
    localById.set(id, r);
    st.files[path] = sha;
    st.pushed[id] = stamp(r);
    pulled++;
    onStatus(`Downloaded ${pulled} recipe${pulled === 1 ? '' : 's'}…`);
    saveState(st);
  }

  // 2b. Photos missing on this phone that are saved in sync: download them again.
  for (const r of localById.values()) {
    const photoPath = `photos/${r.id}.jpg`;
    if (r.image instanceof Blob || !remote[photoPath] || st.pushed[r.id] !== stamp(r)) continue;
    try {
      r.image = await getRaw(photoPath, true);
      await db.put(r);
      st.files[photoPath] = remote[photoPath];
      pulled++;
      saveState(st);
    } catch { /* try again next time */ }
  }

  // 3. Recipes removed on another install: remove here too.
  for (const r of [...localById.values()]) {
    const path = `recipes/${r.id}.json`;
    if (st.files[path] && !remote[path]) {
      await db.remove(r.id);
      localById.delete(r.id);
      delete st.files[path];
      delete st.pushed[r.id];
      removed++;
    }
  }

  // 4. New or changed recipes on this phone: upload them.
  for (const r of localById.values()) {
    if (st.pushed[r.id] === stamp(r) && st.files[`recipes/${r.id}.json`]) continue;
    onStatus(`Saving “${r.title}”…`);
    const photoPath = `photos/${r.id}.jpg`;
    if (r.image instanceof Blob) {
      st.files[photoPath] = await putFile(photoPath, await blobToB64(r.image), `Photo for ${r.title}`, remote[photoPath] || st.files[photoPath]);
    } else if (remote[photoPath]) {
      await deleteFile(photoPath, `Remove photo for ${r.title}`, remote[photoPath]);
      delete st.files[photoPath];
    }
    const path = `recipes/${r.id}.json`;
    st.files[path] = await putFile(path, b64FromText(recipeJson(r)), `Save ${r.title}`, remote[path] || st.files[path]);
    st.pushed[r.id] = stamp(r);
    pushed++;
    saveState(st);
  }

  // 5. Categories.
  const cats = JSON.stringify({ categories: settings.get().categories }, null, 1);
  if (remote['settings.json'] && remote['settings.json'] !== st.files['settings.json']) {
    try {
      const remoteCats = JSON.parse(await getRaw('settings.json')).categories;
      if (Array.isArray(remoteCats) && remoteCats.length) settings.set({ categories: remoteCats });
      st.files['settings.json'] = remote['settings.json'];
      st.cats = JSON.stringify({ categories: settings.get().categories }, null, 1);
    } catch { /* ignore */ }
  } else if (st.cats !== cats) {
    st.files['settings.json'] = await putFile('settings.json', b64FromText(cats), 'Save categories', remote['settings.json'] || st.files['settings.json']);
    st.cats = cats;
  }

  st.last = Date.now();
  saveState(st);
  return { pulled, pushed, removed };
}

// Remember a deletion so the next sync removes it from GitHub too.
export function markDeleted(id) {
  const st = state();
  st.deleted = [...new Set([...(st.deleted || []), id])];
  saveState(st);
}

// Forget what we know about the remote (used when the repo or token changes).
export function resetSyncState() { localStorage.removeItem(STATE_KEY); }
