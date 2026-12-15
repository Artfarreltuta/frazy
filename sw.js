// Сохраняет файлы приложения на телефоне, чтобы оно открывалось без интернета.
const CACHE = 'frazy-v1.9.0';
const FILES = [
  './', 'index.html', 'css/style.css', 'js/app.js', 'js/fsrs.umd.js',
  'data/starter.json', 'data/tatoeba.json', 'data/advanced.json', 'data/scenes.json',
  'data/es/starter.json', 'data/es/levels.json', 'data/es/scenes.json', 'manifest.webmanifest', 'version.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Сначала пробуем интернет (чтобы обновления приходили сразу), без сети берём сохранённое.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // записи голоса Safari грузит кусками (Range), их отдаём напрямую из сети
  if (url.pathname.includes('/audio/')) return;
  e.respondWith(
    // no-cache: браузер всё равно спрашивает сервер, есть ли новая версия (иначе GitHub держит старую до 10 минут)
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
