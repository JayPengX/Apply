// 像真的考試 (src/paper.js, src/ink.js) as the site serves it: a pen, fingers and a mouse on the real pages and the 答題卷, the
// clock, a reload, no network, and every paper's 答題卷 filled in. Run after `npm run build`. ONLY=<part of a name> runs some.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', gz: 'application/gzip', json: 'application/json', svg: 'image/svg+xml', webmanifest: 'application/manifest+json', png: 'image/png', webp: 'image/webp' };
// A stand-in for the Pass's frame (Orbit-Core site/connect/): keeps what it is asked, and answers as Orbit AI does.
const PASS = `<!doctype html><script>
  const tool = parent.orbitSide, said = { in: true, live: true, at: Date.now(), ai: '' };
  window.orbitBridge = { open() { tool.said(said); }, now() {}, async ai(feature, input) {
    (parent.__calls = parent.__calls || []).push(input);
    return { out: { score: input.pts / 2, pts: input.pts, points: [], why: '少了一步。', fix: '補上那一步。', ...(input.answerImages ? { read: '讀到的字' } : {}) } };
  } };
  tool.said(said); tool.ready && tool.ready();
<\/script>`;
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+(apply\/+)?/, '') || 'index.html';
  if (path.startsWith('Orbit-Core/connect')) { res.writeHead(200, { 'Content-Type': TYPES.html }).end(PASS); return; }
  try { const body = await readFile(join(dist, path)); res.writeHead(200, { 'Content-Type': TYPES[path.split('.').pop()] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404).end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/#exam`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const ALL = [];
const scenario = (name, run) => { if (!process.env.ONLY || name.includes(process.env.ONLY)) ALL.push({ name, run }); };
const LAND = { viewport: { width: 1194, height: 834 }, hasTouch: true }, PORT = { viewport: { width: 834, height: 1194 }, hasTouch: true };

async function open(opts, under = '') {
  const ctx = await browser.newContext(opts);
  ctx.setDefaultTimeout(12_000);
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(url.replace('/#', `/${under}#`));
  await page.waitForSelector('#exam [data-xsubj]');
  const cdp = await ctx.newCDPSession(page);
  const pen = async pts => {
    const ev = (type, [x, y], buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, pointerType: 'pen', force: .5 });
    await ev('mousePressed', pts[0], 1); for (const p of pts.slice(1)) await ev('mouseMoved', p, 1); await ev('mouseReleased', pts.at(-1), 0);
  };
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id, radiusX: 8, radiusY: 8 })) });
  const start = async (id, go = true) => {
    await page.click(`[data-xsubj="${await page.evaluate(x => window.EXAM_INDEX.find(q => q.id === x).subj, id)}"]`);
    await page.click(`[data-xpaper="${id}"]`);
    await page.click('#xMode [data-xact="paper"], [data-xact="paper"]');
    await page.waitForSelector('.pd-start');
    if (go) { await page.click('[data-pact="start"]'); await page.waitForFunction(() => document.querySelector('#pdPaper canvas')); await page.waitForTimeout(300); }
  };
  /** How much ink the canvases of an element show. */
  const inked = sel => page.evaluate(s => { const c = document.querySelector(s + ' canvas.ink-pen'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; }, sel);
  const run = () => page.evaluate(() => { const s = window.__app.st().ex.s; return { a: s.a, pg: s.pg, wait: s.wait, done: s.done, dur: s.dur, got: s.got }; });
  const at = async (sel, fx, fy) => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width * fx, b.y + b.height * fy]; };
  return { ctx, page, errors, pen, touch, start, inked, run, at };
}
const line = ([x, y], n = 20, dx = 6, dy = 0) => Array.from({ length: n }, (_, i) => [x + i * dx, y + i * dy]);

