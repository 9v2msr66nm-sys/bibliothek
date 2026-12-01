import { lastName } from './book.js';

// Buchdaten über die ISBN, in dieser Reihenfolge: Deutsche Nationalbibliothek, swisscovery, Wikidata, Google Books, Open Library.
// Cover: Amazon-Bildadresse, Open Library, Google Books.
const TIMEOUT = 9000;

// Eigener Zwischendienst bei Cloudflare (siehe cloudflare-worker.js): holt den Verlagstext der DNB als Text,
// damit die App ihn in ihrer eigenen Schrift zeigen kann. Leer = Verlagstext als eingebettetes DNB-Fenster.
const RELAY = 'https://bibliothek-text.pkz8kf875j.workers.dev';
// Google Books über den Zwischendienst (dort liegt der Schlüssel geheim); ohne Zwischendienst ohne Schlüssel
const googleURL = isbn => (RELAY ? `${RELAY}/google/${isbn}` : `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`);

async function fetchT(url, opts = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), TIMEOUT);
  try { return await fetch(url, { ...opts, signal: c.signal }); }
  finally { clearTimeout(t); }
}
async function getJSON(url) {
  try { const r = await fetchT(url); return r.ok ? await r.json() : null; } catch { return null; }
}
async function getText(url) {
  try { const r = await fetchT(url); return r.ok ? await r.text() : null; } catch { return null; }
}

