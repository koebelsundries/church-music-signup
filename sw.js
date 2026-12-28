// Updates: pushing a new index.html to GitHub is enough; the app loads it
// automatically. Bump CACHE_NAME when you replace another precached file
// (an icon or the manifest). Every URL below has to exist in the repo —
// cache.addAll aborts the install if any request 404s.
const CACHE_NAME = 'church-music-signup-v11';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c =>
    c.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })))
  ));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

const NETWORK_TIMEOUT_MS = 4000;

function isPageRequest(req) {
  if (req.mode === 'navigate') return true;
  const url = new URL(req.url);
  return url.origin === self.location.origin &&
    (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'));
}

function pageNetworkFirst(req) {
  const network = fetch(req, { cache: 'no-cache' }).then(resp => {
    if (resp && resp.ok) {
      const clone = resp.clone();
      caches.open(CACHE_NAME).then(c => c.put('./index.html', clone));
    }
    return resp;
  });

  const cached = () => caches.match('./index.html').then(r => r || caches.match('./'));

  return new Promise(resolve => {
    let settled = false;
    const finish = r => { if (!settled && r) { settled = true; resolve(r); } };

    const timer = setTimeout(() => cached().then(finish), NETWORK_TIMEOUT_MS);

    network.then(resp => { clearTimeout(timer); finish(resp); })
      .catch(() => {
        clearTimeout(timer);
        cached().then(r => {
          if (r) finish(r);
          else { settled = true; resolve(Response.error()); }
        });
      });
  });
}

function cacheFirst(req) {
  return caches.match(req).then(r => r || fetch(req).then(resp => {
    if (resp && resp.ok && new URL(req.url).origin === self.location.origin) {
      const clone = resp.clone();
      caches.open(CACHE_NAME).then(c => c.put(req, clone));
    }
    return resp;
  }));
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Live Google Sheets traffic must never be served from the cache.
  if (url.origin !== self.location.origin) return;
  if (isPageRequest(e.request)) {
    e.respondWith(pageNetworkFirst(e.request));
  } else {
    e.respondWith(cacheFirst(e.request).catch(() => caches.match('./index.html')));
  }
});
