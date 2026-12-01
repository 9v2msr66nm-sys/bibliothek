// Jahresrückblick: Karten im Hochformat 9:16 (1080 × 1920), Pastellfarbe mit weisser Schrift.
// Jede Karte wird direkt als Bild gezeichnet: In der App und beim Sichern sieht sie genau gleich aus.
import { MONTHS, PASTELS, pastel } from './util.js';
import { splitAuthors } from './book.js';

const W = 1080, H = 1920, P = 100;
const BASE = H - 160;   // Grundlinie der untersten Zeile (wie «Dein Lesejahr»)
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const num = n => new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 }).format(n);

/* ---------- Welches Jahr? ---------- */

/** Rückblick-Jahr: am 31. Dezember das laufende Jahr, im Januar das vergangene, sonst null */
export function reviewYear(today) {
  const [y, m, d] = today.split('-').map(Number);
  if (m === 12 && d === 31) return y;
  if (m === 1) return y - 1;
  return null;
}

/* ---------- Zahlen ---------- */

/** Dauer eines Hörbuchs in Stunden: «12 Std. 30 Min.», «12:30», «12 h 5 min», «750 Min.» */
export function hoursOf(s) {
  s = String(s || '').toLowerCase().replace(',', '.');
  let m;
  if ((m = /(\d+):(\d{1,2})/.exec(s))) return +m[1] + m[2] / 60;
  const h = /(\d+(?:\.\d+)?)\s*(?:h|std|stunde)/.exec(s);
  const mi = /(\d+)\s*(?:m|min)/.exec(s);
  if (h || mi) return (h ? +h[1] : 0) + (mi ? mi[1] / 60 : 0);
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n > 60 ? n / 60 : n;
}

const finishedIn = (b, y) => (b.reads || []).filter(r => (r.end || '').startsWith(String(y)));
const origLang = b => (b.originalLanguage || b.language || '').trim();

