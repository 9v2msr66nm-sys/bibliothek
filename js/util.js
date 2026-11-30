export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli',
  'August', 'September', 'Oktober', 'November', 'Dezember'];

function parts(s) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(s || '');
  return m ? { y: +m[1], m: +m[2], d: m[3] ? +m[3] : null } : null;
}

/** «November 2025» – für Übersichten */
export function monthYear(s) {
  const p = parts(s);
  return p ? `${MONTHS[p.m - 1]} ${p.y}` : '';
}

/** «3. November 2025» – für Details */
export function fullDate(s) {
  const p = parts(s);
  if (!p) return '';
  return p.d ? `${p.d}. ${MONTHS[p.m - 1]} ${p.y}` : `${MONTHS[p.m - 1]} ${p.y}`;
}

/** «3. bis 9. November 2025» */
export function dateRange(a, b) {
  const A = parts(a), B = parts(b);
  if (A && B && A.d && B.d) {
    if (a === b) return fullDate(b);
    if (A.y === B.y && A.m === B.m) return `${A.d}. bis ${fullDate(b)}`;
    if (A.y === B.y) return `${A.d}. ${MONTHS[A.m - 1]} bis ${fullDate(b)}`;
    return `${fullDate(a)} bis ${fullDate(b)}`;
  }
  if (B) return fullDate(b);
  if (A) return `seit ${fullDate(a)}`;
  return '';
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** «2026-11-30» → «30.11.26» (zum Bearbeiten) */
export function shortDate(s) {
  const p = parts(s);
  if (!p) return '';
  return `${p.d ? String(p.d).padStart(2, '0') + '.' : ''}${String(p.m).padStart(2, '0')}.${String(p.y).slice(2)}`;
}

/**
 * Eingetipptes Datum lesen: «30.11.26», «30.11.2026», «30,11,26», «301126», «30.11.» (dieses Jahr),
 * «30. Nov 2026» oder «30. November 2026». Ergebnis: «2026-11-30», '' (leer) oder null (unlesbar).
 */
const MONTH_ABBR = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
export function parseDateInput(s) {
  s = (s || '').trim().toLowerCase().replace(/maerz|marz/, 'märz');
  if (!s) return '';
  let d, m, y, x;
  if ((x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) [, y, m, d] = x;
  else if ((x = /^(\d{1,2})[.,/\-\s]+(\d{1,2})(?:[.,/\-\s]+(\d{2}|\d{4}))?\.?$/.exec(s))) [, d, m, y] = x;
  else if ((x = /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(s))) [, d, m, y] = x;
  else if ((x = /^(\d{1,2})\.?\s*([a-zä]{3})[a-zä]*\.?\s*(\d{2}|\d{4})?$/.exec(s))) {
    d = x[1]; m = MONTH_ABBR.indexOf(x[2]) + 1; y = x[3];
    if (!m) return null;
  } else return null;
  d = +d; m = +m;
  y = y ? +y : new Date().getFullYear();
  if (y < 100) y += y <= (new Date().getFullYear() % 100) + 5 ? 2000 : 1900;
  const t = new Date(y, m - 1, d);
  if (t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const cmp = (a, b) => String(a).localeCompare(String(b), 'de', { sensitivity: 'base', numeric: true });

/** Pastellfarben für Bücher ohne Cover: Lavendel, Salbei, Rosé, Himmelblau, Sand, Mint, Flieder */
export const PASTELS = ['#CFC4E3', '#BFCDB6', '#E8C9BF', '#C3D5E6', '#DFD0B3', '#C4DCD0', '#DCC6DA'];
export function pastel(b) {
  let h = 0;
  for (const c of String(b.id)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return PASTELS[Math.abs(h) % PASTELS.length];
}

export function emptyBook() {
  return {
    id: uid(),
    createdAt: new Date().toISOString(),
    updatedAt: '',
    title: '', subtitle: '', author: '', translator: '', editor: '', publisher: '',
    year: '', pages: '', isbn: '', language: '', originalLanguage: '', originalTitle: '',
    format: 'Buch', edition: '', narrator: '', duration: '',
    status: 'wunsch', reads: [], currentPage: '', wishSince: '',
    rating: 0,
    origin: '', originDate: '', originWho: '', price: '', recommendedBy: '',
    lentTo: '', lentSince: '', lentBack: '',
    series: '', volume: '',
    genre: '', themes: [], tags: [],
    notes: [],
    coverUrl: '',
    featured: '',   // Zitat oder Gedanke für die Kurzansicht (ID)
    show: {}
  };
}

/** Fehlende Felder ergänzen (z. B. bei älteren Backups) */
export function normalize(b) {
  const n = Object.assign(emptyBook(), b);
  for (const k of ['reads', 'themes', 'tags', 'notes']) if (!Array.isArray(n[k])) n[k] = [];
  if (!n.show || typeof n.show !== 'object') n.show = {};
  n.rating = +n.rating || 0;
  // Umlaute einheitlich speichern (ältere Einträge aus der DNB hatten «O» + Pünktchen statt «Ö»)
  for (const k of Object.keys(n)) {
    if (typeof n[k] === 'string') n[k] = n[k].normalize('NFC');
    else if (Array.isArray(n[k]) && n[k].every(v => typeof v === 'string')) n[k] = n[k].map(v => v.normalize('NFC'));
  }
  return n;
}
