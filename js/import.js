// CSV-Import: Bookstats, Goodreads, StoryGraph, Excel. Spalten werden den Feldern zugeordnet.
import { emptyBook } from './util.js';
import { mapGenre, normISBN } from './lookup.js';

export async function readFileText(file) {
  const buf = await file.arrayBuffer();
  let t = new TextDecoder('utf-8').decode(buf);
  if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf); // ältere Excel-Dateien
  return t.replace(/^﻿/, '');
}

export function parseCSV(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const count = c => firstLine.split(c).length - 1;
  const delim = [';', ',', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const ok = rows.filter(r => r.some(x => x.trim()));
  return { headers: (ok[0] || []).map(h => h.trim()), rows: ok.slice(1) };
}

/** Felder der App, mit möglichen Spaltennamen (in Reihenfolge der Priorität) */
export const FIELDS = [
  { key: 'title', label: 'Titel', syn: ['titel', 'title'] },
  { key: 'subtitle', label: 'Untertitel', syn: ['untertitel', 'subtitle'] },
  { key: 'author', label: 'Geschrieben von', syn: ['geschriebenvon', 'autoren', 'autor', 'autorin', 'autorinnen', 'author', 'authors'] },
  { key: 'translator', label: 'Übersetzt von', syn: ['übersetztvon', 'übersetzer', 'übersetzerin', 'translator'] },
  { key: 'editor', label: 'Herausgegeben von', syn: ['herausgegebenvon', 'herausgeber', 'herausgeberin', 'editor'] },
  { key: 'publisher', label: 'Verlag', syn: ['verlag', 'publisher'] },
  { key: 'year', label: 'Erschienen', syn: ['erschienen', 'erscheinungsjahr', 'yearpublished', 'jahr', 'year'] },
  { key: 'pages', label: 'Seiten', syn: ['seiten', 'seitenanzahl', 'numberofpages', 'pages'] },
  { key: 'isbn', label: 'ISBN', syn: ['isbn13', 'isbn', 'isbnuid'] },
  { key: 'language', label: 'Sprache', syn: ['sprache', 'language'] },
  { key: 'originalLanguage', label: 'Originalsprache', syn: ['originalsprache', 'originallanguage'] },
  { key: 'originalTitle', label: 'Originaltitel', syn: ['originaltitel', 'originaltitle'] },
  { key: 'format', label: 'Format', syn: ['format', 'buchart', 'binding'] },
  { key: 'edition', label: 'Ausgabe', syn: ['ausgabe'] },
  { key: 'series', label: 'Reihe', syn: ['reihe', 'series'] },
  { key: 'volume', label: 'Band', syn: ['band', 'seriesnumber', 'volume'] },
  { key: 'genre', label: 'Genre', syn: ['genre', 'genres'] },
  { key: 'themes', label: 'Themen', syn: ['themen'] },
  { key: 'tags', label: 'Tags', syn: ['tags'] },
  { key: 'status', label: 'Status', syn: ['status', 'lesestatus', 'readstatus', 'exclusiveshelf'] },
  { key: 'start', label: 'Begonnen', syn: ['begonnen', 'lesebeginn', 'datestarted', 'startdate'] },
  { key: 'end', label: 'Beendet', syn: ['beendet', 'leseende', 'dateread', 'lastdateread', 'enddate'] },
  { key: 'currentPage', label: 'Aktuelle Seite', syn: ['aktuelleseite'] },
  { key: 'rating', label: 'Bewertung', syn: ['bewertung', 'myrating', 'starrating', 'rating'] },
  { key: 'origin', label: 'Herkunft', syn: ['herkunft', 'erhaltenals'] },
  { key: 'received', label: 'Erhalten am', syn: ['erhaltenam', 'gekauftam'] },
  { key: 'price', label: 'Preis', syn: ['preis', 'price'] },
  { key: 'recommendedBy', label: 'Empfohlen von', syn: ['empfohlenvon'] },
  { key: 'notes', label: 'Notizen', syn: ['notizen', 'notes', 'privatenotes'] }
];

const norm = h => h.toLowerCase().replace(/[^a-z0-9äöüß]/g, '');

export function autoMap(headers) {
  const n = headers.map(norm);
  const used = new Set();
  const map = {};
  for (const f of FIELDS) {
    map[f.key] = -1;
    for (const s of f.syn) {
      const i = n.indexOf(s);
      if (i >= 0 && !used.has(i)) { map[f.key] = i; used.add(i); break; }
    }
  }
  return map;
}

/* ---------- Titel bereinigen ---------- */
const MARKETING = /bestseller|shortlist|longlist|preis|gewinner|award|prize|autor(in)? des|von der |vom |ausgabe|spiegel|[»«„“"!]/i;
const SERIES_PAREN = /\s*\(([^()]+?),?\s*(?:Band|Bd\.|Teil|Vol\.?|#)\s*(\d+)\)/;
const PUBLISHER_PAREN = /\s*\([^()]*(?:taschenb|paperback|edition\b|reihe|bibliothek|verlag|hanser|suhrkamp|fischer|diogenes|\bbtb\b|\bdtv\b|\bmsb\b)[^()]*\)/gi;

/** Entfernt Werbezusätze, «: Roman», Verlagsreihen und erkennt Untertitel, Reihe und Genre. */
export function cleanTitle(raw) {
  let t = (raw || '').trim();
  const out = { title: '', subtitle: '', genre: '', series: '', volume: '' };
  const s = SERIES_PAREN.exec(t);
  if (s) { out.series = s[1].trim(); out.volume = s[2]; t = t.replace(SERIES_PAREN, ''); }
  t = t.replace(PUBLISHER_PAREN, '');
  t = t.split(/\s+\|\s+/)[0];
  t = t.replace(/:\s*Teil \d+ (der|des|von) .*$/i, '');
  const g = /^(.*?)\s*[:.]\s*(Roman|Erzählungen|Erzählung|Gedichte|Novelle)(?=$|[\s„"»«(])/.exec(t);
  if (g) {
    out.genre = mapGenre(g[2]) || (g[2] === 'Novelle' ? 'Erzählung' : '');
    out.title = g[1].trim();
    return out;
  }
  const c = /^(.+?):\s+(.+)$/.exec(t);
  if (c) {
    let sub = c[2].split(/\.\s+(?=[A-ZÄÖÜ])/)[0].trim();
    out.title = c[1].trim();
    if (!MARKETING.test(sub)) out.subtitle = sub;
    return out;
  }
  out.title = t.trim();
  return out;
}

/* ---------- Werte umwandeln ---------- */
export function parseDate(s) {
  s = (s || '').trim();
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let m;
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s))) return iso(m[3], m[2], m[1]);
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) return iso(m[1], m[2], m[3]);
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) return iso(m[3], m[1], m[2]);
  return '';
}
function status(s, hasEnd) {
  s = (s || '').toLowerCase();
  if (/am lesen|lese gerade|currently|reading|^lesend/.test(s)) return 'lesen';
  if (/gelesen|^read$|finished|beendet/.test(s)) return 'gelesen';
  if (/wunsch|to-read|to read|want/.test(s)) return 'wunsch';
  return hasEnd ? 'gelesen' : 'gelesen';
}
function format(s) {
  s = (s || '').toLowerCase();
  if (/e-?book|kindle|digital|epub/.test(s)) return { format: 'E-Book', edition: '' };
  if (/hör|audio/.test(s)) return { format: 'Hörbuch', edition: '' };
  if (/taschen|paperback|broschur|softcover|kartoniert/.test(s)) return { format: 'Buch', edition: 'Taschenbuch' };
  if (/hardcover|gebunden|hardback/.test(s)) return { format: 'Buch', edition: 'Hardcover' };
  return { format: 'Buch', edition: '' };
}
function origin(s) {
  s = (s || '').toLowerCase();
  if (/kauf/.test(s)) return 'gekauft';
  if (/geschenk/.test(s)) return 'geschenkt';
  if (/leih|bibliothek/.test(s)) return 'ausgeliehen';
  return '';
}
const list = s => (s || '').split(/[,;]/).map(x => x.trim()).filter(Boolean);

/** Findet ein Datum, das bei vielen Büchern gleich ist (vermutlich das Erfassungsdatum der alten App). */
export function repeatedDate(rows, map) {
  const i = map.received;
  if (i == null || i < 0) return null;
  const cnt = {};
  for (const r of rows) { const v = (r[i] || '').trim(); if (v) cnt[v] = (cnt[v] || 0) + 1; }
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 10 && top[1] >= rows.length * 0.2) return { value: top[0], count: top[1] };
  return null;
}

