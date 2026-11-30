// Ein Buch als A4-PDF: Cover mit Titelblock, ausgefüllte Angaben, Zitate und Gedanken (ab neuer Seite).
import { fullDate, todayISO, pastel, monthYear } from './util.js';
import { bookRows, statusInfo, orderNotes } from './book.js';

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

// Die eingebaute PDF-Schrift (Helvetica) kennt nur westeuropäische Zeichen: Rest vereinfachen («ł» → «l»)
const WIN = /[\x20-\x7E\xA0-\xFF€–—…•‘’“”„‹›ŒœŠšŸŽž]/;
const safe = s => [...String(s || '').normalize('NFC')].map(c => {
  if (c === '\n' || WIN.test(c)) return c;
  const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return [...base].every(x => WIN.test(x)) ? base : ({ 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'ı': 'i' }[c] || '?');
}).join('');

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
const imgSize = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = rej; i.src = url; });

export function pdfFileName(b) {
  const parts = [b.author, b.title, b.year].filter(Boolean).map(s => String(s).replace(/[/\\:*?"<>|]/g, '').trim());
  return (parts.join(' – ') || 'Buch') + '.pdf';
}

export async function bookPdf(b, coverBlob) {
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, H = 297, M = 20, BOTTOM = H - 22;
  const pt = s => s * 0.3528;                       // Punkt → Millimeter
  const lh = s => pt(s) * 1.5;                       // Zeilenhöhe
  const font = (style, size) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const wrap = (t, w, style, size) => { font(style, size); return doc.splitTextToSize(safe(t), w); };
  const label = (t, x, y) => { font('bold', 6.5); doc.setCharSpace(0.3); doc.text(safe(t).toUpperCase(), x, y); doc.setCharSpace(0); };
  let y = M;
  const newPage = () => { doc.addPage(); y = M; };
  const ensure = h => { if (y + h > BOTTOM) newPage(); };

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

  // Titelblock rechts vom Cover, unten bündig mit der Coverkante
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
  y = Math.max(y + ch, ry) + 18;   // Abstand zu den Angaben

  // Angaben in drei Spalten (dieselben wie in den Details, ohne Name, Lesestand und Bewertung)
  const cols = 3, gap = 8, colW = (W - 2 * M - (cols - 1) * gap) / cols;
  const facts = bookRows(b).flat().filter(f => !['author', 'status', 'rating'].includes(f.key));
  for (let i = 0; i < facts.length; i += cols) {
    const row = facts.slice(i, i + cols).map(f => [f.k, wrap(f.v, colW, 'normal', 9.5)]);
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

  // Zitate und Gedanken: immer ab einer neuen Seite. Lange Texte laufen Zeile für Zeile auf die nächste Seite weiter.
  const blocks = orderNotes(b);
  if (blocks.length) {
    newPage();
    label('Zitate und Gedanken', M, y);
    y += 10;
    const tw = W - 2 * M;
    // Text zeilenweise setzen; bei Antworten den feinen Strich links Zeile für Zeile mitziehen
    const lines = (ls, x, style, size, rule) => {
      for (const l of ls) {
        if (y + lh(size) > BOTTOM) newPage();
        font(style, size);
        doc.text(l, x, y + pt(size) * 0.8);
        if (rule) { doc.setLineWidth(0.2); doc.line(M + 0.6, y - 0.6, M + 0.6, y + lh(size)); }
        y += lh(size);
      }
    };
    const date = (d, x, rule) => {
      if (!d) return;
      if (y + 4 > BOTTOM) newPage();
      font('normal', 8); doc.text(safe(monthYear(d)), x, y + 2);
      if (rule) doc.line(M + 0.6, y - 0.6, M + 0.6, y + 4);
      y += 4;
    };
    for (const { n, replies } of blocks) {
      const isQ = n.type === 'zitat';
      const size = isQ ? 10 : 9.5;
      const main = wrap(isQ ? `«${n.text}»` : n.text, tw, isQ ? 'bold' : 'italic', size);
      ensure((n.page ? 4 : 0) + Math.min(3, main.length) * lh(size));   // Seitenzahl nicht allein am Seitenende
      if (n.page) { label(`S. ${n.page}`, M, y); y += 4; }
      lines(main, M, isQ ? 'bold' : 'italic', size, false);
      if (!isQ) date(n.date, M, false);
      for (const r of replies) {
        y += 3;
        lines(wrap(r.text, tw - 4, 'italic', 9.5), M + 4, 'italic', 9.5, true);
        date(r.date, M + 4, true);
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