scenario('the clock starts at 開始作答, stands a reload, and hands the paper in at zero', async ok => {
  const { page, start, run } = await open(LAND);
  await start('gsat-115-ma', false);
  await page.waitForTimeout(1300);
  ok((await run()).wait === 1 && !(await page.locator('.pd-tools').isVisible()), 'on the cover no clock runs and nothing can be written');
  await page.click('[data-pact="start"]');
  await page.waitForFunction(() => /^99:5\d$|^100:00$/.test(document.getElementById('xTime').textContent));
  ok((await run()).dur === 6000, 'the paper’s own time: 100 minutes');
  await page.evaluate(() => { window.__app.st().ex.s.t0 -= 96 * 60_000; });
  await page.waitForFunction(() => document.getElementById('xTime').classList.contains('low'));
  ok(true, 'red in the last five minutes');
  await page.click('.pb[data-pb="1"][data-l="2"]');
  await page.waitForTimeout(500);
  await page.reload();
  await page.click('[data-xact="resume"]');
  await page.waitForFunction(() => /^3:\d\d$|^03:\d\d$/.test(document.getElementById('xTime').textContent));
  ok((await run()).a['gsat-115-ma#1'] === '2', 'reloaded: the clock ran on, the answers are there');
  await page.evaluate(() => { window.__app.st().ex.s.t0 -= 10 * 60_000; });
  await page.waitForSelector('[data-xact="submit"]', { state: 'detached' });
  ok((await run()).done === true && (await run()).got === 5, 'time up: handed in, and marked');
});

scenario('a pen writes, a finger moves the paper, a palm does nothing', async ok => {
  const { ctx, page, pen, touch, start, inked, run, at, errors } = await open(LAND);
  await start('gsat-115-ma');
  const p = await at('#pdPaper', .3, .3);
  const top = () => page.evaluate(() => document.getElementById('pdPage').scrollTop);
  await pen(line(p));
  const one = await inked('#pdPaper');
  ok(one > 200 && await top() === 0, `a pen line is on the page (${one})`);
  await page.waitForTimeout(600);
  // a finger up the page scrolls it and writes nothing
  await touch('touchStart', [[p[0], 600]]); for (let y = 580; y > 300; y -= 20) await touch('touchMove', [[p[0], y]]); await touch('touchEnd', []);
  await page.waitForTimeout(300);
  ok(await top() > 100 && await inked('#pdPaper') === one, 'a finger scrolls, writing nothing');
  await page.evaluate(() => { document.getElementById('pdPage').scrollTop = 0; });
  // a hand resting just after the pen
  await pen(line([p[0], p[1] + 60]));
  const two = await inked('#pdPaper');
  await touch('touchStart', [[p[0], 640]]); for (let y = 620; y > 400; y -= 20) await touch('touchMove', [[p[0], y]]); await touch('touchEnd', []);
  await page.waitForTimeout(200);
  ok(await top() === 0 && await inked('#pdPaper') === two, 'a palm beside the pen neither scrolls nor writes');
  // undo, then two fingers for the other one
  await page.click('[data-pact="undo"]');
  ok(await inked('#pdPaper') === one, 'undo takes the last line away');
  await page.waitForTimeout(600);
  await touch('touchStart', [[300, 400], [380, 400]]); await touch('touchEnd', []);
  await page.waitForTimeout(100);
  ok(await inked('#pdPaper') === 0, 'a two-finger tap undoes too');
  await pen(line(p));
  await page.click('[data-ptool="rub"]'); await pen([[p[0] + 40, p[1] - 30], [p[0] + 40, p[1]], [p[0] + 40, p[1] + 30]]);
  ok(await inked('#pdPaper') === 0, 'the eraser takes a line');
  await page.click('[data-pact="undo"]');
  ok(await inked('#pdPaper') === one, 'and undo brings it back');
  await page.click('[data-ptool="pen"]');
  // pinch: the paper grows, nothing drawn
  await page.waitForTimeout(600);
  const w = () => page.evaluate(() => document.getElementById('pdPaper').offsetWidth), w0 = await w();
  await touch('touchStart', [[300, 400], [380, 400]]); for (let i = 1; i <= 8; i++) await touch('touchMove', [[300 - i * 10, 400], [380 + i * 10, 400]]); await touch('touchEnd', []);
  ok(await w() > w0 * 1.6, 'a pinch makes the page bigger');
  // a flick turns only when the page fits
  await touch('touchStart', [[300, 500], [380, 500]]); await touch('touchMove', [[338, 500], [342, 500]]); await touch('touchEnd', []);
  await page.waitForTimeout(400);
  await touch('touchStart', [[500, 500]]); await touch('touchMove', [[420, 502]]); await touch('touchMove', [[330, 503]]); await touch('touchEnd', []);
  await page.waitForTimeout(300);
  ok((await run()).pg === 3 && await inked('#pdPaper') === 0, 'a flick turns the page; the next one is clean');
  await page.click('[data-pturn="-1"]');
  ok(await inked('#pdPaper') === one, 'back a page: what was written is there');
  // turned upright, reloaded, offline
  await page.setViewportSize(PORT.viewport);
  await page.waitForTimeout(400);
  ok(await page.locator('.pd-seg').isVisible() && await inked('#pdPaper') > 200, 'upright: one sheet at a time, the writing kept');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await page.reload(); await page.click('[data-xact="resume"]'); await page.waitForFunction(() => document.querySelector('#pdPaper canvas'));
  await page.waitForFunction(async n => (await (await caches.open('apply-v1')).keys()).filter(k => /gsat-115-ma-\d+\.webp/.test(k.url)).length >= n, 8).catch(() => {});
  await ctx.setOffline(true);
  await page.reload(); await page.click('[data-xact="resume"]'); await page.waitForFunction(() => document.querySelector('#pdPaper canvas') && document.getElementById('pdImg').naturalWidth > 0);
  await page.waitForTimeout(200);
  ok(await inked('#pdPaper') > 200, 'no network: the paper opens, its pages and the writing there');
  await page.click('[data-pturn="1"]'); await page.click('[data-pturn="1"]');
  ok(await page.waitForFunction(() => /-4\.webp$/.test(document.getElementById('pdImg').src) && document.getElementById('pdImg').complete && document.getElementById('pdImg').naturalWidth > 0).then(() => true, () => false), 'and the pages not turned to yet');
  ok(!errors.length, 'no page errors ' + errors.join(' | '));
});

