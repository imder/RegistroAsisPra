const CACHE = 'registro-escolar-v55';
const ASSETS = ['./', './index.html', './consulta.html', './consulta.js', './consulta-local.html', './consulta-local.js', './iniciar-consulta.bat', './iniciar-consulta.ps1', './LEEME-red-local.txt', './styles.css', './app.js', './importer.js', './boletin.js', './modelo.js', './libreta.js', './libreta-tpl.js', './modelo-tpl.js', './boletin-tpl.js', './sync.js', './firebase-config.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // archivos de la app: primero la red (así llegan las actualizaciones), y sin internet la copia guardada
    e.respondWith(
      fetch(req, { cache: 'no-cache' }).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
    );
  } else if (url.hostname === 'www.gstatic.com') {
    // librerías de Firebase (versión fija): primero la copia guardada
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      }))
    );
  }
});
