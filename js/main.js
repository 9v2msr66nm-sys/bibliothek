import { db } from './db.js';
import { icon, stars } from './icons.js';
import { esc, monthYear, fullDate, dateRange, todayISO, uid, pastel, cmp, emptyBook, normalize, shortDate, parseDateInput } from './util.js';
import { lookupISBN, findCover, normISBN, validISBN, matchTerms, explainTerms, coverSource, KEYS as LOOKUP_KEYS,
  booksByAuthor, titleKey, quickCoverUrl, bookDescription, langName } from './lookup.js';
import { readFileText, parseCSV, FIELDS, autoMap, buildBooks, repeatedDate } from './import.js';
import { makeBackup, readBackup, restoreBackup } from './backup.js';
import { createScanner } from './scan.js';
import { bookPdf, pdfFileName } from './pdf.js';
import { SORTS, MORE, STATUS_LABELS, emptyFilter, applyFilter, sortBooks, bubbles, matchesSearch } from './filter.js';

/* ================= Grundlagen ================= */

const GENRES = ['Roman', 'Erzählung', 'Sachbuch', 'Essay', 'Memoir', 'Lyrik', 'Graphic Novel'];
const STATUS = [['gelesen', 'Gelesen'], ['lesen', 'Am Lesen'], ['wunsch', 'Wunschliste']];
// Interne Werte bleiben gleich (ältere Daten), angezeigt wird: Gekauft · Geschenk · Geliehen
const ORIGIN = [['gekauft', 'Gekauft'], ['geschenkt', 'Geschenk'], ['ausgeliehen', 'Geliehen']];
const DEFAULTS = {
  theme: 'auto', font: 'helvetica', view: 'grid',
  sort: { by: 'title', dir: 'asc' },
  kurz: { readDate: true, rating: true, startDate: true, page: true, wishSince: true, recommended: true },  // + weitere, siehe KURZ_EXTRA
  themes: ['Queer', 'Feministisch', 'Trans', 'Migration', 'Klasse', 'Behinderung', 'Körper', 'Familie', 'Erinnerung', 'Natur', 'Schweiz'],
  themeAlias: {},
  tags: [],          // angelegte Tags (auch ohne Buch)
  kurzExtra: {},     // weitere Angaben der Kurzansicht: { xGenre: ['gelesen', 'lesen'] }
  backupReminder: true,   // wöchentlich ans Backup erinnern (Hinweis in der Bibliothek)
  lastBackup: '',         // Zeitpunkt des letzten gesicherten Backups
  remindAfter: ''         // «Später»: Hinweis erst wieder ab diesem Zeitpunkt
};
const STATUS_KEYS = ['gelesen', 'lesen', 'wunsch'];
// Angaben der Kurzansicht: [Schlüssel, Bezeichnung, Status]
const KURZ = [
  ['readDate', 'Gelesen (Monat und Jahr)', 'gelesen'], ['rating', 'Bewertung', 'gelesen'],
  ['startDate', 'Am Lesen seit', 'lesen'], ['page', 'Seite', 'lesen'],
  ['wishSince', 'Auf der Wunschliste seit', 'wunsch'], ['recommended', 'Empfohlen von', 'wunsch']
];
// Weitere Angaben, die je nach Status in der Kurzansicht stehen können (Standard: nirgends)
const KURZ_EXTRA = [
  ['xGenre', 'Genre', b => esc(b.genre)],
  ['xThemes', 'Themen', b => esc(b.themes.join(', '))],
  ['xTags', 'Tags', b => esc(b.tags.join(', '))],
  ['xTranslator', 'Übersetzt von', b => esc(b.translator)],
  ['xEditor', 'Herausgegeben von', b => esc(b.editor)],
  ['xPublisher', 'Verlag', b => esc(b.publisher)],
  ['xYear', 'Erschienen', b => esc(b.year)],
  ['xPages', 'Seiten', b => esc(b.pages)],
  ['xFormat', 'Format', b => esc(formatLabel(b))],
  ['xLanguage', 'Sprache', b => esc(b.language)],
  ['xOrigLanguage', 'Originalsprache', b => esc(b.originalLanguage)],
  ['xSeries', 'Reihe', b => (b.series ? esc(b.series) + (b.volume ? `, Band ${esc(b.volume)}` : '') : '')],
  ['xOrigin', 'Herkunft', b => originText(b)],
  ['xLent', 'Verliehen an', b => (b.lentTo && !b.lentBack ? esc(b.lentTo) : '')]
];
const isExtra = k => KURZ_EXTRA.some(x => x[0] === k);
const extraStatuses = k => S.settings.kurzExtra[k] || [];

const app = document.getElementById('app');
const S = {
  books: [], settings: structuredClone(DEFAULTS), urls: new Map(),
  route: { name: 'lib', p: '' }, anim: '', stack: [], scroll: {}, keep: false,
  search: '', searchOpen: false, filter: emptyFilter(), sortOpen: false, themesOpen: false,
  draft: null, draftKey: null, draftNew: false, draftCover: null,
  sheet: null, imp: null, enrich: null, scanner: null, filled: {}
};

const book = id => S.books.find(b => b.id === id);
const coverSrc = b => S.urls.get(b.id) || b.coverUrl || '';
const hasCover = b => !!coverSrc(b);

/** Cover. Ohne Bild (oder wenn es nicht lädt): Pastellfläche mit Titel und Name unten in Weiss. */
function coverHTML(b, src = coverSrc(b)) {
  const label = b.title
    ? `<span class="cvl"><b>${esc(b.title)}</b>${b.author ? `<i>${esc(b.author)}</i>` : ''}</span>` : '';
  return `<span class="cv" style="background:${pastel(b)}">${label}${src ? `<img src="${esc(src)}" alt="" loading="lazy" onload="if(this.naturalWidth<10)this.remove()" onerror="this.remove()">` : ''}</span>`;
}
function setCoverBlob(id, blob) {
  if (S.urls.has(id)) URL.revokeObjectURL(S.urls.get(id));
  S.urls.set(id, URL.createObjectURL(blob));
}
function dropCoverBlob(id) {
  if (S.urls.has(id)) URL.revokeObjectURL(S.urls.get(id));
  S.urls.delete(id);
}
async function saveBook(b) {
  b.updatedAt = new Date().toISOString();
  await db.putBook(b);
  const i = S.books.findIndex(x => x.id === b.id);
  if (i >= 0) S.books[i] = b; else S.books.push(b);
}
async function saveSettings() {
  await db.putMeta('settings', S.settings);
  applyLook();
}
function applyLook() {
  const r = document.documentElement, { theme, font } = S.settings;
  if (theme === 'auto') delete r.dataset.theme; else r.dataset.theme = theme;
  if (font === 'helvetica') delete r.dataset.font; else r.dataset.font = font;
  try { localStorage.setItem('bib-look', JSON.stringify({ theme, font })); } catch {}
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#000000' : '#ffffff';
}
function lastRead(b) {
  const r = (b.reads || []).filter(x => x.start || x.end);
  return r.sort((a, c) => (a.start || a.end).localeCompare(c.start || c.end)).at(-1);
}
function showField(b, k) {
  if (b.show && k in b.show) return b.show[k];
  return isExtra(k) ? extraStatuses(k).includes(b.status) : S.settings.kurz[k];
}
const allTags = () => [...new Set([...(S.settings.tags || []), ...S.books.flatMap(b => b.tags)])].sort(cmp);

/* ================= Navigation ================= */

function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '');
  let m;
  if ((m = /^buch\/([^/]+)$/.exec(p))) return { name: 'kurz', id: m[1], p };
  if ((m = /^buch\/([^/]+)\/details$/.exec(p))) return { name: 'details', id: m[1], p };
  if ((m = /^buch\/([^/]+)\/bearbeiten$/.exec(p))) return { name: 'edit', id: m[1], p };
  if (p === 'neu') return { name: 'edit', id: null, p };
  if (p === 'einstellungen') return { name: 'settings', p };
  if (p === 'einstellungen/felder') return { name: 'fields', p };
  if (p === 'einstellungen/themen') return { name: 'themes', p };
  if (p === 'einstellungen/statistik') return { name: 'stats', p };
  if (p === 'einstellungen/tags') return { name: 'tags', p };
  if (p === 'einstellungen/ergaenzen') return { name: 'enrich', p };
  if ((m = /^autor\/(.+)$/.exec(p))) return { name: 'author', who: decodeURIComponent(m[1]), p };
  if (p === 'einstellungen/anleitung') return { name: 'help', p };
  if (p === 'import') return { name: 'import', p };
  if (p === 'filter') return { name: 'filter', p };
  if (p === 'filter/weitere') return { name: 'filterMore', p };
  return { name: 'lib', p: '' };
}

function render() {
  const r = parseRoute();
  // Beim Öffnen der Seite «Ergänzen» sind Themen immer zuerst aus
  if (r.name === 'enrich' && S.route.name !== 'enrich') S.settings.enrich = { ...enrichOpts(), themes: false };
  // Zurück in der Bibliothek: Suchleiste zu und Suche zurückgesetzt
  if (r.name === 'lib' && S.route.name !== 'lib') { S.searchOpen = false; S.search = ''; }
  S.route = r;
  const html = VIEWS[r.name](r);
  if (html == null) { location.replace('#/'); return; }
  const anim = S.anim;
  S.anim = '';
  app.className = anim;
  app.innerHTML = `<div class="view v-${r.name}">${html}</div>`;
  if (S.keep) S.keep = false;
  else window.scrollTo(0, anim === 'back' && S.scroll[r.p] != null ? S.scroll[r.p] : 0);
  AFTER[r.name]?.(r);
}
function rerender() {
  const y = window.scrollY;
  S.keep = true;
  render();
  window.scrollTo(0, y);
}
function go(p) {
  S.scroll[S.route.p] = window.scrollY;
  S.stack.push(S.route.p);
  S.anim = 'fwd';
  location.hash = '#/' + p;
}
/** Zurück zur Seite «target». Nutzt den Verlauf nur, wenn die vorherige Seite wirklich diese ist. */
function back(target) {
  S.anim = 'back';
  if (S.stack.length && S.stack[S.stack.length - 1] === target) { S.stack.pop(); history.back(); }
  else { S.stack = []; location.replace('#/' + target); }
}
/** Zurück zur vorherigen Seite, egal welche (z. B. Buch → Seite der Autorin); sonst zur Bibliothek. */
function backPrev() {
  if (S.stack.length) back(S.stack[S.stack.length - 1]);
  else back('');
}
window.addEventListener('hashchange', render);

/* ================= Ansichten ================= */

const VIEWS = {};
const AFTER = {};

function visibleBooks() {
  const q = S.search.trim().toLowerCase();
  let list = applyFilter(S.books, S.filter);
  if (q) list = list.filter(b => matchesSearch(b, q));
  return sortBooks(list, S.settings.sort);
}

function libList() {
  const list = visibleBooks();
  if (!list.length) {
    return `<div class="empty"><div class="v">Nichts gefunden.</div>${bubbles(S.filter).length ? '<button class="btn" data-act="fReset">Filter zurücksetzen</button>' : ''}</div>`;
  }
  if (S.settings.view === 'shelf') {
    return `<div class="shelf" id="shelf"><span class="shelf-sp"></span>${list.map((b, i) =>
      `<a class="shelf-it" href="#/buch/${b.id}" data-nav data-i="${i}" data-id="${b.id}" aria-label="${esc(b.title)}">${coverHTML(b)}</a>`).join('')}<span class="shelf-sp"></span></div>
      <div class="shelf-cap" id="shelfCap" aria-live="polite"></div>
      <div class="shelf-bar"><span id="shelfThumb"></span></div>`;
  }
  if (S.settings.view === 'grid') {
    return `<div class="grid">${list.map(b =>
      `<a href="#/buch/${b.id}" data-nav aria-label="${esc(b.title)}">${coverHTML(b)}</a>`).join('')}</div>`;
  }
  return `<div class="list">${list.map(b =>
    `<a class="it" href="#/buch/${b.id}" data-nav><b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ''}</a>`).join('')}</div>`;
}

/**
 * Backup-Erinnerung: Liegt das letzte Backup mehr als 7 Tage zurück, öffnet sich in der App ein Fenster
 * (beim Öffnen der App oder beim Zurückwechseln). Keine Benachrichtigung ausserhalb der App. Abschaltbar.
 * Ergebnis: Tage seit dem letzten Backup, null (noch nie) oder false (nicht fällig).
 */
function reminderDue() {
  const s = S.settings, now = Date.now();
  if (!s.backupReminder || !S.books.length) return false;
  if (s.remindAfter && now < Date.parse(s.remindAfter)) return false;
  const last = s.lastBackup ? Date.parse(s.lastBackup) : 0;
  const days = last ? Math.floor((now - last) / 864e5) : null;
  return days !== null && days < 7 ? false : days;
}
function maybeRemind() {
  if (S.sheet || document.querySelector('.scan') || S.route.name === 'edit') return;
  const days = reminderDue();
  if (days === false) return;
  S.sheet = { kind: 'remind', days };
  drawSheet();
}

VIEWS.lib = () => {
  const v = S.settings.view;
  const bub = bubbles(S.filter), nf = bub.length;
  let h = `<header class="top">
    <button class="ib" data-act="add" aria-label="Buch hinzufügen">${icon('plus')}</button>
    <span class="grp">
      <button class="ib" data-act="search" aria-label="Suchen">${icon('search')}</button>
      <button class="ib fbtn" data-act="go" data-to="filter" aria-label="Filter${nf ? `, ${nf} aktiv` : ''}">${icon('filter')}${nf ? `<span class="badge">${nf}</span>` : ''}</button>
      <button class="ib" data-act="toggleView" aria-label="Ansicht wechseln, jetzt ${VIEW_NAMES[v]}">${icon(VIEW_ICONS[v])}</button>
      <button class="ib" data-act="go" data-to="einstellungen" aria-label="Einstellungen">${icon('settings')}</button>
    </span></header>`;
  if (S.searchOpen) {
    h += `<div class="srch"><input id="q" type="search" placeholder="Titel, Name, Genre, Thema …" value="${esc(S.search)}" autocomplete="off" enterkeyhint="search"><button class="txtbtn" data-act="closeSearch">Abbrechen</button></div>`;
  }
  if (nf && S.books.length) {
    h += `<div class="bubs">${bub.map((x, i) => `<button class="bub" data-act="fRemove" data-i="${i}" aria-label="Filter ${esc(x.label)} entfernen">${esc(x.label)} ${icon('x', 'xs')}</button>`).join('')}</div>`;
  }
  if (!S.books.length) {
    return h + `<div class="empty">
      <div class="v">Noch keine Bücher.</div>
      <button class="btn pri" data-act="add">${icon('plus')} Buch hinzufügen</button>
      <button class="btn" data-act="go" data-to="import">Liste importieren</button></div>`;
  }
  return h + `<div id="libList">${libList()}</div>`;
};
AFTER.lib = () => {
  document.querySelector('.v-lib')?.classList.toggle('shelfmode', S.settings.view === 'shelf' && S.books.length > 0);
  mountShelf();
  if (S.focusSearch) { S.focusSearch = false; document.getElementById('q')?.focus(); }
};

/* ---------- Filter (Bauplan, Abschnitt 6) ---------- */

