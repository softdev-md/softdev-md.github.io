// The projects and the imported files on this device, in IndexedDB.
const NAME = 'workflow-studio', VERSION = 1;
let opening;

const open = () => opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => { request.result.createObjectStore('projects', { keyPath: 'id' }); request.result.createObjectStore('assets'); };
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); opening = undefined; }; resolve(request.result); };
    request.onerror = () => { opening = undefined; reject(request.error); };
});

async function run(store, mode, action) {
    const database = await open();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(store, mode), request = action(transaction.objectStore(store));
        transaction.oncomplete = () => resolve(request?.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
}

export const putAsset = (id, blob) => run('assets', 'readwrite', store => store.put(blob, id));
export const getAsset = id => run('assets', 'readonly', store => store.get(id));
export const saveProject = record => run('projects', 'readwrite', store => store.put(record));
export const loadProject = id => run('projects', 'readonly', store => store.get(id));

export async function listProjects() {
    const all = await run('projects', 'readonly', store => store.getAll());
    return all.map(({ json, ...rest }) => ({ ...rest, size: json.length })).sort((a, b) => b.updated - a.updated);
}

/** Removes a project and the files no other project uses. */
export async function deleteProject(id) {
    const all = await run('projects', 'readonly', store => store.getAll()), assetsOf = record => JSON.parse(record.json).assets?.map(asset => asset.id) ?? [];
    const used = new Set(all.filter(record => record.id !== id).flatMap(assetsOf)), own = all.filter(record => record.id === id).flatMap(assetsOf);
    await run('projects', 'readwrite', store => store.delete(id));
    for (const asset of own.filter(asset => !used.has(asset))) await run('assets', 'readwrite', store => store.delete(asset));
}

/** Asks the browser not to clear the storage of the editor when the disk is full. */
export const persist = async () => { try { return await navigator.storage?.persist?.() ?? false; } catch { return false; } };
