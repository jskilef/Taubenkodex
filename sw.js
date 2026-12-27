// Offline-Modus: erst Netz (damit Updates ankommen), bei Ausfall oder langsamer Verbindung der Cache.
importScripts('js/version.js');
const CACHE = `taubenkodex-${self.TK_VERSION}`;
const FILES = ['./', 'index.html', 'css/style.css', 'fonts/rubik.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/noble.js', 'vendor/qrcode.js',
  ...['version', 'util', 'model', 'store', 'groups', 'relay', 'vault', 'config', 'cloud', 'autobackup', 'images', 'view-kodex', 'view-bird', 'view-stats', 'view-share', 'app'].map((f) => `js/${f}.js`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('taubenkodex-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then((r) => {
      if (r.ok && !new URL(e.request.url).search) e.waitUntil(cache.put(e.request, r.clone()));
      return r;
    });
    if (!cached) return net;
    const slow = new Promise((res) => { setTimeout(() => res(cached), 2500); });
    return Promise.race([net.catch(() => cached), slow]);
  })());
});
