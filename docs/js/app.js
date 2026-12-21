import { db, newId } from './db.js';
import { settings, DEFAULT_CATEGORIES } from './settings.js';
import { isHeading, scaleLine, servingsNumber, formatMinutes, formatNumber } from './parse.js';
import { syncNow, syncEnabled, lastSynced, markDeleted, resetSyncState } from './sync.js';
import { importFromUrl, importFromPhotos, importFromText, downloadImage, shrinkImage, hasClaude, claudeErrorMessage } from './importers.js';

// Shown in Settings and at the bottom of the library, to tell which build is live.
const VERSION = '1.17';

// ---------- Helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const sheetRoot = $('#sheets');

// Blue-ribbon rosette used to mark favorites. outline=true draws the empty version.
function ribbon(cls = '', outline = false) {
  const dots = Array.from({ length: 12 }, (_, i) => {
    const a = i * Math.PI / 6;
    return `<circle cx="${(28 + 21 * Math.sin(a)).toFixed(1)}" cy="${(26 - 21 * Math.cos(a)).toFixed(1)}" r="4"/>`;
  }).join('');
  if (outline) return `<svg class="ribbon ${cls}" viewBox="0 0 56 74" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"><path d="M18 40 L11 68 L18 62 L23 70 L26 46"/><path d="M38 40 L45 68 L38 62 L33 70 L30 46"/><circle cx="28" cy="26" r="20"/><path d="M28 17.5l2.5 5.2 5.6.8-4 4 .9 5.6-5-2.7-5 2.7.9-5.6-4-4 5.6-.8z"/></g></svg>`;
  return `<svg class="ribbon ${cls}" viewBox="0 0 56 74" aria-hidden="true">
    <path d="M17 34 L9 70 L17 63 L23 72 L27 38Z" fill="#24384f"/><path d="M39 34 L47 70 L39 63 L33 72 L29 38Z" fill="#2f4560"/>
    <g fill="#3d5878">${dots}</g><circle cx="28" cy="26" r="20" fill="#2f4560"/>
    <circle cx="28" cy="26" r="13" fill="#fffaf1" stroke="#b5392b" stroke-width="2"/>
    <path d="M28 18.5l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="#b5392b"/></svg>`;
}

const I = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  chevron: '<path d="M9 18l6-6-6-6"/>',
  flame: '<path d="M12 2c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5z"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M16 6l-4-4-4 4M12 2v13"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0l-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  sort: '<path d="M3 6h18M6 12h12M10 18h4"/>',
};
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

const PALETTE = ['#c8553d', '#6b8f71', '#d08c39', '#557a95', '#a26769', '#7d6b91', '#5f8d8b', '#b5838d'];
function tint(s) {
  let h = 0;
  for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// ---------- State ----------
const state = {
  recipes: [],
  q: '',
  cat: 'All',
  urls: new Map(), // object URLs for stored photos
  checked: new Map(), // recipe id -> Set of checked ingredient indexes
  doneSteps: new Map(),
  scale: new Map(),
  draft: null, // recipe being reviewed after an import
};

function imgSrc(r) {
  if (r.image instanceof Blob) {
    const key = r.id + ':' + r.updatedAt;
    if (!state.urls.has(key)) state.urls.set(key, URL.createObjectURL(r.image));
    return state.urls.get(key);
  }
  return r.imageUrl || '';
}

// Which part of the photo to show when it's cropped (set with "Adjust framing").
function focusStyle(f) {
  return f && Number.isFinite(f.x) && Number.isFinite(f.y) ? ` style="object-position:${f.x}% ${f.y}%"` : '';
}

// Drag on the photo to choose what shows on the recipe card and the recipe page.
function openFraming(src, focus, onSave) {
  let f = { x: focus?.x ?? 50, y: focus?.y ?? 50 };
  const s = sheet(`<h2 class="sheet-title">Adjust framing</h2>
    <p class="sheet-text small">Tap or drag on the part of the photo you want to see.</p>
    <div class="frame-pick" id="framePick"><img src="${esc(src)}" alt="" draggable="false"><span class="frame-dot" id="frameDot"></span></div>
    <div class="frame-previews">
      <div><div class="frame-prev card-shape"><img src="${esc(src)}" alt=""></div><span>Card</span></div>
      <div><div class="frame-prev page-shape"><img src="${esc(src)}" alt=""></div><span>Recipe page</span></div>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-a="center">Center</button><button class="btn primary" data-a="save">Save</button></div>`);
  const box = $('#framePick', s), dot = $('#frameDot', s), img = $('img', box);
  const paint = () => {
    dot.style.left = f.x + '%'; dot.style.top = f.y + '%';
    $$('.frame-prev img', s).forEach(i => { i.style.objectPosition = `${f.x}% ${f.y}%`; });
  };
  const setFrom = (e) => {
    const r = img.getBoundingClientRect();
    f = { x: Math.round(Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100))), y: Math.round(Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100))) };
    paint();
  };
  box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); setFrom(e); });
  box.addEventListener('pointermove', e => { if (box.hasPointerCapture(e.pointerId)) setFrom(e); });
  $('[data-a=center]', s).onclick = () => { f = { x: 50, y: 50 }; paint(); };
  $('[data-a=save]', s).onclick = () => { closeSheets(); onSave(f); };
  paint();
}

async function load() {
  state.recipes = await db.all();
}

function applyTheme() {
  const t = settings.get().theme;
  document.documentElement.dataset.theme = t === 'system' ? '' : t;
}

// ---------- Router ----------
function route() {
  const h = location.hash.slice(1) || '/';
  const [, page, id] = h.split('/');
  closeSheets(true);
  window.scrollTo(0, 0);
  if (!page) return renderLibrary();
  if (page === 'r') return renderRecipe(id);
  if (page === 'edit') return renderEditor(id);
  if (page === 'new') return renderEditor(null);
  if (page === 'settings') return renderSettings();
  renderLibrary();
}
window.addEventListener('hashchange', route);
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };

