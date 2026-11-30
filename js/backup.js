// Backup: alle Bücher, Cover und Einstellungen in einer JSON-Datei.
import { db } from './db.js';
import { todayISO, normalize } from './util.js';

const toDataURL = blob => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

export async function makeBackup(books, settings) {
  const covers = {};
  for (const [id, blob] of await db.allCovers()) covers[id] = await toDataURL(blob);
  const data = { app: 'bibliothek', version: 1, exportedAt: new Date().toISOString(), settings, books, covers };
  return new File([JSON.stringify(data)], `Bibliothek-Backup-${todayISO()}.json`, { type: 'application/json' });
}

export async function readBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { data = null; }
  if (!data || data.app !== 'bibliothek' || !Array.isArray(data.books)) {
    throw new Error('Diese Datei ist kein Backup der Bibliothek.');
  }
  return data;
}

export async function restoreBackup(data) {
  await db.clearAll();
  await db.putBooks(data.books.map(normalize));
  for (const [id, url] of Object.entries(data.covers || {})) {
    const blob = await (await fetch(url)).blob();
    await db.putCover(id, blob);
  }
  if (data.settings) await db.putMeta('settings', data.settings);
}
