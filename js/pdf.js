// Ein Buch als A4-PDF: Cover, ausgefüllte Angaben, Zitate und Gedanken. Layout wie Entwurf_PDF-Export.html.
import { fullDate, dateRange, todayISO, pastel, monthYear } from './util.js';

const JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
let loading = null;
function loadJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  if (!loading) {
    loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = JSPDF;
      s.onload = () => res(window.jspdf.jsPDF);
      s.onerror = () => { loading = null; rej(new Error('Die PDF-Funktion konnte nicht geladen werden. Ist das iPhone mit dem Internet verbunden?')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

// Die eingebaute PDF-Schrift (Helvetica) kennt nur westeuropäische Zeichen: Rest vereinfachen
const WIN = /[\x20-\x7E\xA0-\xFF€–—…•‘’“”„‹›ŒœŠšŸŽž]/;
const safe = s => [...String(s || '').normalize('NFC')].map(c => {
  if (c === '\n' || WIN.test(c)) return c;
  const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return [...base].every(x => WIN.test(x)) ? base : ({ 'ł': 'l', 'Ł': 'L', 'ø': 'ø', 'đ': 'd', 'ı': 'i' }[c] || '?');
}).join('');

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
const imgSize = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = rej; i.src = url; });

export function pdfFileName(b) {
  const parts = [b.author, b.title, b.year].filter(Boolean).map(s => String(s).replace(/[/\\:*?"<>|]/g, '').trim());
  return (parts.join(' – ') || 'Buch') + '.pdf';
}

/** Zitate und Gedanken in der Reihenfolge der App: nach Seite, Antworten unter ihrem Zitat */
function orderNotes(b) {
  const ns = b.notes || [];
  const quoteIds = new Set(ns.filter(n => n.type === 'zitat').map(n => n.id));
  const roots = ns.filter(n => !(n.type === 'gedanke' && n.replyTo && quoteIds.has(n.replyTo)));
  const pn = n => { const x = parseInt(n.page, 10); return isNaN(x) ? Infinity : x; };
  roots.sort((a, c) => (pn(a) === pn(c) ? (a.date || '').localeCompare(c.date || '') : pn(a) < pn(c) ? -1 : 1));
  return roots.map(n => ({ n, replies: ns.filter(x => x.type === 'gedanke' && x.replyTo === n.id).sort((a, c) => (a.date || '').localeCompare(c.date || '')) }));
}

/** Angaben, die im Raster stehen (nur ausgefüllte) */
function facts(b, formatLabel) {
  const f = [];
  const add = (k, v) => { if (v) f.push([k, String(v)]); };
  add('Übersetzt von', b.translator);
  add('Herausgegeben von', b.editor);
  add('Verlag', b.publisher);
  add('Erschienen', b.year);
  add('Seiten', b.pages);
  add('Format', formatLabel(b));
  add('Genre', b.genre);
  if (b.format === 'Hörbuch') { add('Gelesen von', b.narrator); add('Dauer', b.duration); }
  add('Sprache', b.language);
  add('Originalsprache', b.originalLanguage);
  add('Originaltitel', b.originalTitle);
  add('Reihe', b.series ? b.series + (b.volume ? `, Band ${b.volume}` : '') : '');
  add('ISBN', b.isbn);
  add('Themen', (b.themes || []).join(', '));
  add('Tags', (b.tags || []).join(', '));
  const on = b.originDate ? ` am ${fullDate(b.originDate)}` : '', who = b.originWho ? ` von ${b.originWho}` : '';
  add('Herkunft', b.origin === 'gekauft' ? 'Gekauft' + on
    : b.origin === 'geschenkt' ? 'Geschenk' + who + (b.originDate ? `, erhalten am ${fullDate(b.originDate)}` : '')
    : b.origin === 'ausgeliehen' ? 'Geliehen' + who + on
    : b.originDate ? `Erhalten am ${fullDate(b.originDate)}` : '');
  add('Preis', b.price);
  add('Empfohlen von', b.recommendedBy);
  if (b.lentTo) add('Verliehen an', b.lentTo + (b.lentSince ? `, seit ${fullDate(b.lentSince)}` : '') + (b.lentBack ? `, zurück am ${fullDate(b.lentBack)}` : ''));
  return f;
}

/** Status oben neben dem Cover */
function statusInfo(b) {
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

export async function bookPdf(b, coverBlob, formatLabel) {
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, H = 297, M = 20, BOTTOM = H - 22;
  const pt = s => s * 0.3528;                       // Punkt → Millimeter
  const lh = s => pt(s) * 1.5;                       // Zeilenhöhe
  const font = (style, size) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const wrap = (t, w, style, size) => { font(style, size); return doc.splitTextToSize(safe(t), w); };
  const label = (t, x, y) => { font('bold', 6.5); doc.setCharSpace(0.3); doc.text(safe(t).toUpperCase(), x, y); doc.setCharSpace(0); };
  let y = M;
  const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };

  // Cover (Bild oder Pastellfläche mit Titel)
  const cw = 52, ch = 78;
  let drawn = false;
  if (coverBlob) {
    try {
      const url = await toDataURL(coverBlob);
      const [iw, ih] = await imgSize(url);
      let w = cw, h = cw * ih / iw;
      if (h > ch) { h = ch; w = ch * iw / ih; }
      doc.addImage(url, /png/i.test(coverBlob.type) ? 'PNG' : 'JPEG', M, y + (ch - h), w, h);
      drawn = true;
    } catch { /* unten Pastellfläche */ }
  }
  if (!drawn) {
    doc.setFillColor(...hex(pastel(b)));
    doc.rect(M, y, cw, ch, 'F');
    doc.setTextColor(255, 255, 255);
    const tl = wrap(b.title, cw - 8, 'bold', 11);
    doc.text(tl, M + cw / 2, y + ch - 8 - (tl.length - 1) * lh(11), { align: 'center' });
    doc.setTextColor(0, 0, 0);
  }

  // Titel, Untertitel, Name, Status und Bewertung rechts vom Cover, unten bündig mit der Coverkante
  const rx = M + cw + 10, rw = W - M - rx;
  const tl = wrap(b.title, rw, 'bold', 16);
  const sl = b.subtitle ? wrap(b.subtitle, rw, 'normal', 10) : [];
  const al = b.author ? wrap(b.author, rw, 'normal', 11) : [];
  const st = statusInfo(b).map(([k, v]) => [k, wrap(v, 60, 'normal', 9.5)]);
  const stH = st.length || b.rating ? 4.2 + Math.max(1, ...st.map(s => s[1].length)) * lh(9.5) : 0;
  const blockH = tl.length * lh(16) + sl.length * lh(10) + (al.length ? 1 + al.length * lh(11) : 0) + (stH ? 7 + stH : 0);
  let ry = Math.max(y, y + ch - blockH) + pt(16) * 0.8;
  font('bold', 16); doc.text(tl, rx, ry); ry += tl.length * lh(16);
  if (sl.length) { font('normal', 10); doc.text(sl, rx, ry); ry += sl.length * lh(10); }
  if (al.length) { ry += 1; font('normal', 11); doc.text(al, rx, ry); ry += al.length * lh(11); }
  if (stH) {
    ry += 7 - pt(9.5);
    let sx = rx;
    for (const [k, vl] of st) {
      label(k, sx, ry);
      font('normal', 9.5);
      doc.text(vl, sx, ry + 4.2);
      sx += Math.max(40, doc.getTextWidth(vl[0] || '') + 10);
    }
    if (b.rating) {
      label('Bewertung', sx, ry);
      doc.setLineWidth(0.25);
      for (let i = 0; i < b.rating; i++) star(doc, sx + 1.8 + i * 4.4, ry + 3.1, 1.8);
    }
    ry += stH;
  }
  // Abstand zwischen Cover mit Titelblock und den Angaben
  y = Math.max(y + ch, ry) + 18;

  // Angaben in drei Spalten
  const cols = 3, gap = 8, colW = (W - 2 * M - (cols - 1) * gap) / cols;
  const f = facts(b, formatLabel);
  for (let i = 0; i < f.length; i += cols) {
    const row = f.slice(i, i + cols).map(([k, v]) => [k, wrap(v, colW, 'normal', 9.5)]);
    const h = 4.2 + Math.max(...row.map(r => r[1].length)) * lh(9.5) + 4;
    ensure(h);
    row.forEach(([k, vl], c) => {
      const x = M + c * (colW + gap);
      label(k, x, y);
      font('normal', 9.5);
      doc.text(vl, x, y + 4.2);
    });
    y += h;
  }

  // Zitate und Gedanken: immer auf einer neuen Seite, Überschrift in kleinen Grossbuchstaben
  const blocks = orderNotes(b);
  if (blocks.length) {
    doc.addPage();
    y = M;
    label('Zitate und Gedanken', M, y);
    y += 10;
    const tw = W - 2 * M;
    for (const { n, replies } of blocks) {
      const isQ = n.type === 'zitat';
      const main = wrap(isQ ? `«${n.text}»` : n.text, tw, isQ ? 'bold' : 'italic', isQ ? 10 : 9.5);
      const reps = replies.map(r => ({ r, l: wrap(r.text, tw - 4, 'italic', 9.5) }));
      const h = (n.page ? 4 : 0) + main.length * lh(isQ ? 10 : 9.5) + (!isQ && n.date ? 4 : 0)
        + reps.reduce((s, x) => s + 3 + x.l.length * lh(9.5) + (x.r.date ? 4 : 0), 0) + 6;
      ensure(Math.min(h, BOTTOM - M));
      if (n.page) { label(`S. ${n.page}`, M, y); y += 4; }
      font(isQ ? 'bold' : 'italic', isQ ? 10 : 9.5);
      doc.text(main, M, y + pt(isQ ? 10 : 9.5) * 0.8);
      y += main.length * lh(isQ ? 10 : 9.5);
      if (!isQ && n.date) { font('normal', 8); doc.text(safe(monthYear(n.date)), M, y + 2); y += 4; }
      for (const { r, l } of reps) {
        y += 3;
        const top = y;
        font('italic', 9.5); doc.text(l, M + 4, y + pt(9.5) * 0.8);
        y += l.length * lh(9.5);
        if (r.date) { font('normal', 8); doc.text(safe(monthYear(r.date)), M + 4, y + 2); y += 4; }
        doc.setLineWidth(0.2); doc.line(M + 0.6, top - 1, M + 0.6, y);
      }
      y += 6;
    }
  }

  // Fusszeile auf jeder Seite (nicht kursiv)
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    font('normal', 7.5);
    doc.text(safe(`Bibliothek · exportiert am ${fullDate(todayISO())}`), M, H - 12);
    doc.text(String(p), W - M, H - 12, { align: 'right' });
  }
  return doc.output('blob');
}

function star(doc, cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  const segs = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
  doc.lines(segs, pts[0][0], pts[0][1], [1, 1], 'S', true);
}
