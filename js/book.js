// Gemeinsame Regeln für Buchangaben: gilt für Details, Kurzansicht, Filter, Statistik und PDF.
import { fullDate, dateRange } from './util.js';

/** «Taschenbuch», «Hardcover», «E-Book», «Hörbuch» */
export const formatLabel = b => (b.format === 'Buch' ? (b.edition || 'Buch') : b.format);

/** «Elle Kennedy, Max Muster» → ['Elle Kennedy', 'Max Muster'] */
export const splitAuthors = s => (s || '').split(/\s*,\s*/).filter(Boolean);

/** Nachname der ersten Person: «Tove Ditlevsen» → «Ditlevsen», «Ditlevsen, Tove» → «Ditlevsen» */
export const lastName = s => (splitAuthors(s)[0] || '').split(/\s+/).pop() || '';

/** Letzter Lesedurchgang (nach Beginn bzw. Ende) */
export function lastRead(b) {
  const r = (b.reads || []).filter(x => x.start || x.end);
  return r.sort((a, c) => (a.start || a.end).localeCompare(c.start || c.end)).at(-1);
}
/** Spätestes Lesedatum, für die Sortierung «Zuletzt gelesen» */
export const lastReadDate = b => (b.reads || []).map(x => x.end || x.start).filter(Boolean).sort().at(-1) || '';

/** Herkunft als Text: «Gekauft am …», «Geschenk von Anna, erhalten am …», «Geliehen von … am …» */
export function originText(b) {
  const on = b.originDate ? ` am ${fullDate(b.originDate)}` : '';
  const who = b.originWho ? ` von ${b.originWho}` : '';
  if (b.origin === 'gekauft') return 'Gekauft' + on;
  if (b.origin === 'geschenkt') return 'Geschenk' + who + (b.originDate ? `, erhalten am ${fullDate(b.originDate)}` : '');
  if (b.origin === 'ausgeliehen') return 'Geliehen' + who + on;
  return b.originDate ? `Erhalten am ${fullDate(b.originDate)}` : '';
}

/** Lesestand als [Beschriftung, Text] (Text kann Zeilenumbrüche enthalten) */
export function statusInfo(b) {
  const out = [];
  const done = (b.reads || []).filter(r => r.end);
  if (done.length) out.push(['Gelesen', done.map(r => dateRange(r.start, r.end)).join('\n')]);
  if (b.status === 'lesen') {
    const cur = (b.reads || []).filter(r => r.start && !r.end).at(-1);
    out.push(['Am Lesen seit', cur ? fullDate(cur.start) : 'Am Lesen']);
    if (b.currentPage) out.push(['Seite', b.pages ? `${b.currentPage} von ${b.pages}` : b.currentPage]);
  }
  if (b.status === 'wunsch') out.push(['Auf der Wunschliste seit', b.wishSince ? fullDate(b.wishSince) : 'Wunschliste']);
  if (b.status === 'gelesen' && !done.length) out.push(['Status', 'Gelesen']);
  return out;
}

/**
 * Alle ausgefüllten Angaben eines Buches in fester Reihenfolge, für Details und PDF.
 * Jede Zeile enthält eine oder zwei Angaben (kurze Paare stehen nebeneinander).
 * Angabe: { k: Beschriftung, v: Text, key } – key «author», «status», «rating» behandeln Details und PDF besonders.
 */
export function bookRows(b) {
  const rows = [];
  const one = (k, v, key = '') => { if (v) rows.push([{ k, v: String(v), key }]); };
  const two = (k1, v1, k2, v2) => {
    const p = [{ k: k1, v: v1 }, { k: k2, v: v2 }].filter(x => x.v).map(x => ({ ...x, v: String(x.v), key: '' }));
    if (p.length) rows.push(p);
  };
  one('Geschrieben von', b.author, 'author');
  one('Übersetzt von', b.translator);
  one('Herausgegeben von', b.editor);
  one('Verlag', b.publisher);
  two('Erschienen', b.year, 'Seiten', b.pages);
  two('Format', formatLabel(b), 'Genre', b.genre);
  if (b.format === 'Hörbuch') two('Gelesen von', b.narrator, 'Dauer', b.duration);
  two('Sprache', b.language, 'Originalsprache', b.originalLanguage);
  one('Originaltitel', b.originalTitle);
  one('ISBN', b.isbn);
  if (b.series) one('Reihe', b.series + (b.volume ? `, Band ${b.volume}` : ''));
  for (const [k, v] of statusInfo(b)) one(k, v, 'status');
  if (b.rating) one('Bewertung', b.rating, 'rating');
  two('Herkunft', originText(b), 'Preis', b.price);
  one('Empfohlen von', b.recommendedBy);
  if (b.lentTo) one('Verliehen an', b.lentTo + (b.lentSince ? `, seit ${fullDate(b.lentSince)}` : '') + (b.lentBack ? `\nZurück am ${fullDate(b.lentBack)}` : ''));
  one('Themen', (b.themes || []).join(', '));
  one('Tags', (b.tags || []).join(', '));
  return rows;
}

/** Zitate und Gedanken in der Reihenfolge der App: nach Seite (ohne Seite am Schluss), Antworten unter ihrem Zitat */
export function orderNotes(b) {
  const ns = b.notes || [];
  const quoteIds = new Set(ns.filter(n => n.type === 'zitat').map(n => n.id));
  const roots = ns.filter(n => !(n.type === 'gedanke' && n.replyTo && quoteIds.has(n.replyTo)));
  const pn = n => { const x = parseInt(n.page, 10); return isNaN(x) ? Infinity : x; };
  roots.sort((a, c) => (pn(a) === pn(c) ? (a.date || '').localeCompare(c.date || '') : pn(a) < pn(c) ? -1 : 1));
  return roots.map(n => ({
    n,
    replies: n.type === 'zitat' ? ns.filter(x => x.type === 'gedanke' && x.replyTo === n.id).sort((a, c) => (a.date || '').localeCompare(c.date || '')) : []
  }));
}
