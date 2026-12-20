// Parsing helpers: quantities, durations, structured recipe data and plain text.

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875, '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 1 / 6, '⅚': 5 / 6 };
const FRAC_CHARS = Object.keys(FRACTIONS).join('');

// ---------- Sections ----------
// A line that ends with ":" (and isn't too long) is a section heading, e.g. "For the sauce:".
export function isHeading(line) {
  const t = (line || '').trim();
  return t.length > 1 && t.length < 60 && /:$/.test(t);
}

// ---------- Quantities & scaling ----------
const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\s*[${FRAC_CHARS}]|\\d+\\/\\d+|\\d*\\.\\d+|\\d+|[${FRAC_CHARS}])`;
const QTY_RE = new RegExp(`^(\\s*)(${NUM})(?:(\\s*(?:-|–|—|to)\\s*)(${NUM}))?`, 'i');

function toNumber(s) {
  s = s.trim();
  let m;
  if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + m[2] / m[3];
  if ((m = s.match(new RegExp(`^(\\d+)\\s*([${FRAC_CHARS}])$`)))) return +m[1] + FRACTIONS[m[2]];
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return m[1] / m[2];
  if (FRACTIONS[s] != null) return FRACTIONS[s];
  return parseFloat(s);
}

const NICE = [[0, ''], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.375, '⅜'], [0.5, '½'], [0.625, '⅝'], [2 / 3, '⅔'], [0.75, '¾'], [0.875, '⅞'], [1, '']];
export function formatNumber(n) {
  if (!isFinite(n)) return '';
  if (n >= 20) return String(Math.round(n));
  const whole = Math.floor(n);
  const frac = n - whole;
  let best = NICE[0], diff = 1;
  for (const f of NICE) { const d = Math.abs(frac - f[0]); if (d < diff) { diff = d; best = f; } }
  if (diff > 0.04) return String(Math.round(n * 100) / 100); // not a friendly fraction
  const w = best[0] === 1 ? whole + 1 : whole;
  if (!best[1]) return String(w);
  return w ? `${w}${best[1]}` : best[1];
}

export function scaleLine(line, factor) {
  if (!factor || factor === 1 || isHeading(line)) return line;
  const m = line.match(QTY_RE);
  if (!m) return line;
  const a = formatNumber(toNumber(m[2]) * factor);
  const b = m[4] ? m[3] + formatNumber(toNumber(m[4]) * factor) : '';
  return m[1] + a + b + line.slice(m[0].length);
}

export function startsWithQuantity(line) {
  return QTY_RE.test(line) || /^\s*(a pinch|pinch|a handful|handful|dash|salt|pepper)\b/i.test(line);
}

// Leading number of a servings string ("Serves 4-6" -> 4)
export function servingsNumber(s) {
  const m = String(s || '').match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : 0;
}

// ---------- Durations ----------
export function isoToMinutes(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return Math.round(v);
  const s = String(v);
  const m = s.match(/P(?:(\d+(?:\.\d+)?)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?/i);
  if (m && (m[1] || m[2] || m[3] || m[4])) return Math.round((+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) + (+m[4] || 0) / 60);
  return textToMinutes(s);
}

export function textToMinutes(s) {
  s = String(s || '').toLowerCase();
  let total = 0;
  const h = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/);
  const mi = s.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/);
  if (h) total += parseFloat(h[1]) * 60;
  if (mi) total += parseInt(mi[1], 10);
  if (!h && !mi) { const n = s.match(/^\s*(\d+)\s*$/); if (n) total = +n[1]; }
  return Math.round(total);
}

export function formatMinutes(min) {
  min = Math.round(min || 0);
  if (!min) return '';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

// ---------- Text cleanup ----------
export function decodeEntities(s) {
  if (!s) return '';
  const t = document.createElement('textarea');
  t.innerHTML = String(s);
  return t.value;
}
export function clean(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

// ---------- schema.org Recipe (JSON-LD / microdata) ----------
function asArray(v) { return v == null ? [] : Array.isArray(v) ? v : [v]; }
function hasType(node, t) { return asArray(node && node['@type']).some(x => String(x).toLowerCase() === t); }

function findRecipeNode(data) {
  const stack = asArray(data);
  while (stack.length) {
    const n = stack.shift();
    if (!n || typeof n !== 'object') continue;
    if (hasType(n, 'recipe')) return n;
    if (n['@graph']) stack.push(...asArray(n['@graph']));
    if (Array.isArray(n)) stack.push(...n);
    if (n.mainEntity) stack.push(...asArray(n.mainEntity));
  }
  return null;
}

function flattenInstructions(v, out = []) {
  for (const item of asArray(v)) {
    if (!item) continue;
    if (typeof item === 'string') {
      // Some sites put all steps in one string separated by newlines.
      item.replace(/<\/(p|li)>|<br\s*\/?>/gi, '\n').split(/\n+/).map(clean).filter(Boolean).forEach(x => out.push(x));
    } else if (hasType(item, 'howtosection')) {
      if (item.name) out.push(clean(item.name).replace(/:?$/, ':'));
      flattenInstructions(item.itemListElement, out);
    } else if (item.itemListElement) {
      flattenInstructions(item.itemListElement, out);
    } else if (item.text || item.name) {
      out.push(clean(item.text || item.name));
    }
  }
  return out;
}

function pickImage(v) {
  for (const img of asArray(v)) {
    if (typeof img === 'string') return img;
    if (img && (img.url || img.contentUrl)) return img.url || img.contentUrl;
  }
  return '';
}

function normalizeSchema(r, url) {
  const yieldVal = asArray(r.recipeYield).map(String);
  const servings = yieldVal.find(y => /\D/.test(y)) || (yieldVal[0] ? `${yieldVal[0]} servings` : '');
  const keywords = typeof r.keywords === 'string' ? r.keywords.split(',') : asArray(r.keywords);
  const tags = [...asArray(r.recipeCuisine), ...keywords].map(clean).filter(t => t && t.length < 30);
  const prep = isoToMinutes(r.prepTime), cook = isoToMinutes(r.cookTime);
  let author = asArray(r.author)[0];
  author = typeof author === 'string' ? author : author && author.name;
  return {
    title: clean(r.name),
    description: clean(r.description),
    imageUrl: pickImage(r.image),
    servings: clean(servings),
    prepTime: prep,
    cookTime: cook,
    totalTime: isoToMinutes(r.totalTime) || prep + cook,
    categoryHint: asArray(r.recipeCategory).map(clean).join(', '),
    tags: [...new Set(tags.map(t => t.toLowerCase()))].slice(0, 6),
    ingredients: asArray(r.recipeIngredient || r.ingredients).map(clean).filter(Boolean),
    steps: flattenInstructions(r.recipeInstructions),
    notes: '',
    source: url || '',
    sourceName: siteName(url) || clean(author || ''),
  };
}

export function siteName(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function recipeFromHtml(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try { data = JSON.parse(s.textContent.trim()); } catch {
      try { data = JSON.parse(s.textContent.trim().replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    }
    const node = findRecipeNode(data);
    if (node) {
      const r = normalizeSchema(node, url);
      if (r.ingredients.length || r.steps.length) return r;
    }
  }
  // Microdata fallback
  const scope = doc.querySelector('[itemtype*="schema.org/Recipe" i]');
  if (scope) {
    const prop = (name) => [...scope.querySelectorAll(`[itemprop="${name}"]`)];
    const val = (el) => el.getAttribute('content') || el.getAttribute('src') || el.getAttribute('datetime') || el.textContent;
    const r = normalizeSchema({
      name: prop('name').map(val)[0],
      description: prop('description').map(val)[0],
      image: prop('image').map(val)[0],
      recipeYield: prop('recipeYield').map(val)[0],
      prepTime: prop('prepTime').map(val)[0],
      cookTime: prop('cookTime').map(val)[0],
      totalTime: prop('totalTime').map(val)[0],
      recipeIngredient: [...prop('recipeIngredient'), ...prop('ingredients')].map(val),
      recipeInstructions: prop('recipeInstructions').map(val),
    }, url);
    if (r.ingredients.length) return r;
  }
  return null;
}

// Pasted recipe data: raw schema.org JSON, or {url, ld: [json strings]} from the "Copy Recipe" shortcut.
export function recipeFromJsonText(text) {
  const t = String(text || '').trim().replace(/^SCRAPS:/, '');
  if (!/^[{[]/.test(t)) return null;
  let data;
  try { data = JSON.parse(t); } catch { return null; }
  const url = data && data.url || '';
  const blocks = data && Array.isArray(data.ld) ? data.ld.map(x => { try { return JSON.parse(x); } catch { return null; } }) : [data];
  for (const b of blocks) {
    const node = findRecipeNode(b);
    if (node) {
      const r = normalizeSchema(node, url);
      if (r.ingredients.length || r.steps.length) return r;
    }
  }
  return null;
}

// Readable text of a page, keeping line breaks between blocks.
export function pageText(html) {
  html = html.replace(/<(br|hr)\b[^>]*>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote|ul|ol|table)>/gi, '$&\n');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,svg,nav,footer,header,iframe,form,aside').forEach(e => e.remove());
  const title = doc.querySelector('meta[property="og:title"]')?.content || doc.title || '';
  const image = doc.querySelector('meta[property="og:image"]')?.content || '';
  const text = (doc.body?.textContent || '').replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return { title: clean(title), image, text: text.slice(0, 60000) };
}

// Cut page text down to the recipe: from just above "Ingredients" to before comments or nutrition.
export function trimToRecipe(text, title = '') {
  let lines = String(text).split('\n').map(l => l.trim()).filter(Boolean);
  let start = lines.findIndex(l => /^\W*(ingredients?|you(?:'|’)?ll need)\b[\s:*]*$/i.test(l));
  if (start > 0) {
    // keep a few lines above for "Serves 8" or times
    let s2 = start;
    for (let i = start - 1; i >= Math.max(0, start - 4); i--) if (/\b(serves|servings|yield|makes|prep|cook|total)\b/i.test(lines[i]) && lines[i].length < 60) s2 = i;
    lines = lines.slice(s2);
  }
  const end = lines.findIndex((l, i) => i > 5 && /^\W*(nutrition|did you make|leave a (comment|reply|review)|\d+ comments?|comments|reader interactions|more recipes|you may also like|related posts|share this|powered by)/i.test(l));
  if (end > 0) lines = lines.slice(0, end);
  const t = String(title).replace(/\s+[|–—-]\s+[^|–—-]*$/, '').trim();
  return [t, ...lines].join('\n');
}

// ---------- Plain text (OCR or pasted) ----------
const ING_HEAD = /^\s*(ingredients?|you(?:'|’)?ll need|what you need)\b[:\s]*$/i;
const STEP_HEAD = /^\s*(directions?|instructions?|method|preparation|steps|how to make( it)?)\b[:\s]*$/i;
const NOTE_HEAD = /^\s*(notes?|tips?|cook'?s notes?)\b[:\s]*$/i;
const META = /\b(serves|servings|yield|makes|prep|cook|total|time)\b/i;

export function recipeFromText(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n').map(l => l.replace(/[•●▪■◦·*]\s*/g, '').replace(/\s+/g, ' ').trim());
  const r = { title: '', description: '', servings: '', prepTime: 0, cookTime: 0, totalTime: 0, tags: [], ingredients: [], steps: [], notes: '' };
  let mode = 'intro';
  const intro = [], notes = [];
  let stepBuf = '';
  const flushStep = () => { if (stepBuf.trim()) r.steps.push(stepBuf.trim()); stepBuf = ''; };

  for (const line of lines) {
    if (!line) { if (mode === 'steps') flushStep(); continue; }
    if (ING_HEAD.test(line)) { mode = 'ing'; continue; }
    if (STEP_HEAD.test(line)) { mode = 'steps'; continue; }
    if (NOTE_HEAD.test(line)) { flushStep(); mode = 'notes'; continue; }
    if (META.test(line) && line.length < 60 && /\d/.test(line)) {
      const l = line.toLowerCase();
      if (/serves|servings|yield|makes/.test(l) && !r.servings) r.servings = line.replace(/^.*?(serves|servings|yield|makes)\s*:?\s*/i, (m, w) => /makes/i.test(w) ? 'Makes ' : '') .trim() || line;
      if (/prep/.test(l)) r.prepTime = textToMinutes(l.split(/prep[^:\d]*:?/)[1] || l);
      if (/cook/.test(l)) r.cookTime = textToMinutes(l.split(/cook[^:\d]*:?/)[1] || l);
      if (/total/.test(l)) r.totalTime = textToMinutes(l.split(/total[^:\d]*:?/)[1] || l);
      if (mode !== 'steps') continue;
    }
    if (mode === 'intro') {
      if (!r.title && line.length < 80) { r.title = line; continue; }
      if (startsWithQuantity(line)) { mode = 'ing'; }
      else { intro.push(line); continue; }
    }
    if (mode === 'ing') {
      // A long sentence-like line after ingredients probably starts the method.
      if (!startsWithQuantity(line) && !isHeading(line) && line.length > 70 && r.ingredients.length > 2) { mode = 'steps'; }
      else { r.ingredients.push(line); continue; }
    }
    if (mode === 'steps') {
      const numbered = line.match(/^step\s*(\d{1,2})[.:)]?\s*(.*)$/i) || line.match(/^(\d{1,2})[.)]\s*(.*)$/);
      if (numbered) { flushStep(); stepBuf = numbered[2]; }
      else if (isHeading(line)) { flushStep(); r.steps.push(line); }
      else stepBuf += (stepBuf ? ' ' : '') + line;
      continue;
    }
    if (mode === 'notes') notes.push(line);
  }
  flushStep();
  if (/^\d+(\s*-\s*\d+)?$/.test(r.servings)) r.servings += ' servings';
  r.description = intro.join(' ').slice(0, 400);
  r.notes = notes.join('\n');
  if (!r.totalTime) r.totalTime = r.prepTime + r.cookTime;
  return r;
}