function fChips(group, values, labels = values) {
  const sel = S.filter[group];
  return values.map((v, i) => `<button class="ch${sel.includes(v) ? ' on' : ''}" data-act="fToggle" data-g="${group}" data-v="${esc(v)}">${esc(labels[i])}</button>`).join('');
}
const countText = () => {
  const n = applyFilter(S.books, S.filter).length;
  return n === S.books.length ? `Alle ${n} Bücher` : `${n} von ${S.books.length} Büchern`;
};

VIEWS.filter = () => {
  const f = S.filter, s = S.settings.sort;
  const sortLabel = (SORTS.find(x => x[0] === s.by) || SORTS[0])[1];
  const arrow = d => icon(d === 'desc' ? 'arrowD' : 'arrowU', 'xs');
  // Themen: gewählte und die ersten vier, Rest über «+ N»
  const all = S.settings.themes;
  const shown = S.themesOpen ? all : [...new Set([...f.themes, ...all.slice(0, 4)])];
  const rest = all.length - shown.length;
  const moreSel = MORE.reduce((n, [k]) => n + f[k].length, 0) + (f.lent ? 1 : 0);
  return `<header class="top">
      <button class="txtbtn" data-act="fReset">Zurücksetzen</button>
      <button class="txtbtn b" data-act="back" data-to="">Fertig</button>
    </header>
    <button class="sortbtn" data-act="fSortOpen" aria-expanded="${S.sortOpen}">
      <span><span class="k">Sortieren</span><span class="sortv">${sortLabel} ${arrow(s.dir)}</span></span>${icon(S.sortOpen ? 'chevU' : 'chevD', 'sm')}
    </button>
    ${S.sortOpen ? `<div class="sortlist">${SORTS.map(([k, l]) => `<button class="row" data-act="fSort" data-k="${k}"><span${k === s.by ? ' class="b"' : ''}>${l}</span>${k === s.by ? arrow(s.dir) : ''}</button>`).join('')}</div>` : ''}
    <div class="fk">Status</div>
    <div class="chips"><button class="ch${!f.status ? ' on' : ''}" data-act="fStatus" data-v="">Alle</button>${STATUS.map(([v, l]) => `<button class="ch${f.status === v ? ' on' : ''}" data-act="fStatus" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="fk">Genre</div>
    <div class="chips">${fChips('genres', GENRES)}</div>
    <div class="fk">Themen</div>
    <div class="chips">${fChips('themes', shown)}${rest > 0 ? `<button class="ch" data-act="fThemesOpen">+ ${rest}</button>` : ''}</div>
    <div class="fk">Bewertung</div>
    <div class="rates">${[1, 2, 3, 4, 5].map(n => `<button class="stc${f.ratings.includes(n) ? ' on' : ''}" data-act="fToggle" data-g="ratings" data-v="${n}" aria-label="${n} Sterne">${n}</button>`).join('')}</div>
    <div class="fk">Weitere</div>
    <button class="row" data-act="go" data-to="filter/weitere"><span>Format, Autor:innen, Verlag, Jahr, Tags …${moreSel ? ` · ${moreSel} gewählt` : ''}</span>${icon('chevR')}</button>
    <div class="foot">${countText()}</div>`;
};

VIEWS.filterMore = () => {
  const f = S.filter;
  let h = `<header class="top">
      <button class="ib" data-act="back" data-to="filter" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Weitere</span><span class="ib"></span>
    </header>`;
  for (const [k, label, vals] of MORE) {
    const values = [...new Set(S.books.flatMap(vals))];
    if (!values.length) continue;
    values.sort(k === 'years' ? (a, b) => b.localeCompare(a) : k === 'authors' ? (a, b) => cmp(a.split(' ').at(-1), b.split(' ').at(-1)) : cmp);
    h += `<div class="fk">${label}</div><div class="chips">${fChips(k, values)}</div>`;
  }
  h += `<div class="fk">Verliehen</div>${toggleRow('Nur verliehene Bücher', 'lent', f.lent, 'fLent')}
    <div class="foot">${countText()}</div>`;
  return h;
};

/* ---------- Regal: seitwärts blättern, mittleres Cover frontal ---------- */

const VIEWS_ORDER = ['grid', 'list', 'shelf'];
const VIEW_NAMES = { grid: 'Raster', list: 'Liste', shelf: 'Regal' };
const VIEW_ICONS = { grid: 'grid', list: 'list', shelf: 'carousel' };

function mountShelf() {
  const sh = document.getElementById('shelf');
  if (!sh) return;
  const W = sh.clientWidth, H = sh.clientHeight || 420;
  const cw = Math.min(W * 0.47, H * 0.56, 280);   // Breite des mittleren Covers
  const slot = cw * 0.42;                         // Abstand zwischen zwei Covern
  sh.style.setProperty('--cw', cw + 'px');
  sh.style.setProperty('--slot', slot + 'px');
  const items = [...sh.querySelectorAll('.shelf-it')];
  const n = items.length;
  const cap = document.getElementById('shelfCap');
  const thumb = document.getElementById('shelfThumb');
  let cur = -1, frame = 0;

  function update() {
    frame = 0;
    const center = sh.scrollLeft + W / 2;
    items.forEach(it => {
      const d = (it.offsetLeft + slot / 2 - center) / slot;
      const cv = it.firstElementChild;
      if (Math.abs(d) > 7) { cv.style.visibility = 'hidden'; return; }
      const a = Math.max(-1, Math.min(1, d));
      // Sichtbare Position: erstes Nachbar-Cover 0.66 Coverbreiten neben der Mitte, weitere eng dahinter gestapelt
      const x = Math.abs(d) <= 1 ? d * cw * 0.66 : Math.sign(d) * (cw * 0.66 + (Math.abs(d) - 1) * cw * 0.24);
      cv.style.visibility = '';
      cv.style.transform = `translateX(${x - d * slot}px) perspective(${cw * 3}px) translateZ(${-Math.abs(a) * cw * 0.5}px) rotateY(${-a * 62}deg)`;
      it.style.zIndex = String(1000 - Math.round(Math.abs(d) * 10));
    });
    const idx = Math.max(0, Math.min(n - 1, Math.round(sh.scrollLeft / slot)));
    if (idx !== cur) {
      cur = idx;
      S.shelfIdx = idx;
      const b = book(items[idx].dataset.id);
      cap.innerHTML = `<div class="btitle">${esc(b.title)}</div>${b.author ? `<div class="bname">${esc(b.author)}</div>` : ''}`;
      const w = Math.max(6, 100 / n);
      thumb.style.width = w + '%';
      thumb.style.left = (n > 1 ? (idx / (n - 1)) * (100 - w) : 0) + '%';
    }
  }
  sh.scrollLeft = Math.min(S.shelfIdx || 0, n - 1) * slot;
  update();
  sh.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
}
window.addEventListener('resize', () => {
  if (S.route.name === 'lib' && S.settings.view === 'shelf') mountShelf();
});

function angaben(b) {
  const a = [], sh = k => showField(b, k), r = lastRead(b);
  if (b.status === 'gelesen') {
    if (sh('readDate') && r && r.end) a.push(['Gelesen', monthYear(r.end)]);
    if (sh('rating') && b.rating) a.push(['Bewertung', stars(b.rating)]);
  } else if (b.status === 'lesen') {
    if (sh('startDate') && r && r.start) a.push(['Am Lesen seit', monthYear(r.start)]);
    if (sh('page') && b.currentPage) a.push(['Seite', b.pages ? `${esc(b.currentPage)} von ${esc(b.pages)}` : esc(b.currentPage)]);
  } else {
    if (sh('wishSince') && b.wishSince) a.push(['Auf der Wunschliste seit', monthYear(b.wishSince)]);
    if (sh('recommended') && b.recommendedBy) a.push(['Empfohlen von', esc(b.recommendedBy)]);
  }
  for (const [k, label, val] of KURZ_EXTRA) {
    const v = sh(k) && val(b);
    if (v) a.push([label, v]);
  }
  const f = featuredNote(b);
  if (f) {
    // Ohne Beschriftung: nur der Text, die Seite am Ende derselben Zeile
    a.push(['',
      `<button class="feat ${f.type === 'zitat' ? 'q' : 't'}" data-act="toNotes">${f.type === 'zitat' ? `«${esc(f.text)}»` : esc(f.text)}${f.page ? ` <span class="fpg">S. ${esc(f.page)}</span>` : ''}</button>`]);
  }
  return a;
}

function notesHTML(b) {
  const ns = b.notes || [];
  const quoteIds = new Set(ns.filter(n => n.type === 'zitat').map(n => n.id));
  const roots = ns.filter(n => !(n.type === 'gedanke' && n.replyTo && quoteIds.has(n.replyTo)));
  const pn = n => { const x = parseInt(n.page, 10); return isNaN(x) ? Infinity : x; };
  roots.sort((a, c) => (pn(a) === pn(c) ? (a.date || '').localeCompare(c.date || '') : pn(a) < pn(c) ? -1 : 1));
  return roots.map(n => {
    const pg = n.page ? `<div class="pg">S. ${esc(n.page)}</div>` : '';
    if (n.type === 'zitat') {
      const reps = ns.filter(x => x.type === 'gedanke' && x.replyTo === n.id)
        .sort((a, c) => (a.date || '').localeCompare(c.date || ''));
      return `<div class="note">${pg}<button class="nb q" data-act="editNote" data-id="${n.id}">«${esc(n.text)}»</button>${reps.map(x =>
        `<button class="nb re" data-act="editNote" data-id="${x.id}"><span class="t">${esc(x.text)}</span>${x.date ? `<span class="d">${monthYear(x.date)}</span>` : ''}</button>`).join('')}</div>`;
    }
    return `<div class="note">${pg}<button class="nb" data-act="editNote" data-id="${n.id}"><span class="t">${esc(n.text)}</span>${n.date ? `<span class="d">${monthYear(n.date)}</span>` : ''}</button></div>`;
  }).join('');
}

VIEWS.kurz = r => {
  const b = book(r.id);
  if (!b) return null;
  return `<section class="hero">
    <header class="top">
      <button class="ib" data-act="backPrev" aria-label="Zurück">${icon('chevL')}</button>
      <button class="ib" data-act="eye" aria-label="Angaben der Kurzansicht wählen">${icon('eye')}</button>
    </header>
    <button class="cvw" data-act="go" data-to="buch/${b.id}/details" aria-label="Details">${coverHTML(b)}</button>
    <div class="btitle">${esc(b.title)}</div>
    ${b.author ? `<div class="bname">${authorLinks(b.author)}</div>` : ''}
    <div class="bx">${angaben(b).map(([k, v]) => `<div>${k ? `<div class="k">${k}</div>` : ''}<div class="v">${v}</div></div>`).join('')}</div>
    <button class="ib more" data-act="toNotes" aria-label="Zu Zitaten und Gedanken">${icon('chevD')}</button>
  </section>
  <section class="notes" id="notes">
    <div class="mini">${coverHTML(b)}<b>${esc(b.title)}</b></div>
    ${notesHTML(b)}
    <div class="addn"><button class="ch add" data-act="newNote" data-type="zitat">+ Zitat</button><button class="ch add" data-act="newNote" data-type="gedanke">+ Gedanke</button></div>
  </section>`;
};

function originText(b) {
  const on = b.originDate ? ` am ${fullDate(b.originDate)}` : '';
  const who = b.originWho ? ` von ${esc(b.originWho)}` : '';
  if (b.origin === 'gekauft') return 'Gekauft' + on;
  if (b.origin === 'geschenkt') return 'Geschenk' + who + (b.originDate ? `, erhalten am ${fullDate(b.originDate)}` : '');
  if (b.origin === 'ausgeliehen') return 'Geliehen' + who + on;
  return b.originDate ? `Erhalten am ${fullDate(b.originDate)}` : '';
}
const formatLabel = b => (b.format === 'Buch' ? (b.edition || 'Buch') : b.format);

VIEWS.details = r => {
  const b = book(r.id);
  if (!b) return null;
  const rows = [];
  const one = (k, v) => { if (v) rows.push([[k, v]]); };
  const two = (k1, v1, k2, v2) => { const p = [[k1, v1], [k2, v2]].filter(x => x[1]); if (p.length) rows.push(p); };
  one('Geschrieben von', b.author ? authorLinks(b.author) : '');
  one('Übersetzt von', esc(b.translator));
  one('Herausgegeben von', esc(b.editor));
  one('Verlag', esc(b.publisher));
  two('Erschienen', esc(b.year), 'Seiten', esc(b.pages));
  two('Format', esc(formatLabel(b)), 'Genre', esc(b.genre));
  if (b.format === 'Hörbuch') two('Gelesen von', esc(b.narrator), 'Dauer', esc(b.duration));
  two('Sprache', esc(b.language), 'Originalsprache', esc(b.originalLanguage));
  one('Originaltitel', esc(b.originalTitle));
  one('ISBN', esc(b.isbn));
  if (b.series) one('Reihe', esc(b.series) + (b.volume ? `, Band ${esc(b.volume)}` : ''));

  const done = (b.reads || []).filter(x => x.end);
  if (done.length) one('Gelesen', done.map(x => dateRange(x.start, x.end)).join('<br>'));
  if (b.status === 'lesen') {
    const cur = (b.reads || []).filter(x => x.start && !x.end).at(-1);
    one('Am Lesen seit', cur ? fullDate(cur.start) : 'Am Lesen');
    one('Seite', b.currentPage ? (b.pages ? `${esc(b.currentPage)} von ${esc(b.pages)}` : esc(b.currentPage)) : '');
  }
  if (b.status === 'wunsch') one('Auf der Wunschliste seit', b.wishSince ? fullDate(b.wishSince) : 'Wunschliste');
  if (b.status === 'gelesen' && !done.length) one('Status', 'Gelesen');
  if (b.rating) one('Bewertung', stars(b.rating));
  two('Herkunft', originText(b), 'Preis', esc(b.price));
  one('Empfohlen von', esc(b.recommendedBy));
  if (b.lentTo) {
    one('Verliehen an', esc(b.lentTo) + (b.lentSince ? `, seit ${fullDate(b.lentSince)}` : '')
      + (b.lentBack ? `<br>Zurück am ${fullDate(b.lentBack)}` : ''));
  }
  one('Themen', esc(b.themes.join(', ')));
  one('Tags', esc(b.tags.join(', ')));

  const cell = ([k, v]) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`;
  return `<header class="top">
      <button class="ib" data-act="back" data-to="buch/${b.id}" aria-label="Zurück">${icon('chevL')}</button>
      <button class="ib" data-act="go" data-to="buch/${b.id}/bearbeiten" aria-label="Bearbeiten">${icon('pencil')}</button>
    </header>
    <div class="dt">${esc(b.title)}</div>
    ${b.subtitle ? `<div class="ds">${esc(b.subtitle)}</div>` : ''}
    ${rows.map(p => (p.length === 2 ? `<div class="pair fl">${p.map(cell).join('')}</div>` : `<div class="fl">${cell(p[0])}</div>`)).join('')}`;
};

/* ---------- Bearbeiten ---------- */

