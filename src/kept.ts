// The last recording of the player's own, kept in this browser so a reload does not lose it.
const open = () => new Promise<IDBDatabase>((resolve, reject) => { const ask = indexedDB.open('discobot-smithereens', 1); ask.onupgradeneeded = () => ask.result.createObjectStore('kept'); ask.onsuccess = () => resolve(ask.result); ask.onerror = () => reject(ask.error); });
export async function keep(name: string, data: ArrayBuffer): Promise<void> {
  try { const database = await open(), write = database.transaction('kept', 'readwrite'); write.objectStore('kept').put({ name, data }, 'recording'); await new Promise(resolve => { write.oncomplete = write.onerror = write.onabort = resolve; }); database.close(); } catch { /* it is only lost on a reload */ }
}
export async function kept(): Promise<{ name: string; data: ArrayBuffer } | null> {
  try { const database = await open(), ask = database.transaction('kept').objectStore('kept').get('recording'); const found = await new Promise<any>(resolve => { ask.onsuccess = () => resolve(ask.result); ask.onerror = () => resolve(null); }); database.close(); return found?.data instanceof ArrayBuffer ? found : null; } catch { return null; }
}
