// Import a recipe from a web page, photos or pasted text.
import { recipeFromHtml, recipeFromText, recipeFromJsonText, pageText, trimToRecipe, siteName } from './parse.js';
import { settings } from './settings.js';

const enc = encodeURIComponent;
const abs = (p) => new URL(p, location.href).href;

// Recipe sites don't allow other sites to read their pages directly from the browser,
// so pages are fetched through a relay. Your own relay (Settings) is tried first, then
// Jina Reader (renders the page like a browser), then plain public CORS proxies.
function relays() {
  const list = [];
  const own = (settings.get().proxy || '').trim();
  if (own) {
    // Accept the relay address with or without "?url=" on the end.
    const base = own.includes('{url}') || /[?&]url=$/.test(own) ? own : own + (own.includes('?') ? '&url=' : (own.endsWith('/') ? '' : '/') + '?url=');
    list.push({ url: u => base.includes('{url}') ? base.replace('{url}', enc(u)) : base + enc(u) });
  }
  list.push(
    { url: u => `https://r.jina.ai/${u}`, headers: { 'X-Return-Format': 'html' }, timeout: 30000 },
    { url: u => `https://api.allorigins.win/raw?url=${enc(u)}` },
    { url: u => `https://api.codetabs.com/v1/proxy?quest=${enc(u)}` },
    { url: u => `https://corsproxy.io/?url=${enc(u)}` },
  );
  return list;
}

async function fetchWithTimeout(url, ms = 15000, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); } finally { clearTimeout(t); }
}

const looksBlocked = (html) => /just a moment|cf-browser-verification|attention required|access denied|captcha/i.test(html.slice(0, 3000)) && !/application\/ld\+json/i.test(html);

// Ask every relay at once and use the first good answer, so a dead relay doesn't make you wait.
// What each one answered is kept, to show when an import fails.
let lastTries = [];
export async function fetchPage(url) {
  const own = (settings.get().proxy || '').trim();
  const names = relays().map((r, i) => (own && i === 0) ? 'Your relay' : (new URL(r.url('x')).hostname.replace(/^api\./, '')));
  lastTries = names.map(n => `${n}: no answer`);
  const tries = relays().map(async (r, i) => {
    try {
      const res = await fetchWithTimeout(r.url(url), r.timeout || 15000, r.headers ? { headers: r.headers } : {});
      if (!res.ok) throw new Error(`error ${res.status}`);
      const html = await res.text();
      if (html.length < 500 || !/<html|<head|<body/i.test(html)) throw new Error('empty page');
      if (looksBlocked(html)) throw new Error('blocked by the site');
      lastTries[i] = `${names[i]}: ok`;
      return html;
    } catch (e) {
      lastTries[i] = `${names[i]}: ${e.name === 'AbortError' ? 'timed out' : e.message === 'Failed to fetch' || e.name === 'TypeError' ? "couldn't connect" : e.message}`;
      throw e;
    }
  });
  try { return await Promise.any(tries); } catch { return null; }
}

// Readable text of a page (Jina Reader's markdown), used when no relay returned the HTML.
export async function fetchPageText(url) {
  try {
    const res = await fetchWithTimeout(`https://r.jina.ai/${url}`, 30000);
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > 300 ? text : null;
  } catch { return null; }
}

// Save the recipe photo on the device so it shows offline.
export async function downloadImage(url) {
  if (!url) return null;
  const tries = [url, ...relays().filter(r => !r.headers).map(r => r.url(url))];
  for (const u of tries) {
    try {
      const res = await fetchWithTimeout(u, 12000);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.type.startsWith('image/') && blob.size > 2000) return await shrinkImage(blob, 1400);
    } catch { /* next */ }
  }
  return null;
}

// ---------- Images ----------
export async function shrinkImage(blob, max = 1400, quality = 0.82) {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
  } catch { return blob; }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

// ---------- Claude ----------
export const hasClaude = () => !!(settings.get().apiKey || '').trim();

function schema(categories) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  const list = { type: 'array', items: str };
  return {
    type: 'object',
    additionalProperties: false,
    required: ['isRecipe', 'title', 'description', 'servings', 'prepMinutes', 'cookMinutes', 'totalMinutes', 'category', 'tags', 'ingredients', 'steps', 'notes'],
    properties: {
      isRecipe: { type: 'boolean' },
      title: str, description: str, servings: str,
      prepMinutes: int, cookMinutes: int, totalMinutes: int,
      category: { type: 'string', enum: categories },
      tags: list, ingredients: list, steps: list, notes: str,
    },
  };
}