/** Alle Angaben für ein Jahr. tones: Map Buch-ID → Farbwert (für das Mosaik nach Farbe). */
export function reviewData(books, year, tones) {
  const Y = String(year);
  const read = books.filter(b => finishedIn(b, year).length);
  const top = (list, n = 3) => {
    const c = new Map();
    for (const v of list) if (v) c.set(v, (c.get(v) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).slice(0, n);
  };
  const pages = b => parseInt(b.pages, 10) || 0;
  const withPages = read.filter(b => pages(b) && b.format !== 'Hörbuch');

  // Schnellstes Buch: kürzester beendeter Durchgang mit Beginn und Ende im Jahr
  let fastest = null;
  for (const b of read) for (const r of finishedIn(b, year)) {
    if (!r.start) continue;
    const days = Math.round((Date.parse(r.end) - Date.parse(r.start)) / 864e5) + 1;
    if (days > 0 && (!fastest || days < fastest.days)) fastest = { b, days };
  }

  // Autor:innen: neu entdeckt = vor diesem Jahr noch kein Buch von ihnen fertig gelesen
  const authorsOf = b => splitAuthors(b.author);
  const authors = new Set(read.flatMap(authorsOf));
  const before = new Set(books.filter(b => (b.reads || []).some(r => r.end && r.end < Y)).flatMap(authorsOf));
  const [mostAuthor] = top(read.flatMap(authorsOf), 1);

  // Zitate und Gedanken: mit Datum in diesem Jahr; ohne Datum, wenn das Buch in diesem Jahr gelesen wurde
  const readIds = new Set(read.map(b => b.id));
  const notes = books.flatMap(b => (b.notes || []).filter(n => (n.date ? n.date.startsWith(Y) : readIds.has(b.id))));

  const wished = books.filter(b => (b.wishSince || '').startsWith(Y));

  const byTone = [...read].sort((a, b) => (tones.get(a.id) ?? 999) - (tones.get(b.id) ?? 999));
  const months = Array(12).fill(0);
  for (const b of read) for (const r of finishedIn(b, year)) months[+r.end.slice(5, 7) - 1]++;

  const sorted = [...withPages].sort((a, b) => pages(b) - pages(a));
  return {
    year,
    count: read.length,
    pages: read.reduce((s, b) => s + (b.format === 'Hörbuch' ? 0 : pages(b)), 0),
    hours: Math.round(read.filter(b => b.format === 'Hörbuch').reduce((s, b) => s + hoursOf(b.duration), 0)),
    mosaic: byTone,
    months,
    favorites: byTone.filter(b => b.rating === 5),
    longest: sorted[0] || null,
    shortest: sorted.length > 1 ? sorted[sorted.length - 1] : null,
    fastest,
    genres: top(read.map(b => b.genre)),
    themes: top(read.flatMap(b => b.themes || [])),
    languages: top(read.map(origLang)),
    authors: authors.size,
    newAuthors: [...authors].filter(a => !before.has(a)).length,
    mostAuthor: mostAuthor && mostAuthor[1] > 1 ? mostAuthor : null,
    quotes: notes.filter(n => n.type === 'zitat').length,
    thoughts: notes.filter(n => n.type === 'gedanke').length,
    origin: [['Gekauft', 'gekauft'], ['Geschenk', 'geschenkt'], ['Geliehen', 'ausgeliehen']]
      .map(([l, k]) => [l, read.filter(b => b.origin === k).length]).filter(x => x[1]),
    wished: wished.length,
    wishedRead: wished.filter(b => b.status === 'gelesen' || (b.reads || []).some(r => r.end)).length,
    reading: books.filter(b => b.status === 'lesen').slice(0, 3)
  };
}

/** Die Karten, die etwas zu zeigen haben, in fester Reihenfolge */
export function reviewCards(d) {
  if (!d.count) return [];
  const c = [{ kind: 'title' }, { kind: 'numbers' }, { kind: 'mosaic' }];
  if (d.months.some(Boolean)) c.push({ kind: 'months' });
  if (d.favorites.length) c.push({ kind: 'favorites' });
  if (d.longest || d.fastest) c.push({ kind: 'records' });
  if (d.genres.length || d.themes.length) c.push({ kind: 'genres' });
  if (d.languages.length) c.push({ kind: 'languages' });
  if (d.authors) c.push({ kind: 'authors' });
  if (d.quotes || d.thoughts) c.push({ kind: 'notes' });
  if (d.origin.length) c.push({ kind: 'origin' });
  if (d.wished) c.push({ kind: 'wishlist' });
  if (d.reading.length) c.push({ kind: 'outlook' });
  // Pastellfarben der Reihe nach; die Cover-Karte hat einen blassen, beigen Hintergrund (Off-White)
  return c.map((x, i) => ({ ...x, color: x.kind === 'mosaic' ? '#F3EFE7' : PASTELS[i % PASTELS.length] }));
}

/* ---------- Zeichnen ---------- */

function loadImg(src) {
  return new Promise(res => {
    if (!src) return res(null);
    const i = new Image();
    if (!src.startsWith('blob:') && !src.startsWith('data:')) i.crossOrigin = 'anonymous';
    i.onload = () => res(i.naturalWidth > 10 ? i : null);
    i.onerror = () => res(null);
    i.src = src;
  });
}

/**
 * Zeichnet eine Karte und gibt sie als PNG zurück.
 * coverOf(b) liefert die Bildadresse des Covers (oder '').
 */
export async function drawCard(card, d, coverOf) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = card.color;
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff';
  x.textBaseline = 'alphabetic';

  const font = (size, bold = true) => { x.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`; };
  // Beschriftung in Grossbuchstaben mit Sperrung
  const label = (t, lx, ly, size = 32) => {
    font(size);
    let cx = lx;
    for (const ch of t.toUpperCase()) { x.fillText(ch, cx, ly); cx += x.measureText(ch).width + size * 0.14; }
  };
  const text = (t, tx, ty, size, bold = true) => { font(size, bold); x.fillText(t, tx, ty); };
  const lines = (t, size, maxW, max = 2, bold = true) => {
    font(size, bold);
    const out = [];
    let cur = '';
    for (const w of String(t).split(/\s+/)) {
      const test = cur ? cur + ' ' + w : w;
      if (x.measureText(test).width > maxW && cur) { out.push(cur); cur = w; } else cur = test;
    }
    if (cur) out.push(cur);
    if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].replace(/\s*\S*$/, '') + ' …'; }
    return out;
  };
  const cover = async (b, cx, cy, cw, ch) => {
    const img = await loadImg(coverOf(b));
    if (!img) { x.fillStyle = pastel(b) === card.color ? 'rgba(255,255,255,.35)' : pastel(b); x.fillRect(cx, cy, cw, ch); x.fillStyle = '#fff'; return; }
    const r = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const sw = cw / r, sh = ch / r;
    x.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, cx, cy, cw, ch);
  };
  // Cover so gross wie möglich in eine Fläche setzen (Seitenverhältnis 2:3), mittig
  const coverGrid = async (list, ax, ay, aw, ah) => {
    const n = list.length;
    let cols = n;
    for (let c = 1; c <= n; c++) {
      const w = aw / (c + (c - 1) * 0.06), rows = Math.ceil(n / c);
      if (rows * w * 1.5 + (rows - 1) * w * 0.06 <= ah) { cols = c; break; }
    }
    const w = Math.min(aw / (cols + (cols - 1) * 0.06), ah / 1.5), g = w * 0.06, h = w * 1.5;
    const rows = Math.ceil(n / cols);
    const gw = cols * w + (cols - 1) * g, gh = rows * h + (rows - 1) * g;
    const ox = ax + (aw - gw) / 2, oy = ay + (ah - gh) / 2;
    for (let i = 0; i < n; i++) await cover(list[i], ox + (i % cols) * (w + g), oy + Math.floor(i / cols) * (h + g), w, h);
  };
  // Mehrere grosse Zahlen (oder Namen) untereinander: [[Zahl, Beschriftung, Grösse], …].
  // Unten ausgerichtet: Die letzte Beschriftung steht auf der Höhe von «Dein Lesejahr» (Titelkarte).
  const stack = (items, title) => {
    const gap = 90;
    items = items.map(([n, l, size]) => {
      font(size);
      const w = x.measureText(String(n)).width;
      return [n, l, w > W - 2 * P ? Math.floor(size * (W - 2 * P) / w) : size];   // lange Namen verkleinern
    });
    const hgt = items.reduce((s, [, , size]) => s + size * 0.78 + 56, 0) + (items.length - 1) * gap + (title ? 120 : 0);
    let y = BASE - hgt;
    if (title) { label(title, P, y + 32); y += 120; }
    for (const [n, l, size] of items) {
      y += size * 0.78;
      text(String(n), P - size * 0.04, y, size);
      label(l, P, y + 56);
      y += 56 + gap;
    }
  };

  switch (card.kind) {
    case 'title':
      text(String(d.year), P - 16, BASE - 90, 330);
      label('Dein Lesejahr', P, BASE, 40);
      break;
    case 'numbers':
      stack([
        [num(d.count), d.count === 1 ? 'Buch gelesen' : 'Bücher gelesen', 300],
        ...(d.pages ? [[num(d.pages), 'Seiten', 170]] : []),
        ...(d.hours ? [[num(d.hours), d.hours === 1 ? 'Stunde gehört' : 'Stunden gehört', 170]] : [])
      ]);
      break;
    case 'mosaic':
      await coverGrid(d.mosaic, 70, 70, W - 140, H - 140);
      break;
    case 'months': {
      const max = Math.max(...d.months), best = d.months.indexOf(max);
      label('Pro Monat', P, 230);
      const hl = lines(`Am meisten im ${MONTHS[best]}: ${max} ${max === 1 ? 'Buch' : 'Bücher'}`, 76, W - 2 * P, 3);
      hl.forEach((l, i) => text(l, P, 360 + i * 92, 76));
      const top = 760, bottom = 1620, bw = (W - 2 * P) / 12;
      d.months.forEach((n, i) => {
        const bh = n ? Math.max(14, (bottom - top) * n / max) : 4;
        const bx = P + i * bw + bw * 0.18;
        x.fillRect(bx, bottom - bh, bw * 0.64, bh);
        if (n) { font(38); x.textAlign = 'center'; x.fillText(String(n), bx + bw * 0.32, bottom - bh - 22); }
        font(34); x.textAlign = 'center'; x.fillText(MONTHS[i][0], bx + bw * 0.32, bottom + 70);
        x.textAlign = 'left';
      });
      break;
    }
    case 'favorites':
      label(d.favorites.length === 1 ? 'Lieblingsbuch' : 'Lieblingsbücher', P, 200);
      await coverGrid(d.favorites, P, 270, W - 2 * P, H - 270 - P);
      break;
    case 'records': {
      const rows = [];
      if (d.longest) rows.push(['Längstes Buch', d.longest, `${num(parseInt(d.longest.pages, 10))} Seiten`]);
      if (d.shortest && d.shortest !== d.longest) rows.push(['Kürzestes Buch', d.shortest, `${num(parseInt(d.shortest.pages, 10))} Seiten`]);
      if (d.fastest) rows.push(['Am schnellsten gelesen', d.fastest.b, d.fastest.days === 1 ? 'an einem Tag' : `in ${d.fastest.days} Tagen`]);
      const cw = 230, ch = 345, gap = 110;
      let y = (H - (rows.length * ch + (rows.length - 1) * gap)) / 2;
      for (const [l, b, info] of rows) {
        await cover(b, P, y, cw, ch);
        const tx = P + cw + 56, tw = W - P - tx;
        label(l, tx, y + 40, 28);
        const tl = lines(b.title, 54, tw, 3);
        tl.forEach((t, i) => text(t, tx, y + 120 + i * 64, 54));
        text(info, tx, y + 120 + tl.length * 64 + 20, 40, false);
        y += ch + gap;
      }
      break;
    }
    case 'genres': {
      const blocks = [];
      if (d.genres.length) blocks.push(['Genres', d.genres]);
      if (d.themes.length) blocks.push(['Themen', d.themes]);
      const lh = 104, hgt = blocks.reduce((s, [, l]) => s + 90 + l.length * lh, 0) + (blocks.length - 1) * 110;
      let y = BASE - hgt;
      for (const [l, list] of blocks) {
        label(l, P, y + 32); y += 90;
        for (const [name, n] of list) {
          y += lh;
          const t = lines(name, 76, W - 2 * P - 160, 1)[0];
          text(t, P, y, 76);
          font(76, false); x.textAlign = 'right'; x.fillText(num(n), W - P, y); x.textAlign = 'left';
        }
        y += 110;
      }
      break;
    }
    case 'languages':
      stack(d.languages.map(([l, n], i) => [num(n), `${n === 1 ? 'Buch' : 'Bücher'} im Original ${l}`, i ? 150 : 230]), 'Originalsprachen');
      break;
    case 'authors': {
      const items = [[num(d.authors), d.authors === 1 ? 'Autor:in' : 'Autor:innen', 260]];
      if (d.newAuthors) items.push([num(d.newAuthors), 'neu entdeckt', 170]);
      if (d.mostAuthor) items.push([d.mostAuthor[0], `am meisten gelesen · ${d.mostAuthor[1]} Bücher`, 100]);
      stack(items);
      break;
    }
    case 'notes':
      stack([
        ...(d.quotes ? [[num(d.quotes), d.quotes === 1 ? 'Zitat' : 'Zitate', 260]] : []),
        ...(d.thoughts ? [[num(d.thoughts), d.thoughts === 1 ? 'Gedanke' : 'Gedanken', 260]] : [])
      ], 'Zitate und Gedanken');
      break;
    case 'origin':
      stack(d.origin.map(([l, n]) => [num(n), l, 200]), 'Deine Bücher');
      break;
    case 'wishlist':
      stack([
        [num(d.wished), 'neu auf der Wunschliste', 260],
        [num(d.wishedRead), 'davon schon gelesen', 170]
      ]);
      break;
    case 'outlook': {
      label('Ins neue Jahr mit', P, 200);
      const n = d.reading.length;
      const g = 40, cw = Math.min(560, (W - 2 * P - (n - 1) * g) / n), ch = cw * 1.5;
      const ox = (W - (n * cw + (n - 1) * g)) / 2, oy = 330;
      for (let i = 0; i < n; i++) await cover(d.reading[i], ox + i * (cw + g), oy, cw, ch);
      let y = oy + ch + 120;
      for (const b of d.reading) {
        const tl = lines(b.title, n === 1 ? 64 : 50, W - 2 * P, 2);
        tl.forEach(t => { text(t, P, y, n === 1 ? 64 : 50); y += n === 1 ? 76 : 60; });
        if (b.author) { text(lines(b.author, 40, W - 2 * P, 1, false)[0], P, y, 40, false); y += 50; }
        y += 34;
      }
      break;
    }
  }
  return new Promise(res => cv.toBlob(res, 'image/png'));
}
