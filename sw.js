const CACHE_NAME = 'dhanis-pro-shell-v52';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/fonts/familjen-grotesk-600.woff2',
  './assets/fonts/familjen-grotesk-700.woff2',
  './assets/fonts/source-sans-3-400.woff2',
  './assets/fonts/source-sans-3-600.woff2',
  './assets/fonts/source-sans-3-700.woff2',
  './styles/tokens.css?v=20261215a',
  './styles/components.css?v=20261215a',
  './js/theme-init.js?v=20261215a',
  './js/data.js',
  './js/ai-agent.js',
  './js/core/utils.js',
  './js/core/state.js',
  './js/core/api.js',
  './js/core/ui.js',
  './js/views/home.js',
  './js/views/catalog.js',
  './js/views/blog.js',
  './js/views/about.js',
  './js/views/customer.js',
  './js/app.js?v=20261215a',
  './assets/icons/favicon-32.png',
  './assets/icons/icon-192.png',
  './assets/images/logo/dhanis-production-logo.png',
  './assets/images/hero/hero-slide-1.webp',
  './assets/images/hero/hero-slide-2.webp',
  './assets/images/hero/hero-slide-3.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  // Never cache dynamic API, internal portal, SSE streams, or protected storage files.
  if (reqUrl.pathname.includes('/api/') || reqUrl.pathname.includes('/storage/') || reqUrl.pathname.includes('/admin')) return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