const SYSTEM = `You turn recipes into clean, structured data for a personal recipe app.
Copy the recipe faithfully: keep every ingredient with its exact amount and unit, and every step in order. Do not invent ingredients, amounts or steps.
- ingredients: one ingredient per item, amount first (e.g. "2 cups all-purpose flour"). If the recipe groups ingredients (e.g. "For the sauce"), add the group name as its own item ending with a colon.
- steps: one step per item, in plain sentences, without step numbers. Group headings work the same way as for ingredients.
- description: one or two sentences about the dish, or "" if the source has none. Leave out stories, ads and filler.
- servings: as written, e.g. "4 servings" or "Makes 24 cookies"; "" if unknown.
- times in whole minutes, 0 if unknown. totalMinutes includes resting or chilling time when stated.
- category: the best fit from the allowed list.
- tags: up to 4 short lowercase tags such as cuisine, main ingredient or diet (e.g. "italian", "chicken", "vegetarian").
- notes: tips, substitutions or storage notes from the source, or "".
- isRecipe: false if the input doesn't contain a recipe; then leave the other fields empty.
For handwriting or photos, read carefully and fix obvious recognition errors, but keep the cook's wording.`;

async function askClaude(content, { useWebFetch = false } = {}) {
  const { apiKey, categories } = settings.get();
  const { default: Anthropic } = await import('../vendor/anthropic-sdk.js');
  const client = new Anthropic({ apiKey: apiKey.trim(), dangerouslyAllowBrowser: true });
  const params = {
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: schema(categories) } },
    system: SYSTEM,
  };
  if (useWebFetch) params.tools = [{ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 3 }];

  let messages = [{ role: 'user', content }];
  let resp;
  for (let i = 0; i < 4; i++) {
    resp = await client.beta.messages.create({ ...params, messages });
    if (resp.stop_reason !== 'pause_turn') break;
    messages = [...messages, { role: 'assistant', content: resp.content }];
  }
  if (resp.stop_reason === 'refusal') throw new Error('Claude declined to read this one.');
  if (resp.stop_reason === 'max_tokens') throw new Error('That recipe was too long to finish reading.');
  const text = resp.content.filter(b => b.type === 'text').map(b => b.text).join('');
  let out;
  try { out = JSON.parse(text); } catch { throw new Error('Claude sent back something unexpected. Try again.'); }
  if (!out.isRecipe) throw new Error("Claude couldn't find a recipe there.");
  return {
    title: out.title, description: out.description, servings: out.servings,
    prepTime: out.prepMinutes, cookTime: out.cookMinutes, totalTime: out.totalMinutes || out.prepMinutes + out.cookMinutes,
    category: out.category, tags: out.tags, ingredients: out.ingredients, steps: out.steps, notes: out.notes,
  };
}

export function claudeErrorMessage(e) {
  const s = e?.status;
  if (s === 401) return 'Your Anthropic API key was not accepted. Check it in Settings.';
  if (s === 400 && /credit/i.test(e.message)) return 'Your Anthropic account is out of credit.';
  if (s === 429) return 'Claude is busy right now. Try again in a minute.';
  if (s >= 500) return 'Claude is having trouble right now. Try again shortly.';
  return e?.message || 'Something went wrong.';
}