/* ---------- ISBN ---------- */
function check13(b12) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += (+b12[i]) * (i % 2 ? 3 : 1);
  return (10 - (s % 10)) % 10;
}
export function normISBN(s) {
  const x = String(s || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (x.length === 10 && /^\d{9}[\dX]$/.test(x)) { const b = '978' + x.slice(0, 9); return b + check13(b); }
  return x;
}
export function validISBN(x) {
  return /^97[89]\d{10}$/.test(x) && check13(x) === +x[12];
}

/* ---------- Hilfen ---------- */
const LANG = {
  ger: 'Deutsch', deu: 'Deutsch', de: 'Deutsch', gsw: 'Schweizerdeutsch',
  eng: 'Englisch', en: 'Englisch', fre: 'Französisch', fra: 'Französisch', fr: 'Französisch',
  ita: 'Italienisch', it: 'Italienisch', spa: 'Spanisch', es: 'Spanisch', por: 'Portugiesisch', pt: 'Portugiesisch',
  dut: 'Niederländisch', nld: 'Niederländisch', nl: 'Niederländisch', dan: 'Dänisch', da: 'Dänisch',
  swe: 'Schwedisch', sv: 'Schwedisch', nor: 'Norwegisch', no: 'Norwegisch', pol: 'Polnisch', pl: 'Polnisch',
  rus: 'Russisch', ru: 'Russisch', tur: 'Türkisch', tr: 'Türkisch', gre: 'Griechisch', el: 'Griechisch',
  jpn: 'Japanisch', ja: 'Japanisch', kor: 'Koreanisch', ko: 'Koreanisch', chi: 'Chinesisch', zh: 'Chinesisch',
  ara: 'Arabisch', ar: 'Arabisch', heb: 'Hebräisch', he: 'Hebräisch'
};
/** Sprachcode («de», «ger») → «Deutsch»; Unbekanntes bleibt, wie es ist */
export const langName = c => LANG[String(c || '').toLowerCase()] || String(c || '');
const flip = n => { const m = /^([^,]+),\s*(.+)$/.exec((n || '').trim()); return m ? `${m[2]} ${m[1]}` : (n || '').trim(); };
const tidy = s => (s || '').replace(/[\u0098\u009C¬]|<<|>>/g, '').replace(/\s*[/:;,=]\s*$/, '').trim();
const year = s => ((s || '').match(/\d{4}/) || [''])[0];

const GENRES = [
  [/graphic novel|\bcomic/i, 'Graphic Novel'],
  [/\broman(e)?\b|\bnovels?\b/i, 'Roman'],
  [/\berzählung(en)?\b|\bnovelle\b|\bkurzgeschichten?\b|short stories/i, 'Erzählung'],
  [/\bessays?\b/i, 'Essay'],
  [/\bmemoir|autobiogra/i, 'Memoir'],
  [/\blyrik\b|\bgedichte\b|\bpoetry\b/i, 'Lyrik'],
  [/sachbuch|sachbücher|non-?fiction/i, 'Sachbuch']
];
export function mapGenre(text) {
  for (const [r, g] of GENRES) if (r.test(text || '')) return g;
  return '';
}

/* ---------- Quellen ---------- */

// 1. Deutsche Nationalbibliothek
async function fromDNB(isbn) {
  const q = encodeURIComponent('num=' + isbn);
  const out = parseMarc(await getText(`https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&query=${q}&recordSchema=MARC21-xml&maximumRecords=1`));
  if (out) out.link = out.id ? `https://d-nb.info/${out.id}` : `https://portal.dnb.de/opac.htm?method=simpleSearch&query=${isbn}`;
  return out;
}

// 2. swisscovery: Schweizer National- und Hochschulbibliotheken
async function fromSwisscovery(isbn) {
  const out = parseMarc(await getText(`https://swisscovery.slsp.ch/view/sru/41SLSP_NETWORK?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=1&query=alma.isbn=${isbn}`));
  if (out) out.link = `https://swisscovery.slsp.ch/discovery/search?query=any,contains,${isbn}&vid=41SLSP_NETWORK:VU1_UNION`;
  return out;
}

/** Liest einen Katalogeintrag im Bibliotheksformat MARC 21 (DNB, swisscovery). */
function parseMarc(src) {
  if (!src) return null;
  // Ganzes Antwort-XML (Text) oder ein einzelner Datensatz (Element) aus einer Liste
  const doc = typeof src === 'string' ? new DOMParser().parseFromString(src, 'application/xml') : src;
  const fields = [...doc.getElementsByTagNameNS('*', 'datafield')].map(df => ({
    tag: df.getAttribute('tag'),
    sub: [...df.getElementsByTagNameNS('*', 'subfield')].map(s => [s.getAttribute('code'), s.textContent.normalize('NFC').trim()])
  }));
  if (!fields.length) return null;
  const id = ([...doc.getElementsByTagNameNS('*', 'controlfield')].find(c => c.getAttribute('tag') === '001') || {}).textContent;
  const all = tag => fields.filter(f => f.tag === tag);
  const sf = (f, c) => (f && f.sub.find(s => s[0] === c) || [])[1] || '';
  const first = (tag, c) => sf(all(tag)[0], c);
  const roles = f => f.sub.filter(s => s[0] === '4').map(s => s[1]);
  const persons = [...all('100'), ...all('700')];
  const names = role => [...new Set(persons
    .filter(f => roles(f).includes(role)
      || (role === 'aut' && (roles(f).includes('cre') || (f.tag === '100' && !roles(f).length))))
    .map(f => flip(tidy(sf(f, 'a')))))].join(', ');

  const out = {
    id: (id || '').trim(),
    title: tidy(first('245', 'a')),
    subtitle: tidy(first('245', 'b')),
    author: names('aut'),
    translator: names('trl'),
    editor: names('edt'),
    narrator: names('nrt')
  };
  const pub = all('264').find(f => sf(f, 'b')) || all('260')[0];
  out.publisher = tidy(sf(pub, 'b'));
  out.year = year(sf(pub, 'c'));
  // «286, 13 Seiten» → 286 (erste Zahl = Haupttext)
  const extent = first('300', 'a');
  out.extent = extent;
  out.isbn = all('020').map(f => normISBN(sf(f, 'a'))).find(validISBN) || '';
  out.pages = /Seiten|S\.|pages|p\./.test(extent) ? ((extent.match(/\d+/) || [''])[0]) : '';
  out.language = LANG[first('041', 'a')] || '';
  // Nur Reihen einer Person (Feld 800, z. B. «Kopenhagen-Trilogie»), keine Verlagsreihen wie «edition suhrkamp»
  const s800 = all('800').find(f => sf(f, 't'));
  if (s800) {
    out.series = tidy(sf(s800, 't'));
    out.volume = (sf(s800, 'v').match(/\d+/) || [''])[0];
  }
  const binding = all('020').map(f => sf(f, 'c')).join(' ') + ' ' + first('250', 'a');
  if (/brosch|kartoniert|taschenbuch|paperback|softcover/i.test(binding)) out.edition = 'Taschenbuch';
  else if (/gebunden|festeinband|hardcover|pappband|leinen|\bgb\./i.test(binding)) out.edition = 'Hardcover';
  // Originalsprache (041 $h) und Originaltitel (240)
  const orig = all('041').map(f => sf(f, 'h')).find(Boolean);
  out.originalLanguage = orig && orig !== first('041', 'a') ? (LANG[orig] || '') : '';
  out.originalTitle = out.originalLanguage ? tidy(first('240', 'a')) : '';

  // Genre: zuerst «Roman» usw. als Untertitel, dann Gattung (655), dann Belletristik/Sachbuch (082)
  const g655 = all('655').map(f => sf(f, 'a')).join(' ; ');
  const ddc = [...all('082'), ...all('084')].flatMap(f => f.sub.filter(s => s[0] === 'a').map(s => s[1]));
  let genre = '';
  if (/^(roman|erzählungen?|novelle|gedichte|essays?)$/i.test(out.subtitle)) {
    genre = mapGenre(out.subtitle) || 'Erzählung';
    out.subtitle = '';
  }
  if (!genre) {
    if (/aufsatzsammlung|essay/i.test(g655)) genre = 'Essay';
    else if (/lyrik|gedicht/i.test(g655)) genre = 'Lyrik';
    else if (/comic|graphic novel/i.test(g655)) genre = 'Graphic Novel';
    else if (/autobiograf|erinnerungen|memoir/i.test(g655)) genre = 'Memoir';
    else if (/\berzählung/i.test(g655)) genre = 'Erzählung';
  }
  const fiction = ddc.includes('B') || /fiktionale darstellung|erzählende literatur|belletristik/i.test(g655);
  if (!genre && fiction) genre = 'Roman';
  if (!genre && ddc.some(d => /^\d/.test(d))) genre = 'Sachbuch';
  out.genre = genre;

  // Schlagwörter für die Themen (Normdaten, Orte und Stichwörter des Verlags)
  // Schlagwörter der Bibliothek (650, 651, 689) und Stichwörter des Verlags (653, aus dem VLB) getrennt
  const useful = v => v && !/^\(/.test(v);   // ohne «(Produktform)…», «(VLB-WN)…»
  out.kwLib = [...new Set(['650', '651', '689'].flatMap(t => all(t).map(f => sf(f, 'a'))).filter(useful))];
  out.kwPub = [...new Set(all('653').flatMap(f => f.sub.filter(s => s[0] === 'a').flatMap(s => s[1].split(';')))
    .map(v => v.trim()).filter(useful))];
  out.keywords = [...out.kwLib, ...out.kwPub];
  // Verlagstext (Inhaltstext) bei der DNB, falls vorhanden
  const blurb = all('856').find(f => /Inhaltstext/i.test(sf(f, '3')) && /^https:/.test(sf(f, 'u')));
  out.blurb = blurb ? sf(blurb, 'u') : '';
  return out.title ? out : null;
}

/* ---------- Weitere Bücher einer Person (DNB) ---------- */

/** Schlüssel, um Ausgaben desselben Titels zusammenzufassen: «Empusion. Eine …» und «Empusion» → «empusion» */
export const titleKey = t => (t || '').normalize('NFC').toLowerCase().split(/\s*[.:]\s/)[0].replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Deutschsprachige gedruckte Bücher, bei denen «name» Autor:in ist, je Titel einmal.
 * Jahr = erste deutsche Ausgabe, ISBN = neueste Ausgabe (für Cover und Angaben).
 */
export async function booksByAuthor(name) {
  const q = encodeURIComponent(`per="${name.replace(/"/g, '')}"`);
  const xml = await getText(`https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&query=${q}&recordSchema=MARC21-xml&maximumRecords=100`);
  if (!xml) return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const last = name.normalize('NFC').toLowerCase().split(/\s+/).pop();
  const byKey = new Map();
  for (const rec of doc.getElementsByTagNameNS('*', 'recordData')) {
    const r = parseMarc(rec);
    if (!r || !r.title) continue;
    if (!r.author.normalize('NFC').toLowerCase().includes(last)) continue;          // nur als Autor:in
    if (!/Deutsch/.test(r.language)) continue;                                         // nur deutsche Ausgaben
    if (/CD|DVD|MP3|Audio|Online|Datei|Hörbuch/i.test(r.extent + ' ' + r.title)) continue; // keine Hörbücher, E-Books
    r.title = r.title.split(/\s*[.:]\s/)[0];
    const k = titleKey(r.title);
    const prev = byKey.get(k);
    if (!prev) { byKey.set(k, { ...r, firstYear: r.year }); continue; }
    if (r.year && (!prev.firstYear || r.year < prev.firstYear)) prev.firstYear = r.year;
    if (r.isbn && (!prev.isbn || r.year > prev.year)) Object.assign(prev, { ...r, firstYear: prev.firstYear, blurb: r.blurb || prev.blurb });
    else if (!prev.blurb && r.blurb) prev.blurb = r.blurb;
  }
  return [...byKey.values()].map(r => ({ ...r, year: r.firstYear || r.year }))
    .sort((a, b) => (a.year || '9999').localeCompare(b.year || '9999'));
}

/**
 * Kurzbeschreibung eines Buches, in dieser Reihenfolge:
 * 1. DNB: Verlagstext. Die DNB erlaubt Web-Apps nicht, ihn zu lesen, aber die App darf ihn als Fenster einbetten
 *    (Ergebnis dann { frame }). Die Adresse steht im DNB-Datensatz; ohne bekannte Adresse wird nach der ISBN gefragt.
 * 2. lobid (Hochschulbibliotheken NRW): Inhaltstext des Verlags
 * 3. Wikipedia: Zusammenfassung bekannter Werke (nur wenn der Name der Autorin im Text vorkommt)
 * 4. Google Books (liefert ohne eigenen Schlüssel zurzeit nichts), 5. Open Library
 * Ergebnis: { text, src, url } bzw. { frame, src, url } oder null.
 */
export async function bookDescription(isbn, title = '', author = '', blurb = '') {
  const clean = s => (s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!blurb && isbn) blurb = ((await fromDNB(isbn).catch(() => null)) || {}).blurb || '';
  if (blurb) {
    const src = 'Deutsche Nationalbibliothek (Verlagstext)';
    const idn = (/\/idn\/([0-9X]+)\//i.exec(blurb) || [])[1];
    const html = RELAY && idn ? await getText(`${RELAY}/blurb/${idn}`) : null;
    if (html) {
      // Text aus der DNB-Seite lesen (ohne Ausführen): <br> wird zum Zeilenumbruch, leere Zeile = neuer Absatz
      const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
      const text = (doc.body ? doc.body.textContent : '').normalize('NFC')
        .split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n');
      if (text && !/Kein Inhaltstext verfügbar/i.test(text)) return { text, src, url: blurb };
    }
    if (!html) return { frame: blurb, src, url: blurb };   // ohne Zwischendienst: DNB-Fenster
  }
  if (isbn) {
    const l = await getJSON(`https://lobid.org/resources/search?q=isbn:${isbn}&format=json`);
    const m = l && (l.member || []).find(x => x.abstract && x.abstract.length);
    if (m) return { text: clean([].concat(m.abstract)[0]), src: 'lobid (Hochschulbibliotheken NRW)', url: String(m.id || '').replace(/#!$/, '') };
  }
  const last = lastName(author);
  if (title && last) {
    const w = await getJSON(`https://de.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
    if (w && w.type === 'standard' && w.extract && w.extract.includes(last)) {
      return { text: clean(w.extract), src: 'Wikipedia', url: (w.content_urls && w.content_urls.desktop && w.content_urls.desktop.page) || '' };
    }
  }
  if (isbn) {
    const g = await getJSON(googleURL(isbn));
    const v = g && g.items && g.items[0] && g.items[0].volumeInfo;
    if (v && v.description) return { text: clean(v.description), src: 'Google Books', url: v.infoLink || '' };
    const o = await getJSON(`https://openlibrary.org/isbn/${isbn}.json`);
    const workKey = o && o.works && o.works[0] && o.works[0].key;
    if (workKey) {
      const wk = await getJSON(`https://openlibrary.org${workKey}.json`);
      const d = wk && (typeof wk.description === 'string' ? wk.description : wk.description && wk.description.value);
      if (d) return { text: clean(d), src: 'Open Library', url: `https://openlibrary.org${workKey}` };
    }
  }
  return null;
}

/** Cover-Adresse für eine ISBN ohne vorherige Suche (Amazon-Bildadresse) */
export function quickCoverUrl(isbn) {
  const i10 = isbn10(isbn);
  return i10 ? `https://images-na.ssl-images-amazon.com/images/P/${i10}.01.LZZZZZZZ.jpg` : '';
}

// 3. Wikidata: Werk über Titel (deutsch oder Originaltitel) und Nachname suchen
const LANG2 = Object.fromEntries(Object.entries(LANG).filter(([k]) => k.length === 2).map(([k, v]) => [v, k]));
async function fromWikidata(title, author, origTitle, origLang) {
  const last = lastName(author);
  if (!title || last.length < 2) return null;
  const lit = (s, l) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"@${l}`;
  const vals = [lit(title, 'de')];
  if (origTitle && LANG2[origLang]) vals.push(lit(origTitle, LANG2[origLang]));
  const q = `SELECT ?work ?origTitle ?langLabel ?genreLabel ?subjectLabel WHERE {
    VALUES ?l { ${vals.join(' ')} }
    ?work rdfs:label ?l; wdt:P50 ?a. ?a rdfs:label ?al.
    FILTER(CONTAINS(LCASE(STR(?al)), "${last.toLowerCase().replace(/["\\]/g, '')}"))
    OPTIONAL { ?work wdt:P1476 ?origTitle } OPTIONAL { ?work wdt:P407 ?lang }
    OPTIONAL { ?work wdt:P136 ?genre } OPTIONAL { ?work wdt:P921 ?subject }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "de,en". }
  } LIMIT 30`;
  const j = await getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q));
  const rows = j && j.results && j.results.bindings;
  if (!rows || !rows.length) return null;
  const v = (r, k) => (r[k] && r[k].value) || '';
  const work = v(rows[0], 'work');
  const mine = rows.filter(r => v(r, 'work') === work);
  const genres = [...new Set(mine.map(r => v(r, 'genreLabel')).filter(Boolean))];
  const subjects = [...new Set(mine.map(r => v(r, 'subjectLabel')).filter(Boolean))];
  return {
    link: work.replace('http://', 'https://'),
    originalLanguage: v(mine[0], 'langLabel'),
    originalTitle: v(mine[0], 'origTitle'),
    genre: mapGenre(genres.join(' ')),
    keywords: [...genres, ...subjects]
  };
}

// 4. Google Books
async function fromGoogle(isbn) {
  const j = await getJSON(googleURL(isbn));
  const v = j && j.items && j.items[0] && j.items[0].volumeInfo;
  if (!v) return null;
  const img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
  return {
    title: v.title || '', subtitle: /^roman$/i.test(v.subtitle || '') ? '' : (v.subtitle || ''),
    author: (v.authors || []).join(', '),
    publisher: v.publisher || '', year: year(v.publishedDate),
    pages: v.pageCount ? String(v.pageCount) : '',
    language: LANG[v.language] || '',
    genre: mapGenre((v.categories || []).join(' ')),
    keywords: v.categories || [],
    link: v.infoLink || v.canonicalVolumeLink || '',
    cover: img ? img.replace('http:', 'https:').replace('&edge=curl', '') : ''
  };
}

// 5. Open Library
async function fromOpenLibrary(isbn) {
  const j = await getJSON(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  const v = j && j['ISBN:' + isbn];
  if (!v) return null;
  return {
    title: v.title || '', subtitle: v.subtitle || '',
    author: (v.authors || []).map(a => a.name).join(', '),
    publisher: (v.publishers || []).map(p => p.name).join(', '),
    year: year(v.publish_date),
    pages: v.number_of_pages ? String(v.number_of_pages) : '',
    link: v.url || `https://openlibrary.org/isbn/${isbn}`
  };
}

export const KEYS = ['title', 'subtitle', 'author', 'translator', 'editor', 'narrator', 'publisher', 'year', 'pages',
  'language', 'originalLanguage', 'originalTitle', 'series', 'volume', 'edition', 'genre'];

/** Sucht in allen drei Quellen und führt die Angaben zusammen (DNB zuerst). */
export async function lookupISBN(isbn) {
  // 1. Die Bibliotheken (offiziell, meist vollständig)
  const [dnb, sc] = await Promise.all([fromDNB(isbn), fromSwisscovery(isbn)]);
  let found = [dnb, sc].filter(Boolean);
  const pick = k => (found.find(s => s[k]) || {})[k] || '';
  // 2. Google Books und Open Library nur, wenn danach noch Wichtiges fehlt (spart Anfragen und das Google-Limit)
  const essentials = ['title', 'author', 'publisher', 'year', 'pages', 'language', 'genre'];
  let gb = null, ol = null;
  if (!found.length || essentials.some(k => !pick(k))) {
    [gb, ol] = await Promise.all([fromGoogle(isbn), fromOpenLibrary(isbn)]);
    found = [dnb, sc, gb, ol].filter(Boolean);
  }
  if (!found.length) return null;
  // 3. Wikidata (braucht Titel und Name) nur, wenn Genre oder bei Übersetzungen die Originalsprache fehlt
  const needWd = !pick('genre') || (pick('translator') && !pick('originalLanguage'));
  const wd = needWd ? await fromWikidata(pick('title'), pick('author'), pick('originalTitle'), pick('originalLanguage')).catch(() => null) : null;
  if (wd && wd.originalLanguage && wd.originalLanguage === pick('language')) { wd.originalLanguage = ''; wd.originalTitle = ''; }
  // Reihenfolge: offiziell und hochwertig zuerst
  const named = [[dnb, 'DNB'], [sc, 'swisscovery'], [wd, 'Wikidata'], [gb, 'Google Books'], [ol, 'Open Library']].filter(x => x[0]);
  // Alle Texte in dieselbe Unicode-Form bringen, damit Suche und Themen-Erkennung Umlaute finden
  for (const [s] of named) for (const k of Object.keys(s)) {
    if (typeof s[k] === 'string') s[k] = s[k].normalize('NFC');
    else if (Array.isArray(s[k])) s[k] = s[k].map(v => (typeof v === 'string' ? v.normalize('NFC') : v));
  }
  const data = {}, src = {};
  for (const k of KEYS) {
    const hit = named.find(([s]) => s[k]);
    if (hit) { data[k] = hit[0][k]; src[k] = hit[1]; }
  }
  // Stichwörter mit Herkunft, damit die App zeigen kann, woher ein Thema kommt
  const kw = [];
  for (const [s, n] of named) {
    if (s.kwLib || s.kwPub) {
      for (const t of s.kwLib || []) kw.push({ t, src: `Schlagwörter ${n}`, url: s.link });
      for (const t of s.kwPub || []) kw.push({ t, src: `Stichwörter Verlag (via ${n})`, url: s.link });
    } else {
      for (const t of s.keywords || []) kw.push({ t, src: n === 'Google Books' ? 'Kategorien Google Books' : n, url: s.link });
    }
  }
  const keywords = [...new Set(kw.map(k => k.t))];
  const links = Object.fromEntries(named.filter(([s]) => s.link).map(([s, n]) => [n, s.link]));
  const covers = coverCandidates(isbn);
  if (gb && gb.cover) covers.push(gb.cover);
  return { data, src, links, keywords, kw, covers };
}

/** Name der Quelle eines Covers */
export function coverSource(url) {
  if (/amazon/.test(url)) return 'Amazon';
  if (/openlibrary/.test(url)) return 'Open Library';
  if (/google/.test(url)) return 'Google Books';
  return 'Internet';
}

/* ---------- Themen aus Schlagwörtern ---------- */
const THEME_RULES = {
  'Queer': /queer|lgbt|lesb|schwul|homosexu|bisexu|butch|gleichgeschlecht/i,
  'Feministisch': /feminis|frauenrecht|frauenbewegung|patriarchat|emanzipation|sexismus|misogyn/i,
  'Trans': /\btrans\b|transgender|transsexu|transident|nichtbinär|non-?binär|non-?binary/i,
  'Migration': /migration|migrant|einwander|auswander|flucht|flüchtling|geflüchtet|\bexil|asyl|diaspora|gastarbeiter|abschiebung/i,
  'Klasse': /arbeiterklasse|klassismus|soziale herkunft|sozialer aufstieg|\barmut|working class|arbeiterkind|prekariat|klassengesellschaft/i,
  'Behinderung': /behinder|ableis|disabilit|barrierefrei|gehörlos|taubheit|hörverlust|schwerhörig|chronisch kranke/i,
  'Körper': /körper|schwangerschaft|bodypositiv|essstörung/i,
  'Familie': /familie|mutterschaft|mutter-tochter|vater-sohn|vater-tochter|mutter-sohn|geschwister|grossmutter|großmutter|generationenroman|familiensaga/i,
  'Erinnerung': /erinnerung|gedächtnis|vergangenheitsbewältigung|holocaust|shoah/i,
  'Natur': /\bnatur|landschaft|\bwald|klimawandel|umwelt|ökolog|\bberg\b|\balp\b|\btiere?\b/i,
  'Schweiz': /schweiz|zürich|\bbern\b|basel|genf|luzern|wallis|graubünden|tessin|mundart/i
};

// Preise und Werbung sind keine Themen (z. B. «Schweizer Buchpreis» ist nicht «Schweiz»)
const PRIZE = /preis|award|prize|shortlist|longlist|nominier|bestseller/i;
const nameRe = n => new RegExp('(?:^|[^\\p{L}])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');

/**
 * Wählt aus den Namen (Themen oder Tags) diejenigen, die zu den Schlagwörtern passen:
 * über die eingebauten Regeln der Startliste (auch nach dem Umbenennen, via «alias»)
 * und über den Namen selbst, sodass auch neue Themen und Tags erkannt werden.
 */
function termMatches(text, n, alias) {
  if (!n || n.length < 3) return false;
  text = String(text).normalize('NFC');   // Umlaute einheitlich (die DNB liefert «O» + Pünktchen statt «Ö»)
  n = n.normalize('NFC');
  const prize = PRIZE.test(text);
  const rule = THEME_RULES[alias[n] || n];
  if (rule && !prize && rule.test(text)) return true;
  return nameRe(n).test(text) && (!prize || PRIZE.test(n));
}
export function matchTerms(keywords, names, alias = {}) {
  return names.filter(n => (keywords || []).some(k => termMatches(k, n, alias)));
}

/** Wie matchTerms, aber mit Auslöser: [{ name, t (Stichwort), src, url }] */
export function explainTerms(kw, names, alias = {}) {
  return names.map(n => {
    const hit = (kw || []).find(k => termMatches(k.t, n, alias));
    return hit ? { name: n, ...hit } : null;
  }).filter(Boolean);
}

/** ISBN-13 (978…) in die alte 10-stellige Form umwandeln */
function isbn10(x) {
  if (!/^978\d{10}$/.test(x)) return '';
  const b = x.slice(3, 12);
  let s = 0;
  for (let i = 0; i < 9; i++) s += (10 - i) * +b[i];
  const c = (11 - (s % 11)) % 11;
  return b + (c === 10 ? 'X' : c);
}

/**
 * Cover-Quellen in der Reihenfolge, in der sie versucht werden.
 * Die Verlagscover der DNB lassen sich aus einer Web-App nicht laden (Browser-Prüfung),
 * darum zuerst die Cover-Adresse von Amazon (inoffiziell, aber zuverlässig), dann Open Library.
 */
function coverCandidates(isbn) {
  const list = [];
  const i10 = isbn10(isbn);
  if (i10) list.push(`https://images-na.ssl-images-amazon.com/images/P/${i10}.01.LZZZZZZZ.jpg`);
  list.push(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`);
  return list;
}

function imageLoads(url) {
  return new Promise(res => {
    const i = new Image();
    const t = setTimeout(() => res(false), TIMEOUT);
    i.onload = () => { clearTimeout(t); res(i.naturalWidth > 20); };
    i.onerror = () => { clearTimeout(t); res(false); };
    i.src = url;
  });
}

/**
 * Sucht ein Cover. Ergebnis: { blob } (gespeichert auf dem Gerät)
 * oder { url } (wenn die Quelle kein Speichern erlaubt; wird offline zwischengespeichert).
 */
export async function findCover(isbn, candidates) {
  const list = candidates && candidates.length ? candidates : coverCandidates(isbn);
  for (const url of list) {
    try {
      const r = await fetchT(url, { mode: 'cors' });
      if (!r.ok) continue;
      const b = await r.blob();
      if (b.size > 1500 && b.type.startsWith('image')) return { blob: b, from: url };
      continue;
    } catch { /* Quelle erlaubt kein Speichern – als Bild prüfen */ }
    if (await imageLoads(url)) return { url, from: url };
  }
  return null;
}
