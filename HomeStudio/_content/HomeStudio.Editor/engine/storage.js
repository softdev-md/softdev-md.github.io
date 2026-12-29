// The projects on this device, in IndexedDB.
const NAME = 'home-studio', VERSION = 1;
let opening;

const open = () => opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'id' });
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); opening = undefined; }; resolve(request.result); };
    request.onerror = () => { opening = undefined; reject(request.error); };
});

async function run(mode, action) {
    const database = await open();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction('projects', mode), request = action(transaction.objectStore('projects'));
        transaction.oncomplete = () => resolve(request?.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
}

export const saveProject = record => run('readwrite', store => store.put(record));
export const loadProject = id => run('readonly', store => store.get(id));
export const deleteProject = id => run('readwrite', store => store.delete(id));
export const listProjects = async () => (await run('readonly', store => store.getAll())).map(({ json, ...rest }) => rest).sort((a, b) => b.updated - a.updated);

/** Asks the browser not to clear the storage of the editor when the disk is full. */
export const persist = async () => { try { return await navigator.storage?.persist?.() ?? false; } catch { return false; } };