// ---------- Library ----------
function sortRecipes(list) {
  const s = settings.get().sort;
  const by = {
    recent: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
    az: (a, b) => a.title.localeCompare(b.title),
    cooked: (a, b) => (b.cookCount || 0) - (a.cookCount || 0) || (b.lastCooked || 0) - (a.lastCooked || 0),
    quick: (a, b) => (a.totalTime || 9999) - (b.totalTime || 9999),
  }[s] || (() => 0);
  return [...list].sort(by);
}

function matches(r, q) {
  if (!q) return true;
  const hay = [r.title, r.category, r.description, ...(r.tags || []), ...(r.ingredients || [])].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every(w => hay.includes(w));
}

function renderLibrary() {
  const { categories } = settings.get();
  const counts = {};
  for (const r of state.recipes) counts[r.category] = (counts[r.category] || 0) + 1;
  const favCount = state.recipes.filter(r => r.favorite).length;
  const chips = ['All', ...(favCount ? ['Favorites'] : []), ...categories.filter(c => counts[c])];
  const others = state.recipes.some(r => !categories.includes(r.category));
  if (others) chips.push('Other');
  if (!chips.includes(state.cat)) state.cat = 'All';

  const total = state.recipes.length;
  view.className = 'page library';
  view.innerHTML = `
    <header class="lib-banner">
      <div class="title-card"><h1>Recipes</h1></div>
      <a class="icon-btn banner-btn" href="#/settings" aria-label="Settings">${icon('gear')}</a>
    </header>
    <p class="sub lib-count">${total ? `${total} recipe${total === 1 ? '' : 's'}` : 'Your recipe box'}</p>
    ${total ? `
    <div class="search">
      ${icon('search')}
      <input id="q" type="search" placeholder="Search recipes or ingredients" value="${esc(state.q)}" autocomplete="off" enterkeyhint="search">
    </div>
    <div class="chips-row">
      <nav class="chips" id="chips">
        ${chips.map(c => `<button class="chip ${c === state.cat ? 'on' : ''}" data-cat="${esc(c)}">${c === 'Favorites' ? ribbon('in-chip') + 'Blue ribbon' : esc(c)}</button>`).join('')}
      </nav>
      <button class="icon-btn sm" id="sortBtn" aria-label="Sort">${icon('sort')}</button>
    </div>
    <section id="results"></section>
    <p class="version">Version ${VERSION}</p>` : `
    <section class="empty">
      <div class="empty-art">${icon('flame')}</div>
      <h2>Start your collection</h2>
      <p>Save recipes from any website, snap a photo of a cookbook page or a handwritten card, or type one in.</p>
      <button class="btn primary" id="emptyAdd">${icon('plus')} Add your first recipe</button>
      <p class="version">Version ${VERSION}</p>
    </section>`}
    <button class="fab" id="fab" aria-label="Add recipe">${icon('plus')}</button>`;

  $('#fab').onclick = openAddSheet;
  $('#emptyAdd')?.addEventListener('click', openAddSheet);
  if (!total) return;
  $('#q').addEventListener('input', e => { state.q = e.target.value; renderResults(); });
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    state.cat = b.dataset.cat;
    $$('.chip').forEach(c => c.classList.toggle('on', c === b));
    renderResults();
  });
  $('#sortBtn').onclick = openSortSheet;
  renderResults();
}

function card(r) {
  const src = imgSrc(r);
  const meta = [formatMinutes(r.totalTime), r.category].filter(Boolean).join(' · ');
  return `<a class="card" href="#/r/${r.id}">
    <div class="thumb" style="--tint:${tint(r.category || r.title)}">
      ${src ? `<img src="${esc(src)}" alt="" loading="lazy"${focusStyle(r.imageFocus)}>` : `<span class="initial">${esc((r.title || '?').trim()[0] || '?')}</span>`}
      ${r.favorite ? ribbon('on-card') : ''}
    </div>
    <h3>${esc(r.title || 'Untitled')}</h3>
    <p class="meta">${esc(meta)}</p>
  </a>`;
}

function renderResults() {
  const { categories } = settings.get();
  let list = state.recipes.filter(r => matches(r, state.q));
  // Searching looks through every recipe, whatever category is selected.
  $('#chips')?.classList.toggle('dim', !!state.q);
  if (state.q) { /* no category filter */ }
  else if (state.cat === 'Favorites') list = list.filter(r => r.favorite);
  else if (state.cat === 'Other') list = list.filter(r => !categories.includes(r.category));
  else if (state.cat !== 'All') list = list.filter(r => r.category === state.cat);
  list = sortRecipes(list);
  const el = $('#results');
  if (!list.length) { el.innerHTML = `<p class="none">No recipes match${state.q ? ` “${esc(state.q)}”` : ''}.</p>`; return; }

  // Group by category on the All view when not searching, for an organised feel.
  if (state.cat === 'All' && !state.q && settings.get().sort !== 'az' && list.length > 6) {
    const groups = [...categories, 'Other'].map(c => [c, list.filter(r => c === 'Other' ? !categories.includes(r.category) : r.category === c)]).filter(g => g[1].length);
    el.innerHTML = groups.map(([c, rs]) => `
      <div class="group">
        <button class="group-head" data-cat="${esc(c)}"><h2>${esc(c)}</h2><span>${rs.length} ${icon('chevron', 'sm')}</span></button>
        <div class="rail">${rs.slice(0, 12).map(card).join('')}</div>
      </div>`).join('');
    $$('.group-head', el).forEach(b => b.onclick = () => { state.cat = b.dataset.cat; renderLibrary(); });
  } else {
    el.innerHTML = `<div class="grid">${list.map(card).join('')}</div>`;
  }
}

function openSortSheet() {
  const cur = settings.get().sort;
  const opts = [['recent', 'Recently added'], ['az', 'A to Z'], ['cooked', 'Most cooked'], ['quick', 'Quickest']];
  const s = sheet(`<h2 class="sheet-title">Sort by</h2>
    <div class="list">${opts.map(([k, l]) => `<button class="row" data-k="${k}"><span>${l}</span>${k === cur ? icon('check', 'accent') : ''}</button>`).join('')}</div>`);
  $$('.row', s).forEach(b => b.onclick = () => { settings.set({ sort: b.dataset.k }); closeSheets(); renderResults(); });
}

