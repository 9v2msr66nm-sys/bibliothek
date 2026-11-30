// Speicher auf dem Gerät (IndexedDB). Bücher, Cover-Bilder und Einstellungen.
const NAME = 'bibliothek';
let dbp = null;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('books', { keyPath: 'id' });
        d.createObjectStore('covers');
        d.createObjectStore('meta');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}

async function run(stores, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    let out;
    const req = fn(t);
    if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  allBooks: () => run('books', 'readonly', t => t.objectStore('books').getAll()),
  putBook: b => run('books', 'readwrite', t => { t.objectStore('books').put(b); }),
  putBooks: list => run('books', 'readwrite', t => { const s = t.objectStore('books'); list.forEach(b => s.put(b)); }),
  deleteBook: id => run(['books', 'covers'], 'readwrite', t => {
    t.objectStore('books').delete(id);
    t.objectStore('covers').delete(id);
  }),

  getCover: id => run('covers', 'readonly', t => t.objectStore('covers').get(id)),
  putCover: (id, blob) => run('covers', 'readwrite', t => { t.objectStore('covers').put(blob, id); }),
  deleteCover: id => run('covers', 'readwrite', t => { t.objectStore('covers').delete(id); }),
  allCovers: async () => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const out = [];
      const t = d.transaction('covers', 'readonly');
      const c = t.objectStore('covers').openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (cur) { out.push([cur.key, cur.value]); cur.continue(); }
      };
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
    });
  },

  getMeta: k => run('meta', 'readonly', t => t.objectStore('meta').get(k)),
  putMeta: (k, v) => run('meta', 'readwrite', t => { t.objectStore('meta').put(v, k); }),

  clearAll: () => run(['books', 'covers', 'meta'], 'readwrite', t => {
    t.objectStore('books').clear();
    t.objectStore('covers').clear();
    t.objectStore('meta').clear();
  })
};