scenario('the 答題卷: tapped, shaded, rubbed out, written in, typed', async ok => {
  const { page, pen, start, inked, run, at, errors } = await open(PORT);
  await start('gsat-115-ma');
  await page.click('[data-pside="sheet"]');
  const k = 'gsat-115-ma#', bub = (q, l, c = -1) => `.pb[data-pb="${q}"][data-l="${l}"][data-c="${c}"]`;
  await page.tap(bub(1, 3)); await page.tap(bub(1, 2));
  ok((await run()).a[k + 1] === '2', 'one answer to a 單選: a second tap moves it');
  await page.tap(bub(7, 5)); await page.tap(bub(7, 3));
  ok(JSON.stringify((await run()).a[k + 7]) === '["3","5"]', '多選 keeps both, in order');
  const b = await at(bub(2, 1), .5, .7);
  await pen([[b[0] - 7, b[1]], [b[0] + 7, b[1]], [b[0] - 6, b[1] + 1], [b[0] + 6, b[1] + 1]]);
  ok((await run()).a[k + 2] === '1', 'shaded with a pen');
  await pen([[b[0] - 7, b[1]], [b[0] + 7, b[1]], [b[0] - 6, b[1] + 1]]);
  ok((await run()).a[k + 2] === '1', 'shaded again: still filled');
  await page.click('[data-ptool="rub"]'); await pen([[b[0] - 7, b[1]], [b[0] + 7, b[1]]]);
  ok((await run()).a[k + 2] === '', 'the eraser empties it');
  await page.click('[data-ptool="pen"]');
  await page.waitForTimeout(600); // (a finger right after the pen is the hand resting)
  await page.tap(bub(13, '-', 0)); await page.tap(bub(13, 7, 1));
  ok(JSON.stringify((await run()).a[k + 13].slice(0, 2)) === '["-","7"]', '選填: each column its own row');
  await page.locator('.ps-o[data-r="19"]').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await pen(line(await at('.ps-box[data-box="b19-0"]', .2, .3)));
  ok((await run()).a[k + 19].ink === 1 && await inked('.ps-box[data-box="b19-0"]') > 200, 'the box is written in by hand');
  await page.click('.ps-k[data-pkey="20"]'); await page.fill('.ps-t[data-ptext="20"]', 'a=3');
  ok((await run()).a[k + 20].text === 'a=3', 'or typed');
  await page.click('.ps-n[data-pq="19"]');
  await page.waitForTimeout(300);
  ok((await run()).pg > 2 && await page.evaluate(() => document.getElementById('desk').dataset.side) === 'page', 'a question’s number turns to its page');
  await page.click('[data-xact="submit"]');
  await page.click('[data-xrev]');
  await page.waitForSelector('#desk[data-review="true"]');
  await page.click('[data-pside="sheet"]');
  ok(await page.locator('.pb.right').count() > 12 && /2 題手寫還沒批改/.test(await page.locator('.ps-all').textContent()), 'handed in: the right bubbles ringed, both answers waiting for Orbit AI');
  await page.locator('.ps-o[data-r="19"]').evaluate(e => e.scrollIntoView({ block: 'center' }));
  const was = await inked('.ps-box[data-box="b19-0"]');
  await pen(line(await at('.ps-box[data-box="b19-0"]', .2, .5)));
  ok(await inked('.ps-box[data-box="b19-0"]') === was, 'a handed-in answer can’t be changed');
  // the paper kept, though a new one is begun elsewhere
  await page.click('.pd-bar [data-xact="result"]'); await page.click('#exam [data-xact="home"]');
  await page.click('[data-xpaper="gsat-115-ma"]');
  await page.click('[data-xact="last"]');
  await page.waitForSelector('#desk[data-review="true"]');
  await page.waitForTimeout(300);
  await page.click('[data-pside="sheet"]');
  ok(await inked('.ps-box[data-box="b19-0"]') > 200, '「看上次寫的卷子」 opens it again, handwriting and all');
  ok(!errors.length, 'no page errors ' + errors.join(' | '));
});

