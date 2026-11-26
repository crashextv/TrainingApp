'use strict';
// Datenspeicher auf dem Gerät (IndexedDB). Nichts verlässt das Handy.
// Bereiche:
//   exercises  – Übungen
//   categories – Kategorien (7 feste + eigene)
//   images     – Bilder (getrennt, damit Listen schnell bleiben)
//   meta       – Einstellungen, letzter Trainingsvorschlag, Verlauf usw.
// Markierung für die Offline-Prüfung in sw.js: build-3
const DB = (() => {
  let dbPromise;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('trainingsplaner', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const name of ['exercises', 'categories', 'images', 'meta']) {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  function run(store, mode, action) {
    return open().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    }));
  }

  return {
    all: store => run(store, 'readonly', s => s.getAll()),
    get: (store, id) => run(store, 'readonly', s => s.get(id)),
    put: (store, obj) => run(store, 'readwrite', s => s.put(obj)),
    del: (store, id) => run(store, 'readwrite', s => s.delete(id)),
    clear: store => run(store, 'readwrite', s => s.clear()),
    // Mehrere Einträge in einem Rutsch speichern (alles oder nichts)
    putAll: (store, list) => run(store, 'readwrite', s => { list.forEach(o => s.put(o)); return null; }),
  };
})();