function ensureDraft(r) {
  if (S.draft && S.draftKey === r.p) return true;
  if (r.id) {
    const b = book(r.id);
    if (!b) return false;
    S.draft = structuredClone(normalize(b));
    S.draftNew = false;
  } else {
    S.draft = emptyBook();
    S.draft.wishSince = todayISO();
    S.draftNew = true;
  }
  if (!S.draft.reads.length) S.draft.reads = [{ start: '', end: '' }];
  S.draftKey = r.p;
  S.fillMsg = '';
  S.filled = {};
  S.themeSugg = [];
  S.draftCover = null;
  return true;
}
/* Ergänzte Angaben: salbeigrün markiert, mit Quelle, einzeln oder alle verwerfbar */
const FILL_LABELS = {
  title: 'Titel', subtitle: 'Untertitel', author: 'Geschrieben von', translator: 'Übersetzt von',
  editor: 'Herausgegeben von', narrator: 'Gelesen von', publisher: 'Verlag', year: 'Erschienen', pages: 'Seiten',
  language: 'Sprache', originalLanguage: 'Originalsprache', originalTitle: 'Originaltitel', series: 'Reihe',
  volume: 'Band', edition: 'Ausgabe', genre: 'Genre', themes: 'Themen', tags: 'Tags', cover: 'Cover',
  isbn: 'ISBN', duration: 'Dauer'
};
/** Quelle als Link, der im Webbrowser öffnet */
const srcLink = f => (/^https:\/\//.test(f.url || '')
  ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.src)}</a>` : esc(f.src));
function fillTag(k) {
  const f = S.filled[k];
  return f ? `<span class="ftag">${srcLink(f)}<button type="button" data-act="unfill" data-k="${k}" aria-label="${FILL_LABELS[k]} verwerfen">${icon('x', 'xs')}</button></span>` : '';
}
function unfill(k) {
  const f = S.filled[k];
  if (!f) return;
  if (k === 'cover') {
    if (S.draftCover && S.draftCover.url && S.draftCover !== f.oldCover) URL.revokeObjectURL(S.draftCover.url);
    S.draftCover = f.oldCover;
    S.draft.coverUrl = f.oldUrl;
  } else S.draft[k] = Array.isArray(f.old) ? [...f.old] : f.old;
  delete S.filled[k];
}
function fillSummary() {
  const ks = Object.keys(S.filled);
  if (!ks.length) return '';
  return `<div class="fillsum"><b>Ergänzt:</b> ${ks.map(k => `${FILL_LABELS[k]} (${srcLink(S.filled[k])})`).join(', ')}
    <button type="button" data-act="unfillAll">Alle verwerfen</button></div>`;
}

/** Nach dem Bearbeiten zurück auf die Seite, von der man kam (Details oder Kurzansicht). */
function editReturn(id) {
  const prev = S.stack[S.stack.length - 1];
  return prev === `buch/${id}` || prev === `buch/${id}/details` ? prev : `buch/${id}/details`;
}

function draftCoverSrc() {
  const c = S.draftCover;
  if (c && c.remove) return '';
  if (c && c.url) return c.url;
  return coverSrc(S.draft);
}

const fInput = (label, f, o = {}) => `<label class="fld${S.filled[f] ? ' filled' : ''}"><span class="k">${label}${fillTag(f)}</span><input data-f="${f}" value="${esc(getPath(S.draft, f))}" placeholder="–" autocomplete="off"${o.num ? ' inputmode="numeric"' : ''}${o.dec ? ' inputmode="decimal"' : ''}${o.words ? ' autocapitalize="words"' : ''}></label>`;
// Datum zum Eintippen: beim Bearbeiten «30.11.26», sonst «30. November 2026»
const dateInput = (attr, v, label) => `<input class="din" ${attr} value="${esc(v ? fullDate(v) : '')}" placeholder="–" inputmode="decimal" autocomplete="off" enterkeyhint="done" aria-label="${label}">`;
const fDate = (label, f) => `<label class="fld"><span class="k">${label}</span>${dateInput(`data-date="${f}"`, getPath(S.draft, f), label)}</label>`;
const pair = (a, b) => `<div class="pair">${a}${b}</div>`;
// Ergänzte Gruppe (Genre, Themen, Tags …): salbeigrün, bei Themen und Tags mit Auslöser je Eintrag
const fbox = (k, html) => {
  const f = S.filled[k];
  if (!f) return html;
  const why = (f.why || []).filter(w => S.draft[k].includes(w.name));
  return `<div class="filledbox">${html}${why.length ? `<div class="fwhy">${why.map(w =>
    `<span><b>${esc(w.name)}</b> ← «${esc(w.t)}» · ${esc(w.src)}</span>`).join('')}</div>` : ''}</div>`;
};
function chips(f, opts, { toggle = false, multi = false, add = '' } = {}) {
  const cur = S.draft[f];
  return `<div class="chips">${opts.map(([v, l]) => {
    const on = multi ? cur.includes(v) : cur === v;
    return `<button type="button" class="ch${on ? ' on' : ''}" data-act="chip" data-f="${f}" data-v="${esc(v)}"${toggle ? ' data-toggle' : ''}${multi ? ' data-multi' : ''}>${esc(l)}</button>`;
  }).join('')}${add}</div>`;
}

VIEWS.edit = r => {
  if (!ensureDraft(r)) return null;
  const d = S.draft, src = draftCoverSrc();
  const tags = [...new Set([...allTags(), ...d.tags])].sort(cmp);
  const themes = [...new Set([...S.settings.themes, ...d.themes])];
  let h = `<header class="top">
      <button class="txtbtn" data-act="cancelEdit">Abbrechen</button>
      <button class="txtbtn b" data-act="saveEdit">Sichern</button>
    </header>
    <div class="ecv">
      <button class="cvbox${S.filled.cover ? ' filled' : ''}" data-act="coverPick" aria-label="Cover fotografieren oder Bild wählen">${coverHTML(d, src)}<span class="cam">${icon('camera')}</span></button>
      <div class="ecv-side">
        ${fillSummary()}
        <div class="ecv-links">
          <button class="lnk" data-act="scan">${icon('barcode')} ISBN scannen</button>
          ${!S.draftNew && validISBN(normISBN(d.isbn)) ? `<button class="lnk" data-act="fillDraft">${icon('search')} ${S.fillMsg || 'Angaben ergänzen'}</button>` : ''}
        </div>
      </div>
    </div>

    <div class="sec">Buch</div>
    ${fInput('Titel', 'title')}
    ${fInput('Untertitel', 'subtitle')}
    ${fInput('Geschrieben von', 'author', { words: 1 })}
    ${fInput('Übersetzt von', 'translator', { words: 1 })}
    ${fInput('Herausgegeben von', 'editor', { words: 1 })}
    ${fInput('Verlag', 'publisher')}
    ${pair(fInput('Erschienen', 'year', { num: 1 }), fInput('Seiten', 'pages', { num: 1 }))}
    ${fInput('ISBN', 'isbn', { num: 1 })}
    ${pair(fInput('Sprache', 'language'), fInput('Originalsprache', 'originalLanguage'))}
    ${fInput('Originaltitel', 'originalTitle')}
    <div class="k">Format</div>
    ${chips('format', [['Buch', 'Buch'], ['E-Book', 'E-Book'], ['Hörbuch', 'Hörbuch']])}
    ${d.format === 'Buch' ? fbox('edition', `<div class="k">Ausgabe${fillTag('edition')}</div>${chips('edition', [['Taschenbuch', 'Taschenbuch'], ['Hardcover', 'Hardcover']], { toggle: true })}`) : ''}
    ${d.format === 'Hörbuch' ? pair(fInput('Gelesen von', 'narrator', { words: 1 }), fInput('Dauer', 'duration')) : ''}

    <div class="sec">Lesen</div>
    <div class="k">Status</div>
    ${chips('status', STATUS)}
    ${d.reads.map((x, i) => `<div class="readrow">${fDate('Begonnen', `reads.${i}.start`)}${fDate('Beendet', `reads.${i}.end`)}${d.reads.length > 1 ? `<button class="ib" data-act="delRead" data-i="${i}" aria-label="Lesedurchgang entfernen">${icon('x', 'sm')}</button>` : '<span></span>'}</div>`).join('')}
    <div class="chips"><button class="ch add" data-act="addRead">+ Lesedurchgang</button></div>
    ${pair(fInput('Aktuelle Seite', 'currentPage', { num: 1 }), fDate('Auf der Wunschliste seit', 'wishSince'))}
    <div class="k">Bewertung</div>
    <div class="rate">${[1, 2, 3, 4, 5].map(n => `<button class="ib${n <= d.rating ? ' on' : ''}" data-act="rate" data-v="${n}" aria-label="${n} Sterne">${icon('star')}</button>`).join('')}</div>

    <div class="sec">Herkunft</div>
    ${chips('origin', ORIGIN, { toggle: true })}
    ${pair(fDate(d.origin === 'geschenkt' ? 'Erhalten am' : d.origin === 'ausgeliehen' ? 'Geliehen am' : 'Gekauft am', 'originDate'), fInput('Preis', 'price', { dec: 1 }))}
    ${fInput(d.origin === 'ausgeliehen' ? 'Geliehen von' : 'Geschenk von', 'originWho', { words: 1 })}
    ${fInput('Empfohlen von', 'recommendedBy', { words: 1 })}
    ${fInput('Verliehen an', 'lentTo', { words: 1 })}
    ${pair(fDate('Verliehen seit', 'lentSince'), fDate('Zurück am', 'lentBack'))}

    <div class="sec">Reihe</div>
    ${pair(fInput('Name der Reihe', 'series'), fInput('Band', 'volume', { num: 1 }))}

    <div class="sec">Einordnung</div>
    ${fbox('genre', `<div class="k">Genre${fillTag('genre')}</div>${chips('genre', GENRES.map(g => [g, g]), { toggle: true })}`)}
    ${fbox('themes', `<div class="k">Themen${fillTag('themes')}</div>${chips('themes', themes.map(t => [t, t]), { multi: true, add: '<button class="ch add" data-act="newTheme">+ Neues Thema</button>' })}`)}
    ${(S.themeSugg || []).length ? `<div class="k">Vorschläge für neue Themen</div>
      <div class="chips">${S.themeSugg.map(s => `<button class="ch add" data-act="addSugg" data-v="${esc(s.t)}" title="${esc(s.src)}">+ ${esc(s.t)}</button>`).join('')}</div>
      <p class="small hint hint-tight">Aus den Stichwörtern der Bibliotheken und Verlage. Ein Tipp legt das Thema an und fügt es diesem Buch hinzu.</p>` : ''}
    ${fbox('tags', `<div class="k">Tags${fillTag('tags')}</div>${chips('tags', tags.map(t => [t, t]), { multi: true, add: '<button class="ch add" data-act="newTag">+ Neuer Tag</button>' })}`)}

    <div class="sec">Zitate und Gedanken</div>
    ${notesHTML(d)}
    <div class="addn"><button class="ch add" data-act="newNote" data-type="zitat">+ Zitat</button><button class="ch add" data-act="newNote" data-type="gedanke">+ Gedanke</button></div>
    ${S.draftNew ? '' : '<div class="editfoot"><button class="btn" data-act="exportPdf">Exportieren</button><button class="btn" data-act="deleteBook">Buch löschen</button></div>'}`;
  return h;
};
AFTER.edit = () => {
  if (S.openScan) { S.openScan = false; openScanner(); }
};

/* ---------- Einstellungen ---------- */

const toggleRow = (label, k, on, act = 'kurzToggle') =>
  `<button class="row" data-act="${act}" data-k="${k}" role="switch" aria-checked="${on}"><span>${label}</span><span class="tg${on ? ' on' : ''}"></span></button>`;
const linkRow = (label, act, extra = '') =>
  `<button class="row" data-act="${act}" ${extra}><span>${label}</span>${icon('chevR')}</button>`;

VIEWS.settings = () => {
  const s = S.settings;
  const seg = (f, opts) => `<div class="seg">${opts.map(([v, l, st]) =>
    `<button class="${s[f] === v ? 'on' : ''}" data-act="set" data-f="${f}" data-v="${v}"${st ? ` style="font-family:${st}"` : ''}>${l}</button>`).join('')}</div>`;
  const missing = S.books.filter(b => b.isbn && !hasCover(b)).length;
  return `<header class="top">
      <button class="ib" data-act="back" data-to="" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Einstellungen</span><span class="ib"></span>
    </header>
    <div class="k">Erscheinungsbild</div>
    ${seg('theme', [['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']])}
    <div class="k">Schrift</div>
    ${seg('font', [['helvetica', 'Helvetica', '\'Helvetica Neue\',Helvetica,sans-serif'], ['mono', 'Mono', 'ui-monospace,Menlo,monospace'], ['serif', 'Serif', 'ui-serif,Georgia,serif']])}
    <div class="k">Kurzansicht zeigt</div>
    ${toggleRow('Bewertung', 'rating', s.kurz.rating)}
    ${toggleRow('Empfohlen von', 'recommended', s.kurz.recommended)}
    ${linkRow('Alle Felder', 'go', 'data-to="einstellungen/felder"')}
    <div class="k mt">Lesen</div>
    ${linkRow('Statistik', 'go', 'data-to="einstellungen/statistik"')}
    <div class="k mt">Daten</div>
    ${linkRow('Themen verwalten', 'go', 'data-to="einstellungen/themen"')}
    ${linkRow('Tags verwalten', 'go', 'data-to="einstellungen/tags"')}
    ${linkRow('Importieren', 'go', 'data-to="import"')}
    ${S.books.some(b => b.isbn) ? linkRow(`Fehlende Angaben und Cover ergänzen${missing ? ` (${missing} ohne Cover)` : ''}`, 'go', 'data-to="einstellungen/ergaenzen"') : ''}
    ${linkRow('Backup sichern', 'backupSave')}
    <label class="row"><span>Backup laden</span>${icon('chevR')}<input type="file" accept="application/json,.json" data-change="backupLoad"></label>
    ${toggleRow('Wöchentlich ans Backup erinnern', 'backupReminder', s.backupReminder, 'remToggle')}
    <p class="small">Letztes Backup: ${s.lastBackup ? fullDate(s.lastBackup.slice(0, 10)) : 'noch keines'}</p>
    <div class="k mt">Hilfe</div>
    ${linkRow('Anleitung', 'go', 'data-to="einstellungen/anleitung"')}
    <div class="foot">${S.books.length} ${S.books.length === 1 ? 'Buch' : 'Bücher'} · nur auf diesem Gerät gespeichert</div>`;
};

VIEWS.fields = () => {
  // Pro Status: zuerst die Standard-Angaben, dann die dorthin gewählten weiteren Angaben
  const grp = (title, st) => `<div class="k mt">${title}</div>
    ${KURZ.filter(x => x[2] === st).map(([k, l]) => toggleRow(l, k, S.settings.kurz[k])).join('')}
    ${KURZ_EXTRA.filter(([k]) => extraStatuses(k).includes(st)).map(([k, l]) =>
      `<div class="row"><button class="rowl" data-act="extraPick" data-k="${k}">${l}</button><button class="tg on" data-act="extraOff" data-k="${k}" data-st="${st}" role="switch" aria-checked="true" aria-label="${l} hier ausblenden"></button></div>`).join('')}`;
  const free = KURZ_EXTRA.filter(([k]) => !extraStatuses(k).length);
  return `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Kurzansicht</span><span class="ib"></span>
    </header>
    <p class="p hint">Welche Angaben unter Titel und Name stehen. Pro Buch lässt sich das mit dem Auge in der Kurzansicht übersteuern.</p>
    ${grp('Gelesen', 'gelesen')}${grp('Am Lesen', 'lesen')}${grp('Wunschliste', 'wunsch')}
    ${free.length ? `<div class="k mt">Weitere Angaben</div>
    <p class="small hint">Tippe auf eine Angabe und wähle, bei welchen Büchern sie erscheint.</p>
    ${free.map(([k, l]) => `<button class="row" data-act="extraPick" data-k="${k}"><span>${l}</span>${icon('plus', 'sm')}</button>`).join('')}` : ''}`;
};

VIEWS.themes = () => {
  const count = t => S.books.filter(b => b.themes.includes(t)).length;
  return `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Themen</span><span class="ib"></span>
    </header>
    <p class="p hint">Mit dem Stift benennst du ein Thema um. Es ändert sich dann bei allen Büchern, die es haben.</p>
    ${S.settings.themes.map(t => `<div class="row"><button class="lnk" data-act="renameTheme" data-v="${esc(t)}" aria-label="${esc(t)} umbenennen">${esc(t)}${count(t) ? ` · ${count(t)}` : ''} ${icon('pencil', 'xs')}</button><button class="ib" data-act="delTheme" data-v="${esc(t)}" aria-label="${esc(t)} entfernen">${icon('x', 'sm')}</button></div>`).join('')}
    <div class="chips mt"><button class="ch add" data-act="newTheme">+ Neues Thema</button></div>`;
};

/* ---------- Anleitung ---------- */

// Beispiel für Zitate und Gedanken (frei erfunden, nur zur Ansicht)
const DEMO_NOTES = [
  { id: 'd1', type: 'zitat', text: 'Manche Bücher liest man nicht, man wohnt eine Weile in ihnen.', page: '12', date: '2026-11-03', replyTo: '' },
  { id: 'd2', type: 'gedanke', text: 'Genau so ging es mir hier. Ich wollte gar nicht mehr ausziehen.', page: '', date: '2026-11-03', replyTo: 'd1' },
  { id: 'd3', type: 'gedanke', text: 'Ab dieser Stelle kippt die Geschichte. Ich lese jetzt langsamer.', page: '47', date: '2026-11-05', replyTo: '' },
  { id: 'd4', type: 'zitat', text: 'Ein Satz, den ich mir ohne Seitenzahl notiert habe.', page: '', date: '', replyTo: '' }
];

VIEWS.help = () => {
  const sec = (t, body) => `<div class="sec">${t}</div><div class="help">${body}</div>`;
  return `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Anleitung</span><span class="ib"></span>
    </header>
    ${sec('Das Wichtigste', `<p>Deine Bücher sind nur auf diesem iPhone gespeichert. Es gibt kein Konto und keine Synchronisation. Sichere darum ab und zu ein Backup (siehe unten).</p>
      <p>Neue Versionen der App erscheinen von selbst. Schliesse die App und öffne sie wieder.</p>`)}
    ${sec('Die Bibliothek', `<p>Oben stehen nur Symbole:</p>
      <p>${icon('plus', 'xs')} Buch hinzufügen · ${icon('search', 'xs')} Suchen · ${icon('filter', 'xs')} Filter und Sortieren · ${icon('grid', 'xs')} Ansicht wechseln · ${icon('settings', 'xs')} Einstellungen</p>
      <p>Die Ansicht wechselt bei jedem Tipp: Raster, Liste, Regal. Im Regal blätterst du mit dem Finger seitwärts.</p>
      <p>Die Suche findet Titel, Namen, Verlag, Genre, Themen und Tags. Aktive Filter erscheinen als Blasen, mit × entfernst du sie wieder. Die Zahl am Filter-Symbol zeigt, wie viele aktiv sind.</p>`)}
    ${sec('Ein Buch hinzufügen', `<p>Tippe auf ${icon('plus', 'xs')}. Die Kamera öffnet sich. Halte den Barcode auf der Rückseite in den Rahmen, oder tippe die ISBN ein.</p>
      <p>Die App sucht Angaben und Cover bei Bibliotheken und Buchdiensten (DNB, swisscovery, Wikidata, Google Books, Open Library). Was sie gefunden hat, ist salbeigrün markiert, mit der Quelle daneben. Ein Tipp auf die Quelle öffnet sie im Browser, mit × verwirfst du eine Angabe.</p>
      <p>Hast du auf einer Webseite (z. B. einer Buchhandlung oder eines Verlags) einen Text mit ISBN kopiert, tippe im Scanner auf «Aus der Zwischenablage einfügen». Die App findet die ISBN darin.</p>
      <p>Keine ISBN, z. B. bei selbst verlegten Büchern? Tippe im Scanner unten auf «Ohne ISBN von Hand erfassen» und fülle die Felder selbst aus.</p>
      <p>Kein Cover gefunden? Tippe auf das Kamera-Symbol auf dem Cover. Du kannst es fotografieren oder ein Bild aus Fotos oder Dateien wählen, z. B. ein Cover, das du im Internet gefunden und gespeichert hast. Die App sieht dabei nur das eine Bild, das du auswählst.</p>`)}
    ${sec('Ein Buch ansehen', `<p>Ein Tipp auf ein Buch öffnet die Kurzansicht. Scrollst du dort nach unten, kommst du zu den Zitaten und Gedanken.</p>
      <p>Aufs Cover tippen oder nach links wischen öffnet die Details. Nach rechts wischen führt zurück.</p>
      <p>${icon('eye', 'xs')} in der Kurzansicht: wählen, welche Angaben dort stehen (nur für dieses Buch). ${icon('pencil', 'xs')} in den Details: bearbeiten.</p>
      <p>Tippst du auf den Namen der Autorin oder des Autors, öffnet sich ihre Seite (siehe unten).</p>`)}
    ${sec('Seite einer Autorin oder eines Autors', `<p>Du kommst hin, indem du in der Kurzansicht oder in den Details auf den Namen tippst.</p>
      <p>Oben stehen die Bücher aus deiner Bibliothek, darunter weitere Bücher. Diese kommen von der Deutschen Nationalbibliothek: nur deutschsprachige gedruckte Ausgaben, bei denen die Person selbst Autor:in ist, jeder Titel einmal, mit dem Jahr der ersten deutschen Ausgabe.</p>
      <p>Ein Tipp auf einen Titel klappt eine Kurzbeschreibung auf, wenn es eine gibt (aus lobid, Wikipedia, Google Books oder Open Library). Mit + legst du das Buch auf deine Wunschliste, es steht dann oben bei deinen Büchern. Mit Zurück kommst du wieder zum Buch, von dem du gekommen bist.</p>`)}
    ${sec('Zitate und Gedanken', `<p>Unter der Kurzansicht fügst du mit «+ Zitat» oder «+ Gedanke» etwas hinzu. Zitate stehen halbfett in «», Gedanken kursiv. Ein Gedanke kann auf ein Zitat antworten: Er steht dann eingerückt mit einem feinen Strich darunter. Sortiert wird nach Seitenzahl, Einträge ohne Seite kommen am Schluss.</p>
      <p>Tipp: Tippe ins Textfeld, dann auf «Automatisch ausfüllen» → «Text scannen» (bei älteren iOS-Versionen direkt «Text scannen»). Das iPhone öffnet die Kamera (eine Funktion von iOS, nicht der App) und übernimmt die Stelle direkt aus dem Buch.</p>
      <p>Ein Zitat oder einen Gedanken kannst du in der Kurzansicht zeigen: beim Bearbeiten «In der Kurzansicht zeigen» einschalten, oder in der Kurzansicht mit ${icon('eye', 'xs')} → «Zitat oder Gedanke» auswählen.</p>
      <p class="small">So sieht das aus (Beispiel):</p>
      <div class="demo">${notesHTML({ notes: DEMO_NOTES })}</div>`)}
    ${sec('Bearbeiten', `<p>Leere Felder zeigen «–». Ein Datum tippst du einfach ein, z. B. 30.11.26. Die App schreibt es danach aus: 30. November 2026.</p>
      <p>Unter «Angaben ergänzen» sucht die App fehlende Angaben zu diesem Buch. Vorhandenes bleibt, wie es ist.</p>
      <p>Ergänzte Angaben sind salbeigrün markiert. Daneben steht die Quelle, ein Tipp darauf öffnet sie im Browser. Bei Themen steht auch das Stichwort, das sie ausgelöst hat. Gefällt dir ein Vorschlag nicht, verwirfst du ihn mit ×, oder alle auf einmal mit «Alle verwerfen».</p>`)}
    ${sec('Themen und Tags', `<p>Themen beschreiben den Inhalt (z. B. Queer, Migration), Tags sind für Persönliches (z. B. Buchclub, Ferien). In den Einstellungen benennst du sie um oder löschst sie, die Änderung gilt für alle Bücher.</p>
      <p>Die App erkennt Themen in den Stichwörtern der Bibliotheken und Verlage. Legst du ein neues Thema an, schlägt sie dir die passenden Bücher vor. Beim Ergänzen schlägt sie auch neue Themen vor, die es in deiner Liste noch nicht gibt. Tags vergibst nur du.</p>`)}
    ${sec('Kurzansicht einstellen', `<p>Einstellungen → Alle Felder. Oben stehen pro Status (Gelesen, Am Lesen, Wunschliste) die Standard-Angaben. Unter «Weitere Angaben» tippst du z. B. auf Genre und wählst, bei welchen Büchern es erscheint.</p>
      <p>Für ein einzelnes Buch kannst du das übersteuern: in der Kurzansicht mit ${icon('eye', 'xs')}.</p>`)}
    ${sec('Importieren und ergänzen', `<p>Einstellungen → Importieren: eine CSV-Datei aus Bookstats, Goodreads, StoryGraph oder Excel. Du siehst vorher, welche Spalte wohin kommt.</p>
      <p>«Fehlende Angaben und Cover ergänzen» füllt bei allen Büchern leere Felder aus.</p>`)}
    ${sec('Backup', `<p>Einstellungen → Backup sichern → «In Dateien sichern». Schicke die Datei ab und zu per AirDrop an deinen Mac, damit sie auch sicher ist, wenn das iPhone verloren geht.</p>
      <p>«Backup laden» ersetzt die ganze Bibliothek auf diesem iPhone durch das Backup.</p>`)}
    <div class="foot">Bibliothek · persönliche App, nur für dich</div>`;
};

/* ---------- Seite einer Autorin / eines Autors ---------- */

const splitAuthors = s => (s || '').split(/\s*,\s*/).filter(Boolean);
// Namen antippbar, aber ohne Link-Aussehen
const authorLinks = s => splitAuthors(s).map(n =>
  `<button class="alink" data-act="go" data-to="autor/${encodeURIComponent(n)}">${esc(n)}</button>`).join(', ');

VIEWS.author = r => {
  const who = r.who;
  const mine = S.books.filter(b => splitAuthors(b.author).includes(who))
    .sort((a, b) => (a.year || '9999').localeCompare(b.year || '9999') || cmp(a.title, b.title));
  if (!S.author || S.author.who !== who) {
    S.author = { who, loading: true, more: null };
    booksByAuthor(who).then(list => {
      if (!S.author || S.author.who !== who) return;
      S.author.loading = false;
      const have = new Set(mine.map(b => titleKey(b.title)));
      S.author.more = (list || []).filter(x => !have.has(titleKey(x.title)));
      S.author.failed = !list;
      if (S.route.name === 'author') rerender();
    });
  }
  const A = S.author;
  const row = (cover, title, year, extra = '') => `<span class="acv">${cover}</span><span class="at"><b>${esc(title)}</b>${year ? `<span>${esc(year)}</span>` : ''}</span>${extra}`;
  let more;
  if (A.loading) more = '<p class="p">Suche bei der Deutschen Nationalbibliothek …</p>';
  else if (A.failed) more = '<p class="p">Die Suche hat nicht geklappt. Ist das iPhone mit dem Internet verbunden?</p>';
  else if (!A.more.filter(x => !x.added).length) more = '<p class="p">Keine weiteren deutschsprachigen Bücher gefunden.</p>';
  else more = A.more.map((x, i) => {
    if (x.added) return '';   // steht jetzt oben unter «In deiner Bibliothek»
    const pseudo = { id: x.isbn || x.title, title: x.title, author: who };
    const added = x.added && book(x.added);
    // Ein Tipp auf Cover oder Titel klappt die Kurzbeschreibung auf
    const d = x.desc;
    const desc = !x.open ? '' : `<div class="adesc">${!d || d.loading ? '<p class="small">Suche Kurzbeschreibung …</p>'
      : d.text ? `<p>${esc(d.text)}</p><p class="small hint">Quelle: ${d.url ? `<a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.src)}</a>` : esc(d.src)}</p>`
      : '<p class="small">Keine Kurzbeschreibung gefunden.</p>'}</div>`;
    return `<div class="arow"><button class="arow-main" data-act="authDesc" data-i="${i}" aria-expanded="${!!x.open}">${row(coverHTML(pseudo, added ? coverSrc(added) : quickCoverUrl(x.isbn)), x.title, x.year)}</button>
      <button class="ib" data-act="addWish" data-i="${i}" aria-label="${esc(x.title)} auf die Wunschliste">${icon('plus', 'sm')}</button></div>${desc}`;
  }).join('');
  return `<header class="top">
      <button class="ib" data-act="backPrev" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">${esc(who)}</span><span class="ib"></span>
    </header>
    <div class="k mt">In deiner Bibliothek</div>
    ${mine.map(b => `<a class="arow" href="#/buch/${b.id}" data-nav>${row(coverHTML(b), b.title, b.year)}</a>`).join('') || '<p class="p">–</p>'}
    <div class="k mt">Weitere Bücher</div>
    ${more}
    ${A.more && A.more.length ? '<p class="small mt hint">Quelle: Deutsche Nationalbibliothek, nur deutschsprachige Ausgaben. Ein Tipp auf einen Titel zeigt die Kurzbeschreibung, mit + legst du ein Buch auf die Wunschliste.</p>' : ''}`;
};

VIEWS.tags = () => {
  const count = t => S.books.filter(b => b.tags.includes(t)).length;
  const tags = allTags();
  return `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Tags</span><span class="ib"></span>
    </header>
    <p class="p hint">Tags sind für Persönliches, z. B. Buchclub oder Ferien. Mit dem Stift benennst du einen Tag um, er ändert sich dann bei allen Büchern.</p>
    ${tags.map(t => `<div class="row"><button class="lnk" data-act="renameTag" data-v="${esc(t)}" aria-label="${esc(t)} umbenennen">${esc(t)}${count(t) ? ` · ${count(t)}` : ''} ${icon('pencil', 'xs')}</button><button class="ib" data-act="delTag" data-v="${esc(t)}" aria-label="${esc(t)} entfernen">${icon('x', 'sm')}</button></div>`).join('') || '<p class="p">Noch keine Tags.</p>'}
    <div class="chips mt"><button class="ch add" data-act="newTag">+ Neuer Tag</button></div>`;
};

/* ---------- Statistik ---------- */

const num = n => new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 }).format(n);

VIEWS.stats = () => {
  const B = S.books;
  const head = `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Statistik</span><span class="ib"></span>
    </header>`;
  if (!B.length) return head + '<p class="p">Noch keine Bücher.</p>';

  const read = B.filter(b => b.status === 'gelesen');
  const pages = b => +b.pages || 0;
  const authors = new Set(B.flatMap(b => (b.author || '').split(/\s*,\s*/).filter(Boolean)));
  const year = String(new Date().getFullYear());
  const doneThisYear = B.filter(b => (b.reads || []).some(r => (r.end || '').startsWith(year)));
  const rated = B.filter(b => b.rating);
  const withPages = read.filter(pages);
  const longest = [...withPages].sort((a, b) => pages(b) - pages(a))[0];
  const shortest = [...withPages].sort((a, b) => pages(a) - pages(b))[0];
  const days = B.flatMap(b => (b.reads || []).filter(r => r.start && r.end)
    .map(r => Math.round((new Date(r.end) - new Date(r.start)) / 864e5) + 1)).filter(d => d > 0);
  const notes = B.flatMap(b => b.notes || []);

  const tile = (n, label) => `<div class="tile"><div class="tn">${n}</div><div class="k">${label}</div></div>`;
  const tiles = [
    tile(num(B.length), 'Bücher'),
    tile(num(read.length), 'Gelesen'),
    tile(num(B.filter(b => b.status === 'lesen').length), 'Am Lesen'),
    tile(num(B.filter(b => b.status === 'wunsch').length), 'Wunschliste'),
    tile(num(authors.size), 'Autor:innen'),
    tile(num(read.reduce((s, b) => s + pages(b), 0)), 'Seiten gelesen'),
    tile(num(doneThisYear.length), `Bücher ${year}`),
    tile(num(doneThisYear.reduce((s, b) => s + pages(b), 0)), `Seiten ${year}`),
    withPages.length ? tile(num(Math.round(withPages.reduce((s, b) => s + pages(b), 0) / withPages.length)), '⌀ Seiten pro Buch') : '',
    rated.length ? tile(num(rated.reduce((s, b) => s + b.rating, 0) / rated.length) + ' ★', '⌀ Bewertung') : '',
    days.length ? tile(num(Math.round(days.reduce((s, d) => s + d, 0) / days.length)), '⌀ Tage pro Buch') : '',
    tile(num(B.filter(b => b.translator || b.originalLanguage).length), 'Übersetzt'),
    tile(num(B.filter(b => b.origin === 'ausgeliehen').length), 'Geliehen'),
    tile(num(B.filter(b => b.lentTo && !b.lentBack).length), 'Verliehen'),
    notes.length ? tile(num(notes.filter(n => n.type === 'zitat').length), 'Zitate') : '',
    notes.length ? tile(num(notes.filter(n => n.type === 'gedanke').length), 'Gedanken') : ''
  ].join('');

  // Verteilungen als schmale schwarze Balken
  const dist = (title, values, limit = 6) => {
    const c = {};
    for (const v of values) if (v) c[v] = (c[v] || 0) + 1;
    const rows = Object.entries(c).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, limit);
    if (!rows.length) return '';
    const max = rows[0][1];
    return `<div class="fk">${title}</div>${rows.map(([l, n]) =>
      `<div class="bar"><span>${esc(l)}</span><span>${n}</span><i style="width:${(n / max) * 100}%"></i></div>`).join('')}`;
  };
  const perYear = (() => {
    const c = {};
    for (const b of B) for (const r of b.reads || []) if (r.end) c[r.end.slice(0, 4)] = (c[r.end.slice(0, 4)] || 0) + 1;
    const rows = Object.entries(c).sort((a, b) => b[0].localeCompare(a[0]));
    if (!rows.length) return '';
    const max = Math.max(...rows.map(r => r[1]));
    return `<div class="fk">Gelesen pro Jahr</div>${rows.map(([y, n]) =>
      `<div class="bar"><span>${y}</span><span>${n}</span><i style="width:${(n / max) * 100}%"></i></div>`).join('')}`;
  })();

  const book1 = (label, b) => (b ? `<div class="fl"><div class="k">${label}</div><div class="v">${esc(b.title)} · ${pages(b)} Seiten</div></div>` : '');
  return head + `<div class="tiles">${tiles}</div>
    ${book1('Längstes gelesenes Buch', longest)}
    ${longest !== shortest ? book1('Kürzestes gelesenes Buch', shortest) : ''}
    ${perYear}
    ${dist('Genres', B.map(b => b.genre))}
    ${dist('Themen', B.flatMap(b => b.themes))}
    ${dist('Originalsprachen', B.map(b => b.originalLanguage))}
    ${dist('Verlage', B.map(b => b.publisher))}
    ${dist('Autor:innen mit mehreren Büchern', B.flatMap(b => (b.author || '').split(/\s*,\s*/)).filter((a, i, all) => a && all.indexOf(a) !== all.lastIndexOf(a)))}
    ${dist('Formate', B.map(b => formatLabel(b)))}`;
};

/* ---------- Import ---------- */

VIEWS.import = () => {
  const I = S.imp;
  let h = `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Importieren</span><span class="ib"></span>
    </header>`;
  if (!I) {
    return h + `<p class="p hint">CSV-Datei aus Bookstats, Goodreads, StoryGraph oder Excel. Du siehst die Zuordnung der Spalten und eine Vorschau, bevor etwas importiert wird. Bücher, die schon da sind, werden übersprungen.</p>
      <label class="btn pri">Datei wählen<input type="file" accept=".csv,text/csv,text/plain,text/comma-separated-values" data-change="csvFile"></label>`;
  }
  if (I.done) {
    const e = S.enrich;
    let s = I.done.count || I.done.skipped
      ? `<p class="p">${I.done.count} ${I.done.count === 1 ? 'Buch' : 'Bücher'} importiert${I.done.skipped ? `, ${I.done.skipped} übersprungen (schon vorhanden)` : ''}.</p>`
      : '';
    if (e) s += `<p class="p" id="prog">${enrichText()}</p>`;
    else if (I.done.count) s += `<p class="p hint">Jetzt Cover und fehlende Angaben (Untertitel, Übersetzung, Verlag, Originalsprache, Genre, Themen …) über die ISBN suchen? Das braucht Internet und dauert etwa zwei Minuten.</p><button class="btn pri" data-act="go" data-to="einstellungen/ergaenzen">Angaben und Cover ergänzen</button> `;
    return h + s + ` <button class="btn" data-act="go" data-to="">Zur Bibliothek</button>`;
  }
  const opts = I.opts;
  const books = buildBooks(I.rows, I.map, opts);
  const known = dupIndex(S.books);
  const fresh = [];
  for (const b of books) { if (!known.has(b)) { known.add(b); fresh.push(b); } }
  I.preview = fresh;
  h += `<div class="k">Datei</div><div class="v">${esc(I.name)} · ${I.rows.length} Zeilen</div>
    <div class="k mt">Spalten</div>
    ${FIELDS.map(f => `<label class="maprow"><span>${f.label}</span><span class="sel"><select data-map="${f.key}"><option value="-1">–</option>${I.headers.map((x, i) => `<option value="${i}"${I.map[f.key] === i ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>${icon('chevD')}</span></label>`).join('')}
    <div class="k mt">Bereinigen</div>
    ${toggleRow('Titel bereinigen', 'cleanTitles', opts.cleanTitles, 'impOpt')}
    <p class="small hint">Entfernt Werbezusätze und «: Roman», erkennt Untertitel und Reihen.</p>
    ${I.repeated ? toggleRow(`Datum ${esc(I.repeated.value)} weglassen (${I.repeated.count} Bücher)`, 'dropDate', !!opts.dropDate, 'impOpt') + '<p class="small hint">Dieses Datum kommt auffällig oft vor und ist vermutlich der Tag, an dem du die Bücher erfasst hast.</p>' : ''}
    <div class="k mt">Vorschau</div>
    ${fresh.slice(0, 6).map(b => `<div class="it"><b>${esc(b.title)}</b><span>${esc([b.author, b.genre, b.year].filter(Boolean).join(' · '))}</span></div>`).join('') || '<p class="p">Keine neuen Bücher gefunden.</p>'}
    ${fresh.length > 6 ? `<p class="small">… und ${fresh.length - 6} weitere</p>` : ''}
    ${books.length > fresh.length ? `<p class="small">${books.length - fresh.length} schon vorhanden, werden übersprungen.</p>` : ''}
    <div class="mt">${fresh.length ? `<button class="btn pri" data-act="doImport">${fresh.length} ${fresh.length === 1 ? 'Buch' : 'Bücher'} importieren</button> ` : ''}<button class="btn" data-act="resetImport">Andere Datei</button></div>`;
  return h;
};

/**
 * Doppelungen beim Import: Ein Buch gilt als vorhanden, wenn die ISBN ODER Titel und Name übereinstimmen
 * (ohne Gross-/Kleinschreibung, Satzzeichen und Zusätze wie «: Roman»). Bestehende Bücher werden nie verändert.
 */
const authorKey = a => (a || '').normalize('NFC').toLowerCase().replace(/[^\p{L}]+/gu, '');
function dupIndex(list) {
  const isbns = new Set(), names = new Set();
  const nameKey = b => titleKey(b.title) + '|' + authorKey(b.author);
  const index = {
    add: b => { const i = normISBN(b.isbn); if (validISBN(i)) isbns.add(i); names.add(nameKey(b)); },
    has: b => { const i = normISBN(b.isbn); return (validISBN(i) && isbns.has(i)) || names.has(nameKey(b)); }
  };
  list.forEach(index.add);
  return index;
}

/**
 * Übernimmt gefundene Angaben in ein Buch. Ohne «all» werden nur leere Felder gefüllt.
 * Themen und Tags kommen nur dazu, wenn das Buch noch keine hat.
 * Die Schlagwörter werden am Buch gemerkt, damit neue Themen später ohne Internet erkannt werden.
 * Ergebnis: Liste der Änderungen [{ k, old, src }].
 */
function fillFromLookup(b, res, all = false, fields = null) {
  const ch = [];
  // «fields» (Ergänzen-Seite): nur die gewählten Angaben; Band gehört zur Reihe, Titel und Sprecher:in nie
  const allowed = k => !fields || (k === 'volume' ? fields.series : k !== 'title' && k !== 'narrator' && fields[k]);
  for (const k of LOOKUP_KEYS) {
    if (!allowed(k)) continue;
    const v = res.data[k];
    if (v && (all || !b[k]) && b[k] !== v) { ch.push({ k, old: b[k], src: res.src[k], url: (res.links || {})[res.src[k]] }); b[k] = v; }
  }
  if (res.keywords && res.keywords.length) b.keywords = res.keywords;
  // Themen und Tags: mit Auslöser, z. B. «Feministisch ← Feminismus» aus den Stichwörtern des Verlags
  const terms = (k, names, alias) => {
    const ex = explainTerms(res.kw, names, alias);
    if (!ex.length) return;
    ch.push({
      k, old: [], src: [...new Set(ex.map(e => e.src))].join(' · '), url: ex[0].url,
      why: ex.map(e => ({ name: e.name, t: e.t, src: e.src }))
    });
    b[k] = ex.map(e => e.name);
  };
  if (!b.themes.length && (!fields || fields.themes)) terms('themes', S.settings.themes, S.settings.themeAlias);
  // Tags sind persönlich: die App sucht sie nie selbst
  return ch;
}

/**
 * Vorschläge für neue Themen: Stichwörter, die zu keinem vorhandenen Thema passen.
 * Zuerst die Schlagwörter der Bibliotheken, dann die des Verlags; ohne Preise, Personen und allgemeine Wörter.
 */
const NOT_A_THEME = /roman|belletristik|literatur|erzählende|debüt|bestseller|buch|ausgabe|preis|award|prize|shortlist|longlist|nominier|autor|übersetz|lyrik|essay|sachbuch|generation|geschichte \d/i;
function themeSuggestions(res, b) {
  const have = new Set([...S.settings.themes, ...b.themes].map(x => x.toLowerCase()));
  const lib = (res.kw || []).filter(k => /^Schlagwörter/.test(k.src));
  const pub = (res.kw || []).filter(k => !/^Schlagwörter/.test(k.src));
  const out = [], seen = new Set();
  for (const k of [...lib, ...pub]) {
    const t = k.t.trim();
    const key = t.toLowerCase();
    if (seen.has(key) || have.has(key)) continue;
    if (t.length < 3 || t.length > 28 || /\d|,|\(/.test(t) || NOT_A_THEME.test(t)) continue;
    if (matchTerms([t], S.settings.themes, S.settings.themeAlias).length) continue;   // passt schon zu einem Thema
    if (b.author && b.author.toLowerCase().includes(key)) continue;
    seen.add(key);
    out.push({ t, src: k.src });
    if (out.length >= 8) break;
  }
  return out;
}

/** Merkt sich im Bearbeiten, welche Felder ergänzt wurden (für Markierung und Verwerfen). */
function markFilled(changes) {
  for (const c of changes) if (!S.filled[c.k]) S.filled[c.k] = { old: c.old, src: c.src, url: c.url, why: c.why };
}
function markCover(c) {
  if (!S.filled.cover) S.filled.cover = { src: coverSource(c.from || ''), url: c.from, oldUrl: S.draft.coverUrl, oldCover: S.draftCover };
  if (c.blob) S.draftCover = { blob: c.blob, url: URL.createObjectURL(c.blob) };
  else { S.draft.coverUrl = c.url; S.draftCover = null; }
}

/** Bücher, zu deren gemerkten Schlagwörtern ein (neues) Thema passt – und anbieten, es zu ergänzen. */
async function offerTheme(t, field = 'themes') {
  const hits = S.books.filter(b => !b[field].includes(t) && b.keywords && b.keywords.length
    && matchTerms(b.keywords, [t], field === 'themes' ? S.settings.themeAlias : {}).length);
  if (!hits.length) return;
  const names = hits.slice(0, 5).map(b => `«${b.title}»`).join(', ') + (hits.length > 5 ? ` und ${hits.length - 5} weitere` : '');
  const what = field === 'themes' ? 'Thema' : 'Tag';
  if (!confirm(`«${t}» passt laut Schlagwörtern zu ${hits.length} ${hits.length === 1 ? 'Buch' : 'Büchern'}: ${names}.\n${what} dort ergänzen?`)) return;
  for (const b of hits) { b[field].push(t); await saveBook(b); }
}

function enrichText() {
  const e = S.enrich;
  if (!e) return '';
  if (e.running) return e.cancel ? 'Wird abgebrochen …' : `Ergänze … ${e.n} von ${e.total}`;
  return `${e.cancel ? `Abgebrochen nach ${e.n} von ${e.total} Büchern` : 'Fertig'}: ${e.filled} ${e.filled === 1 ? 'Buch' : 'Bücher'} mit neuen Angaben`
    + (e.covers ? `, ${e.found} neue Cover.` : '.')
    + (e.covers && e.noCover ? ` ${e.noCover} ${e.noCover === 1 ? 'Buch hat' : 'Bücher haben'} weiterhin kein Cover; dafür kannst du beim Bearbeiten ein Foto machen.` : '');
}

// Was «Ergänzen» füllen darf (Einstellungen → Ergänzen). Themen sind bei jedem Öffnen zuerst aus.
const ENRICH_FIELDS = [
  ['author', 'Geschrieben von'], ['subtitle', 'Untertitel'], ['translator', 'Übersetzt von'],
  ['editor', 'Herausgegeben von'], ['publisher', 'Verlag'], ['year', 'Erschienen'], ['pages', 'Seiten'],
  ['language', 'Sprache'], ['originalLanguage', 'Originalsprache'], ['originalTitle', 'Originaltitel'],
  ['series', 'Reihe und Band'], ['edition', 'Ausgabe'], ['genre', 'Genre'], ['themes', 'Themen']
];
const ENRICH_DEFAULT = Object.fromEntries([['cover', true], ...ENRICH_FIELDS.map(([k]) => [k, k !== 'themes'])]);
const enrichOpts = () => ({ ...ENRICH_DEFAULT, ...(S.settings.enrich || {}) });

/** Sucht für alle Bücher mit ISBN die gewählten fehlenden Angaben und Cover. Vorhandenes bleibt unverändert. */
async function enrich(ids) {
  if (S.enrich && S.enrich.running) return;
  const o = enrichOpts();
  const anyField = ENRICH_FIELDS.some(([k]) => o[k]);
  const todo = ids.map(book).filter(b => b && validISBN(b.isbn) && (anyField || (o.cover && !hasCover(b))));
  S.enrich = { n: 0, total: todo.length, found: 0, filled: 0, noCover: 0, covers: o.cover, running: true };
  rerender();
  for (const b of todo) {
    if (S.enrich.cancel) break;   // «Abbrechen»: bisher Ergänztes bleibt gespeichert
    try {
      const res = anyField ? await lookupISBN(b.isbn) : null;
      if (res && fillFromLookup(b, res, false, o).length) S.enrich.filled++;
      if (o.cover && !hasCover(b)) {
        const c = await findCover(b.isbn, res && res.covers);
        if (c && c.blob) { await db.putCover(b.id, c.blob); setCoverBlob(b.id, c.blob); S.enrich.found++; }
        else if (c && c.url) { b.coverUrl = c.url; S.enrich.found++; }
        else S.enrich.noCover++;
      }
      await saveBook(b);
    } catch (err) { console.warn(err); }
    S.enrich.n++;
    const p = document.getElementById('prog');
    if (p) p.textContent = enrichText();
  }
  S.enrich.running = false;
  if (['import', 'settings', 'enrich'].includes(S.route.name)) rerender();
}

VIEWS.enrich = () => {
  const o = enrichOpts(), e = S.enrich;
  const withIsbn = S.books.filter(b => validISBN(b.isbn)).length;
  const noCover = S.books.filter(b => validISBN(b.isbn) && !hasCover(b)).length;
  const row = (k, l) => toggleRow(l, k, o[k], 'enrField');
  return `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Ergänzen</span><span class="ib"></span>
    </header>
    <p class="p hint">Die App sucht für alle ${withIsbn} Bücher mit ISBN bei DNB, swisscovery, Wikidata, Google Books und Open Library. Sie füllt nur <b>leere</b> Felder, was schon ausgefüllt ist, bleibt unverändert.</p>
    <div class="k mt">Cover</div>
    ${row('cover', `Fehlende Cover suchen (${noCover} ohne Cover)`)}
    <div class="k mt">Angaben</div>
    <div class="chips"><button class="ch" data-act="enrAll" data-v="1">Alle</button><button class="ch" data-act="enrAll" data-v="0">Keine</button></div>
    ${ENRICH_FIELDS.map(([k, l]) => row(k, l)).join('')}
    <p class="small hint">Themen werden nur bei Büchern ergänzt, die noch keine haben. Tags vergibst nur du.</p>
    <div class="mt">${e && e.running
      ? `<p class="p" id="prog">${enrichText()}</p><button class="btn" data-act="enrCancel">Abbrechen</button>`
      : `${e ? `<p class="p" id="prog">${enrichText()}</p>` : ''}<button class="btn pri" data-act="enrStart">Ergänzen starten</button>`}</div>`;
};

/* ================= Blätter (von unten) ================= */

function drawSheet() {
  document.querySelector('.sheet-wrap')?.remove();
  if (!S.sheet) return;
  const w = document.createElement('div');
  w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${SHEETS[S.sheet.kind]()}</div>`;
  document.body.appendChild(w);
}
function closeSheet() { S.sheet = null; drawSheet(); }

const SHEETS = {};

function noteTarget() {
  return S.sheet.target === 'draft' ? S.draft : book(S.sheet.target);
}

SHEETS.note = () => {
  const n = S.sheet.note, isQ = n.type === 'zitat';
  const quotes = (noteTarget().notes || []).filter(x => x.type === 'zitat' && x.id !== n.id);
  const short = t => (t.length > 30 ? t.slice(0, 30) + '…' : t);
  return `<div class="top">
      <button class="txtbtn" data-act="closeSheet">Abbrechen</button>
      <span class="ttl">${isQ ? 'Zitat' : 'Gedanke'}</span>
      <button class="txtbtn b" data-act="noteSave">Sichern</button>
    </div>
    <label class="fld"><span class="k">${isQ ? 'Zitat' : 'Gedanke'}</span><textarea data-sf="text" rows="5" placeholder="–">${esc(n.text)}</textarea></label>
    ${isQ ? '<p class="small hint">Tipp: Ins Textfeld tippen, dann «Automatisch ausfüllen» → «Text scannen». Das iPhone öffnet die Kamera (eine Funktion von iOS) und übernimmt den Text direkt aus dem Buch.</p>' : ''}
    ${toggleRow('In der Kurzansicht zeigen', 'feat', !!S.sheet.feat, 'noteFeat')}
    <div class="pair mt">
      <label class="fld"><span class="k">Seite</span><input data-sf="page" value="${esc(n.page)}" placeholder="–" inputmode="numeric"></label>
      <label class="fld"><span class="k">Datum</span>${dateInput('data-sdate="date"', n.date, 'Datum')}</label>
    </div>
    ${!isQ && quotes.length ? `<div class="k">Antwort auf</div><div class="chips">${quotes.map(q => `<button class="ch${n.replyTo === q.id ? ' on' : ''}" data-act="noteReply" data-id="${q.id}">«${esc(short(q.text))}»</button>`).join('')}</div>` : ''}
    ${isQ && !S.sheet.isNew ? '<div class="chips"><button class="ch add" data-act="noteAnswer">+ Gedanke dazu</button></div>' : ''}
    ${S.sheet.isNew ? '' : '<button class="btn del" data-act="noteDelete">Löschen</button>'}`;
};

// Zitat oder Gedanke für die Kurzansicht wählen (pro Buch höchstens eines)
const featuredNote = b => (b.featured && (b.notes || []).find(n => n.id === b.featured)) || null;
const short40 = t => (t.length > 40 ? t.slice(0, 40).trim() + '…' : t);
SHEETS.feat = () => {
  const b = book(S.sheet.id);
  const ns = [...(b.notes || [])].sort((x, y) => (parseInt(x.page, 10) || 1e9) - (parseInt(y.page, 10) || 1e9));
  return `<div class="top">
      <button class="ib" data-act="featBack" aria-label="Zurück">${icon('chevL')}</button><span class="ttl">Zitat oder Gedanke</span>
      <button class="txtbtn b" data-act="closeSheet">Fertig</button>
    </div>
    <p class="p note-i">Erscheint in der Kurzansicht dieses Buches.</p>
    ${ns.length ? `<button class="row left" data-act="featSet" data-id=""><span class="rowl">Keines</span>${!b.featured ? icon('check', 'sm') : ''}</button>
    ${ns.map(n => `<button class="row left" data-act="featSet" data-id="${n.id}"><span class="rowl ${n.type === 'zitat' ? 'q' : 't'}">${n.type === 'zitat' ? `«${esc(short40(n.text))}»` : esc(short40(n.text))}${n.page ? ` <span class="small">S. ${esc(n.page)}</span>` : ''}</span>${b.featured === n.id ? icon('check', 'sm') : ''}</button>`).join('')}`
    : '<p class="p hint">Noch keine Zitate oder Gedanken. Du fügst sie unter der Kurzansicht hinzu.</p>'}`;
};

// Cover: fotografieren oder ein Bild wählen. iOS gibt der App nur das gewählte Bild, nie die ganze Mediathek.
SHEETS.cover = () => `<div class="top">
      <span class="ib"></span><span class="ttl">Cover</span>
      <button class="txtbtn b" data-act="closeSheet">Fertig</button>
    </div>
    <label class="row">${icon('camera', 'sm')}<span class="rowl">Foto aufnehmen</span><input type="file" accept="image/*" capture="environment" data-change="coverFile"></label>
    <label class="row">${icon('photo', 'sm')}<span class="rowl">Bild auswählen (Fotos oder Dateien)</span><input type="file" accept="image/*" data-change="coverFile"></label>
    ${draftCoverSrc() ? `<button class="row left" data-act="removeCover">${icon('x', 'sm')}<span class="rowl">Cover entfernen</span></button>` : ''}
    <p class="small mt hint">Die App sieht nur das Bild, das du auswählst, nicht deine Fotomediathek. Ein Cover aus dem Internet speicherst du zuerst in Fotos oder Dateien.</p>`;

SHEETS.eye = () => {
  const b = book(S.sheet.id);
  const rel = KURZ.filter(x => x[2] === b.status);
  return `<div class="top">
      <span class="ib"></span><span class="ttl">Kurzansicht</span>
      <button class="txtbtn b" data-act="closeSheet">Fertig</button>
    </div>
    <p class="p note-i">Gilt nur für dieses Buch.</p>
    ${rel.map(([k, l]) => toggleRow(l, k, showField(b, k), 'eyeToggle')).join('')}
    <button class="row" data-act="featPick"><span>Zitat oder Gedanke</span><span class="rowv">${esc(featuredNote(b) ? short40(featuredNote(b).text) : 'Keines')} ${icon('chevR')}</span></button>
    <div class="k mt">Zusätzlich</div>
    ${KURZ_EXTRA.map(([k, l]) => toggleRow(l, k, showField(b, k), 'eyeToggle')).join('')}
    ${Object.keys(b.show || {}).length ? '<div class="chips mt"><button class="ch" data-act="eyeReset">Wie in den Einstellungen</button></div>' : ''}`;
};

// Weitere Angabe: bei welchen Büchern sie in der Kurzansicht erscheint
SHEETS.extra = () => {
  const k = S.sheet.k, label = KURZ_EXTRA.find(x => x[0] === k)[1], sel = extraStatuses(k);
  const all = STATUS_KEYS.every(s => sel.includes(s));
  return `<div class="top">
      <span class="ib"></span><span class="ttl">${label}</span>
      <button class="txtbtn b" data-act="closeSheet">Fertig</button>
    </div>
    <p class="p note-i">In der Kurzansicht zeigen bei:</p>
    <div class="chips">${STATUS.map(([s, l]) => `<button class="ch${sel.includes(s) ? ' on' : ''}" data-act="extraSet" data-st="${s}">${l}</button>`).join('')}
      <button class="ch${all ? ' on' : ''}" data-act="extraSet" data-st="alle">Alle</button></div>`;
};

// PDF eines Buches: ansehen, in Dateien sichern oder versenden
SHEETS.pdf = () => {
  const s = S.sheet;
  const top = `<div class="top"><span class="ib"></span><span class="ttl">PDF</span><button class="txtbtn b" data-act="closeSheet">Fertig</button></div>`;
  if (s.state === 'prep') return top + '<p class="p">PDF wird erstellt …</p>';
  if (s.state === 'error') return top + `<p class="p">Das hat nicht geklappt: ${esc(s.error)}</p>`;
  return top + `<p class="p">${esc(s.file.name)}</p>
    <div class="chips"><a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">Ansehen</a><button class="btn pri" data-act="pdfShare">Sichern oder senden</button></div>
    <p class="small hint">«Sichern oder senden» öffnet das Teilen-Menü: «In Dateien sichern», Mail, Nachrichten oder eine andere App.</p>`;
};

SHEETS.remind = () => {
  const d = S.sheet.days;
  return `<div class="top"><span class="ib"></span><span class="ttl">Backup</span><span class="ib"></span></div>
    <p class="p">${d === null ? 'Du hast noch kein Backup gesichert.' : `Dein letztes Backup ist ${d} Tage alt.`} Deine Bücher sind nur auf diesem iPhone gespeichert.</p>
    <div class="chips"><button class="btn pri" data-act="backupSave">Jetzt sichern</button><button class="btn" data-act="remindLater">Später</button></div>
    <p class="small hint">Die Erinnerung kannst du in den Einstellungen ausschalten.</p>`;
};

SHEETS.backup = () => {
  const s = S.sheet;
  const top = `<div class="top"><span class="ib"></span><span class="ttl">Backup</span><button class="txtbtn b" data-act="closeSheet">Fertig</button></div>`;
  if (s.state === 'prep') return top + '<p class="p">Backup wird vorbereitet …</p>';
  if (s.state === 'error') return top + `<p class="p">Das hat nicht geklappt: ${esc(s.error)}</p>`;
  const kb = Math.max(1, Math.round(s.file.size / 1024));
  return top + `<p class="p">${S.books.length} Bücher mit Covern, Zitaten und Einstellungen (${kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'}).</p>
    <p class="p hint">Tippe auf «Sichern» und wähle «In Dateien sichern» → «Auf meinem iPhone». Damit das Backup auch hilft, wenn das iPhone verloren geht, schick es ab und zu per AirDrop an deinen Mac.</p>
    <button class="btn pri" data-act="backupShare">Sichern</button>`;
};

/* ================= Scanner ================= */

function scanMsg(t) { const m = document.getElementById('scanMsg'); if (m) m.textContent = t; }

function openScanner() {
  closeScanner();
  const ov = document.createElement('div');
  ov.className = 'scan';
  ov.innerHTML = `<div class="top"><button class="txtbtn" data-act="scanClose">Abbrechen</button><span class="ttl">ISBN scannen</span><span class="ib"></span></div>
    <div class="vid"><video playsinline muted autoplay></video><div class="frame"></div><div class="msg" id="scanMsg">Barcode auf der Rückseite in den Rahmen halten</div></div>
    <form id="isbnForm"><input id="isbnIn" inputmode="numeric" placeholder="oder ISBN eingeben" autocomplete="off" enterkeyhint="search"><button class="btn" type="submit">Suchen</button></form>
    <button class="scan-manual" data-act="scanPaste">Aus der Zwischenablage einfügen</button>
    ${S.draftNew ? '<button class="scan-manual" data-act="scanClose">Ohne ISBN von Hand erfassen</button>' : ''}`;
  document.body.appendChild(ov);
  ov.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    handleISBN(ov.querySelector('#isbnIn').value);
  });
  const sc = createScanner(ov.querySelector('video'), code => handleISBN(code));
  S.scanner = sc;
  sc.start().catch(() => scanMsg('Die Kamera ist nicht verfügbar. Gib die ISBN unten ein.'));
}
function closeScanner() {
  if (S.scanner) { S.scanner.stop(); S.scanner = null; }
  document.querySelector('.scan')?.remove();
}

async function handleISBN(raw) {
  if (/^\s*\{/.test(raw || '')) return handlePaste(raw);   // Ergebnis des Kurzbefehls
  const isbn = normISBN(raw);
  if (!validISBN(isbn)) {
    if (/[^\d\s\-xX]/.test(raw || '')) return handlePaste(raw);   // Text, Link oder Kurzbefehl-Ergebnis
    scanMsg('Das ist keine gültige ISBN. Bitte prüfen.');
    return;
  }
  if (S.scanner) { S.scanner.stop(); S.scanner = null; }
  const d = S.draft;
  if (!d) return closeScanner();
  const dup = S.books.find(b => b.isbn === isbn && b.id !== d.id);
  if (dup && S.draftNew) {
    if (!confirm(`«${dup.title}» ist schon in deiner Bibliothek. Trotzdem neu erfassen?`)) {
      closeScanner();
      S.draft = null; S.draftKey = null;
      location.replace('#/buch/' + dup.id);
      return;
    }
  }
  scanMsg('Suche …');
  const res = await lookupISBN(isbn);
  d.isbn = isbn;
  if (!res) {
    scanMsg('Nichts gefunden. Du kannst die Angaben von Hand eintragen.');
    setTimeout(() => { closeScanner(); rerender(); }, 1600);
    return;
  }
  markFilled(fillFromLookup(d, res, S.draftNew));
  S.themeSugg = themeSuggestions(res, d);
  if (!draftCoverSrc()) {
    scanMsg('Cover wird gesucht …');
    const c = await findCover(isbn, res.covers);
    if (c) markCover(c);
  }
  closeScanner();
  rerender();
}

/**
 * Eingefügter Text: Ergebnis des Kurzbefehls «Zur Bibliothek» (JSON, z. B. von Storytel),
 * sonst eine ISBN irgendwo im Text (z. B. von einer Buchhandlungs- oder Verlagsseite).
 */
const PASTE_KEYS = {
  titel: 'title', title: 'title', untertitel: 'subtitle', subtitle: 'subtitle',
  autor: 'author', autorin: 'author', autoren: 'author', author: 'author', authors: 'author',
  sprecher: 'narrator', sprecherin: 'narrator', narrator: 'narrator', narrators: 'narrator',
  übersetzung: 'translator', translator: 'translator', isbn: 'isbn',
  reihe: 'series', series: 'series', band: 'volume', volume: 'volume',
  verlag: 'publisher', publisher: 'publisher', jahr: 'year', year: 'year',
  seiten: 'pages', pages: 'pages', dauer: 'duration', duration: 'duration', sprache: 'language', language: 'language'
};
async function handlePaste(text) {
  text = (text || '').trim();
  if (!text) { scanMsg('Die Zwischenablage ist leer.'); return; }
  let obj = null;
  try { const j = JSON.parse(text); if (j && typeof j === 'object' && !Array.isArray(j)) obj = j; } catch {}
  const d = S.draft;
  if (obj && d) {
    const src = String(obj.quelle || obj.source || 'Kurzbefehl');
    const ch = [];
    for (const [key, raw] of Object.entries(obj)) {
      const f = PASTE_KEYS[key.toLowerCase()];
      if (!f || raw == null || raw === '') continue;
      let v = Array.isArray(raw) ? raw.join(', ') : String(raw).trim();
      if (f === 'year') v = (v.match(/\d{4}/) || [''])[0];
      if (f === 'language') v = langName(v);
      if (f === 'isbn') v = normISBN(v);
      if (v && (S.draftNew || !d[f]) && d[f] !== v) { ch.push({ k: f, old: d[f], src }); d[f] = v; }
    }
    if (/hör|audio|abook/i.test(String(obj.format || '')) || obj.sprecher || obj.narrator) { d.format = 'Hörbuch'; d.edition = ''; }
    markFilled(ch);
    if (validISBN(d.isbn)) {
      scanMsg('Suche weitere Angaben …');
      const res = await lookupISBN(d.isbn);
      if (res) { markFilled(fillFromLookup(d, res, false)); S.themeSugg = themeSuggestions(res, d); }
      if (!draftCoverSrc()) { const c = await findCover(d.isbn, res && res.covers); if (c) markCover(c); }
    }
    closeScanner();
    rerender();
    return;
  }
  const m = text.replace(/[\u2010-\u2014]/g, '-').match(/97[89][\d\- ]{10,17}/);
  if (m) { const i = normISBN(m[0]); if (validISBN(i)) return handleISBN(i); }
  if (/storytel\./i.test(text)) { scanMsg('Storytel-Links lassen sich noch nicht direkt übernehmen. Tippe die ISBN ein oder erfasse das Buch von Hand.'); return; }
  scanMsg('Im eingefügten Text ist keine ISBN zu finden.');
}

/** Datei teilen (Teilen-Menü von iOS), sonst herunterladen */
async function shareFile(f) {
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); } catch {}
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ================= Aktionen ================= */

function getPath(o, path) {
  return path.split('.').reduce((x, k) => (x == null ? '' : x[k]), o) ?? '';
}
function setPath(o, path, v) {
  const ks = path.split('.');
  const last = ks.pop();
  const t = ks.reduce((x, k) => x[k], o);
  t[last] = v;
}

function onStatus(d) {
  const t = todayISO(), last = d.reads[d.reads.length - 1];
  if (d.status === 'lesen') {
    if (!last.start && !last.end) last.start = t;
    else if (last.end) d.reads.push({ start: t, end: '' });
  }
  if (d.status === 'gelesen' && last.start && !last.end) last.end = t;
  if (d.status === 'wunsch' && !d.wishSince) d.wishSince = t;
  if (S.draftNew && d.status !== 'wunsch' && d.wishSince === t) d.wishSince = '';
}

function resizeImage(file, max = 900) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => (b ? res(b) : rej(new Error('Bild'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Bild')); };
    img.src = url;
  });
}

function startNote(target, type, extra = {}) {
  S.sheet = { kind: 'note', target, isNew: true, note: { id: uid(), type, text: '', page: '', date: todayISO(), replyTo: '', ...extra } };
  drawSheet();
  setTimeout(() => document.querySelector('.sheet textarea')?.focus(), 300);
}
async function commitNote() {
  const s = S.sheet, n = s.note, b = noteTarget();
  n.text = n.text.trim();
  n.page = String(n.page || '').trim();
  if (!n.text) return false;
  const i = b.notes.findIndex(x => x.id === n.id);
  if (i >= 0) b.notes[i] = n; else b.notes.push(n);
  if (s.feat) b.featured = n.id;
  else if (b.featured === n.id) b.featured = '';
  if (s.target !== 'draft') await saveBook(b);
  s.isNew = false;
  return true;
}

const ACT = {
  go: el => go(el.dataset.to),
  back: el => back(el.dataset.to || ''),
  backPrev: () => backPrev(),
  authDesc: async el => {
    const x = S.author && S.author.more && S.author.more[+el.dataset.i];
    if (!x) return;
    x.open = !x.open;
    rerender();
    if (!x.open || x.desc) return;
    x.desc = { loading: true };
    const d = await bookDescription(validISBN(x.isbn) ? x.isbn : '', x.title, S.author.who).catch(() => null);
    x.desc = d || { text: '' };
    if (S.route.name === 'author') rerender();
  },
  addWish: async el => {
    const A = S.author, r = A && A.more && A.more[+el.dataset.i];
    if (!r || r.added) return;
    const b = emptyBook();
    for (const k of LOOKUP_KEYS) if (r[k]) b[k] = r[k];
    Object.assign(b, { title: r.title, isbn: r.isbn || '', status: 'wunsch', wishSince: todayISO(), reads: [] });
    if (r.keywords && r.keywords.length) b.keywords = r.keywords;
    await saveBook(b);
    r.added = b.id;
    rerender();
    if (validISBN(b.isbn)) {
      const c = await findCover(b.isbn);
      if (c && c.blob) { await db.putCover(b.id, c.blob); setCoverBlob(b.id, c.blob); }
      else if (c && c.url) { b.coverUrl = c.url; await saveBook(b); }
      if (S.route.name === 'author') rerender();
    }
  },
  add: () => { S.openScan = true; go('neu'); },
  search: () => {
    S.searchOpen = !S.searchOpen;
    if (!S.searchOpen) S.search = '';
    S.focusSearch = S.searchOpen;
    rerender();
  },
  closeSearch: () => { S.searchOpen = false; S.search = ''; rerender(); },
  // Filter
  fToggle: el => {
    const g = el.dataset.g, v = g === 'ratings' ? +el.dataset.v : el.dataset.v, arr = S.filter[g];
    const i = arr.indexOf(v);
    if (i < 0) arr.push(v); else arr.splice(i, 1);
    S.shelfIdx = 0;
    rerender();
  },
  fStatus: el => { S.filter.status = el.dataset.v; S.shelfIdx = 0; rerender(); },
  fLent: () => { S.filter.lent = !S.filter.lent; S.shelfIdx = 0; rerender(); },
  fThemesOpen: () => { S.themesOpen = true; rerender(); },
  fSortOpen: () => { S.sortOpen = !S.sortOpen; rerender(); },
  fSort: async el => {
    const k = el.dataset.k, s = S.settings.sort;
    if (s.by === k) s.dir = s.dir === 'asc' ? 'desc' : 'asc';
    else S.settings.sort = { by: k, dir: SORTS.find(x => x[0] === k)[2] };
    S.shelfIdx = 0;
    await saveSettings();
    rerender();
  },
  fReset: () => { S.filter = emptyFilter(); S.themesOpen = false; S.shelfIdx = 0; rerender(); },
  fRemove: el => { bubbles(S.filter)[+el.dataset.i].remove(S.filter); S.shelfIdx = 0; rerender(); },

  toggleView: async () => {
    const i = VIEWS_ORDER.indexOf(S.settings.view);
    S.settings.view = VIEWS_ORDER[(i + 1) % VIEWS_ORDER.length];
    await saveSettings();
    window.scrollTo(0, 0);
    render();
  },
  toNotes: () => document.getElementById('notes')?.scrollIntoView({ behavior: 'smooth' }),

  // Bearbeiten
  chip: el => {
    const d = S.draft, f = el.dataset.f, v = el.dataset.v;
    if ('multi' in el.dataset) { const i = d[f].indexOf(v); if (i < 0) d[f].push(v); else d[f].splice(i, 1); }
    else if ('toggle' in el.dataset && d[f] === v) d[f] = '';
    else d[f] = v;
    if (f === 'status') onStatus(d);
    if (f === 'format' && v !== 'Buch') d.edition = '';
    rerender();
  },
  rate: el => { const v = +el.dataset.v; S.draft.rating = S.draft.rating === v ? 0 : v; rerender(); },
  addRead: () => { S.draft.reads.push({ start: '', end: '' }); rerender(); },
  delRead: el => { S.draft.reads.splice(+el.dataset.i, 1); rerender(); },
  newTheme: async () => {
    const t = (prompt('Neues Thema') || '').trim();
    if (!t) return;
    if (!S.settings.themes.includes(t)) { S.settings.themes.push(t); await saveSettings(); }
    if (S.draft && S.route.name === 'edit' && !S.draft.themes.includes(t)) S.draft.themes.push(t);
    if (S.route.name === 'themes') await offerTheme(t);
    rerender();
  },
  newTag: async () => {
    const t = (prompt('Neuer Tag') || '').trim();
    if (!t) return;
    if (!S.settings.tags.includes(t)) { S.settings.tags.push(t); await saveSettings(); }
    if (S.draft && S.route.name === 'edit' && !S.draft.tags.includes(t)) S.draft.tags.push(t);
    rerender();
  },
  renameTag: async el => {
    const old = el.dataset.v, t = (prompt('Tag umbenennen', old) || '').trim();
    if (!t || t === old) return;
    S.settings.tags = [...new Set(S.settings.tags.map(x => (x === old ? t : x)))];
    if (!S.settings.tags.includes(t)) S.settings.tags.push(t);
    await saveSettings();
    for (const b of S.books) if (b.tags.includes(old)) { b.tags = [...new Set(b.tags.map(x => (x === old ? t : x)))]; await saveBook(b); }
    rerender();
  },
  delTag: async el => {
    const t = el.dataset.v, n = S.books.filter(b => b.tags.includes(t)).length;
    if (!confirm(n ? `«${t}» entfernen? Der Tag wird auch bei ${n} ${n === 1 ? 'Buch' : 'Büchern'} entfernt.` : `«${t}» entfernen?`)) return;
    S.settings.tags = S.settings.tags.filter(x => x !== t);
    await saveSettings();
    for (const b of S.books) if (b.tags.includes(t)) { b.tags = b.tags.filter(x => x !== t); await saveBook(b); }
    rerender();
  },
  scan: () => openScanner(),
  fillDraft: async () => {
    const d = S.draft;
    S.fillMsg = 'Suche …';
    rerender();
    const res = await lookupISBN(normISBN(d.isbn));
    if (S.draft !== d) return;
    const ch = res ? fillFromLookup(d, res) : [];
    S.themeSugg = res ? themeSuggestions(res, d) : [];
    markFilled(ch);
    let n = ch.length;
    if (!draftCoverSrc()) {
      const c = await findCover(normISBN(d.isbn), res && res.covers);
      if (c) { markCover(c); n++; }
    }
    S.fillMsg = !res && !n ? 'Nichts gefunden' : n ? 'Angaben ergänzen' : 'Alles schon ausgefüllt';
    rerender();
  },
  unfill: el => { unfill(el.dataset.k); rerender(); },
  unfillAll: () => { for (const k of Object.keys(S.filled)) unfill(k); rerender(); },
  scanClose: () => closeScanner(),
  scanPaste: async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); }
    catch { scanMsg('Kein Zugriff auf die Zwischenablage. Füge den Text unten ins Feld ein.'); return; }
    handlePaste(text);
  },
  coverPick: () => { S.sheet = { kind: 'cover' }; drawSheet(); },
  addSugg: async el => {
    const t = el.dataset.v;   // kommt erst beim Sichern in die Themenliste
    if (!S.draft.themes.includes(t)) S.draft.themes.push(t);
    S.themeSugg = (S.themeSugg || []).filter(s => s.t !== t);
    rerender();
  },
  noteFeat: () => { S.sheet.feat = !S.sheet.feat; drawSheet(); },
  featPick: () => { S.sheet = { kind: 'feat', id: S.sheet.id }; drawSheet(); },
  featBack: () => { S.sheet = { kind: 'eye', id: S.sheet.id }; drawSheet(); },
  featSet: async el => {
    const b = book(S.sheet.id);
    b.featured = el.dataset.id;
    await saveBook(b);
    rerender();
    S.sheet = { kind: 'eye', id: b.id };
    drawSheet();
  },
  removeCover: () => { S.draftCover = { remove: true }; S.draft.coverUrl = ''; delete S.filled.cover; closeSheet(); rerender(); },
  cancelEdit: () => {
    if (S.draftCover && S.draftCover.url) URL.revokeObjectURL(S.draftCover.url);
    const wasNew = S.draftNew, id = S.draft && S.draft.id;
    S.draft = null; S.draftKey = null; S.draftCover = null; S.filled = {};
    back(wasNew ? '' : editReturn(id));
  },
  saveEdit: async () => {
    const d = S.draft;
    for (const k of Object.keys(d)) if (typeof d[k] === 'string') d[k] = d[k].trim();
    if (!d.title) { alert('Bitte gib einen Titel ein.'); return; }
    d.reads = d.reads.filter(x => x.start || x.end);
    const n = normISBN(d.isbn);
    if (validISBN(n)) d.isbn = n;
    // Neue Themen dieses Buches (z. B. aus Vorschlägen) in die Themenliste übernehmen
    const newThemes = d.themes.filter(x => !S.settings.themes.includes(x));
    if (newThemes.length) { S.settings.themes.push(...newThemes); await saveSettings(); }
    const c = S.draftCover;
    if (c && c.remove) { await db.deleteCover(d.id); dropCoverBlob(d.id); d.coverUrl = ''; }
    else if (c && c.blob) { await db.putCover(d.id, c.blob); setCoverBlob(d.id, c.blob); URL.revokeObjectURL(c.url); }
    await saveBook(d);
    const wasNew = S.draftNew;
    S.draft = null; S.draftKey = null; S.draftCover = null; S.filled = {};
    if (wasNew) { S.anim = 'fwd'; location.replace('#/buch/' + d.id); }
    else back(editReturn(d.id));
  },
  deleteBook: async () => {
    const d = S.draft;
    if (!confirm(`«${d.title || 'Dieses Buch'}» löschen? Das lässt sich nicht rückgängig machen.`)) return;
    await db.deleteBook(d.id);
    dropCoverBlob(d.id);
    S.books = S.books.filter(b => b.id !== d.id);
    S.draft = null; S.draftKey = null; S.stack = [];
    location.replace('#/');
  },

  // Zitate und Gedanken
  newNote: el => startNote(S.route.name === 'edit' ? 'draft' : S.route.id, el.dataset.type),
  editNote: el => {
    const target = S.route.name === 'edit' ? 'draft' : S.route.id;
    const b = target === 'draft' ? S.draft : book(target);
    const n = b.notes.find(x => x.id === el.dataset.id);
    if (!n) return;
    S.sheet = { kind: 'note', target, isNew: false, note: structuredClone(n), feat: b.featured === n.id };
    drawSheet();
  },
  noteReply: el => { const n = S.sheet.note; n.replyTo = n.replyTo === el.dataset.id ? '' : el.dataset.id; drawSheet(); },
  noteSave: async () => { await commitNote(); closeSheet(); rerender(); },
  noteAnswer: async () => {
    const q = S.sheet.note, target = S.sheet.target;
    await commitNote();
    rerender();
    startNote(target, 'gedanke', { replyTo: q.id, page: q.page });
  },
  noteDelete: async () => {
    if (!confirm('Diesen Eintrag löschen?')) return;
    const b = noteTarget(), id = S.sheet.note.id;
    b.notes = b.notes.filter(x => x.id !== id);
    b.notes.forEach(x => { if (x.replyTo === id) x.replyTo = ''; });
    if (b.featured === id) b.featured = '';
    if (S.sheet.target !== 'draft') await saveBook(b);
    closeSheet();
    rerender();
  },
  closeSheet: () => closeSheet(),

  // Kurzansicht pro Buch
  eye: () => { S.sheet = { kind: 'eye', id: S.route.id }; drawSheet(); },
  eyeToggle: async el => {
    const b = book(S.sheet.id), k = el.dataset.k;
    b.show = { ...(b.show || {}), [k]: !showField(b, k) };
    if (b.show[k] === (isExtra(k) ? extraStatuses(k).includes(b.status) : S.settings.kurz[k])) delete b.show[k];
    await saveBook(b);
    rerender();
    drawSheet();
  },
  eyeReset: async () => { const b = book(S.sheet.id); b.show = {}; await saveBook(b); rerender(); drawSheet(); },

  // Einstellungen
  set: async el => { S.settings[el.dataset.f] = el.dataset.v; await saveSettings(); rerender(); },
  kurzToggle: async el => { const k = el.dataset.k; S.settings.kurz[k] = !S.settings.kurz[k]; await saveSettings(); rerender(); },
  extraPick: el => { S.sheet = { kind: 'extra', k: el.dataset.k }; drawSheet(); },
  extraSet: async el => {
    const k = S.sheet.k, st = el.dataset.st, sel = extraStatuses(k);
    let next;
    if (st === 'alle') next = STATUS_KEYS.every(s => sel.includes(s)) ? [] : [...STATUS_KEYS];
    else next = sel.includes(st) ? sel.filter(s => s !== st) : STATUS_KEYS.filter(s => s === st || sel.includes(s));
    if (next.length) S.settings.kurzExtra[k] = next; else delete S.settings.kurzExtra[k];
    await saveSettings();
    rerender();
    drawSheet();
  },
  extraOff: async el => {
    const k = el.dataset.k, next = extraStatuses(k).filter(s => s !== el.dataset.st);
    if (next.length) S.settings.kurzExtra[k] = next; else delete S.settings.kurzExtra[k];
    await saveSettings();
    rerender();
  },
  renameTheme: async el => {
    const old = el.dataset.v, t = (prompt('Thema umbenennen', old) || '').trim();
    if (!t || t === old) return;
    S.settings.themes = S.settings.themes.map(x => (x === old ? t : x)).filter((x, i, a) => a.indexOf(x) === i);
    // Die eingebaute Erkennung des alten Namens gilt weiter für den neuen
    const alias = S.settings.themeAlias;
    alias[t] = alias[old] || old;
    delete alias[old];
    await saveSettings();
    for (const b of S.books) if (b.themes.includes(old)) { b.themes = [...new Set(b.themes.map(x => (x === old ? t : x)))]; await saveBook(b); }
    await offerTheme(t);
    rerender();
  },
  delTheme: async el => {
    const t = el.dataset.v, n = S.books.filter(b => b.themes.includes(t)).length;
    if (!confirm(n ? `«${t}» entfernen? Das Thema wird auch bei ${n} ${n === 1 ? 'Buch' : 'Büchern'} entfernt.` : `«${t}» entfernen?`)) return;
    S.settings.themes = S.settings.themes.filter(x => x !== t);
    await saveSettings();
    for (const b of S.books) if (b.themes.includes(t)) { b.themes = b.themes.filter(x => x !== t); await saveBook(b); }
    rerender();
  },
  enrField: async el => {
    const k = el.dataset.k;
    S.settings.enrich = { ...enrichOpts(), [k]: !enrichOpts()[k] };
    await saveSettings();
    rerender();
  },
  enrAll: async el => {
    const on = el.dataset.v === '1';
    S.settings.enrich = { ...enrichOpts(), ...Object.fromEntries(ENRICH_FIELDS.map(([k]) => [k, on])) };
    await saveSettings();
    rerender();
  },
  enrCancel: () => { if (S.enrich && S.enrich.running) { S.enrich.cancel = true; rerender(); } },
  enrStart: () => {
    const o = enrichOpts();
    if (!o.cover && !ENRICH_FIELDS.some(([k]) => o[k])) { alert('Bitte wähle zuerst, was ergänzt werden soll.'); return; }
    enrich(S.books.map(b => b.id));
  },

  // Import
  impOpt: el => {
    const o = S.imp.opts, k = el.dataset.k;
    if (k === 'dropDate') o.dropDate = o.dropDate ? '' : S.imp.repeated.value;
    else o[k] = !o[k];
    rerender();
  },
  resetImport: () => { S.imp = null; rerender(); },
  doImport: async () => {
    const I = S.imp, fresh = I.preview || [];
    const newThemes = [...new Set(fresh.flatMap(b => b.themes))].filter(t => !S.settings.themes.includes(t));
    if (newThemes.length) { S.settings.themes.push(...newThemes); await saveSettings(); }
    await db.putBooks(fresh);
    S.books.push(...fresh);
    I.done = { count: fresh.length, skipped: buildBooks(I.rows, I.map, I.opts).length - fresh.length, ids: fresh.map(b => b.id) };
    S.enrich = null;
    rerender();
  },

  // Backup
  backupSave: async () => {
    S.sheet = { kind: 'backup', state: 'prep' };
    drawSheet();
    try {
      S.sheet.file = await makeBackup(S.books, S.settings);
      S.sheet.state = 'ready';
    } catch (e) { S.sheet.state = 'error'; S.sheet.error = e.message; }
    drawSheet();
  },
  exportPdf: async () => {
    const d = S.draft;
    S.sheet = { kind: 'pdf', state: 'prep' };
    drawSheet();
    try {
      // Cover: neu gewähltes Bild, sonst das gespeicherte, sonst (wenn erlaubt) das Bild aus dem Internet
      let cover = S.draftCover && S.draftCover.remove ? null : (S.draftCover && S.draftCover.blob) || await db.getCover(d.id);
      if (!cover && d.coverUrl) { try { const r = await fetch(d.coverUrl, { mode: 'cors' }); if (r.ok) cover = await r.blob(); } catch {} }
      const blob = await bookPdf(d, cover, formatLabel);
      S.sheet.file = new File([blob], pdfFileName(d), { type: 'application/pdf' });
      S.sheet.url = URL.createObjectURL(blob);
      S.sheet.state = 'ready';
    } catch (e) { S.sheet.state = 'error'; S.sheet.error = e.message; }
    if (S.sheet && S.sheet.kind === 'pdf') drawSheet();
  },
  pdfShare: () => shareFile(S.sheet.file),
  remToggle: async () => { S.settings.backupReminder = !S.settings.backupReminder; await saveSettings(); rerender(); },
  remindLater: async () => { S.settings.remindAfter = new Date(Date.now() + 864e5).toISOString(); await saveSettings(); closeSheet(); },
  backupShare: async () => {
    const f = S.sheet.file;
    let ok = true;
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); } catch { ok = false; }   // abgebrochen: nicht als gesichert zählen
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
    if (ok) { S.settings.lastBackup = new Date().toISOString(); S.settings.remindAfter = ''; await saveSettings(); rerender(); }
  }
};

const CHANGE = {
  coverFile: async file => {
    try {
      const blob = await resizeImage(file);
      if (S.draftCover && S.draftCover.url) URL.revokeObjectURL(S.draftCover.url);
      S.draftCover = { blob, url: URL.createObjectURL(blob) };
      S.draft.coverUrl = '';
      delete S.filled.cover;
      closeSheet();
      rerender();
    } catch { alert('Das Bild konnte nicht gelesen werden.'); }
  },
  csvFile: async file => {
    try {
      const { headers, rows } = parseCSV(await readFileText(file));
      if (!headers.length || !rows.length) throw new Error();
      const map = autoMap(headers);
      const repeated = repeatedDate(rows, map);
      S.imp = { name: file.name, headers, rows, map, repeated, opts: { cleanTitles: true, dropDate: repeated ? repeated.value : '' } };
      rerender();
    } catch { alert('Diese Datei konnte nicht gelesen werden. Ist es eine CSV-Datei?'); }
  },
  backupLoad: async file => {
    try {
      const data = await readBackup(file);
      const when = data.exportedAt ? fullDate(data.exportedAt.slice(0, 10)) : 'unbekannt';
      if (!confirm(`Backup vom ${when} mit ${data.books.length} Büchern laden?\nDeine jetzige Bibliothek auf diesem Gerät wird dabei ersetzt.`)) return;
      await restoreBackup(data);
      await load();
      S.stack = [];
      location.replace('#/');
      render();
    } catch (e) { alert(e.message || 'Das Backup konnte nicht geladen werden.'); }
  }
};

/* ================= Ereignisse ================= */

document.addEventListener('click', e => {
  const nav = e.target.closest('a[data-nav]');
  if (nav) {
    e.preventDefault();
    // Im Regal: ein seitliches Cover zuerst in die Mitte holen
    if (nav.classList.contains('shelf-it') && +nav.dataset.i !== S.shelfIdx) {
      const sh = nav.parentElement;
      sh.scrollTo({ left: +nav.dataset.i * parseFloat(sh.style.getPropertyValue('--slot')), behavior: 'smooth' });
      return;
    }
    go(nav.getAttribute('href').replace(/^#\//, ''));
    return;
  }
  const wrap = e.target.classList && e.target.classList.contains('sheet-wrap');
  if (wrap) { closeSheet(); return; }
  const el = e.target.closest('[data-act]');
  if (el && ACT[el.dataset.act]) { e.preventDefault(); ACT[el.dataset.act](el, e); }
});

function onField(e) {
  const el = e.target;
  if (el.id === 'q') {
    S.search = el.value;
    const l = document.getElementById('libList');
    if (l) { S.shelfIdx = 0; l.innerHTML = libList(); mountShelf(); }
    return;
  }
  if (el.dataset.f && S.draft) setPath(S.draft, el.dataset.f, el.value);
  else if (el.dataset.sf && S.sheet && S.sheet.note) S.sheet.note[el.dataset.sf] = el.value;
  else return;
  if (el.type === 'date') {
    const v = el.parentElement.querySelector('.v');
    if (v) v.textContent = el.value ? fullDate(el.value) : '–';
  }
}
document.addEventListener('input', onField);

// Datumsfelder: beim Antippen kurz (30.11.26), beim Verlassen ausgeschrieben (30. November 2026)
function dateTarget(el) {
  if (el.dataset.date && S.draft) return { get: () => getPath(S.draft, el.dataset.date), set: v => setPath(S.draft, el.dataset.date, v) };
  if (el.dataset.sdate && S.sheet && S.sheet.note) return { get: () => S.sheet.note[el.dataset.sdate], set: v => { S.sheet.note[el.dataset.sdate] = v; } };
  return null;
}
document.addEventListener('focusin', e => {
  const el = e.target;
  if (!el.classList || !el.classList.contains('din')) return;
  const t = dateTarget(el);
  if (t) el.value = shortDate(t.get());
});
document.addEventListener('focusout', e => {
  const el = e.target;
  if (!el.classList || !el.classList.contains('din')) return;
  const t = dateTarget(el);
  if (!t) return;
  const v = parseDateInput(el.value);
  if (v !== null) t.set(v);
  el.value = t.get() ? fullDate(t.get()) : '';   // Unlesbares wird verworfen, das alte Datum bleibt
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('din')) e.target.blur();
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.change && el.files && el.files[0]) {
    const f = el.files[0];
    el.value = '';
    CHANGE[el.dataset.change](f);
    return;
  }
  if (el.dataset.map && S.imp) { S.imp.map[el.dataset.map] = +el.value; rerender(); return; }
  onField(e);
});

// Wischen: links = Details, rechts = zurück
let touch = null;
document.addEventListener('touchstart', e => {
  const t = e.touches[0];
  touch = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!touch || document.querySelector('.sheet-wrap, .scan')) { touch = null; return; }
  const t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  touch = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const r = S.route;
  if (r.name === 'kurz') { if (dx < 0) go(`buch/${r.id}/details`); else backPrev(); }
  else if (r.name === 'author' && dx > 0) backPrev();
  else if (r.name === 'details' && dx > 0) back(`buch/${r.id}`);
  else if (['settings', 'import'].includes(r.name) && dx > 0) back('');
  else if (['fields', 'themes', 'tags', 'stats', 'help', 'enrich'].includes(r.name) && dx > 0) back('einstellungen');
  else if (r.name === 'filter' && dx > 0) back('');
  else if (r.name === 'filterMore' && dx > 0) back('filter');
}, { passive: true });

matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyLook);

/* ================= Start ================= */

async function load() {
  const saved = (await db.getMeta('settings')) || {};
  S.settings = {
    ...structuredClone(DEFAULTS), ...saved,
    kurz: { ...DEFAULTS.kurz, ...(saved.kurz || {}) },
    sort: { ...DEFAULTS.sort, ...(saved.sort || {}) },
    themeAlias: { ...(saved.themeAlias || {}) },
    tags: [...(saved.tags || [])],
    kurzExtra: { ...(saved.kurzExtra || {}) }
  };
  // Frühere Einstellung «bei allen Büchern zusätzlich» übernehmen
  for (const [k] of KURZ_EXTRA) {
    if (S.settings.kurz[k] === true && !S.settings.kurzExtra[k]) S.settings.kurzExtra[k] = [...STATUS_KEYS];
    delete S.settings.kurz[k];
  }
  applyLook();
  S.books = (await db.allBooks()).map(normalize);
  for (const u of S.urls.values()) URL.revokeObjectURL(u);
  S.urls.clear();
  for (const [id, blob] of await db.allCovers()) S.urls.set(id, URL.createObjectURL(blob));
}

(async function init() {
  try {
    await load();
  } catch (e) {
    app.innerHTML = `<div class="view"><div class="empty"><div class="v">Der Speicher konnte nicht geöffnet werden.</div><div class="small">${esc(e.message)}</div></div></div>`;
    return;
  }
  if (location.hash.replace(/^#\/?/, '') === 'neu') location.replace('#/');
  render();
  const local = location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && !local) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  setTimeout(maybeRemind, 800);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(maybeRemind, 500); });
})();