// ---------- Sheets ----------
function sheet(html, cls = '') {
  closeSheets(true);
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="scrim"></div><div class="sheet ${cls}" role="dialog"><div class="grab"></div>${html}</div>`;
  sheetRoot.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  $('.scrim', wrap).onclick = () => closeSheets();
  return $('.sheet', wrap);
}
function closeSheets(instant) {
  for (const w of $$('.sheet-wrap', sheetRoot)) {
    if (w.dataset.locked && !instant) continue;
    if (instant) { w.remove(); continue; }
    w.classList.remove('open');
    setTimeout(() => w.remove(), 250);
  }
}

function confirmSheet(title, body, okLabel, danger = true) {
  return new Promise(resolve => {
    const s = sheet(`<h2 class="sheet-title">${esc(title)}</h2><p class="sheet-text">${esc(body)}</p>
      <div class="sheet-actions"><button class="btn ghost" data-a="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(okLabel)}</button></div>`);
    $$('[data-a]', s).forEach(b => b.onclick = () => { closeSheets(); resolve(b.dataset.a === 'yes'); });
  });
}

function openAddSheet() {
  const s = sheet(`
    <h2 class="sheet-title">Add a recipe</h2>
    <div class="add-options">
      <button class="add-opt" data-a="url"><span class="ao-ic">${icon('link')}</span><span><b>From a website</b><small>Paste a link to any recipe</small></span></button>
      <button class="add-opt" data-a="photo"><span class="ao-ic">${icon('camera')}</span><span><b>From photos</b><small>Cookbook pages, cards or screenshots</small></span></button>
      <button class="add-opt" data-a="text"><span class="ao-ic">${icon('text')}</span><span><b>Paste text</b><small>From a note, message or email</small></span></button>
      <button class="add-opt" data-a="manual"><span class="ao-ic">${icon('pen')}</span><span><b>Type it in</b><small>Start with a blank recipe</small></span></button>
    </div>`);
  $$('.add-opt', s).forEach(b => b.onclick = () => {
    const a = b.dataset.a;
    if (a === 'url') openUrlSheet();
    if (a === 'photo') pickPhotos();
    if (a === 'text') openTextSheet();
    if (a === 'manual') { state.draft = null; go('#/new'); }
  });
}

function openUrlSheet(prefill = '') {
  const s = sheet(`
    <h2 class="sheet-title">From a website</h2>
    <form class="stack" id="urlForm">
      <input class="field" id="url" type="url" inputmode="url" placeholder="https://…" value="${esc(prefill)}" autocomplete="off" autocapitalize="off" required>
      <button class="btn primary block" type="submit">Import recipe</button>
      <button class="btn ghost block" type="button" id="pasteBtn">Paste link</button>
    </form>`);
  const input = $('#url', s);
  setTimeout(() => input.focus(), 250);
  $('#pasteBtn', s).onclick = async () => {
    try { input.value = (await navigator.clipboard.readText()).trim(); } catch { toast('Long-press the box and choose Paste'); }
  };
  $('#urlForm', s).onsubmit = (e) => { e.preventDefault(); runImport(p => importFromUrl(input.value, p)); };
}

function openTextSheet() {
  const s = sheet(`
    <h2 class="sheet-title">Paste recipe text</h2>
    <p class="sheet-text small">Copy a recipe from Safari with the Copy Recipe shortcut (see the README), or select the recipe text and copy it. Then tap Paste from clipboard.</p>
    <form class="stack" id="textForm">
      <textarea class="field tall" id="rawText" placeholder="Paste the recipe here: title, ingredients and steps." required></textarea>
      <button class="btn ghost block" type="button" id="clipBtn">Paste from clipboard</button>
      <button class="btn primary block" type="submit">Continue</button>
    </form>`);
  const ta = $('#rawText', s);
  $('#clipBtn', s).onclick = async () => {
    try { ta.value = await navigator.clipboard.readText(); if (ta.value.trim()) runImport(p => importFromText(ta.value, p)); }
    catch { toast('Tap the box, then tap Paste'); ta.focus(); }
  };
  $('#textForm', s).onsubmit = (e) => { e.preventDefault(); runImport(p => importFromText(ta.value, p)); };
}

function pickPhotos() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = () => {
    const files = [...input.files];
    if (files.length) runImport(p => importFromPhotos(files, p));
  };
  input.click();
}

async function runImport(fn) {
  const s = sheet(`<div class="working"><div class="spinner"></div><p id="workMsg">Working…</p></div>`);
  s.parentElement.dataset.locked = '1';
  const msg = $('#workMsg', s);
  try {
    const { recipe, via } = await fn(t => { msg.textContent = t; });
    state.draft = { ...recipe, _via: via };
    closeSheets(true);
    go('#/new');
  } catch (e) {
    console.error(e);
    s.parentElement.dataset.locked = '';
    s.innerHTML = `<div class="grab"></div><h2 class="sheet-title">Couldn't import that</h2><p class="sheet-text">${esc(claudeErrorMessage(e))}</p>${e.details ? `<p class="sheet-text small">${esc(e.details)}</p>` : ''}
      <div class="sheet-actions"><button class="btn ghost" id="manualBtn">Paste text</button><button class="btn primary" id="okBtn">OK</button></div>`;
    $('#okBtn', s).onclick = () => closeSheets();
    $('#manualBtn', s).onclick = () => openTextSheet();
  }
}

