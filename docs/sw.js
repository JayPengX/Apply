// 大學選系 on the phone (scripts/build.mjs): it opens with no network, and at once on a bad one. The page comes from the network
// when that answers in time, else its copy; the data file (named by its content) and the papers
// from the phone's copy.
const CACHE = 'apply-v1', WAIT = 2500;
const PAGE = new URL('./', location.href).href;
const DATA = /data\/app-data\.[0-9a-f]+\.gz/;
const kept = req => caches.match(req, { ignoreVary: true });
// a data file, fetched once however many ask for it at the same time
const coming = new Map();
function data(url) {
  if (!coming.has(url)) coming.set(url, (async () => {
    const was = await kept(url);
    if (was) return was;
    const res = await fetch(url, { cache: 'force-cache' }); // (what the page has just fetched itself, not a second download)
    if (res.ok) await (await caches.open(CACHE)).put(url, res.clone()).catch(() => {});
    return res;
  })().finally(() => setTimeout(() => coming.delete(url), 0)));
  return coming.get(url).then(r => r.clone());
}
const dataOf = html => { const m = DATA.exec(html); return m && new URL(m[0], PAGE).href; };
/** The page's copy, only once the data it names is here too: a copy without its data would not open. The data of the copy before
 *  it stays one more time (that page may still be open). */
async function keepPage(res) {
  const html = await res.text(), url = dataOf(html);
  if (!url || !(await data(url)).ok) return;
  const c = await caches.open(CACHE), old = await kept(PAGE), was = old && dataOf(await old.text());
  await c.put(PAGE, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  for (const k of await c.keys()) if (DATA.test(k.url) && k.url !== url && k.url !== was) await c.delete(k);
}
// (Kept from the very first visit: a page added to the Home Screen after one look opens without network.)
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(fetch(PAGE).then(r => (r.ok ? keepPage(r) : null)).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(new URL(PAGE).pathname)) return;
  if (req.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname)) {
    const net = fetch(req);
    e.waitUntil(net.then(res => (res.ok && !res.redirected ? keepPage(res.clone()) : null)).catch(() => {}));
    e.respondWith((async () => {
      const copy = await kept(PAGE) || await caches.match(req, { ignoreSearch: true, ignoreVary: true });
      if (!copy) return net;
      const late = new Promise(r => setTimeout(r, WAIT, null));
      const res = await Promise.race([net.catch(() => null), late]);
      return res && res.status < 500 ? res : copy;
    })());
    return;
  }
  if (DATA.test(url.pathname)) { e.respondWith(data(url.href)); return; }
  const keep = res => {
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)));
    }
    return res;
  };
  // a printed page never changes: once here, it isn't asked for again
  if (/\/exams\/pages\/.+\.webp$/.test(url.pathname)) {
    e.respondWith(kept(req).then(r => r || fetch(req).then(keep)));
    return;
  }
  // a paper: its copy at once, and a newer one (a corrected question) for the next time
  if (/\/exams\//.test(url.pathname)) {
    const net = fetch(req).then(keep);
    e.waitUntil(net.catch(() => {}));
    e.respondWith(kept(req).then(r => r || net));
    return;
  }
  e.respondWith(fetch(req).then(keep, () => kept(req).then(r => r || Response.error())));
});