export function buildBooks(rows, map, opts) {
  const get = (r, k) => (map[k] != null && map[k] >= 0 ? (r[map[k]] || '').trim() : '');
  const books = [];
  for (const r of rows) {
    let title = get(r, 'title');
    if (!title) continue;
    const b = emptyBook();
    let subtitle = get(r, 'subtitle'), genre = mapGenre(get(r, 'genre'));
    let series = get(r, 'series'), volume = get(r, 'volume').replace(/\.0+$/, '');
    if (opts.cleanTitles) {
      const c = cleanTitle(title);
      title = c.title || title;
      if (!subtitle) subtitle = c.subtitle;
      if (!genre) genre = c.genre;
      if (!series && c.series) { series = c.series; volume = volume || c.volume; }
    }
    Object.assign(b, {
      title, subtitle, genre, series, volume,
      author: get(r, 'author'), translator: get(r, 'translator'), editor: get(r, 'editor'),
      publisher: get(r, 'publisher'), year: (get(r, 'year').match(/\d{4}/) || [''])[0],
      pages: (get(r, 'pages').match(/\d+/) || [''])[0],
      isbn: normISBN(get(r, 'isbn')),
      language: get(r, 'language'),
      originalLanguage: get(r, 'originalLanguage'), originalTitle: get(r, 'originalTitle'),
      recommendedBy: get(r, 'recommendedBy'),
      currentPage: (get(r, 'currentPage').match(/\d+/) || [''])[0],
      themes: list(get(r, 'themes')), tags: list(get(r, 'tags'))
    });
    Object.assign(b, format(get(r, 'format') + ' ' + get(r, 'edition')));
    const start = parseDate(get(r, 'start')), end = parseDate(get(r, 'end'));
    b.status = status(get(r, 'status'), !!end);
    b.reads = start || end ? [{ start, end }] : [];
    const rating = Math.round(parseFloat(get(r, 'rating').replace(',', '.')) || 0);
    b.rating = rating >= 1 && rating <= 5 ? rating : 0;
    b.origin = origin(get(r, 'origin'));
    const rec = get(r, 'received');
    b.originDate = opts.dropDate && rec === opts.dropDate ? '' : parseDate(rec);
    b.price = get(r, 'price').replace(',', '.');
    if (b.price && !/[1-9]/.test(b.price)) b.price = '';
    const note = get(r, 'notes');
    if (note) b.notes = [{ id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()), type: 'gedanke', text: note, page: '', date: '', replyTo: '' }];
    books.push(b);
  }
  return books;
}

export const dupKey = b => (b.isbn ? 'i' + b.isbn : 't' + (b.title + '|' + b.author).toLowerCase());