scenario('Orbit AI gets what each question needs: the handwriting, the printed question, the printed guide', async ok => {
  const { page, pen, start, at, errors } = await open(PORT, 'apply/');
  await page.evaluate(() => { window.orbitSide.said({ in: true, live: true, at: Date.now(), ai: '' }); });
  await start('gsat-115-ma');
  await page.click('[data-pside="sheet"]');
  await page.locator('.ps-o[data-r="19"]').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await pen(line(await at('.ps-box[data-box="b19-0"]', .2, .3)));
  await page.click('.ps-k[data-pkey="20"]'); await page.fill('.ps-t[data-ptext="20"]', '10');
  await page.click('[data-xact="submit"]'); await page.click('[data-xrev]'); await page.waitForSelector('#desk[data-review="true"]');
  await page.click('[data-pside="sheet"]');
  await page.click('[data-pact="all"]');
  await page.waitForFunction(() => (window.__calls || []).length === 2 && !document.querySelector('.ps-all b')?.textContent.includes('批改中'), null, { timeout: 30_000 });
  const [a, b] = await page.evaluate(async () => { const size = async f => { const i = new Image(); i.src = `data:${f.mime_type};base64,${f.data}`; await i.decode(); return [i.naturalWidth, i.naturalHeight, Math.round(f.data.length / 1365)]; };
    return Promise.all(window.__calls.map(async c => ({ ...c, images: await Promise.all(c.images.map(size)), guideImages: await Promise.all(c.guideImages.map(size)), answerImages: c.answerImages ? await Promise.all(c.answerImages.map(size)) : null }))); });
  ok(a.n === 19 && a.answerImages.length === 1 && a.answer === '' && b.n === 20 && !b.answerImages && b.answer === '10', 'handwriting as a picture, typing as words');
  ok(a.images.length >= 1 && a.images[0][0] > 1200 && a.guideImages.length === 1 && b.guideImages.length === 2, 'the question and 大考中心’s guide as printed ' + JSON.stringify([a.images, a.guideImages, a.answerImages]));
  ok(/第 19 題/.test(a.rubric) && !/第 20 題/.test(a.rubric) && /零分/.test(a.rubric), 'its own guide, whole, and no other question’s ' + JSON.stringify(a.rubric.slice(0, 300)));
  ok(a.images.concat(a.guideImages, a.answerImages).reduce((n, x) => n + x[2], 0) < 2500, 'light enough to send');
  ok(/讀到的字/.test(await page.locator('.ps-o[data-r="19"]').innerText()), 'what was read is shown');
  await page.locator('.ps-o[data-r="19"] summary').click();
  ok(await page.waitForFunction(() => { const i = document.querySelector('.ps-o[data-r="19"] .guide img'); return i && i.complete && i.naturalWidth > 0; }).then(() => true, () => false), '「評分原則」 opens as printed');
  ok(!errors.length, 'no page errors ' + errors.join(' | '));
});

