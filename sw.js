// Offline-Modus: Alle Dateien einer Version kommen gemeinsam aus dem Cache, nie halb alt und halb neu.
// Ob es eine neue Version gibt, prüft der Browser beim Öffnen anhand von js/version.js. Sie wird im Hintergrund
// vollständig geladen und gilt ab dem nächsten Öffnen.
importScripts('js/version.js');
importScripts('schloss/pruefwert.js');
const CACHE = `taubenkodex-${self.TK_VERSION}-${self.TK_SCHLOSS.pruefwert.slice(0, 8)}`; // neues Passwort = neuer Stand
const FILES = ['./', 'index.html', 'css/style.css', 'fonts/rubik.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/noble.js', 'vendor/qrcode.js',
  ...['version', 'util', 'model', 'tasks', 'dashboard', 'store', 'groups', 'relay', 'vault', 'config', 'cloud', 'autobackup', 'images', 'view-kodex', 'view-diary', 'view-vaccines', 'view-meds', 'view-files', 'view-tasks', 'view-dashboard', 'view-bird', 'view-stats', 'view-share', 'app'].map((f) => `js/${f}.js`)];

FILES.push('schloss/pruefwert.js', 'schloss/schloss.js');
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
// Erst wenn die offene Seite fertig geladen ist (app.js meldet das), sonst bekäme sie mittendrin neue Dateien.
self.addEventListener('message', (e) => { if (e.data === 'uebernehmen') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('taubenkodex-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