// ---------- Recipe view ----------
function renderRecipe(id) {
  const r = state.recipes.find(x => x.id === id);
  if (!r) return go('#/');
  const src = imgSrc(r);
  const baseServ = servingsNumber(r.servings);
  const target = state.scale.get(id) ?? baseServ;
  const factor = baseServ ? target / baseServ : (state.scale.get(id) || 1);
  const checked = state.checked.get(id) || new Set();
  const done = state.doneSteps.get(id) || new Set();
  const tab = renderRecipe.tab?.[id] || 'ingredients';
  let stepNo = 0;

  view.className = 'page recipe';
  view.innerHTML = `
    <div class="hero ${src ? '' : 'no-img'}" style="--tint:${tint(r.category || r.title)}">
      ${src ? `<img src="${esc(src)}" alt=""${focusStyle(r.imageFocus)}>` : `<span class="initial">${esc((r.title || '?').trim()[0])}</span><button class="add-photo" id="addPhoto">${icon('camera', 'sm')} Add photo</button>`}
      <div class="hero-bar">
        <a class="icon-btn glass" href="#/" aria-label="Back">${icon('back')}</a>
        <div class="row-gap">
          <button class="icon-btn glass ribbon-btn ${r.favorite ? 'faved' : ''}" id="favBtn" aria-label="Blue ribbon">${ribbon('rb-full')}${ribbon('rb-empty', true)}</button>
          <button class="icon-btn glass" id="moreBtn" aria-label="More">${icon('more')}</button>
        </div>
      </div>
    </div>
    <article class="r-body">
      <p class="eyebrow">${esc(r.category || '')}</p>
      <h1 class="r-title">${esc(r.title)}</h1>
      ${r.description ? `<p class="r-desc">${esc(r.description)}</p>` : ''}
      <div class="facts">
        ${r.prepTime ? `<div><span>Prep</span><b>${formatMinutes(r.prepTime)}</b></div>` : ''}
        ${r.cookTime ? `<div><span>Cook</span><b>${formatMinutes(r.cookTime)}</b></div>` : ''}
        ${r.totalTime ? `<div><span>Total</span><b>${formatMinutes(r.totalTime)}</b></div>` : ''}
      </div>
      ${(r.tags || []).length ? `<div class="tags">${r.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}

      <div class="seg" id="seg">
        <button data-t="ingredients" class="${tab === 'ingredients' ? 'on' : ''}">Ingredients</button>
        <button data-t="steps" class="${tab === 'steps' ? 'on' : ''}">Steps</button>
      </div>

      <section class="panel ${tab === 'ingredients' ? '' : 'hide'}" id="p-ingredients">
        <div class="scaler">
          <span>${baseServ ? 'Servings' : 'Amount'}</span>
          <div class="stepper">
            <button id="sDown" aria-label="Fewer">${icon('minus')}</button>
            <b>${baseServ ? formatNumber(target) : formatNumber(factor) + '×'}</b>
            <button id="sUp" aria-label="More">${icon('plus')}</button>
          </div>
        </div>
        ${r.servings && !baseServ ? `<p class="hint">${esc(r.servings)}</p>` : ''}
        <ul class="ings">
          ${(r.ingredients || []).map((line, i) => isHeading(line)
            ? `<li class="sub">${esc(line.replace(/:$/, ''))}</li>`
            : `<li class="${checked.has(i) ? 'got' : ''}" data-i="${i}"><span class="box">${icon('check')}</span><span>${esc(scaleLine(line, factor))}</span></li>`).join('')}
        </ul>
      </section>

      <section class="panel ${tab === 'steps' ? '' : 'hide'}" id="p-steps">
        <ol class="steps">
          ${(r.steps || []).map((line, i) => isHeading(line)
            ? `<li class="sub">${esc(line.replace(/:$/, ''))}</li>`
            : `<li class="${done.has(i) ? 'done' : ''}" data-i="${i}"><span class="num">${++stepNo}</span><p>${esc(line)}</p></li>`).join('')}
        </ol>
      </section>

      ${r.notes ? `<section class="notes"><h2>Notes</h2><p>${esc(r.notes).replace(/\n/g, '<br>')}</p></section>` : ''}
      ${r.source ? `<a class="source" href="${esc(r.source)}" target="_blank" rel="noopener">${icon('link', 'sm')} ${esc(r.sourceName || r.source)}</a>` : ''}
      ${r.cookCount ? `<p class="cooked">Cooked ${r.cookCount} time${r.cookCount === 1 ? '' : 's'}</p>` : ''}
    </article>
    <div class="cook-bar"><button class="btn primary block" id="cookBtn">${icon('flame')} Start cooking</button></div>`;

  $('#seg').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    renderRecipe.tab = { ...(renderRecipe.tab || {}), [id]: b.dataset.t };
    $$('#seg button').forEach(x => x.classList.toggle('on', x === b));
    $('#p-ingredients').classList.toggle('hide', b.dataset.t !== 'ingredients');
    $('#p-steps').classList.toggle('hide', b.dataset.t !== 'steps');
  };
  $('.ings').onclick = (e) => {
    const li = e.target.closest('li[data-i]'); if (!li) return;
    const set = state.checked.get(id) || new Set();
    const i = +li.dataset.i;
    set.has(i) ? set.delete(i) : set.add(i);
    state.checked.set(id, set);
    li.classList.toggle('got');
  };
  $('.steps').onclick = (e) => {
    const li = e.target.closest('li[data-i]'); if (!li) return;
    const set = state.doneSteps.get(id) || new Set();
    const i = +li.dataset.i;
    set.has(i) ? set.delete(i) : set.add(i);
    state.doneSteps.set(id, set);
    li.classList.toggle('done');
  };
  const step = (dir) => {
    let v;
    if (baseServ) v = Math.max(1, target + dir * (target >= 12 ? 2 : 1));
    else v = Math.max(0.5, Math.round((factor + dir * 0.5) * 2) / 2);
    state.scale.set(id, v);
    const y = window.scrollY;
    renderRecipe(id);
    window.scrollTo(0, y);
  };
  $('#sDown').onclick = () => step(-1);
  $('#sUp').onclick = () => step(1);
  $('#favBtn').onclick = async () => {
    r.favorite = !r.favorite;
    r.updatedAt = Date.now();
    await db.put(r);
    autoSync();
    $('#favBtn').classList.toggle('faved', r.favorite);
    toast(r.favorite ? 'Awarded a blue ribbon' : 'Ribbon removed');
  };
  $('#moreBtn').onclick = () => openRecipeMenu(r);
  $('#addPhoto')?.addEventListener('click', () => changePhoto(r));
  $('#cookBtn').onclick = () => openCookMode(r, factor);
}

function openRecipeMenu(r) {
  const s = sheet(`<h2 class="sheet-title">${esc(r.title)}</h2>
    <div class="list">
      <button class="row" data-a="edit"><span>${icon('pen')} Edit recipe</span></button>
      <button class="row" data-a="photo"><span>${icon('camera')} ${imgSrc(r) ? 'Change photo' : 'Add a photo'}</span></button>
      ${imgSrc(r) ? `<button class="row" data-a="frame"><span>${icon('image')} Adjust photo framing</span></button>` : ''}
      <button class="row" data-a="share"><span>${icon('share')} Share as text</span></button>
      <button class="row danger" data-a="delete"><span>${icon('trash')} Delete recipe</span></button>
    </div>`);
  $$('.row', s).forEach(b => b.onclick = async () => {
    const a = b.dataset.a;
    if (a === 'edit') go(`#/edit/${r.id}`);
    if (a === 'photo') { closeSheets(); changePhoto(r); }
    if (a === 'frame') openFraming(imgSrc(r), r.imageFocus, async (f) => {
      r.imageFocus = f; r.updatedAt = Date.now();
      await db.put(r); await load(); autoSync();
      toast('Framing saved'); renderRecipe(r.id);
    });
    if (a === 'share') { closeSheets(); shareRecipe(r); }
    if (a === 'delete') {
      if (await confirmSheet('Delete this recipe?', `“${r.title}” will be removed from this device.`, 'Delete')) {
        await db.remove(r.id);
        markDeleted(r.id);
        await load();
        autoSync();
        toast('Recipe deleted');
        go('#/');
      }
    }
  });
}

