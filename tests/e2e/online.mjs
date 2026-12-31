// The page as jaypengx.com/apply/ serves it: dist/index.html fetching its data file over HTTP, then the
// same page again with the network gone (the service worker's copies). Run after `npm run build`.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', gz: 'application/gzip', json: 'application/json', svg: 'image/svg+xml', webmanifest: 'application/manifest+json', png: 'image/png' };
let served = [];
// how the site answers: 'ok', 'hang' (a signal that never gets through), 'new' (a later version, its data under another name)
let mode = 'ok';
const hung = [];
const NEW = 'data/app-data.0123456789ab.gz';
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  served.push(path);
  if (mode === 'hang') { hung.push(res); return; }
  try {
    let body = await readFile(join(dist, path === NEW && mode === 'new' ? dataName : path));
    if (path === 'index.html' && mode === 'new') body = body.toString().replaceAll(dataName, NEW);
    res.writeHead(200, { 'Content-Type': TYPES[path.split('.').pop()] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const dataName = /data\/app-data\.[0-9a-f]+\.gz/.exec(await readFile(join(dist, 'index.html'), 'utf8'))[0];
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
let failures = 0;
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => window.__app?.D?.depts?.length > 0, null, { timeout: 30_000 });
  ok(served.some(p => /^data\/app-data\.[0-9a-f]+\.gz$/.test(p)), 'the data file is fetched once');
  ok(served.filter(p => p.startsWith('data/')).length === 1, 'and only once (the head preloads it, the page reads that)');
  ok(!errors.length, 'no page errors ' + errors.join(' | '));
  // what you save is there after a reload, on the tab you were on
  await page.evaluate(() => { const st = window.__app.st(); st.ob = 1; st.scores.國 = '12'; st.plan = ['001012', '001022']; st.fav = ['001012', '001022', '001032']; window.__app.render(); location.hash = '#plan'; });
  await page.waitForTimeout(400); // the debounced save
  await page.reload();
  await page.waitForSelector('#planList [data-code]', { timeout: 15_000 }).catch(() => {});
  ok(await page.locator('#planList [data-code]').count() === 2 && await page.locator('#favList [data-cand]').count() === 1, '志願 and 候選 survive a reload, on the same tab');
  // (localhost is a secure context: the service worker registers there too.)
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15_000 }).catch(() => {});
  await page.reload();
  await page.waitForFunction(() => window.__app?.D?.depts?.length > 0, null, { timeout: 30_000 });
  await ctx.setOffline(true);
  await page.reload();
  const back = await page.waitForFunction(() => window.__app?.D?.depts?.length > 0, null, { timeout: 30_000 }).then(() => true, () => false);
  ok(back, 'offline, the page and its data open from the kept copies');

  // As a Home Screen app: each time closed (the page gone, what it saved stays) and opened again at its start_url
  const app = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const open = async () => {
    const p = await app.newPage(), t = Date.now();
    p.on('pageerror', e => errors.push(String(e)));
    await p.goto(url, { waitUntil: 'commit' }).catch(() => {});
    const up = await p.waitForFunction(() => window.__app?.D?.depts?.length > 0 && document.querySelector('#bottomnav .bnav'), null, { timeout: 12_000 }).then(() => true, () => false);
    return { p, up, ms: Date.now() - t };
  };
  const first = await open();
  await first.p.evaluate(() => { const st = window.__app.st(); st.ob = 1; st.scores.國 = '12'; st.scores.英 = '11'; window.__app.render(); });
  await first.p.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await first.p.waitForTimeout(400); // the debounced save
  await first.p.close();
  await app.setOffline(true);
  const again = await open();
  ok(again.up && await again.p.evaluate(() => window.__app.st().scores.國) === '12', 'opened once, closed, then opened with no network: it opens, scores kept');
  await again.p.close();
  await app.setOffline(false);
  mode = 'hang';
  const slow = await open();
  ok(slow.up && slow.ms < 8000, `on a signal that never answers it opens from its copy (${slow.ms} ms)`);
  await slow.p.close();
  mode = 'ok';
  hung.splice(0).forEach(r => r.destroy());
  // a practice run left half way, the app closed, then opened again without network
  const run = await open();
  await run.p.click('.bnav[data-tab="exam"]');
  await run.p.click('#xBoost [data-act="xquick"]');
  await run.p.waitForSelector('.xq-h');
  await run.p.waitForTimeout(400);
  await run.p.close();
  await app.setOffline(true);
  const cont = await open();
  await cont.p.click('.bnav[data-tab="exam"]');
  await cont.p.click('[data-xact="resume"]');
  ok(await cont.p.waitForSelector('.xq-h', { timeout: 5000 }).then(() => true, () => false), 'and a practice run left half way goes on');
  await cont.p.close();
  await app.setOffline(false);
  // a new version comes out: it is used the next time, and it too opens with no network
  mode = 'new';
  const v2 = await open();
  const which = p => p.evaluate(() => document.getElementById('app-data').dataset.src);
  const t2 = await which(v2.p);
  await v2.p.waitForFunction(async n => (await (await caches.open('apply-v1')).keys()).some(k => k.url.endsWith(n)), NEW, { timeout: 8000 }).catch(() => {});
  await v2.p.waitForTimeout(300);
  await v2.p.close();
  await app.setOffline(true);
  const v2off = await open();
  ok(t2.endsWith(NEW) && v2off.up && (await which(v2off.p)).endsWith(NEW), 'a new version replaces the old one, offline too');
  ok(!errors.length, 'no page errors on the way ' + errors.join(' | '));
} finally {
  await browser.close();
  server.close();
}
if (failures) process.exit(1);
