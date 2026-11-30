// Filter und Sortierung der Bibliothek (Bauplan, Abschnitt 6)
import { cmp } from './util.js';

export const STATUS_LABELS = { gelesen: 'Gelesen', lesen: 'Am Lesen', wunsch: 'Wunschliste' };

// [Schlüssel, Bezeichnung, Standard-Richtung]
export const SORTS = [
  ['title', 'Titel', 'asc'],
  ['author', 'Autor:in', 'asc'],
  ['read', 'Zuletzt gelesen', 'desc'],
  ['added', 'Hinzugefügt', 'desc'],
  ['rating', 'Bewertung', 'desc'],
  ['year', 'Erschienen', 'desc']
];

export const formatLabel = b => (b.format === 'Buch' ? (b.edition || 'Buch') : b.format);
const authors = b => (b.author || '').split(/\s*,\s*/).filter(Boolean);
const one = v => (v ? [v] : []);

// «Weitere»: [Schlüssel, Bezeichnung, Werte eines Buches]
export const MORE = [
  ['formats', 'Format', b => one(formatLabel(b))],
  ['authors', 'Autor:innen', authors],
  ['publishers', 'Verlag', b => one(b.publisher)],
  ['years', 'Jahr', b => one(b.year)],
  ['languages', 'Sprache', b => one(b.language)],
  ['origLanguages', 'Originalsprache', b => one(b.originalLanguage)],
  ['series', 'Reihe', b => one(b.series)],
  ['tags', 'Tags', b => b.tags || []],
  ['recommended', 'Empfohlen von', b => one(b.recommendedBy)]
];

export function emptyFilter() {
  const f = { status: '', genres: [], themes: [], ratings: [], lent: false };
  for (const [k] of MORE) f[k] = [];
  return f;
}

export const isLent = b => !!b.lentTo && !b.lentBack;

export function applyFilter(books, f) {
  return books.filter(b => {
    if (f.status && b.status !== f.status) return false;
    if (f.genres.length && !f.genres.includes(b.genre)) return false;          // eines reicht
    if (f.themes.length && !f.themes.some(t => b.themes.includes(t))) return false;  // eines reicht
    if (f.ratings.length && !f.ratings.includes(b.rating)) return false;      // ohne Bewertung fällt weg
    for (const [k, , vals] of MORE) {
      if (f[k].length && !vals(b).some(v => f[k].includes(v))) return false;
    }
    if (f.lent && !isLent(b)) return false;
    return true;
  });
}

const lastName = b => { const a = authors(b)[0] || ''; const p = a.split(/\s+/); return p[p.length - 1] || ''; };
const lastRead = b => (b.reads || []).map(x => x.end || x.start).filter(Boolean).sort().at(-1) || '';
const KEY = {
  title: b => b.title,
  author: b => (authors(b).length ? lastName(b) + ' ' + b.author : ''),
  read: lastRead,
  added: b => b.createdAt || '',
  rating: b => b.rating || '',
  year: b => b.year || ''
};

/** Sortiert; Bücher ohne Wert (z. B. ohne Lesedatum) kommen immer ans Ende. */
export function sortBooks(list, sort) {
  const sorted = sortPlain(list, sort);
  // Bei Titel und Autor:in stehen die Bände einer Reihe zusammen (an der Stelle des ersten Bandes, nach Band geordnet)
  return sort.by === 'title' || sort.by === 'author' ? groupSeries(sorted) : sorted;
}

function groupSeries(list) {
  const groups = new Map();
  for (const b of list) if (b.series) {
    const k = b.series.toLowerCase();
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  const vol = b => parseFloat(String(b.volume).replace(',', '.')) || 9999;
  const out = [], done = new Set();
  for (const b of list) {
    if (done.has(b)) continue;
    const g = b.series && groups.get(b.series.toLowerCase());
    const members = g && g.length > 1 ? [...g].sort((x, y) => vol(x) - vol(y) || cmp(x.title, y.title)) : [b];
    for (const m of members) { out.push(m); done.add(m); }
  }
  return out;
}

function sortPlain(list, sort) {
  const key = KEY[sort.by] || KEY.title, dir = sort.dir === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x === '' && y !== '') return 1;
    if (y === '' && x !== '') return -1;
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : cmp(String(x), String(y));
    return c ? c * dir : cmp(a.title, b.title);
  });
}

/** «3–5 ★» bei zusammenhängenden Werten, «1, 5 ★» bei getrennten */
export function ratingLabel(r) {
  const s = [...r].sort((a, b) => a - b);
  if (s.length > 1 && s[s.length - 1] - s[0] + 1 === s.length) return `${s[0]}–${s[s.length - 1]} ★`;
  return `${s.join(', ')} ★`;
}

/** Aktive Filter als Blasen: { label, remove(f) } */
export function bubbles(f) {
  const out = [];
  if (f.status) out.push({ label: STATUS_LABELS[f.status], remove: x => { x.status = ''; } });
  if (f.ratings.length) out.push({ label: ratingLabel(f.ratings), remove: x => { x.ratings = []; } });
  for (const g of f.genres) out.push({ label: g, remove: x => { x.genres = x.genres.filter(v => v !== g); } });
  for (const t of f.themes) out.push({ label: t, remove: x => { x.themes = x.themes.filter(v => v !== t); } });
  for (const [k] of MORE) {
    for (const v of f[k]) out.push({ label: v, remove: x => { x[k] = x[k].filter(y => y !== v); } });
  }
  if (f.lent) out.push({ label: 'Verliehen', remove: x => { x.lent = false; } });
  return out;
}

/** Freie Suche: Titel, Untertitel, Name, Übersetzung, Verlag, Reihe, Genre, Themen, Tags */
export function matchesSearch(b, q) {
  return [b.title, b.subtitle, b.author, b.translator, b.publisher, b.series, b.genre, ...(b.themes || []), ...(b.tags || [])]
    .join(' ').toLowerCase().includes(q);
}