scenario('without a pen: a mouse writes, and one switch lets a finger', async ok => {
  const { page, touch, start, inked, at } = await open(LAND);
  await start('gsat-114-mb');
  const p = await at('#pdPaper', .3, .4);
  if (await page.locator('[data-pact="finger"]').isVisible()) {
    await page.click('[data-pact="finger"]');
    await touch('touchStart', [p]); for (const q of line(p).slice(1)) await touch('touchMove', [q]); await touch('touchEnd', []);
    ok(await inked('#pdPaper') > 200 && await page.evaluate(() => document.getElementById('pdPage').scrollTop) === 0, 'the switch on: a finger writes');
    await page.click('[data-pact="undo"]');
  } else ok(false, 'the finger switch is there without a pen');
  await page.mouse.move(...p); await page.mouse.down(); for (const q of line(p)) await page.mouse.move(...q); await page.mouse.up();
  ok(await inked('#pdPaper') > 200, 'a mouse writes');
});

scenario('a phone keeps 練習 as it was', async ok => {
  const { page } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  ok(await page.locator('[data-xsubj="國寫"]').count() === 0, 'no 國寫 (it can only be written by hand)');
  await page.tap('[data-xsubj="數學A"]'); await page.tap('[data-xpaper="gsat-115-ma"]');
  ok(await page.locator('[data-xact="paper"]').count() === 0 && await page.locator('[data-xact="mock"], [data-xact="full"]').count() >= 1, '模擬考 and 練習, no paper too small to write on');
});

// every paper: a bubble for every answer, a box and a page for every question, and the right bubbles score every point
for (let part = 0; part < 3; part++) scenario(`every paper’s 答題卷 (${part + 1}/3)`, async ok => {
  const { page, errors } = await open({ viewport: { width: 1194, height: 834 } });
  const ids = (await page.evaluate(() => window.EXAM_INDEX.map(x => x.id))).filter((_, i) => i % 3 === part), bad = [];
  for (const id of ids) {
    await page.evaluate(() => { const ex = window.__app.st().ex; ex.s = null; window.__app.render(); });
    await page.evaluate(([id]) => { const x = window.EXAM_INDEX.find(q => q.id === id), t = document.querySelector(`[data-xsubj="${x.subj}"]`); if (!document.querySelector(`[data-xpaper="${id}"]`)) t.click(); document.querySelector(`[data-xpaper="${id}"]`).click(); }, [id]);
    await page.waitForSelector('[data-xact="paper"]');
    await page.evaluate(() => document.querySelector('[data-xact="paper"]').click());
    await page.waitForSelector('.pd-start');
    const r = await page.evaluate(async id => {
      const d = await new Promise(done => { const s = document.createElement('script'), was = window.examLoaded; window.examLoaded = x => { window.examLoaded = was; done(x); }; s.src = `exams/${id}.js`; document.head.append(s); });
      document.querySelector('[data-pact="start"]').click();
      const qs = d.items.filter(q => q.k === 'q'), no = [];
      for (const q of qs) {
        if (q.type === 'open') { if (!document.querySelector(`.ps-box[data-q="${q.n}"] img`)) no.push(q.n + ' box'); continue; }
        if (q.ans === '＊') continue;
        const want = q.type === 'fill' ? [...q.ans].map((l, c) => [l, c]) : [...String(q.ans)].map(l => [l, -1]);
        for (const [l, c] of want) { const b = document.querySelector(`.pb[data-pb="${q.n}"][data-l="${l}"][data-c="${c}"]`); if (b) b.click(); else no.push(`${q.n} no bubble ${l}`); }
      }
      const imgs = [...document.querySelectorAll('.ps-box img')];
      await Promise.all(imgs.map(i => i.decode().catch(() => no.push('broken ' + i.src))));
      document.querySelector('.pd [data-xact="submit"]').click();
      await new Promise(f => setTimeout(f, 30));
      const s = window.__app.st().ex.s;
      return { no, done: s.done, got: s.got, max: s.max };
    }, id);
    if (r.no.length || !r.done || Math.abs(r.got - r.max) > .01) bad.push(`${id} ${JSON.stringify(r)}`);
  }
  ok(!bad.length, `${ids.length} papers, all filled in and all full marks ${bad.join('\n      ')}`);
  ok(!errors.length, 'no page errors ' + errors.join(' | '));
});

let failures = 0;
const queue = ALL.slice();
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let s; (s = queue.shift());) {
    const out = [];
    const ok = (cond, msg) => { out.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
    try { await s.run(ok); } catch (e) { failures++; out.push('  ✗ ' + String(e.message).slice(0, 400)); }
    console.log(s.name + '\n' + out.join('\n'));
  }
}));
await browser.close();
server.close();
console.log(failures ? `${failures} check(s) failed` : 'all desk checks passed');
process.exit(failures ? 1 : 0);