// Take a picture or choose one from the library (iOS offers both for an image picker).
function changePhoto(r) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const f = input.files[0]; if (!f) return;
    r.image = await shrinkImage(f, 1400);
    r.imageUrl = '';
    delete r.imageFocus;
    r.updatedAt = Date.now();
    await db.put(r);
    await load();
    autoSync();
    toast('Photo updated');
    renderRecipe(r.id);
  };
  input.click();
}

function recipeAsText(r) {
  const lines = [r.title, ''];
  if (r.servings) lines.push(r.servings);
  const t = [r.prepTime && `Prep ${formatMinutes(r.prepTime)}`, r.cookTime && `Cook ${formatMinutes(r.cookTime)}`].filter(Boolean).join(' · ');
  if (t) lines.push(t);
  lines.push('', 'INGREDIENTS', ...(r.ingredients || []).map(l => isHeading(l) ? `\n${l}` : `• ${l}`));
  let n = 0;
  lines.push('', 'STEPS', ...(r.steps || []).map(l => isHeading(l) ? `\n${l}` : `${++n}. ${l}`));
  if (r.notes) lines.push('', 'NOTES', r.notes);
  if (r.source) lines.push('', r.source);
  return lines.join('\n');
}

async function shareRecipe(r) {
  const text = recipeAsText(r);
  try {
    if (navigator.share) await navigator.share({ title: r.title, text });
    else { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
  } catch { /* cancelled */ }
}

// ---------- Cook mode ----------
async function openCookMode(r, factor) {
  const steps = (r.steps || []).filter(s => !isHeading(s));
  if (!steps.length) return toast('This recipe has no steps yet');
  let i = 0;
  let lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }

  const el = document.createElement('div');
  el.className = 'cook';
  document.body.appendChild(el);
  document.body.classList.add('no-scroll');

  const close = () => { lock?.release?.().catch(() => {}); el.remove(); document.body.classList.remove('no-scroll'); };
  const draw = () => {
    el.innerHTML = `
      <div class="cook-top">
        <button class="icon-btn" id="cClose" aria-label="Close">${icon('x')}</button>
        <div class="cook-prog"><span style="width:${((i + 1) / steps.length) * 100}%"></span></div>
        <button class="icon-btn" id="cIng" aria-label="Ingredients">${icon('text')}</button>
      </div>
      <p class="cook-count">Step ${i + 1} of ${steps.length}</p>
      <p class="cook-step">${esc(steps[i])}</p>
      <div class="cook-nav">
        <button class="btn ghost" id="cPrev" ${i === 0 ? 'disabled' : ''}>Back</button>
        <button class="btn primary" id="cNext">${i === steps.length - 1 ? 'Done' : 'Next'}</button>
      </div>
      ${lock ? '<p class="cook-awake">Screen stays on while cooking</p>' : ''}`;
    $('#cClose', el).onclick = close;
    $('#cPrev', el).onclick = () => { i = Math.max(0, i - 1); draw(); };
    $('#cNext', el).onclick = async () => {
      if (i < steps.length - 1) { i++; draw(); return; }
      r.cookCount = (r.cookCount || 0) + 1;
      r.lastCooked = Date.now();
      r.updatedAt = Date.now();
      await db.put(r);
      autoSync();
      close();
      toast('Enjoy your meal');
      renderRecipe(r.id);
    };
    $('#cIng', el).onclick = () => {
      const s = sheet(`<h2 class="sheet-title">Ingredients</h2><ul class="ings compact">${(r.ingredients || []).map(l => isHeading(l) ? `<li class="sub">${esc(l.replace(/:$/, ''))}</li>` : `<li><span>${esc(scaleLine(l, factor))}</span></li>`).join('')}</ul>`, 'over-cook');
      s.parentElement.style.zIndex = 60;
    };
  };
  // Swipe left / right between steps
  let x0 = null;
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', e => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) < 60) return;
    if (dx < 0 && i < steps.length - 1) { i++; draw(); }
    if (dx > 0 && i > 0) { i--; draw(); }
  });
  draw();
}

