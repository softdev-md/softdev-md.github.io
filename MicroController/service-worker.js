/* Manifest version: S4PgIb9B */
// The published application works without a connection: its files are cached when it is installed.
self.importScripts('./service-worker-assets.js');
const cacheName = `microcontroller-studio-${self.assetsManifest.version}`;
const isCached = url => !/^service-worker\.js$/.test(url) && !/\.(pdb|map)$/.test(url);

self.addEventListener('install', event => event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(self.assetsManifest.assets.filter(asset => isCached(asset.url)).map(asset => new Request(asset.url, { integrity: asset.hash, cache: 'no-cache' })));
    self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('microcontroller-studio-') && key !== cacheName) await caches.delete(key);
})()));
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET' || new URL(event.request.url).pathname.startsWith('/api/')) return;
    event.respondWith((async () => {
        const cache = await caches.open(cacheName);
        return await cache.match(event.request.mode === 'navigate' ? 'index.html' : event.request) ?? fetch(event.request);
    })());
});
