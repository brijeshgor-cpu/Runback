// IndexedDB storage layer. Two separate databases keep fictional demo data
// completely apart from the user's own records.
const VERSION = 1;
export const DB_REAL = 'runback';
export const DB_DEMO = 'runback-demo';

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function txDone(tx) { return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Transaction aborted')); }); }

export async function openStore(name = DB_REAL) {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open(name, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('workouts')) {
        const s = d.createObjectStore('workouts', { keyPath: 'id' });
        s.createIndex('localDate', 'localDate');
      }
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('Close other Runback tabs and try again.'));
  });

  return {
    name,
    async getAllWorkouts() { return req(db.transaction('workouts').objectStore('workouts').getAll()); },
    async putWorkout(w) { const tx = db.transaction('workouts', 'readwrite'); tx.objectStore('workouts').put(w); return txDone(tx); },
    async deleteWorkout(id) { const tx = db.transaction('workouts', 'readwrite'); tx.objectStore('workouts').delete(id); return txDone(tx); },
    async applyWorkoutChanges(put = [], remove = []) {
      const tx = db.transaction('workouts', 'readwrite');
      const s = tx.objectStore('workouts');
      for (const id of remove) s.delete(id);
      for (const w of put) s.put(w);
      return txDone(tx);
    },
    async getKV(key) { const r = await req(db.transaction('kv').objectStore('kv').get(key)); return r ? r.value : undefined; },
    async getAllKV() { const rows = await req(db.transaction('kv').objectStore('kv').getAll()); return Object.fromEntries(rows.map((r) => [r.key, r.value])); },
    async setKV(key, value) { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ key, value }); return txDone(tx); },
    async replaceAll({ workouts = [], kv = {} }) {
      const tx = db.transaction(['workouts', 'kv'], 'readwrite');
      tx.objectStore('workouts').clear(); tx.objectStore('kv').clear();
      for (const w of workouts) tx.objectStore('workouts').put(w);
      for (const [key, value] of Object.entries(kv)) tx.objectStore('kv').put({ key, value });
      return txDone(tx);
    },
    close() { db.close(); },
  };
}

export async function deleteDatabase(name) {
  await new Promise((res, rej) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = res; r.onerror = () => rej(r.error); r.onblocked = res; });
}