// ---------- Editor ----------
function renderEditor(id) {
  const existing = id ? state.recipes.find(x => x.id === id) : null;
  if (id && !existing) return go('#/');
  const d = existing ? { ...existing } : { ...(state.draft || {}) };
  const isImport = !existing && !!state.draft;
  const { categories } = settings.get();
  const cats = d.category && !categories.includes(d.category) ? [...categories, d.category] : categories;
  if (!d.category) d.category = guessCategory(d) || '';
  let photo = d.image instanceof Blob ? d.image : null;
  let photoUrl = photo ? URL.createObjectURL(photo) : (d.imageUrl || '');
  let removedPhoto = false;
  let focus = d.imageFocus || null;

  const viaNote = { page: 'Imported from the page. Give it a quick look, then save.', claude: 'Claude read this recipe. Check the amounts, then save.', ocr: 'Read from your photo on this device. Text recognition can mix things up, so tidy anything that looks off.', text: 'Sorted from your text. Check that ingredients and steps landed in the right places.' }[d._via];

  view.className = 'page editor';
  view.innerHTML = `
    <header class="ed-head">
      <button class="link-btn" id="cancel">Cancel</button>
      <h1>${existing ? 'Edit recipe' : isImport ? 'Review import' : 'New recipe'}</h1>
      <button class="link-btn strong" id="save">Save</button>
    </header>
    ${viaNote ? `<p class="banner">${esc(viaNote)}</p>` : ''}
    <form class="ed" id="ed" autocomplete="off">
      <button type="button" class="photo-pick ${photoUrl ? 'has' : ''}" id="photoPick">
        ${photoUrl ? `<img src="${esc(photoUrl)}" alt=""${focusStyle(focus)}>` : `${icon('camera')}<span>Take or choose a photo</span>`}
      </button>
      <div class="photo-links" id="photoLinks" ${photoUrl ? '' : 'hidden'}>
        <button type="button" class="link-btn small" id="photoFrame">Adjust framing</button>
        <button type="button" class="link-btn small" id="photoRemove">Remove photo</button>
      </div>

      <label class="fld"><span>Title</span><input name="title" class="field title-field" value="${esc(d.title)}" placeholder="Grandma's lasagna" required></label>
      <div class="two">
        <label class="fld"><span>Category</span>
          <select name="category" class="field">${['', ...cats].map(c => `<option value="${esc(c)}" ${c === d.category ? 'selected' : ''}>${c ? esc(c) : 'Choose…'}</option>`).join('')}</select>
        </label>
        <label class="fld"><span>Servings</span><input name="servings" class="field" value="${esc(d.servings)}" placeholder="4 servings"></label>
      </div>
      <div class="two">
        <label class="fld"><span>Prep (min)</span><input name="prepTime" class="field" inputmode="numeric" value="${d.prepTime || ''}" placeholder="15"></label>
        <label class="fld"><span>Cook (min)</span><input name="cookTime" class="field" inputmode="numeric" value="${d.cookTime || ''}" placeholder="30"></label>
      </div>
      <label class="fld"><span>Short description</span><textarea name="description" class="field" rows="2" placeholder="Optional">${esc(d.description)}</textarea></label>
      <label class="fld"><span>Ingredients</span><small>One per line. End a line with a colon for a group, like “For the sauce:”</small>
        <textarea name="ingredients" class="field mono" rows="8" placeholder="2 cups flour&#10;1 tsp salt&#10;3 eggs">${esc((d.ingredients || []).join('\n'))}</textarea></label>
      <label class="fld"><span>Steps</span><small>Leave a blank line between steps</small>
        <textarea name="steps" class="field" rows="10" placeholder="Preheat the oven to 350°F.&#10;&#10;Mix the dry ingredients.">${esc((d.steps || []).join('\n\n'))}</textarea></label>
      <label class="fld"><span>Notes</span><textarea name="notes" class="field" rows="3" placeholder="Tips, swaps, what you'd change next time">${esc(d.notes)}</textarea></label>
      <label class="fld"><span>Tags</span><input name="tags" class="field" value="${esc((d.tags || []).join(', '))}" placeholder="italian, weeknight"></label>
      <label class="fld"><span>Source link</span><input name="source" class="field" type="url" inputmode="url" value="${esc(d.source)}" placeholder="Optional"></label>
    </form>`;

  const back = () => { state.draft = null; history.length > 1 ? history.back() : go('#/'); };
  $('#cancel').onclick = back;
  $('#photoPick').onclick = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files[0]; if (!f) return;
      photo = await shrinkImage(f, 1400);
      photoUrl = URL.createObjectURL(photo);
      removedPhoto = false;
      focus = null;
      const b = $('#photoPick'); b.classList.add('has'); b.innerHTML = `<img src="${photoUrl}" alt="">`;
      $('#photoLinks').hidden = false;
    };
    input.click();
  };
  $('#photoRemove')?.addEventListener('click', (e) => {
    photo = null; photoUrl = ''; removedPhoto = true;
    focus = null;
    const b = $('#photoPick'); b.classList.remove('has'); b.innerHTML = `${icon('camera')}<span>Take or choose a photo</span>`;
    $('#photoLinks').hidden = true;
  });
  $('#photoFrame').onclick = () => openFraming(photoUrl, focus, (f) => {
    focus = f;
    const im = $('#photoPick img'); if (im) im.style.objectPosition = `${f.x}% ${f.y}%`;
  });

  $('#save').onclick = async () => {
    const f = new FormData($('#ed'));
    const title = String(f.get('title') || '').trim();
    if (!title) { toast('Give the recipe a title'); $('[name=title]').focus(); return; }
    const lines = (s) => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
    const prep = parseInt(f.get('prepTime'), 10) || 0, cook = parseInt(f.get('cookTime'), 10) || 0;
    const now = Date.now();
    const r = {
      ...(existing || {}),
      id: existing?.id || newId(),
      title,
      category: String(f.get('category') || ''),
      servings: String(f.get('servings') || '').trim(),
      prepTime: prep,
      cookTime: cook,
      totalTime: (existing && existing.totalTime > prep + cook && existing.prepTime === prep && existing.cookTime === cook) ? existing.totalTime : (d.totalTime > prep + cook && !existing ? d.totalTime : prep + cook),
      description: String(f.get('description') || '').trim(),
      ingredients: lines(f.get('ingredients')),
      steps: String(f.get('steps') || '').split(/\n\s*\n/).flatMap(block => {
        const ls = block.split('\n').map(x => x.trim()).filter(Boolean);
        // A heading on its own line at the top of a block becomes its own entry.
        if (ls.length > 1 && isHeading(ls[0])) return [ls[0], ls.slice(1).join(' ')];
        return ls.length ? [ls.join(' ')] : [];
      }),
      notes: String(f.get('notes') || '').trim(),
      tags: String(f.get('tags') || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
      source: String(f.get('source') || '').trim(),
      sourceName: d.sourceName || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    if (r.source && !r.sourceName) { try { r.sourceName = new URL(r.source).hostname.replace(/^www\./, ''); } catch { /* ignore */ } }
    if (focus) r.imageFocus = focus; else delete r.imageFocus;
    if (photo) { r.image = photo; r.imageUrl = ''; }
    else if (removedPhoto) { delete r.image; r.imageUrl = ''; }
    else if (!existing && d.imageUrl) {
      r.imageUrl = d.imageUrl;
      $('#save').textContent = 'Saving…';
      const blob = await downloadImage(d.imageUrl);
      if (blob) { r.image = blob; }
    }
    delete r._via;
    await db.put(r);
    state.draft = null;
    await load();
    autoSync();
    toast(existing ? 'Changes saved' : 'Recipe saved');
    if (existing) history.back(); else location.replace(`#/r/${r.id}`);
  };
}

function guessCategory(d) {
  const { categories } = settings.get();
  const hint = `${d.categoryHint || ''} ${d.title || ''} ${(d.tags || []).join(' ')}`.toLowerCase();
  if (!hint.trim()) return '';
  const rules = [
    ['Breakfast', /breakfast|brunch|pancake|waffle|omelet|granola|oatmeal|french toast/],
    ['Desserts', /dessert|cake|cookie|brownie|pie\b|tart|pudding|ice cream|cheesecake|fudge/],
    ['Baking', /bread|baking|muffin|scone|biscuit|loaf|focaccia|bagel|roll/],
    ['Soups & Salads', /soup|stew|chili|chowder|salad|bisque/],
    ['Drinks', /drink|cocktail|smoothie|latte|lemonade|punch|beverage/],
    ['Sides', /side|slaw|mashed|roasted (vegetables|potatoes)|rice pilaf/],
    ['Snacks', /snack|appetizer|dip\b|starter|hors/],
    ['Mains', /main|dinner|entree|entrée|lunch|chicken|beef|pork|pasta|fish|salmon|shrimp|tacos|curry|lasagna/],
  ];
  for (const [c, re] of rules) if (categories.includes(c) && re.test(hint)) return c;
  return categories.find(c => hint.includes(c.toLowerCase())) || '';
}

// ---------- Settings ----------
function renderSettings() {
  const s = settings.get();
  const n = state.recipes.length;
  view.className = 'page settings';
  view.innerHTML = `
    <header class="ed-head">
      <a class="icon-btn" href="#/" aria-label="Back">${icon('back')}</a>
      <h1>Settings</h1>
      <span class="spacer"></span>
    </header>

    <section class="set-group">
      <h2>Sync</h2>
      <p class="set-help">Keeps a copy of every recipe in a private GitHub repository of yours, so nothing is lost if the app is deleted or you get a new phone. The token stays on this device.</p>
      <div class="set-card">
        <label class="fld"><span>Private repository</span>
          <input id="syncRepo" class="field" value="${esc(s.syncRepo || '')}" placeholder="your-name/recipes-data" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label class="fld" style="margin-top:12px"><span>Access token</span>
          <input id="syncToken" class="field" type="password" value="${esc(s.syncToken || '')}" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <p class="set-status" id="syncStatus"></p>
        ${syncEnabled() ? `<button class="btn ghost block" id="syncBtn" style="margin-top:10px">Sync now</button>` : ''}
      </div>
    </section>

    <section class="set-group">
      <h2>Smart import</h2>
      <p class="set-help">Add an Anthropic API key and Claude will read photos, handwriting and pages that don't import cleanly on their own. Each import costs a few cents on your Anthropic account. The key is saved only on this device.</p>
      <div class="set-card">
        <label class="fld"><span>Anthropic API key</span>
          <input id="apiKey" class="field" type="password" value="${esc(s.apiKey)}" placeholder="sk-ant-…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <p class="set-status">${hasClaude() ? `${icon('check', 'sm accent')} Claude is on for imports` : 'Off. Imports use free on-device reading.'}</p>
      </div>
    </section>

    <section class="set-group">
      <h2>Categories</h2>
      <p class="set-help">One per line, in the order you want them shown.</p>
      <div class="set-card"><textarea id="cats" class="field" rows="${Math.max(5, s.categories.length + 1)}">${esc(s.categories.join('\n'))}</textarea>
      <button class="link-btn small" id="resetCats">Reset to defaults</button></div>
    </section>

    <section class="set-group">
      <h2>Appearance</h2>
      <div class="seg wide" id="theme">
        ${[['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button data-k="${k}" class="${s.theme === k ? 'on' : ''}">${l}</button>`).join('')}
      </div>
    </section>

    <section class="set-group">
      <h2>Backup</h2>
      <p class="set-help">Your ${n} recipe${n === 1 ? ' is' : 's are'} stored on this device. Save a backup file now and then, for example to your NAS or Files.</p>
      <div class="set-card list">
        <button class="row" id="exportBtn"><span>Save a backup</span>${icon('chevron', 'sm')}</button>
        <button class="row" id="importBtn"><span>Restore from a backup</span>${icon('chevron', 'sm')}</button>
      </div>
    </section>

    <section class="set-group">
      <h2>Advanced</h2>
      <p class="set-help">Website imports go through a free public relay because recipe sites block apps from reading them directly. If those stop working, paste the address of your own relay here (see the README).</p>
      <div class="set-card"><label class="fld"><span>Page relay address</span>
        <input id="proxy" class="field" value="${esc(s.proxy)}" placeholder="https://my-relay.workers.dev/?url=" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>
    </section>
    <p class="foot">Recipes · version ${VERSION}<br>Recipes stay on your device</p>`;

  $('#apiKey').addEventListener('change', e => { settings.set({ apiKey: e.target.value.trim() }); renderSettings(); toast(e.target.value.trim() ? 'Claude is on for imports' : 'Key removed'); });
  $('#proxy').addEventListener('change', e => { settings.set({ proxy: e.target.value.trim() }); toast('Saved'); });
  $('#cats').addEventListener('change', e => {
    const cats = [...new Set(e.target.value.split('\n').map(x => x.trim()).filter(Boolean))];
    settings.set({ categories: cats.length ? cats : [...DEFAULT_CATEGORIES] });
    autoSync();
    toast('Categories saved');
  });
  $('#resetCats').onclick = () => { settings.set({ categories: [...DEFAULT_CATEGORIES] }); renderSettings(); autoSync(); };
  $('#theme').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    settings.set({ theme: b.dataset.k }); applyTheme();
    $$('#theme button').forEach(x => x.classList.toggle('on', x === b));
  };
  $('#exportBtn').onclick = exportBackup;
  const syncField = (key) => (e) => {
    settings.set({ [key]: e.target.value.trim() });
    resetSyncState();
    renderSettings();
    if (syncEnabled()) autoSync(true);
  };
  $('#syncRepo').addEventListener('change', syncField('syncRepo'));
  $('#syncToken').addEventListener('change', syncField('syncToken'));
  $('#syncBtn')?.addEventListener('click', () => autoSync(true));
  showSyncStatus();
  $('#importBtn').onclick = importBackup;
}

function blobToDataUrl(b) {
  return new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
}
async function exportBackup() {
  const recipes = [];
  for (const r of state.recipes) {
    const copy = { ...r };
    if (r.image instanceof Blob) copy.image = await blobToDataUrl(r.image);
    recipes.push(copy);
  }
  const data = { app: 'recipes', version: 1, exportedAt: new Date().toISOString(), categories: settings.get().categories, recipes };
  const name = `recipes-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Recipes backup' }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function importBackup() {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'application/json,.json';
  input.onchange = async () => {
    const f = input.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.recipes)) throw new Error();
      let count = 0;
      for (const r of data.recipes) {
        if (!r.id || !r.title) continue;
        if (typeof r.image === 'string' && r.image.startsWith('data:')) r.image = await (await fetch(r.image)).blob();
        await db.put(r); count++;
      }
      if (Array.isArray(data.categories) && data.categories.length) {
        settings.set({ categories: [...new Set([...settings.get().categories, ...data.categories])] });
      }
      await load();
      autoSync();
      toast(`Restored ${count} recipe${count === 1 ? '' : 's'}`);
      renderSettings();
    } catch { toast("That file isn't a Recipes backup"); }
  };
  input.click();
}

