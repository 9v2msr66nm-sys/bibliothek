// Farbe eines Covers für die Sortierung «Farbe»: Regenbogen (Rot → Orange → Gelb → Grün → Blau → Violett → Rosa),
// danach die unbunten Cover von Weiss über Grau bis Schwarz.

const NEUTRAL = 1000;

/** RGB (0–255) → Farbton (0–360), Buntheit (0–1), Helligkeit (0–1) */
function hcl(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), c = (max - min) / 255;
  let h = 0;
  if (max !== min) {
    if (max === r) h = ((g - b) / (max - min)) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, c, (max + min) / 510];
}

/** Sortierwert aus Farbton bzw. Helligkeit. Rottöne knapp unter 360° zählen zum Anfang, Rosa ans Ende. */
const key = (h, l, colorful) => (colorful ? (h + 10) % 360 : NEUTRAL + (1 - l) * 100);

/** Sortierwert einer Farbe wie «#CFC4E3» (Pastellcover ohne Bild) */
export function toneOfHex(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const [h, c, l] = hcl(r, g, b);
  return key(h, l, c > 0.08);
}

/** Sortierwert eines Coverbildes: die häufigste kräftige Farbe, sonst die mittlere Helligkeit. null, wenn das Bild nicht lädt. */
export async function toneOfImage(src) {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    await img.decode();
    if (img.naturalWidth < 10) return null;
    const w = 20, h = 30;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const bins = Array.from({ length: 12 }, () => ({ wt: 0, hx: 0, hy: 0 }));
    let colorful = 0, light = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [hu, c, l] = hcl(px[i], px[i + 1], px[i + 2]);
      n++; light += l;
      if (c < 0.15 || l < 0.08 || l > 0.95) continue;
      colorful++;
      const bin = bins[Math.floor(hu / 30) % 12];
      bin.wt += c;
      bin.hx += Math.cos(hu * Math.PI / 180) * c;
      bin.hy += Math.sin(hu * Math.PI / 180) * c;
    }
    if (colorful / n < 0.2) return key(0, light / n, false);
    const best = bins.reduce((a, b) => (b.wt > a.wt ? b : a));
    const hue = (Math.atan2(best.hy, best.hx) * 180 / Math.PI + 360) % 360;
    return key(hue, 0, true);
  } catch {
    return null;
  }
}
