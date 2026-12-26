// Hält die App ohne Verbindung bereit. DATEIEN und FASSUNG setzt der Build ein.
const FASSUNG = '__FASSUNG__', DATEIEN = __DATEIEN__;
const APP = `engram-app-${FASSUNG}`, SCHRIFT = 'engram-schrift', WARTE_MS = 2500;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith('engram-app-') && n !== APP) await caches.delete(n);
    await self.clients.claim();
  })());
});

// Seiten zuerst vom Server, damit eine neue Fassung sofort da ist; ohne Verbindung oder bei langem Warten aus dem Vorrat.
async function seite(anfrage) {
  const vorrat = () => caches.match('/index.html', { cacheName: APP });
  const netz = fetch(anfrage).then((r) => (r.status >= 500 ? vorrat().then((v) => v ?? r) : r));
  const frist = new Promise((ok) => setTimeout(ok, WARTE_MS)).then(vorrat).then((v) => v ?? netz);
  return Promise.race([netz, frist]).catch(async () => (await vorrat()) ?? Response.error());
}
async function datei(anfrage) {
  const da = await caches.match(anfrage);
  if (da) return da;
  const r = await fetch(anfrage);
  if (r.ok && /\.woff2$/.test(new URL(anfrage.url).pathname)) await (await caches.open(SCHRIFT)).put(anfrage, r.clone());
  return r;
}

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|auth|health)(\/|$)/.test(u.pathname)) return;
  e.respondWith(e.request.mode === 'navigate' ? seite(e.request) : datei(e.request));
});