// ---------- Sync ----------
const sync = { busy: false, error: '', msg: '' };

function showSyncStatus() {
  const el = $('#syncStatus');
  if (!el) return;
  if (!syncEnabled()) { el.textContent = 'Off. Recipes are only on this device.'; return; }
  if (sync.busy) { el.textContent = sync.msg || 'Syncing…'; return; }
  if (sync.error) { el.innerHTML = `<span class="err">${esc(sync.error)}</span>`; return; }
  const t = lastSynced();
  el.innerHTML = t ? `${icon('check', 'sm accent')} Synced ${new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet';
}

async function autoSync(loud = false) {
  if (!syncEnabled()) return;
  sync.busy = true; sync.error = ''; sync.msg = ''; showSyncStatus();
  try {
    const r = await syncNow(m => { sync.msg = m; showSyncStatus(); });
    if (r && (r.pulled || r.removed)) {
      await load();
      const h = location.hash;
      if (!h || h === '#/' || h.startsWith('#/settings')) route();
      else if (h.startsWith('#/r/') && !state.recipes.some(x => x.id === h.slice(4))) go('#/');
    }
    if (loud) toast(r && r.pulled ? `Downloaded ${r.pulled} recipe${r.pulled === 1 ? '' : 's'}` : 'All synced');
  } catch (e) {
    console.warn('Sync failed', e);
    sync.error = e.status ? e.message : "Couldn't reach GitHub. Will try again later.";
    if (loud) toast('Sync failed');
  } finally {
    sync.busy = false;
    showSyncStatus();
  }
}

// Recipes whose photo is still only a web link: download the picture so it works offline.
async function savePhotoLinks() {
  let saved = 0;
  for (const r of state.recipes.filter(x => !(x.image instanceof Blob) && x.imageUrl)) {
    const blob = await downloadImage(r.imageUrl);
    if (!blob) continue;
    const fresh = await db.get(r.id);
    if (!fresh || fresh.image instanceof Blob) continue;
    fresh.image = blob;
    fresh.updatedAt = Date.now();
    await db.put(fresh);
    saved++;
  }
  if (saved) { await load(); if (!location.hash.startsWith('#/edit') && !location.hash.startsWith('#/new')) route(); autoSync(); }
}

// ---------- Start ----------
(async function start() {
  applyTheme();
  try { await db.migratePhotos(); } catch { /* keep going */ }
  await load();
  // Opening the app with ?url=… (for example from an iOS Shortcut) starts a website import.
  const params = new URLSearchParams(location.search);
  const shared = params.get('url') || params.get('text');
  if (shared) history.replaceState(null, '', location.pathname + location.hash);
  route();
  autoSync();
  savePhotoLinks();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync(); });
  if (shared) {
    const m = shared.match(/https?:\/\/\S+/);
    if (m) runImport(p => importFromUrl(m[0], p));
  }
  if ('serviceWorker' in navigator) {
    // When a new version finishes installing, reload once so it shows right away.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !location.hash.startsWith('#/edit') && !location.hash.startsWith('#/new')) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js').then(reg => reg.update()).catch(() => {});
  }
})();
