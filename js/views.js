// Eigenständige Ansichten: Zitate und Gedanken, Anleitung, Statistik (ohne Zugriff auf den App-Zustand)
import { esc, monthYear, cmp } from './util.js';
import { icon } from './icons.js';
import { formatLabel, splitAuthors, orderNotes } from './book.js';

/* ---------- Zitate und Gedanken (Kurzansicht, Bearbeiten, Anleitung) ---------- */

export function notesHTML(b) {
  return orderNotes(b).map(({ n, replies: reps }) => {
    const pg = n.page ? `<div class="pg">S. ${esc(n.page)}</div>` : '';
    if (n.type === 'zitat') {
      return `<div class="note">${pg}<button class="nb q" data-act="editNote" data-id="${n.id}">«${esc(n.text)}»</button>${reps.map(x =>
        `<button class="nb re" data-act="editNote" data-id="${x.id}"><span class="t">${esc(x.text)}</span>${x.date ? `<span class="d">${monthYear(x.date)}</span>` : ''}</button>`).join('')}</div>`;
    }
    return `<div class="note">${pg}<button class="nb" data-act="editNote" data-id="${n.id}"><span class="t">${esc(n.text)}</span>${n.date ? `<span class="d">${monthYear(n.date)}</span>` : ''}</button></div>`;
  }).join('');
}

/* ---------- Anleitung ---------- */

// Beispiel für Zitate und Gedanken (frei erfunden, nur zur Ansicht)
const DEMO_NOTES = [
  { id: 'd1', type: 'zitat', text: 'Manche Bücher liest man nicht, man wohnt eine Weile in ihnen.', page: '12', date: '2026-11-03', replyTo: '' },
  { id: 'd2', type: 'gedanke', text: 'Genau so ging es mir hier. Ich wollte gar nicht mehr ausziehen.', page: '', date: '2026-11-03', replyTo: 'd1' },
  { id: 'd3', type: 'gedanke', text: 'Ab dieser Stelle kippt die Geschichte. Ich lese jetzt langsamer.', page: '47', date: '2026-11-05', replyTo: '' },
  { id: 'd4', type: 'zitat', text: 'Ein Satz, den ich mir ohne Seitenzahl notiert habe.', page: '', date: '', replyTo: '' }
];

export function helpHTML() {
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
      <p>Hast du auf einer Webseite (z. B. einer Buchhandlung oder eines Verlags) einen Text mit ISBN kopiert, füge ihn im Scanner ins Feld «oder ISBN eingeben» ein und tippe auf «Suchen». Die App findet die ISBN darin.</p>
      <p>Keine ISBN, z. B. bei selbst verlegten Büchern? Tippe im Scanner unten auf «Ohne ISBN von Hand erfassen» und fülle die Felder selbst aus.</p>
      <p>Kein Cover gefunden? Tippe auf das Kamera-Symbol auf dem Cover. Du kannst es fotografieren oder ein Bild aus Fotos oder Dateien wählen, z. B. ein Cover, das du im Internet gefunden und gespeichert hast. Die App sieht dabei nur das eine Bild, das du auswählst.</p>`)}
    ${sec('Ein Buch ansehen', `<p>Ein Tipp auf ein Buch öffnet die Kurzansicht. Scrollst du dort nach unten, kommst du zu den Zitaten und Gedanken.</p>
      <p>Aufs Cover tippen oder nach links wischen öffnet die Details. Nach rechts wischen führt zurück.</p>
      <p>${icon('eye', 'xs')} in der Kurzansicht: wählen, welche Angaben dort stehen (nur für dieses Buch). ${icon('pencil', 'xs')} in den Details: bearbeiten.</p>
      <p>Tippst du auf den Namen der Autorin oder des Autors, öffnet sich ihre Seite (siehe unten).</p>`)}
    ${sec('Seite einer Autorin oder eines Autors', `<p>Du kommst hin, indem du in der Kurzansicht oder in den Details auf den Namen tippst.</p>
      <p>Oben stehen die Bücher aus deiner Bibliothek, darunter weitere Bücher. Diese kommen von der Deutschen Nationalbibliothek: nur deutschsprachige gedruckte Ausgaben, bei denen die Person selbst Autor:in ist, jeder Titel einmal, mit dem Jahr der ersten deutschen Ausgabe.</p>
      <p>Ein Tipp auf einen Titel klappt eine Kurzbeschreibung auf, wenn es eine gibt (meist der Verlagstext von der Deutschen Nationalbibliothek, sonst aus lobid, Wikipedia oder Open Library). Mit + legst du das Buch auf deine Wunschliste, es steht dann oben bei deinen Büchern. Mit Zurück kommst du wieder zum Buch, von dem du gekommen bist.</p>`)}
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
    ${sec('Kurzansicht einstellen', `<p>Einstellungen → Kurzansicht → Angaben wählen. Oben stehen pro Status (Gelesen, Am Lesen, Wunschliste) die Standard-Angaben. Unter «Weitere Angaben» tippst du z. B. auf Genre und wählst, bei welchen Büchern es erscheint.</p>
      <p>Für ein einzelnes Buch kannst du das übersteuern: in der Kurzansicht mit ${icon('eye', 'xs')}.</p>`)}
    ${sec('Importieren und ergänzen', `<p>Einstellungen → Importieren: eine CSV-Datei aus Bookstats, Goodreads, StoryGraph oder Excel. Du siehst vorher, welche Spalte wohin kommt.</p>
      <p>«Fehlende Angaben und Cover ergänzen» füllt bei allen Büchern leere Felder aus.</p>`)}
    ${sec('Backup', `<p>Einstellungen → Backup sichern → «In Dateien sichern». Schicke die Datei ab und zu per AirDrop an deinen Mac, damit sie auch sicher ist, wenn das iPhone verloren geht.</p>
      <p>«Backup laden» ersetzt die ganze Bibliothek auf diesem iPhone durch das Backup.</p>`)}
    <div class="foot">Bibliothek · persönliche App, nur für dich</div>`;
};

/* ---------- Statistik ---------- */

const num = n => new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 }).format(n);

export function statsHTML(B) {
  const head = `<header class="top">
      <button class="ib" data-act="back" data-to="einstellungen" aria-label="Zurück">${icon('chevL')}</button>
      <span class="ttl">Statistik</span><span class="ib"></span>
    </header>`;
  if (!B.length) return head + '<p class="p">Noch keine Bücher.</p>';

  const read = B.filter(b => b.status === 'gelesen');
  const pages = b => +b.pages || 0;
  const authors = new Set(B.flatMap(b => splitAuthors(b.author)));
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
    ${dist('Autor:innen mit mehreren Büchern', B.flatMap(b => splitAuthors(b.author)).filter((a, i, all) => a && all.indexOf(a) !== all.lastIndexOf(a)))}
    ${dist('Formate', B.map(b => formatLabel(b)))}`;
};