// ---------- Markdown helpers (Jina Reader output) ----------
function markdownImage(md) {
  const m = md.match(/!\[[^\]]*\]\((https?:[^)\s]+\.(?:jpe?g|png|webp)[^)\s]*)\)/i);
  return m ? m[1] : '';
}
function markdownToText(md) {
  const title = (md.match(/^Title:\s*(.+)$/im) || [])[1] || '';
  const body = md.replace(/^(Title|URL Source|Markdown Content|Published Time):.*$/gim, '').split('\n')
    .map(l => l.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^#+\s*/, '').replace(/^\s*[-*+]\s+/, '').replace(/[*_`]/g, '').replace(/^\s*(\d+)\.\s+/, '$1. ').replace(/^=+$|^-{3,}$/, '').trim());
  return trimToRecipe(body.join('\n'), title);
}

// A recipe sorted out of plain page text, or null if it doesn't look like one.
function textRecipe(text, url, image) {
  const r = recipeFromText(text);
  if (r.ingredients.length >= 2 && r.steps.length) return { recipe: { ...r, imageUrl: image || '', source: url, sourceName: siteName(url) }, via: 'text' };
  return null;
}

// ---------- Importers ----------
export async function importFromUrl(url, progress = () => {}) {
  url = url.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  progress('Opening the page…');
  const html = await fetchPage(url);
  if (html) {
    const r = recipeFromHtml(html, url);
    if (r) return { recipe: r, via: 'page' };
    if (hasClaude()) {
      progress('Asking Claude to read the page…');
      const p = pageText(html);
      const r2 = await askClaude([{ type: 'text', text: `Page: ${url}\nTitle: ${p.title}\n\n${p.text}` }]);
      return { recipe: { ...r2, imageUrl: p.image, source: url, sourceName: siteName(url) }, via: 'claude' };
    }
    const p = pageText(html);
    const tr = textRecipe(trimToRecipe(p.text, p.title), url, p.image);
    if (tr) return tr;
  }
  progress('Trying another way in…');
  const md = await fetchPageText(url);
  if (md) {
    if (hasClaude()) {
      progress('Asking Claude to read the page…');
      const r2 = await askClaude([{ type: 'text', text: `Page: ${url}\n\n${md.slice(0, 60000)}` }]);
      return { recipe: { ...r2, imageUrl: markdownImage(md), source: url, sourceName: siteName(url) }, via: 'claude' };
    }
    const tr = textRecipe(markdownToText(md), url, markdownImage(md));
    if (tr) return tr;
  }
  if (hasClaude()) {
    progress('Asking Claude to open the page…');
    const r = await askClaude([{ type: 'text', text: `Get the recipe from this page: ${url}` }], { useWebFetch: true });
    return { recipe: { ...r, source: url, sourceName: siteName(url) }, via: 'claude' };
  }
  const err = new Error(html || md
    ? "Couldn't find a recipe on that page. Open it in Safari, copy the recipe, and use Paste text instead."
    : "This site blocks apps from reading its pages. Open it in Safari, copy the recipe, and use Paste text instead.");
  err.details = lastTries.join(' · ');
  throw err;
}

// The recipe title in a copied web page: usually just above the rating or byline.
function guessTitle(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const ing = lines.findIndex(l => /^\W*ingredients?\b/i.test(l));
  const head = lines.slice(0, ing > 0 ? ing : 30);
  const marker = head.findIndex(l => /^(by\s|updated|published|[\d.]+\s*\(\d+\)|[\d.]+ stars?|\d+ (ratings?|reviews?)|jump to)/i.test(l));
  const ok = l => l.length > 2 && l.length < 80 && !/[.!?:]$/.test(l) && !/^[\d.\s()]+$/.test(l) && !/^(skip to|home|menu|search|recipes?|food|subscribe|sign in)\b/i.test(l);
  if (marker > 0) for (let i = marker - 1; i >= 0; i--) if (ok(head[i])) return head[i];
  return head.find(ok) || '';
}

export async function importFromText(text, progress = () => {}) {
  const fromData = recipeFromJsonText(text);
  if (fromData) return { recipe: fromData, via: 'page' };
  // From the "Copy Recipe" shortcut on a page without recipe data: use its page text.
  let payload = null;
  try { payload = JSON.parse(text.trim().replace(/^SCRAPS:/, '')); } catch { /* plain text */ }
  if (payload && typeof payload.text === 'string' && payload.text.trim()) {
    const { url = '', title = '' } = payload;
    if (hasClaude()) {
      progress('Asking Claude to read the page…');
      const r = await askClaude([{ type: 'text', text: `Page: ${url}\nTitle: ${title}\n\n${payload.text.slice(0, 60000)}` }]);
      return { recipe: { ...r, source: url, sourceName: siteName(url) }, via: 'claude' };
    }
    const r = recipeFromText(trimToRecipe(payload.text, title));
    return { recipe: { ...r, source: url, sourceName: siteName(url) }, via: 'text' };
  }
  if (hasClaude()) {
    progress('Asking Claude to tidy it up…');
    return { recipe: await askClaude([{ type: 'text', text: text.slice(0, 60000) }]), via: 'claude' };
  }
  // A whole copied web page: keep just the recipe part.
  if (text.length > 1500 && /^\W*ingredients?\b/im.test(text)) {
    const r = recipeFromText(trimToRecipe(text, guessTitle(text)));
    return { recipe: r, via: 'text' };
  }
  return { recipe: recipeFromText(text), via: 'text' };
}

export async function importFromPhotos(files, progress = () => {}) {
  const images = [];
  for (const f of files) images.push(await shrinkImage(f, 1600, 0.85));
  if (hasClaude()) {
    progress(`Claude is reading ${images.length > 1 ? 'your photos' : 'your photo'}…`);
    const content = [];
    for (const img of images) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await blobToBase64(img) } });
    content.push({ type: 'text', text: images.length > 1 ? 'These photos are pages of one recipe, in order.' : 'Here is a photo of a recipe.' });
    return { recipe: await askClaude(content), via: 'claude' };
  }
  const text = await ocr(images, progress);
  if (text.replace(/\s/g, '').length < 20) throw new Error("Couldn't find any text in that photo. Try a sharper, well-lit shot.");
  return { recipe: recipeFromText(text), via: 'ocr', text };
}

// ---------- On-device text recognition ----------
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load text recognition.'));
    document.head.appendChild(s);
  });
}

async function ocr(images, progress) {
  progress('Getting text recognition ready…');
  await loadScript(abs('vendor/tesseract/tesseract.min.js'));
  let page = 0;
  const worker = await window.Tesseract.createWorker('eng', 1, {
    workerPath: abs('vendor/tesseract/worker.min.js'),
    corePath: abs('vendor/tesseract/core'),
    langPath: abs('vendor/tesseract/lang'),
    gzip: true,
    logger: m => {
      if (m.status === 'recognizing text') {
        const pct = Math.round(((page + m.progress) / images.length) * 100);
        progress(`Reading text… ${pct}%`);
      }
    },
  });
  try {
    const parts = [];
    for (const img of images) {
      const { data } = await worker.recognize(img);
      parts.push(data.text);
      page++;
    }
    return parts.join('\n\n');
  } finally {
    worker.terminate();
  }
}
