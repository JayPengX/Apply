// Browser tests for the built single-file page (offline.html). Run after `npm run build`: node tests/e2e/run.mjs
// Uses Playwright's Chromium. Every network request is blocked to prove the page works offline.
// One scenario = one browser context; three run side by side. ONLY=志願 runs the scenarios whose name has that.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const URL_ = process.env.URL || pathToFileURL(join(root, 'dist', 'offline.html')).href; // (the one-file download; tests/e2e/online.mjs: index.html and its data file over HTTP)
const SCENARIOS = [];
const scenario = (name, run) => SCENARIOS.push({ name, run });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined }); // (CHROME: another version, e.g. the older one GitHub's run uses)

async function newPage(ctxOpts = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...ctxOpts });
  ctx.setDefaultTimeout(15_000);
  const external = [];
  if (!process.env.URL) await ctx.route(/^https?:/, r => { external.push(r.request().url()); r.abort(); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return { ctx, page, errors, external };
}
// Scores are entered on 15-cell sliders: click (or tap) the cell for the wanted 級分.
async function setSlider(page, sel, v, touch) {
  const t = page.locator(sel);
  await t.evaluate(e => e.scrollIntoView({ block: 'center' }));
  const b = await t.boundingBox();
  const n = Number(await t.getAttribute('data-max'));
  const x = b.x + ((v - 0.5) * b.width) / n, y = b.y + b.height / 2;
  if (touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  await page.waitForTimeout(80);
}
async function setScores(page, s, touch) {
  for (const [k, v] of Object.entries(s)) {
    if (k === '聽') await page.click(`.view:not([hidden]) [data-listen="${v}"]`);
    else await setSlider(page, `.view:not([hidden]) [data-slider="${k}"]`, v, touch);
  }
}
const scores = page => page.evaluate(() => window.__app.st().scores);
/** A tab by its button; the pages under one by their address. */
async function go(page, tab) {
  if (['explore', 'plan', 'exam'].includes(tab)) await page.click(`${(await page.locator('#bottomnav').isVisible()) ? '#bottomnav' : '#tabs'} [data-tab="${tab}"]`);
  else await page.evaluate(t => { location.hash = '#' + t; }, tab);
  await page.waitForFunction(t => !document.querySelector('#view-' + t).hidden, tab);
}
/** Close the 系 that is open, and wait for the way back to be done (an address set before it would be undone by it). */
async function shut(page) {
  await page.click('#dClose');
  await page.waitForFunction(() => !document.querySelector('#detail').open && !/^#[du]=/.test(location.hash));
}
/** Something in the ⋯ menu. */
async function menu(page, sel) {
  await page.click('#menuBtn');
  await page.click(`#menu ${sel}`);
}
/** A whole paper: its subject, then its year. */
async function paper(page, id) {
  await page.click(`[data-xsubj="${await page.evaluate(x => window.EXAM_INDEX.find(p => p.id === x).subj, id)}"]`);
  await page.click(`#xPapers [data-xpaper="${id}"]`);
}

// Text that should never break: short labels (buttons, chips, pills, headings…) running onto a second line, and
// sentences whose last line is only 1–3 characters. Runs in the page.
function layoutIssues() {
  const out = [];
  // wider than the device: older Chromium then widens the layout viewport and fixed bars drift off the finger
  if (document.documentElement.scrollWidth > screen.width + 1) out.push(`page ${document.documentElement.scrollWidth}px wide on a ${screen.width}px screen`);
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('[hidden], dialog:not([open]), details:not([open]) > :not(summary)'); };
  const tops = node => { const rg = document.createRange(); rg.selectNodeContents(node); const t = []; for (const r of rg.getClientRects()) { if (r.width < 0.5) continue; const m = Math.round(r.top + r.height / 2); if (!t.some(x => Math.abs(x - m) < 6)) t.push(m); } return t; };
  for (const el of document.querySelectorAll('button, .chip, .pill, .tab, .lg, .afchip, .sg small, .tag, .delta, th, h1, h2, h3, summary, .sc-h b, .ctx-lab, .rv-k, .srow-l, .hc .to, .pt, .rm-facts span, .s-d span, .dn .nm')) {
    if (!vis(el)) continue;
    for (const t of el.childNodes) if (t.nodeType === 3 && t.textContent.trim().length > 1 && tops(t).length > 1) out.push('wrap "' + t.textContent.trim().slice(0, 20) + '"');
  }
  for (const el of document.querySelectorAll('p, li, dd, .hint, .sub, .step-d, .ctx-note')) {
    if (!vis(el) || /flex|grid/.test(getComputedStyle(el).display) || [...el.children].some(c => /block|flex|grid|table/.test(getComputedStyle(c).display))) continue;
    const rg = document.createRange(); rg.selectNodeContents(el);
    const rects = [...rg.getClientRects()].filter(r => r.width > 0.5);
    const t = tops(el); if (t.length < 2) continue;
    const last = Math.max(...t), w = rects.filter(r => Math.abs(r.top + r.height / 2 - last) < 6).reduce((a, r) => a + r.width, 0);
    if (w < parseFloat(getComputedStyle(el).fontSize) * 3.6) out.push('orphan "…' + el.innerText.trim().slice(-12) + '"');
  }
  return [...new Set(out)];
}

// Words too close in colour to what is behind them (under 4.5:1, or 3:1 for big ones), and one-line words cut short.
// A gradient counts as its hardest end. Runs in the page, in the theme it is showing, once what is moving has arrived.
function hardToRead() {
  document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { /* one that never ends */ } });
  document.querySelectorAll('.ticking').forEach(x => x.classList.remove('ticking'));
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), seen = new Map();
  const rgba = c => { if (!seen.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; seen.set(c, [d[0], d[1], d[2], d[3] / 255]); } return seen.get(c); };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const el = n.parentElement, text = n.textContent.trim();
    if (!text || el.closest('[hidden], [aria-hidden="true"], :disabled, dialog:not([open]), details:not([open]) > :not(summary), script, style, svg, math') || !el.checkVisibility()) continue;
    const s = getComputedStyle(el);
    if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`cut "${text.slice(0, 16)}"`);
    let faded = 1; const layers = [];
    for (let p = el; p; p = p.parentElement) {
      const c = getComputedStyle(p); faded *= Number(c.opacity);
      const own = c.backgroundImage.includes('gradient') ? c.backgroundImage.split(/,\s*(?=[a-z-]*gradient\()/).map(g => (g.match(/(?:rgba?|color|oklab|oklch)\([^()]*\)/g) || []).map(rgba)) : [];
      const knob = getComputedStyle(p, '::before'); // (a switch's knob is a layer of its own behind the words)
      if (knob.content !== 'none' && knob.zIndex === '-1') own.push([rgba(knob.backgroundColor)]);
      own.push([rgba(c.backgroundColor)]);
      const solid = own.findIndex(l => l.length && l.every(x => x[3] === 1));
      layers.push(...own.slice(0, solid < 0 ? own.length : solid + 1).filter(l => l.some(x => x[3])));
      if (solid >= 0) break;
    }
    let backs = [[255, 255, 255, 1]];
    for (const l of layers.reverse()) backs = l.flatMap(x => backs.map(b => over(x, b)));
    const size = parseFloat(s.fontSize), need = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 600) ? 3 : 4.5, ink = rgba(s.color);
    const worst = Math.min(...backs.map(b => ratio(over([ink[0], ink[1], ink[2], ink[3] * faded], b), b)));
    if (worst < need - 0.02) out.push(`${worst.toFixed(1)}:1 "${text.slice(0, 16)}"`);
  }
  return [...new Set(out)];
}

/** A saved state from before (or an invented one) that the page opens with. */
const seed = (page, state) => page.addInitScript(s => { if (location.href !== 'about:blank' && localStorage.getItem('apply116-v1') === null) localStorage.setItem('apply116-v1', s); }, JSON.stringify(state));
const SCORES = { 國: '12', 英: '15', 數B: '1', 社: '13' };

scenario('what moves', async ok => {
  const frames = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(document.getAnimations().map(a => a.effect.pseudoElement || a.effect.target.className))))));
  const to = (page, sel) => page.evaluate(s => document.querySelector(s).click(), sel);
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { ctx, page, errors } = await newPage({ ...devices['iPhone 13'], reducedMotion });
    await seed(page, { v: 1, ob: 1, scores: SCORES });
    await page.goto(URL_);
    await page.waitForSelector('#explore [data-by="s"]');
    await page.waitForTimeout(900);
    const n = await page.locator('.ans-n b').innerText();
    await to(page, '[data-by="s"]');
    const knob = await frames(page);
    ok(reducedMotion === 'reduce' ? !knob.length : knob.includes('::before'), reducedMotion === 'reduce' ? 'nothing moves with 減少動態效果 on' : 'a switch\'s knob glides');
    ok((await page.locator('.ans-n b').innerText()) === n, 'the number read is the real one all along');
    // a page sliding in never makes the screen wider than the phone (held at its first frame, so a slow machine sees the same)
    await to(page, '[data-school]');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0; }); r(); }))));
    const wide = [await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width];
    ok(wide[0] <= wide[1], `a page sliding in stays inside the screen (${wide.join(' of ')})`);
    // (a Chrome of 2024 leaves a page that slid dead to taps once a sheet has been over it: only what is drawn anew moves)
    ok(await page.evaluate(() => document.getAnimations().every(a => !a.effect.target.matches('main, .view, .wrap, .page, #dScroll'))), 'the page itself never moves, only what is on it');
    await page.evaluate(() => document.getAnimations().forEach(a => a.finish()));
    await to(page, '.bnav[data-tab="explore"]');
    // a fold: open, then shut, with or without motion
    await to(page, '[data-tab="path"]');
    await page.waitForSelector('#pathWhy');
    await to(page, '#pathWhy summary');
    await page.waitForSelector('#pathWhy[open] .pw-rows');
    await page.waitForTimeout(400);
    await to(page, '#pathWhy summary');
    await page.waitForSelector('#pathWhy:not([open])', { state: 'attached' });
    // a sheet: gone once closed, and the page under it takes taps at once
    await page.click('#scorePill');
    await page.waitForSelector('#ctxSheet[open]');
    await to(page, '#ctxSheet [data-act="dlgClose"]');
    await page.click('.bnav[data-tab="plan"]');
    ok(await page.locator('#view-plan').isVisible(), 'a closed sheet is out of the way at once');
    await page.waitForSelector('#ctxSheet', { state: 'hidden' });
    ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await ctx.close();
  }
});

// (first: it waits for the quiz's own animation 48 times)
scenario('興趣測驗 orders the 學群', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  await seed(page, { v: 1, ob: 1, scores: SCORES });
  await page.goto(URL_);
  await page.click('#explore [data-act="quizOpen"]');
  await page.waitForSelector('#quiz[open] .qz-item');
  const like = { R: 1, I: 2, A: 5, S: 4, E: 3, C: 1 };
  for (let i = 0; i < 48; i++) {
    await page.click(`#quiz [data-qans="${like['RIASEC'[i % 6]]}"]`);
    await page.waitForFunction(n => window.__app.st().quiz.filter(Boolean).length === n, i + 1);
    await page.waitForTimeout(280); // (the choice lands, then the next slides in)
  }
  await page.waitForSelector('#quiz .qz-big');
  ok((await page.locator('#quiz .qz-big').innerText()).replace(/\s+/g, '').startsWith('A藝術型S社會型E企業型'), '48 answers make a code (ASE)');
  await page.click('[data-act="quizApply"]');
  ok((await page.evaluate(() => window.__app.st().hol.join(''))) === 'ASE' && (await page.locator('[data-field]').first().innerText()).includes('符合興趣'), 'and the 學群 that match come first');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

scenario('first open: one question, then 校系', async ok => {
  const { ctx, page, errors, external } = await newPage({ ...devices['iPhone 13'] });
  const t0 = Date.now();
  await page.goto(URL_);
  await page.waitForSelector('#explore .ob #mfPreset');
  ok(Date.now() - t0 < 8000, `loads in ${Date.now() - t0} ms`);
  ok(await page.locator('#bottomnav').isVisible() && (await page.locator('#bottomnav [data-tab]').count()) === 3, 'three places in the tab bar');
  // its own icon and share cards: every file the head points to is there, at the size it says (a phone's home screen, a chat's link preview)
  const head = await page.evaluate(() => ({
    links: [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map(l => l.getAttribute('href')),
    og: [...document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')].map(m => [m.getAttribute('property') || m.getAttribute('name'), m.getAttribute('content')]),
  }));
  const PUB = 'https://jaypengx.com/apply/';
  const local = u => join(root, 'dist', u.replace(PUB, '').split('?')[0]);
  const pngSize = f => { const b = readFileSync(f); return b.toString('ascii', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
  const jpgSize = f => { const b = readFileSync(f); for (let i = 2; i < b.length;) { const m = b[i + 1], n = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + n; } return null; };
  const man = JSON.parse(readFileSync(local('manifest.webmanifest'), 'utf8'));
  const ogImg = head.og.find(([k]) => k === 'og:image')[1];
  ok(head.links.length >= 3 && head.links.every(h => existsSync(local(h)))
    && String(pngSize(local('icons/apple-touch-icon.png'))) === '180,180'
    && man.display === 'standalone' && man.icons.every(i => String(pngSize(local(i.src))) === i.sizes.replace('x', ','))
    && ogImg.startsWith(PUB + 'share/og.jpg?v=') && String(jpgSize(local(ogImg))) === '1200,630'
    && head.og.every(([, u]) => existsSync(local(u))), `大學選系 has its icon, home-screen manifest and share cards, each file there at its size (${head.links.length} links, ${head.og.length} images)`);
  // 學測 or 目標: the answer card
  await page.click('[data-ob="test"]');
  await setScores(page, { 國: 12, 英: 15, 社: 13 }, true);
  const s = await scores(page);
  ok(s.國 === '12' && s.英 === '15' && s.社 === '13', 'taps on the answer card set the scores: ' + JSON.stringify(s));
  ok((await page.locator('.ob [data-slider]').count()) === 6, 'the question stays while scores come in');
  await page.click('[data-act="obGo"]');
  await page.waitForSelector('.ans-n');
  ok((await page.evaluate(() => window.__app.st().ob)) === 1 && !(await page.locator('.ob').count()), '「看我能去哪」 goes straight to 校系, for good');
  // the first 系 within two taps of opening, and a first screen a person can take in
  const first = await page.evaluate(() => [...document.querySelectorAll('button, a, input, select')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0 && !e.closest('dialog:not([open])'); }).length);
  ok(first < 24, `校系's first screen has ${first} controls`);
  await page.locator('[data-field]').first().click();
  await page.waitForSelector('.row');
  ok((await page.locator('.row').first().boundingBox()).y < 660, 'one tap on a 學群 shows its first 系 on the screen');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  ok(external.length === 0, 'no network requests' + (external.length ? ': ' + external.join(', ') : ''));
  await ctx.close();
});

scenario('a 模考 on the first screen, and looking around without scores', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  await page.goto(URL_);
  await page.waitForSelector('.ob');
  await page.click('[data-act="obDone"]');
  await page.click('[data-field="法政"]');
  await page.waitForSelector('.row');
  ok((await page.locator('.grp').count()) === 0 && /去年最低|新設/.test(await page.locator('.row .r-why').first().innerText()), 'without scores a 學群 lists its 系 with last year\'s line, no verdict');
  await page.click('#scorePill');
  await page.waitForSelector('.ob #mfPreset');
  await page.selectOption('#mfPreset', '第二次學測模擬考');
  await page.fill('[data-mf="國"]', '13');
  await page.fill('[data-mf="英"]', '9');
  ok((await page.textContent('[data-mflv="國"]')).startsWith('前標') && (await page.textContent('[data-mflv="英"]')).startsWith('均標'), 'typed 模考 scores show 翰林第二次 標 (國 13 前標, 英 9 均標)');
  await page.click('[data-act="obGo"]');
  await page.waitForSelector('.ans-n');
  const got = await page.evaluate(() => ({ m: window.__app.st().mocks, src: window.__app.st().src }));
  ok(got.m.length === 1 && got.m[0].std.國.均標 === 12 && got.src === got.m[0].id && /第二次/.test(await page.locator('#scorePill').innerText()), 'the 模考 is saved with its 五標 and in use');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

// The old 首頁 said 851 and 我的 613 for the same scores: every number now comes from one count, on one path.
scenario('one count everywhere, on both paths', async ok => {
  const { ctx, page, errors } = await newPage({ viewport: { width: 1360, height: 900 } });
  await seed(page, { v: 1, ob: 1, scores: { 國: '12', 英: '11', 數A: '9', 數B: '8', 社: '12', 自: '9' } });
  await page.goto(URL_);
  await page.waitForSelector('.ans-n');
  const num = async sel => Number((await page.locator(sel).first().innerText()).replace(/[^\d]/g, ''));
  for (const path of ['app', 'uac']) {
    await page.click(`.pathseg [data-path="${path}"]`);
    await page.waitForSelector(`.pathseg [data-path="${path}"][aria-pressed="true"]`);
    const hero = await num('.ans-n .num');
    ok(hero > 0, `${path}: the answer is ${hero}`);
    ok(await page.evaluate(() => { const g = document.querySelector('.flds').getBoundingClientRect(), q = document.querySelector('.flds [data-act="quizOpen"]').getBoundingClientRect(); return Math.abs(g.right - q.right) < 1 && Math.abs(g.bottom - q.bottom) < 1; }), `${path}: 興趣測驗 fills the last row of 學群, no hole beside 其他`);
    ok(await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { const w = document.createTreeWalker(document.querySelector('.ans-n'), 4); let t = ''; while (w.nextNode()) t += w.currentNode.textContent + '|'; r(/\d,\d{3}/.test(t)); })))), `${path}: a number over 999 is never cut at its comma`);
    // 全部: every 系 in one list, in the same place (back doesn't step through it)
    const steps = await page.evaluate(() => history.length);
    await page.click('[data-by="a"]');
    ok((await num('[data-grp="good"] h2 .num')) === hero && (await page.evaluate(() => location.hash)) === '#f=*' && (await page.evaluate(() => history.length)) === steps, `${path}: 全部 holds the same number, no step for back`);
    const sum = await page.locator('.grp h2 .num').evaluateAll(xs => xs.reduce((n, x) => n + Number(x.textContent.replace(/,/g, '')), 0));
    ok(sum === Number(/共 ([\d,]+) 個/.exec(await page.locator('.ans-n small').innerText())[1].replace(/,/g, '')), `${path}: the groups add up to the list (${sum})`);
    // a row's three numbers agree: 你 less 去年 is what it says, never under last year's line in 有把握
    const rows = await page.locator('[data-grp="good"] .row').evaluateAll(rs => rs.map(r => { const n = [...r.querySelectorAll('.w-n .num')].map(x => Number(x.textContent.replace(/[^\d.]/g, ''))), d = r.querySelector('.r-why .delta'); return d && !/每科/.test(d.textContent) ? [n[1] - n[0], d.textContent] : null; }).filter(Boolean));
    ok(path === 'uac' || (rows.length > 5 && rows.every(([n, t]) => n >= 0 && (n ? t === '+' + n : t === '剛好'))), `${path}: what a row says is 你 less 去年 (${rows.length})`);
    // the order is said, and can be picked: every choice really orders the list
    const facts = re => page.locator('[data-grp="good"] .row .r-f').evaluateAll((xs, src) => xs.map(x => { const m = new RegExp(src).exec(x.textContent.replace(/\s+/g, ' ')); return m ? m.slice(1).reduce((n, v) => n * 100 + Number(v), 0) : null; }), re.source);
    const inOrder = (xs, dir) => { const v = xs.filter(x => x != null); return v.length > 5 && v.every((x, i) => !i || (x - v[i - 1]) * dir >= 0); };
    for (const [key, re, dir] of [['quota', /名額 (\d+)/, -1], ['easy', /門檻前 ([\d.]+)%/, -1], ...(path === 'uac' ? [] : [['date', /甄試 (\d+)\/(\d+)/, 1], ['sat', /學測 (\d+)%/, -1]]), ['hard', /門檻前 ([\d.]+)%/, 1]]) {
      await page.selectOption('#sort', key);
      const xs = await facts(re);
      ok(inOrder(xs, dir) && (await num('[data-grp="good"] h2 .num')) === hero, `${path}: sorted by ${key} (${xs.slice(0, 5)})`);
    }
    ok(await page.evaluate(p => !!document.querySelector('#sort option[value="date"]') === (p !== 'uac'), path), `${path}: 甄試 order only where there is a 甄試`);
    await page.click('[data-see="hard"]');
    ok(await page.waitForSelector('details[data-grp="hard"][open] .row').then(() => true, () => false), `${path}: 很難 on the hero opens them`);
    // 學校: every school's own 系, and the counts still add up
    await page.click('[data-by="s"]');
    const each = await page.locator('[data-school] .num').evaluateAll(xs => xs.filter(x => x.tagName === 'B').reduce((n, x) => n + Number(x.textContent.replace(/,/g, '')), 0));
    ok(each === hero, `${path}: the schools add up to it too (${each})`);
    // one area at a time: only its schools, and all of them together are the whole list
    const areas = page.locator('[data-area]'), nTiles = await page.locator('[data-school]').count();
    let sumTiles = 0;
    for (let i = 1; i < await areas.count(); i++) {
      await areas.nth(i).click();
      const n = await page.locator('[data-school]').count(), said = Number(await areas.nth(i).locator('.n').innerText());
      if (n !== said || await page.locator('#xBody .grp').count() !== 1) ok(false, `${path}: area ${i} says ${said}, shows ${n}`);
      sumTiles += n;
    }
    ok(sumTiles === nTiles && nTiles > 60, `${path}: every school is in an area (${sumTiles} of ${nTiles})`);
    await areas.first().click();
    const sc = page.locator('[data-school]').first(), scn = Number((await sc.locator('i.num').innerText()).replace(/\D/g, ''));
    await sc.click();
    ok(/^#s=\d+$/.test(await page.evaluate(() => location.hash)) && (await page.locator('.grp h2 .num').evaluateAll(xs => xs.reduce((n, x) => n + Number(x.textContent), 0))) === scn, `${path}: a school opens its ${scn} 系`);
    await page.click('#explore .backlink');
    await page.waitForSelector('[data-school]');
    ok(true, `${path}: and ‹ is back at the schools`);
    await page.click('[data-by="g"]');
    const f = await page.locator('[data-field="法政"] b.num').innerText();
    await page.click('[data-field="法政"]');
    ok(f === (await page.locator('[data-grp="good"] h2 .num').innerText()), `${path}: 法政 says ${f} on its row and in its list`);
    await page.click('#explore .backlink');
    await page.click('#explore [data-tab="path"]');
    await page.waitForSelector('#path .lane');
    ok((await num(`#path .lane:nth-child(${path === 'app' ? 1 : 2}) .lane-n .num`)) === hero, `${path}: 哪條路適合我 says the same`);
    await page.click('#path .backlink');
    await page.waitForSelector('.ans-n');
  }
  ok((await page.locator('[data-path="both"]').count()) === 0, 'the two paths are never mixed');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

scenario('scores, filters, search', async ok => {
  const { ctx, page, errors } = await newPage({ viewport: { width: 1360, height: 900 } });
  await page.goto(URL_ + '#scores');
  await page.waitForSelector('#scorePanel [data-slider]');
  await setScores(page, { 國: 12, 英: 15, 數B: 1, 社: 13, 聽: 'A' });
  const s = await scores(page);
  ok(s.國 === '12' && s.英 === '15' && s.數B === '1' && s.社 === '13' && s.聽 === 'A', 'sliders set the scores: ' + JSON.stringify(s));
  await page.locator('#scorePanel [data-slider="社"]').focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => window.__app.st().scores.社 === '12');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.__app.st().scores.社 === '13');
  ok(true, 'arrow keys lower and raise a score');
  ok((await page.locator('#scorePill').textContent()).replace(/\s/g, '').includes('國12英15數B1社13'), 'the scores in use are at the top');
  await go(page, 'explore');
  await page.click('[data-field="法政"]');
  await page.waitForSelector('.row');
  ok((await page.locator('.row').evaluateAll(rs => rs.every(r => r.querySelectorAll('.r-why').length === 1 && r.querySelector('.r-why').textContent.trim() && r.querySelector('.dots') && r.querySelectorAll('.r-f > span').length >= 3 && !r.querySelector('.pill')))), 'a row says how safe, why, and the facts: 甄試, where, 名額, 二階');
  ok((await page.locator('details[data-grp="hard"]').getAttribute('open')) === null, '很難 starts folded');
  await page.click('details[data-grp="hard"] summary');
  await page.waitForSelector('details[data-grp="hard"] .row');
  ok(true, 'and opens');

  // filters: each choice's count is what the list then holds
  const spOf = await page.evaluate(() => Object.fromEntries(window.__app.D.depts.map(d => [d.c, d.sp])));
  const total = async () => Number(/共 ([\d,]+) 個/.exec(await page.locator('#explore .fhead p:not(.fhead-n)').innerText())[1].replace(/,/g, ''));
  const listed = () => page.locator('.row[data-code]').evaluateAll(els => els.map(e => e.dataset.code));
  await page.click('#explore .topline [data-act="openFilters"]');
  await page.waitForSelector('#sheet[open]');
  await page.click('#sheetBody [data-sat="light"]');
  await page.click('#sheetDone');
  let shown = await listed();
  ok(shown.length > 0 && shown.every(c => spOf[c] <= 20) && (await page.locator('#activeFilters').innerText()).includes('學測佔二階 20% 以下'), `學測佔二階 20% 以下 keeps only those, and says so (${shown.length})`);
  await page.click('#activeFilters [data-sat="all"]');
  for (const k of ['noVisit', 'noInterview']) {
    await page.click('#explore .topline [data-act="openFilters"]');
    const chip = page.locator(`#sheetBody [data-st2="${k}"]`);
    const n = Number((await chip.locator('.n').innerText()).replace(/,/g, ''));
    await chip.click();
    ok((await page.locator('#sheetDone').innerText()).replace(/,/g, '') === `看 ${n} 個系`, `${k}: the button says ${n}`);
    await page.click('#sheetDone');
    ok(n > 0 && (await total()) === n, `${k}: and the list has ${n}`);
  }
  await page.click('#activeFilters [data-act="resetFilters"]');
  ok((await page.evaluate(() => window.__app.st().f.st2.length)) === 0 && !(await page.locator('#activeFilters .afchip').count()), '全部清除 clears them');
  await page.click('#explore .backlink');

  // search: what you typed shows whatever its group; names stuck together, 台 for 臺, abbreviations
  for (const q of ['台大', '臺灣大學']) {
    await page.fill('#q', q);
    ok(await page.waitForFunction(() => { const r = [...document.querySelectorAll('#xBody .row .sch')]; return r.length && r.every(x => x.textContent.trim() === '國立臺灣大學'); }, null, { timeout: 5000 }).then(() => true, () => false), `${q} finds only 國立臺灣大學`);
  }
  ok(await page.locator('#xBody [data-school]').count() === 1, 'a search for a school puts the school itself first');
  // Jay 12-30: "clicking on the school in search result doesn't go to that school"
  await page.fill('#q', '政治');
  await page.waitForFunction(() => /政治大學/.test(document.querySelector('#xBody [data-school]')?.innerText || ''));
  await page.click('#xBody [data-school]');
  const atSchool = await page.waitForFunction(() => /政治大學/.test(document.querySelector('.fhead h1')?.innerText || '')).then(() => true, () => false);
  ok(atSchool && await page.locator('#xSearch').isHidden(), 'a school in the search results opens its own page');
  await page.click('[data-act="back"]:visible');
  const again = await page.waitForFunction(() => document.querySelector('#q').value === '政治' && document.querySelector('#xBody [data-school]')).then(() => true, () => false);
  ok(again, 'and back finds the search as it was');
  await page.fill('#q', '臺灣大學 法律');
  await page.waitForFunction(() => /臺灣大學/.test(document.querySelector('#xBody .row .sch')?.textContent || '') && /個系/.test(document.querySelector('#xBody .quiet')?.textContent || '') && /法律/.test(document.querySelector('#xBody .row .dn')?.textContent || ''));
  const why = await page.locator('details[data-grp="hard"] .row').first().innerText();
  ok(why.includes('法律') && /檢定沒過：.*數學B差/.test(why), 'NTU law is stopped by the 數B 檢定: ' + why.replace(/\s+/g, ' '));
  // Jay 12-31: 高雄法律 found nothing. A place (part of a school's name, a city, 南部, 國立), a nickname, either way round
  const find = async (q, want) => { await page.fill('#q', q); return page.waitForFunction(w => document.querySelector('#xBody').innerText.includes(w), want, { timeout: 4000 }).then(() => true, () => false); };
  for (const [q, want] of [['高雄法律', '國立高雄大學\n法律學系'], ['xyz', '沒有符合'], ['法律高雄', '國立高雄大學\n法律學系'], ['南部法律', '國立成功大學\n法律學系'], ['台中資工', '國立中興大學\n資訊工程學系'], ['交大資工', '國立陽明交通大學\n資訊工程學系'], ['台師大英文', '國立臺灣師範大學\n英語學系'], ['法律 私立', '東吳大學\n法律學系'], ['高大法', '國立高雄大學\n法律學系'], ['高法', '國立高雄大學\n法律學系'], ['成電機', '國立成功大學\n電機工程學系'], ['政法', '國立政治大學\n法律學系'], ['高雄', '國立中山大學']]) ok(await find(q, want), `search「${q}」 → ${want.replace('\n', ' ')}`);
  await find('師大', '國立臺灣師範大學');
  ok(!(await page.locator('#xBody').innerText()).includes('彰化師範'), '師大 is one school, not every 師範大學');
  await find('面試', '個系');
  ok((await page.locator('#xBody .row').count()) > 5, 'a word of the 分則 (面試) is still found');
  ok(await find('高醫法律', '沒有這個校系') && (await page.locator('#xBody [data-q]').allInnerTexts()).join() === '高醫,法律', '高醫法律 does not exist: the two halves are offered');
  await page.click('#xBody [data-q="法律"]');
  await page.waitForSelector('#xBody .row');
  ok((await page.inputValue('#q')) === '法律' && (await page.locator('#xBody .row').count()) > 3, 'and a tap searches one');
  for (const [q, want] of [['東吳法律', '東吳大學法律學系'], ['台大法律', '臺灣大學法律學系'], ['政大外交', '政治大學外交學系']]) {
    await page.fill('#q', q);
    const hit = await page.waitForFunction(w => { const r = document.querySelector('.row .r-t'); return r && r.textContent.includes(w); }, want, { timeout: 4000 }).then(() => true, () => false);
    ok(hit, `search「${q}」 finds ${want} first`);
  }
  await page.click('#clearQ');
  await page.waitForSelector('[data-field]');
  ok(true, 'clearing the search brings the 學群 back');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

scenario('a 系, back, links', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  await seed(page, { v: 1, ob: 1, scores: SCORES });
  await page.goto(URL_);
  await page.click('[data-field="法政"]');
  await page.locator('.row').nth(4).evaluate(e => e.scrollIntoView({ block: 'center' }));
  const y = await page.evaluate(() => scrollY);
  await page.locator('.row .r-main').nth(4).click();
  await page.waitForSelector('#detail[open]');
  ok((await page.locator('#detail').boundingBox()).width <= 400, 'a 系 fills the phone');
  const heads = await page.locator('#dBody h3, #dBody .dfold summary b').allInnerTexts();
  ok(heads.join() === '一關一關看,二階怎麼考,要準備什麼,日期和費用,學校規定', 'it answers in the order people ask: ' + heads.join(' → '));
  ok((await page.locator('#dBody .dfold[open]').count()) === 0 && /有把握|差一點|很難|沒有去年資料/.test(await page.locator('#dVerdict').innerText()) && (await page.locator('#dBody').innerText()).includes('去年最低'), 'the verdict and each gate are open, the rest folded');
  await page.click('[data-dfold="s2"] summary');
  const lead = (await page.locator('#dBody .s2lead').innerText()).replace(/\u00a0/g, ' ');
  ok(/學測佔二階總成績 [\d.]+%|二階總成績不計學測/.test(lead) && /約 [\d.]+ 取 1/.test(lead), '二階怎麼考 sums up the total and people per seat: ' + lead.slice(0, 40));
  await page.click('[data-dfold="rv"] summary');
  ok((await page.locator('#dBody .rg').count()) >= 2, '審查資料 grouped by type');
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('#detail').open);
  ok((await page.locator('#explore h1').innerText()) === '法政' && Math.abs((await page.evaluate(() => scrollY)) - y) < 40, 'back closes it, on the list where you were');
  await page.goBack();
  await page.waitForSelector('.ans-n');
  ok(true, 'back again is 校系');
  // a page opened from a corner returns to where it was opened from
  await go(page, 'exam');
  await menu(page, '[data-tab="guide"]');
  await page.waitForSelector('#view-guide:not([hidden])');
  ok((await page.locator('#guide').innerText()).includes('登記就讀志願序') && (await page.locator('#guide .backlink').innerText()) === '練習', '時程與規則 opens from ⋯; ‹ says 練習');
  await page.click('#guide .backlink');
  await page.waitForSelector('#view-exam:not([hidden])');
  ok(true, 'and returns there');
  // links
  await page.goto('about:blank');
  await page.goto(URL_ + '#d=001012');
  await page.waitForSelector('#detail[open]');
  ok((await page.locator('#dTitle').innerText()) === '中國文學系', 'a link opens its 系');
  ok((await page.locator('#dSchool').innerText()).endsWith('大學') && (await page.locator('#dScroll').evaluate(e => e.scrollTop)) === 0, 'with its school on top');
  await shut(page);
  ok(await page.waitForFunction(() => !/#d=/.test(location.hash) && !document.querySelector('#view-explore').hidden, null, { timeout: 3000 }).then(() => true, () => false), 'closing it clears the link and leaves 校系');
  await page.goto(URL_ + '#f=' + encodeURIComponent('資訊'));
  await page.waitForFunction(() => document.querySelector('#explore h1')?.textContent === '資訊');
  ok(true, 'a 學群 has its link too');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

scenario('候選, 志願, 準備清單, 報告', async ok => {
  const { ctx, page, errors, external } = await newPage({ viewport: { width: 1360, height: 900 } });
  await seed(page, { v: 1, ob: 1, scores: SCORES });
  await page.goto(URL_ + '#f=' + encodeURIComponent('法政'));
  await page.waitForSelector('.row');
  // beside the list on a computer: the list stays usable
  await page.locator('.row .r-main').first().click();
  await page.waitForSelector('#detail.docked[open]');
  const [a, b] = [await page.locator('#explore').boundingBox(), await page.locator('#detail').boundingBox()];
  ok(a.x + a.width <= b.x + 1 && (await page.locator('.row.on').count()) === 1, 'on a computer the 系 opens beside its list');
  await page.locator('.row .r-main').nth(1).click();
  ok((await page.locator('.row').nth(1).getAttribute('class')).includes('on'), 'and the next row swaps it');
  await shut(page);
  await page.waitForFunction(() => /^#f=/.test(location.hash));
  // seven 候選, one school at most twice so no school's own limit gets in the way
  const codes = await page.evaluate(() => { const by = {}; return window.__app.D.depts.filter(d => d.g.includes('法政') && d.r115 && !d.cats.length && (by[d.sid] = (by[d.sid] || 0) + 1) <= 1).slice(0, 7).map(d => d.c); });
  for (const c of codes) await page.evaluate(x => { location.hash = '#d=' + x; }, c).then(() => page.click(`#dFoot [data-fav="${c}"]`));
  await shut(page);
  await go(page, 'plan');
  ok((await page.locator('#favList [data-cand]').count()) === 7 && (await page.locator('#planList [data-code]').count()) === 0, '＋ collects 候選');
  for (let i = 0; i < 6; i++) await page.click(`#favList [data-plan="${codes[i]}"]`);
  ok((await page.locator('#planList [data-code]').count()) === 6 && (await page.locator('#tabs [data-plancount]').innerText()) === '6/6', '排入 fills the six, the tab counts them');
  ok((await page.locator('#favList [data-plan]').count()) === 0, 'six is all: no 排入 left on the seventh');
  await page.click(`#favList [data-open="${codes[6]}"]`);
  await page.click(`#dFoot [data-plan="${codes[6]}"]`);
  ok((await page.locator('#toast').innerText()).includes('6 個') && (await page.evaluate(() => window.__app.st().plan.length)) === 6, 'and a seventh from its page is refused');
  await shut(page);
  await page.click('#planMore summary');
  ok((await page.locator('#plan .check').count()) > 2, 'the checks are there');
  await page.click('[data-act="planEdit"]');
  await page.click(`#planList [data-down="${codes[0]}"]`);
  ok((await page.locator('#planList [data-code]').nth(1).getAttribute('data-code')) === codes[0], '調整: move down');
  const third = await page.locator('#planList [data-code]').nth(2).getAttribute('data-code');
  // (the rows glide to their new places first: measured on the way, the drag would miss)
  await page.locator('#planList').evaluate(e => { e.scrollIntoView({ block: 'center' }); return Promise.allSettled(e.getAnimations({ subtree: true }).map(x => x.finished)); });
  const h = await page.locator(`#planList [data-drag="${third}"]`).boundingBox(), top = await page.locator('#planList [data-code]').first().boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 - ((h.y - top.y + 10) * i) / 8);
  await page.mouse.up();
  ok((await page.evaluate(() => window.__app.st().plan[0])) === third, 'dragging a 志願 by its number reorders the list');
  await page.click('[data-act="planEdit"]');

  // 準備清單
  await page.click('#plan [data-tab="prep"]');
  await page.waitForSelector('#prep .rmx');
  ok((await page.locator('#prepPage .cal > li').count()) > 3 && (await page.locator('#prep .cbars li').count()) === 6, '準備清單: the calendar, and a score-mix bar per 志願');
  const mx = await page.evaluate(() => {
    const by = Object.fromEntries(window.__app.D.depts.map(d => [d.c, d]));
    const rows = [...document.querySelectorAll('#prep .rmx tbody tr:not(.gh)')];
    const pRow = rows.find(r => r.querySelector('.cd') && r.querySelector('.cd').textContent === 'P');
    const wantP = window.__app.st().plan.filter(c => /學習歷程自述\([^)]*P/.test(by[c].rv || '')).length;
    return { rows: rows.length, consistent: rows.every(r => +r.querySelector('.cnt').textContent === r.querySelectorAll('.dot').length), p: pRow ? +pRow.querySelector('.cnt').textContent : -1, wantP };
  });
  ok(mx.rows > 5 && mx.consistent && mx.p === mx.wantP, `審查資料 matrix counts match its dots and the 系' own lists: ${JSON.stringify(mx)}`);
  await page.click('#haveSec [data-have="O"]');
  await page.waitForFunction(() => window.__app.st().have.includes('O'));
  ok((await page.locator('#haveSec .hv-list li').count()) === 6 && /還要寫|還沒有東西可以放|都已經有可以放的/.test(await page.locator('#haveSec').innerText()) && /有了/.test(await page.locator('#prep').innerText()), '學習歷程: tick what you have, each 志願 says what is missing');
  await page.click('#prepPage .backlink');

  // 報告: one text with scores, 落點, each 志願's stages and what is missing, for a teacher or a parent
  // (that they survive a reload is in online.mjs: Chromium can drop a file:// page's storage between loads)
  await page.waitForSelector('#planList [data-code]');
  await page.click('#plan [data-act="reportOpen"]');
  await page.waitForSelector('#report .rp-text', { state: 'attached' });
  const rep = await page.inputValue('#report .rp-text');
  ok(!/ChatGPT|給 ?AI/.test(rep) && rep.includes('## 成績') && rep.includes('## 我的志願') && (rep.match(/^### [1-6]\. /gm) || []).length === 6 && rep.includes('115 最低'), `完整報告 has scores and all 6 志願 with their 115 cuts, no AI prompt (${rep.length} 字)`);
  ok(/^## 重點/m.test(rep) && /^### 接下來/m.test(rep) && /^1\. /m.test(rep) && (rep.match(/^- 多難進：115 最難的一關在考生前 [\d.]+%/gm) || []).length >= 4 && /^> 用「大學選系」做你自己的報告：https:\/\/jaypengx\.com\/apply\//m.test(rep), 'its text starts with 重點 and numbered next steps, says how hard each 志願 is (前 x%) and ends with a link to the tool');
  // the report is something to keep: the picture that is saved, with a QR back to the tool; a PDF of the same on A4
  await page.waitForSelector('#report #rpPrev img');
  const rp = await page.evaluate(async () => {
    const img = document.querySelector('#report #rpPrev img');
    await img.decode();
    const spec = window.__app.reportSpec();
    return { w: img.naturalWidth, h: img.naturalHeight, plan: spec.plan.length, tiers: spec.plan.every(d => d.tierName), next: spec.next.length, qr: /<path/.test(spec.qr), rawOpen: document.querySelector('#report .rp-raw').open };
  });
  ok(rp.w === 1080 && rp.h > 2400 && rp.plan === 6 && rp.tiers && rp.next >= 2 && rp.qr && !rp.rawOpen, `完整報告 is a picture with 接下來, the six 志願 and a QR back to the tool (${JSON.stringify(rp)})`);
  const [png] = await Promise.all([page.waitForEvent('download'), page.click('#report [data-act="repImage"]')]);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.click('#report [data-act="repPdf"]')]);
  const pdfText = readFileSync(await pdf.path()).toString('latin1');
  ok(png.suggestedFilename().endsWith('.png') && readFileSync(await png.path()).subarray(1, 4).toString() === 'PNG' && /^%PDF-1\.4/.test(pdfText) && Number((/\/Count (\d+)/.exec(pdfText) || [])[1]) >= 2 && /%%EOF\s*$/.test(pdfText), `存成圖片 saves a PNG and 存成 PDF an A4 PDF of ${(/\/Count (\d+)/.exec(pdfText) || [])[1]} pages`);
  // Jay 12-31: "maybe they only want school in certain area or … law": the report covers what is picked, its words and its picture
  await page.click('#rpScope [data-rgroup="法政"]');
  await page.click('#rpScope [data-rregion="北"]');
  await page.click('#rpScope [data-rep="plan"]');
  await page.waitForSelector('#rpPrev[aria-busy="false"] img');
  const cut = await page.evaluate(() => {
    const { D, st } = window.__app, t = document.querySelector('#report .rp-text').value, by = Object.fromEntries(D.depts.map(d => [d.c, d]));
    const list = [...t.slice(t.indexOf('## 其他可以考慮的校系')).matchAll(/（(\w{5,7})）/g)].map(m => by[m[1]]).filter(Boolean);
    return { n: list.length, all: list.every(d => d.g.includes('法政') && D.regions['北'].includes(d.city)), says: t.includes('只看：法政 · 北部'), plan: t.includes('## 我的志願'), schools: t.includes('法政最有機會的學校'), alt: document.querySelector('#rpPrev img').alt, main: st().f.regions.length };
  });
  ok(cut.n > 5 && cut.all && cut.says && !cut.plan && cut.schools && cut.alt.includes('只看 法政 · 北部') && cut.main === 0, `the report can be only 法政 in the north, without the 志願, and 校系 keeps its own filters (${JSON.stringify(cut)})`);
  await page.click('#rpScope [data-act="repAll"]');
  await page.waitForSelector('#rpPrev[aria-busy="false"] img');
  ok(!(await page.inputValue('#report .rp-text')).includes('只看：'), '全部都看 takes it all back');
  await page.locator('#report details:has([data-act="csvPlan"]) summary').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#report [data-act="csvPlan"]')]);
  ok(dl.suggestedFilename().endsWith('.csv'), 'the 志願 alone download as CSV');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  ok(external.length === 0, 'no network requests' + (external.length ? ': ' + external.join(', ') : ''));
  await ctx.close();
});

scenario('練習 and 怎麼進步', async ok => {
  const { ctx, page, errors } = await newPage({ viewport: { width: 1360, height: 900 } });
  await seed(page, { v: 1, ob: 1, scores: SCORES, plan: ['001012', '001022'] });
  await page.goto(URL_ + '#exam');
  await page.waitForSelector('#xBoost [data-act="xquick"]');
  ok(/先練/.test(await page.locator('#xBoost').innerText()), '練習 opens with the subject worth the most');
  // Jay 12-31: "always pop a 計算中 for a minor second": whole in the frame the tap draws, each time
  const atOnce = await page.evaluate(() => ['exam', 'boost'].map(t => { document.querySelector('.bnav[data-tab="plan"], .tab[data-tab="plan"]').click(); location.hash = ''; const b = document.createElement('button'); b.dataset.tab = t; document.body.append(b); b.click(); b.remove(); return document.querySelector(t === 'exam' ? '#xBoost [data-act="xquick"]' : '#boost .gains') ? '' : t; }).filter(Boolean));
  ok(!atOnce.length, '練習 and 怎麼進步 are whole at once, no 計算中 ' + atOnce);
  await go(page, 'exam');
  await page.click('#xBoost [data-tab="boost"]');
  await page.waitForSelector('#boost .gains');
  ok((await page.locator('#tabs [aria-current]').getAttribute('data-tab')) === 'exam', '怎麼進步 sits under 練習');
  const hero = await page.evaluate(() => { const e = document.querySelector('#boost .boost-hero'); return { step: e.querySelector('.bh-step')?.textContent, up: +e.querySelector('.bh-stats b').textContent.replace(/,/g, ''), alts: e.querySelectorAll('.bh-alts li').length, longest: Math.max(0, ...[...e.querySelectorAll('p, li')].map(x => x.textContent.trim().length)) }; });
  ok(/^\d+ → \d+$/.test(hero.step || '') && hero.up > 0 && hero.alts >= 1 && hero.longest <= 40, 'the step, its count as a number, other subjects as rows, no line past 40 字: ' + JSON.stringify(hero));
  ok((await page.locator('#boost').innerText()).includes('數學B'), 'the 數B blocker is named');
  const nOf = async () => Number(/([\d,]+) 個/.exec(await page.locator('#boost .scopebar').innerText())[1].replace(/,/g, ''));
  const nAll = await nOf();
  const card = page.locator('#boost .gi').first(), bar = card.locator('button.gb').first();
  const to = (await bar.getAttribute('data-gsel')).split(':')[1];
  await bar.click();
  ok((await bar.getAttribute('aria-pressed')) === 'true' && (await card.locator('.gi-at').innerText()).includes(`考到 ${to} 級分`), `a bar shows that 級分 (${to})`);
  await page.click('#boost [data-list="plan"]');
  await page.waitForSelector('#boost .gains');
  ok((await nOf()) === 2, 'it can be narrowed to the 志願');
  await page.click('#boost [data-list="all"]');
  await page.click('#boost .scopebar [data-act="openFilters"]');
  await page.click('#sheetBody [data-own="pub"]');
  await page.click('#sheetDone');
  await page.waitForSelector('#boost .gains');
  const nPub = await nOf();
  ok(nPub > 0 && nPub < nAll && (await page.evaluate(() => window.__app.st().f.own)) === 'pub', `the filters are the ones 校系 uses (${nAll} → ${nPub})`);
  await setSlider(page, '#boost [data-try="數B"]', 6);
  await page.waitForFunction(() => /變好的校系/.test(document.querySelector('#tryOut').innerText));
  ok((await scores(page)).數B === '1', '試算 lists what improves and leaves the saved scores alone');
  const trySubs = () => page.evaluate(() => [...document.querySelectorAll('#trySec [data-try]')].map(t => t.dataset.try));
  ok(!(await trySubs()).includes('數A') && !(await trySubs()).includes('自'), 'untaken subjects stay out');
  await page.check('#boostAll');
  await page.waitForFunction(() => [...document.querySelectorAll('#trySec [data-try]')].some(t => t.dataset.try === '自'));
  ok(true, 'unless asked for');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

scenario('模考 and 分科', async ok => {
  const { ctx, page, errors } = await newPage({ viewport: { width: 1360, height: 900 } });
  await seed(page, { v: 1, ob: 1, scores: { ...SCORES, 國: '12' } });
  await page.goto(URL_);
  await page.click('#scorePill');
  await page.click('#ctxSheet [data-act="mfNew"]');
  await page.waitForSelector('#mockForm');
  await page.selectOption('#mfPreset', '第三次學測模擬考');
  await page.fill('[data-mf="社"]', '12');
  ok((await page.textContent('[data-mflv="社"]')).startsWith('前標') && !(await page.locator('[data-mf="聽"]').count()), '翰林 10月北北基 五標 built in (社會 12 = 前標), no 英聽');
  await page.fill('[data-mf="社"]', '');
  await page.selectOption('#mfPreset', '第四次學測模擬考');
  for (const [k, v] of [['國', '13'], ['英', '8'], ['數A', '8'], ['數B', '10'], ['社', '8'], ['自', '10']]) await page.fill(`[data-mf="${k}"]`, v);
  const lv4 = await page.evaluate(() => ['國', '英', '數A', '數B', '社', '自'].map(k => document.querySelector(`[data-mflv="${k}"]`).textContent.slice(0, 2)).join(' '));
  ok(lv4 === '頂標 均標 前標 頂標 後標 前標' && (await page.locator('.mf-std-h').innerText()).includes('翰林 12月北北基模考（115-E4）'), '翰林 12月北北基 五標 built in: ' + lv4);
  for (const k of ['國', '英', '數A', '數B', '社', '自']) await page.fill(`[data-mf="${k}"]`, '');
  await page.selectOption('#mfPreset', '第二次學測模擬考');
  ok((await page.locator('[data-mf="聽"]').count()) === 1, '第二次 has 英聽');
  await page.fill('[data-mf="國"]', '13');
  await page.fill('[data-mf="英"]', '9');
  ok((await page.textContent('[data-mflv="國"]')).includes('學測約 12'), 'the form shows the 學測 級分 at the same rank (國 13 = 前標 → 115 前標 12)');
  await page.click('[data-act="mfSave"]');
  await page.waitForSelector('#srcSec');
  const saved = await page.evaluate(() => window.__app.st().mocks);
  ok(saved.length === 1 && saved[0].std.國.均標 === 12 && saved[0].s.國 === '13' && (await page.evaluate(() => window.__app.st().src)) === saved[0].id, 'saved with its own 五標, and in use');
  ok((await page.locator('#srcSec').innerText()).includes('再 1 到頂標') && /^12\b/.test((await page.locator('#srcSec .mvt tbody tr').first().locator('td').nth(2).innerText()).trim()), 'its page says how far the next 標 is, and reads 國 13 as 學測 12');
  ok((await scores(page)).國 === '12', 'the typed 學測 級分 are untouched');

  // 分科 belongs to 分發
  await go(page, 'explore');
  await page.click('.pathseg [data-path="uac"]');
  ok(/分發要加考分科/.test(await page.locator('.ans').innerText()), 'this 模考 has no subject a 分科 can be estimated from: 分發 asks for them');
  await page.click('[data-act="astEdit"]');
  await page.waitForSelector('#scores [data-sc="ast"][aria-pressed="true"]');
  await page.click('#astCard [data-asrc="own"]');
  const typeAst = async (k, v) => { await page.fill(`[data-astv="${k}"]`, v); await page.waitForFunction(([x, y]) => (window.__app.st().ast || {})[x] === y, [k, v]); };
  await typeAst('歷', '45');
  await page.keyboard.press('Tab');
  ok((await page.evaluate(() => document.activeElement.dataset.astv)) === '地', 'typing one 分科 and moving on lands in the next box');
  await typeAst('地', '45');
  ok(/歷\s*45\s*地\s*45/.test(await page.locator('#scorePill').innerText()) && /分科成績/.test(await page.locator('#scorePill').innerText()), 'on 分發 the scores at the top are the 分科 ones');
  const ntu = await page.evaluate(() => window.__app.evaluateUac('0001'));
  ok(ntu && ntu.cut === 265.5 && ntu.total > 0, `臺大中文 judged against its 115 最低錄取 265.5 (you ${ntu && ntu.total})`);
  await typeAst('歷', '60');
  const after = await page.evaluate(() => window.__app.evaluateUac('0001').total);
  ok(Math.abs(after - ntu.total - 15 * 1.25) < 1e-6, `歷史 60 adds 15 × 1.25 (${ntu.total} → ${after})`);
  await go(page, 'explore');
  await page.click('[data-field="文史哲"]');
  await page.locator('.row .r-main').first().click();
  await page.waitForSelector('#detail[open]');
  ok(/^#u=/.test(new URL(page.url()).hash) && (await page.locator('#dMeta').innerText()).includes('分發入學') && /走申請/.test(await page.locator('#dVerdict').innerText()), 'a 分發 系組 opens its own page, one line to the 申請 one');
  await shut(page);
  await page.evaluate(() => { location.hash = '#path'; });
  await page.waitForSelector('#path .lane');
  ok((await page.locator('#path .lane').count()) === 2 && (await page.locator('.path-v').innerText()).length > 4, '哪條路適合我: both paths and one verdict');
  const pathSays = () => page.evaluate(() => { const v = document.querySelector('.path-v').innerText, heroes = [...document.querySelectorAll('#path .lane.hero h2')].map(x => x.innerText); return { slip: /分科是估的/.test(document.querySelector('#path').innerText), fits: heroes.length === 1 && (heroes[0] === '分發入學') === /值得拚/.test(v) }; });
  const typed = await pathSays();
  const estimated = await page.evaluate(() => { const st = window.__app.st(); window.__ast = [st.astSrc, st.src]; st.astSrc = 'link'; st.src = 'test'; window.__app.render(); }).then(pathSays);
  // Jay 12-31: "no way to view how the 分科 is converted": each number with where it comes from,
  // math too, whatever its 級分, and a tap takes a subject in or out
  const cardOf = s => page.evaluate(s => { const st = window.__app.st(); st.astPick = null; Object.assign(st.scores, s); window.__app.render(); return Object.fromEntries([...document.querySelectorAll('#astCard [data-astpick]')].map(b => [b.dataset.astpick, b.getAttribute('aria-pressed') === 'true' ? b.querySelector('.n').innerText : ''])); }, s);
  const was = await page.evaluate(() => ({ ...window.__app.st().scores }));
  // Jay 12-31: 分科 is "a score as well, … linked to 學測", not part of 哪條路: that page only opens it
  ok((await page.locator('#path #astCard').count()) === 0, '哪條路 has no 分科 editor');
  await page.click('#path .lane-s[data-ctx="ast"]');
  await page.waitForSelector('#ctxSheet[open] .srccard[data-asrc="link"][aria-pressed="true"]');
  ok((await page.locator('#ctxSheet .srccard[data-asrc="own"] .sgrid').innerText()).includes('60'), 'its scores open the sheet at 分科: 照學測估 in use, your own kept beside it');
  await page.click('#ctxSheet [data-ctxpane="test"]');
  ok((await page.locator('#ctxSheet[open] .srccard[data-src]').count()) > 0, '學測｜分科 switches inside the sheet');
  await page.click('#ctxSheet [data-ctxpane="ast"]');
  await page.click('#ctxSheet [data-act="astEdit"]');
  await page.waitForSelector('#astCard');
  const weak = await cardOf({ 國: '11', 英: '13', 數A: '', 數B: '3', 社: '12', 自: '' }), strong = await cardOf({ 數B: '12' });
  ok(/^約 \d+$/.test(weak.歷) && /^約 \d+$/.test(weak.數乙) && /^約 \d+$/.test(strong.數乙) && !('物' in weak), `分科 from 學測, math 考 by default too (${JSON.stringify([weak, strong])})`);
  const lanes = () => page.locator('#astRest .btn.primary').innerText();
  const n0 = await lanes();
  await page.click('#astCard [data-astpick="數乙"]');
  ok((await lanes()) !== n0 && (await page.locator('#astCard [data-astpick="數乙"]').getAttribute('aria-pressed')) === 'false', 'a tap takes 數乙 out and the 分發 count follows');
  await page.click('#astCard [data-act="astReset"]');
  ok((await lanes()) === n0, '改回自動 puts it back');
  await page.evaluate(s => { window.__app.st().scores = s; }, was);
  await page.evaluate(() => { [window.__app.st().astSrc, window.__app.st().src] = window.__ast; window.__app.render(); });
  await page.evaluate(() => { location.hash = '#path'; });
  await page.waitForSelector('#pathWhy');
  ok(typed.fits && estimated.fits, 'the blue card is the path the verdict names');
  ok(!typed.slip && estimated.slip, 'estimated 分科: it says how far the estimate can miss; your own numbers: it does not');
  await page.click('#pathWhy summary');
  await page.waitForSelector('#pathWhy .pw-rows li');
  const why = () => page.evaluate(() => ({ n: document.querySelectorAll('#pathWhy .pw-rows li').length, bars: [...document.querySelectorAll('#pathWhy .pw-bar b')].map(x => x.innerText), text: document.querySelector('#pathWhy').innerText }));
  const w0 = await why();
  await page.click('#pathWhy [data-pway="dn"]');
  const w1 = await why();
  ok(w0.n >= 1 && w1.n >= 2 && w0.bars.length === w0.n * 2 && w0.bars.every(x => !x.startsWith('−')) && w1.bars.every(x => !x.startsWith('+')), 'why they differ: each subject to its next 標, or 1 級分 less');
  ok(!/沒考(數學甲|物理|化學)|自然 .標/.test(w0.text), 'only the 標 of subjects you took are listed');
  await page.evaluate(() => { location.hash = '#scores'; });
  await page.click('#scores [data-sc="ast"]');
  await page.fill('[data-astv="歷"]', '');
  ok((await page.evaluate(() => window.__app.evaluateUac('0001').tier)) === '不符', 'not taking 歷史 → 臺大中文 (uses 歷史) is out');
  await page.click('#astOffer [data-act="astClear"]');
  await page.click('#astCard [data-asrc="link"]');
  // 分科 on its own: kept and shown without any 學測, and it says what 分發 still needs
  const alone = await page.evaluate(() => { const st = window.__app.st(), keep = [st.scores, st.src, st.ast, st.astSrc]; st.scores = Object.fromEntries(Object.keys(st.scores).map(k => [k, ''])); st.src = 'test'; st.ast = { 歷: '48', 地: '44' }; st.astSrc = 'own'; window.__app.render(); const r = [document.querySelector('#scorePill').innerText, document.querySelector('#astRest').innerText]; [st.scores, st.src, st.ast, st.astSrc] = keep; window.__app.render(); return r; });
  ok(/48/.test(alone[0]) && /分發也要算學測/.test(alone[1]), 'typed 分科 stand without 學測');
  await page.evaluate(() => { window.__app.st().f.path = 'app'; window.__app.render(); });

  // 試算 is on the 模考's own 級分 and 五標: unchanged, it gives exactly the current 落點
  await go(page, 'boost');
  await page.waitForSelector('#tryOut table');
  const rowsTry = await page.locator('#tryOut table tbody tr').allInnerTexts();
  ok(rowsTry.length === 2 && rowsTry[0].replace('現在', '') === rowsTry[1].replace('試算', '') && /這次/.test(await page.locator('#trySec .srow-v').first().innerText()), '試算 on the 模考 scale starts equal to the current 落點, with its 標');

  // 檢定 is judged on that 模考's own 五標: 翰林第三次 英文均標 is 6 (115 學測 均標 is 8)
  await page.click('#scorePill');
  await page.click('#ctxSheet [data-act="mfNew"]');
  await page.selectOption('#mfPreset', '第三次學測模擬考');
  for (const [k, v] of [['國', '12'], ['英', '6'], ['數B', '6'], ['社', '11'], ['自', '9']]) await page.fill(`[data-mf="${k}"]`, v);
  await page.click('[data-act="mfSave"]');
  await page.waitForSelector('#srcSec');
  const need = () => page.evaluate(() => window.__app.evaluate('007022').th.items.find(i => i.k === '英'));
  const it = await need();
  ok(it && it.need === 6 && it.mine === 6 && it.ok, `檢定 uses the 模考's 五標 (英文均標 ${it && it.need}, 模考 ${it && it.mine})`);
  await page.evaluate(() => { location.hash = '#d=007022'; });
  await page.waitForSelector('#detail[open]');
  const dd = await page.locator('#dBody').innerText();
  ok(dd.includes('翰林第三次') && /英文 均標\s*6 級分以上/.test(dd), 'and the 系 page says so');
  await shut(page);
  ok(/三模|第三次/.test(await page.locator('#scorePill').innerText()), 'the scores at the top name the 模考');
  await page.click('#scorePill');
  await page.click('#ctxSheet .srccard[data-src="test"]');
  ok((await page.evaluate(() => window.__app.st().src)) === 'test' && (await need()).need === 8, 'and switch back to 學測級分 and the 115 五標');
  await page.click('#scorePill');
  await page.click('#ctxSheet [data-tab="trend"]');
  await page.waitForSelector('#view-trend:not([hidden]) table');
  ok(/二模/.test(await page.locator('#trend').innerText()) && /三模/.test(await page.locator('#trend').innerText()), '模考進退步 compares the two');
  page.on('dialog', d => d.accept());
  for (const { id } of await page.evaluate(() => window.__app.st().mocks)) {
    await page.click('#scorePill');
    await page.click(`#ctxSheet .srccard[data-src="${id}"]`);
    await page.click('#scorePill');
    await page.click('#ctxSheet [data-act="ctxEdit"]');
    await page.click('[data-act="mfCancel"]');
    await page.click(`[data-mockdel="${id}"]`);
  }
  ok((await page.evaluate(() => window.__app.st().mocks.length)) === 0 && (await page.evaluate(() => window.__app.st().src)) === 'test', '模考 can be deleted (back to 學測級分)');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

// Every screen at the narrowest phones: nothing wider than the screen, no broken labels, no stranded characters.
for (const [label, width] of [['390', 390], ['320', 320]]) scenario(`every screen fits a ${label} phone`, async ok => {
  const { ctx, page, errors } = await newPage({ ...devices['iPhone 13'], viewport: { width, height: width === 390 ? 664 : 568 }, screen: { width, height: width === 390 ? 844 : 640 } });
  await page.goto(URL_);
  await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important; animation: none !important; }' });
  const look = async name => {
    await page.waitForTimeout(120);
    const bad = await page.evaluate(layoutIssues);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      bad.push(...(await page.evaluate(hardToRead)).map(x => `${theme} ${x}`));
    }
    ok(!bad.length, `${name}` + (bad.length ? ' — ' + bad.slice(0, 8).join(' | ') : ''));
  };
  await page.waitForSelector('.ob');
  await look('first open: 模考');
  await page.click('[data-ob="test"]');
  await look('first open: 學測');
  await page.evaluate(() => {
    const st = window.__app.st(), D = window.__app.D, law = D.depts.filter(d => d.g.includes('法政') && !d.cats.length).map(d => d.c);
    st.scores = { ...st.scores, 國: '12', 英: '13', 數A: '9', 數B: '10', 社: '12', 自: '10' };
    st.plan = law.slice(0, 6); st.fav = law.slice(0, 9);
  });
  await page.click('[data-act="obGo"]');
  await look('校系');
  await page.click('[data-field="法政"]');
  await look('a 學群');
  await page.click('#explore .topline [data-act="openFilters"]');
  await look('篩選');
  await page.click('#sheetDone');
  await page.locator('.row .r-main').first().click();
  await page.evaluate(() => document.querySelectorAll('#dBody .dfold').forEach(d => { d.open = true; }));
  await look('a 系');
  await shut(page);
  for (const [tab, wait] of [['plan', '#planList'], ['prep', '#prep .rmx'], ['exam', '#xBoost [data-act]'], ['boost', '#boost .gains'], ['path', '#path .lane'], ['scores', '#scorePanel'], ['trend', '#trend h1'], ['guide', '#guide h1']]) {
    await go(page, tab);
    await page.waitForSelector(wait);
    await look(tab);
  }
  await go(page, 'plan');
  await page.click('[data-act="planEdit"]');
  await look('志願, 調整');
  await page.evaluate(() => document.querySelector('#plan [data-act="reportOpen"]').click());
  await page.click('#rpScope [data-rgroup="法政"]');
  await page.waitForSelector('#rpPrev[aria-busy="false"] img');
  await look('完整報告');
  await page.click('#report [data-act="repClose"]');
  await page.click('#scorePill');
  await look('成績 sheet');
  await page.click('#ctxSheet [data-act="dlgClose"]');
  await page.click('#menuBtn');
  await look('⋯');
  await page.click('#menu [data-act="dlgClose"]');
  await go(page, 'explore');
  await page.click('.pathseg [data-path="uac"]');
  await look('校系, 分發');
  await page.click('[data-field="法政"]');
  await page.locator('.row .r-main').first().click();
  await look('a 分發 系組');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

scenario('dark mode', async ok => {
  const { ctx, page } = await newPage({ colorScheme: 'dark', viewport: { width: 1200, height: 800 } });
  await page.goto(URL_ + '#guide');
  await page.waitForSelector('#guide h1');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await bg();
  ok(dark === 'rgb(12, 13, 16)', 'dark follows the system ' + dark);
  await menu(page, '[data-theme="light"]');
  ok((await bg()) !== dark && (await page.locator('#menu').evaluate(d => d.open)), '外觀 switches to light, the menu stays');
  await ctx.close();
});

// What people saved with the five-tab version, whole: nothing lost, 「申請＋分發」 becomes 個人申請.
scenario('saved by the version before', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  const old = { v: 1, mockV: 3, ob: 1, scores: { 國: '12', 英: '11', 數A: '', 數B: '10', 社: '12', 自: '9', 聽: 'A' }, src: 'm1', theme: 'dark',
    mocks: [{ id: 'm1', n: '第三次學測模擬考', d: '2026-10-28', s: { 國: '11', 英: '10', 數A: '', 數B: '9', 社: '11', 自: '', 聽: '' }, std: null }, { id: 'm2', n: '示範模考', d: '2026-12-01', s: { 國: '12', 英: '10', 數A: '', 數B: '9', 社: '11', 自: '', 聽: '' }, std: null }],
    fav: ['001012', '001022', '001032'], plan: ['001022', '001012'], have: ['B', 'O'], hol: ['A', 'S'], ast: { 歷: '45', 數乙: 'e' },
    ex: { wrong: ['gsat-115-eng#1'], hist: {}, acc: { 英文: [3, 5] } },
    f: { path: 'both', list: 'all', groups: ['法政'], tiers: ['穩', '適中'], sort: 'select', q: '法律', own: 'pub', st2: ['satHeavy', 'noInterview'] } };
  await seed(page, old);
  await page.goto(URL_);
  await page.waitForSelector('.ans-n');
  const st = await page.evaluate(() => JSON.parse(JSON.stringify(window.__app.st())));
  ok(!(await page.locator('.ob').count()), 'someone with saved scores never sees the first question');
  ok(st.f.path === 'app' && (await page.locator('.pathseg [aria-pressed="true"]').innerText()) === '個人申請', '「申請＋分發」 opens as 個人申請');
  ok(JSON.stringify([st.scores, st.src, st.fav, st.plan, st.have, st.hol, st.ast]) === JSON.stringify([old.scores, old.src, old.fav, old.plan, old.have, old.hol, old.ast]) || JSON.stringify(st), 'scores, 候選, 志願, 學習歷程, 興趣 and 分科 are all there');
  ok(st.mocks.length === 2 && st.mocks.every((m, i) => m.id === old.mocks[i].id && m.s.國 === old.mocks[i].s.國) && st.ex.wrong.join() === 'gsat-115-eng#1' && st.ex.acc.英文.join() === '3,5' && st.theme === 'dark', 'so are the 模考, 錯題本 and 外觀');
  ok(st.f.sat === 'heavy' && st.f.own === 'pub' && JSON.stringify(st.f.st2) === '["noInterview"]', 'filters people set carry over: ' + JSON.stringify({ sat: st.f.sat, own: st.f.own, st2: st.f.st2 }));
  const chips = await page.locator('#activeFilters').innerText();
  ok(/公立/.test(chips) && /不用面試/.test(chips) && /50% 以上/.test(chips), 'and are shown, never silent');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

// Jay 12-08: "make orbit the only way to save progress that last more than a local": no transfer link, code or
// backup file; an old 換裝置 link brings nothing in and says to use the Orbit Pass.
scenario('only the Orbit Pass keeps data past this browser', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  const old = 'j' + Buffer.from(JSON.stringify({ v: 1, scores: { 國: '12' }, plan: ['001012', '001022', '001032'] })).toString('base64url');
  await page.goto(URL_ + '#import=' + old);
  await page.waitForFunction(() => document.querySelector('#toast')?.classList.contains('show'));
  const got = await page.evaluate(() => ({ p: window.__app.st().plan.length, g: window.__app.st().scores.國 || '', hash: location.hash, t: document.querySelector('#toast').textContent }));
  ok(got.p === 0 && got.g === '' && got.hash === '' && /Orbit Pass/.test(got.t), 'an old transfer link brings nothing in, is cleared and says to use the Orbit Pass: ' + JSON.stringify(got));
  await page.click('#menuBtn');
  const card = page.locator('#menu .orbit-pass');
  ok((await card.count()) === 1 && /登入/.test(await card.innerText()), 'the ⋯ menu leads with the Orbit Pass and 登入');
  ok(await card.locator('img').evaluate(i => i.complete && i.naturalWidth > 0), 'its Orbit Pass mark loads');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

// After the year's last date the first screen says the year is over (until the next year's data is in).
scenario('after the year is over', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  await seed(page, { v: 1, ob: 1, scores: SCORES });
  await page.clock.setFixedTime(new Date('2027-09-01T10:00:00+08:00'));
  await page.goto(URL_);
  await page.waitForSelector('.ans');
  ok(/116 學年度的申請和分發都結束了/.test(await page.locator('#explore').innerText()), '校系 says 116 is over');
  await page.clock.setFixedTime(new Date('2027-03-01T10:00:00+08:00'));
  await page.evaluate(() => window.__app.render());
  ok(!/都結束了/.test(await page.locator('#explore').innerText()) && /\d+ 天/.test(await page.locator('.ans button.fig').innerText()), 'and while it runs, the next date');
  ok(errors.length === 0, 'no console errors');
  await ctx.close();
});

scenario('storage blocked', async ok => {
  const { ctx, page, errors } = await newPage();
  await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
  await page.goto(URL_ + '#scores');
  await page.waitForSelector('#scorePanel [data-slider]');
  await setScores(page, { 國: 10 });
  ok((await scores(page)).國 === '10' && errors.length === 0, 'works when localStorage throws');
  await ctx.close();
});

scenario('模考 saved by an older version', async ok => {
  const { ctx, page, errors } = await newPage({ viewport: { width: 1280, height: 900 } });
  const lv = a => ({ 頂標: a[0], 前標: a[1], 均標: a[2], 後標: a[3], 底標: a[4] });
  // the old version prefilled a copy of the 115 學測 五標
  const T = { 國: lv([13, 12, 10, 9, 7]), 英: lv([13, 11, 8, 5, 3]), 數A: lv([12, 10, 8, 5, 4]), 數B: lv([11, 9, 5, 3, 2]), 社: lv([13, 12, 10, 8, 7]), 自: lv([13, 12, 9, 7, 5]) };
  const sc = { 國: '12', 英: '10', 數A: '', 數B: '8', 社: '13', 自: '', 聽: '' };
  await page.goto(URL_ + '#guide');
  await page.waitForFunction(() => window.__app);
  // (written from a page the app is not running on: a slow machine could have it save its own state over this one)
  const open = async state => { await page.goto(new URL('manifest.webmanifest', URL_).href); await page.evaluate(s => localStorage.setItem('apply116-v1', s), JSON.stringify(state)); await page.goto(URL_ + '#guide'); await page.waitForFunction(() => window.__app); return page.evaluate(() => Object.fromEntries(window.__app.st().mocks.map(m => [m.id, m.std]))); };
  const ms = await open({ v: 1, ob: 1, scores: { 國: '12', 英: '10', 數A: '', 數B: '8', 社: '13', 自: '' }, mocks: [
    { id: 'a', n: '第二次學測模擬考', d: '2026-09-02', s: { ...sc, 數A: '7' }, std: null },
    { id: 'b', n: '第三次學測模擬考', d: '2026-10-28', s: sc, std: { ...T, 國: lv([14, 13, 11, 9, 8]) } },
    { id: 'c', n: '三模', d: '2026-10-28', s: sc, std: T },
    { id: 'd', n: '中區三模', d: '2026-10-28', s: sc, std: null },
  ] });
  ok(ms.a && ms.a.國.均標 === 12, 'old 模考 without 五標 gets 翰林 9月北北基 五標');
  ok(ms.b.國.頂標 === 14 && ms.b.英.前標 === 9, 'a typed 五標 row is kept; copied 學測 rows become 翰林 10月北北基');
  ok(ms.c && ms.c.國.均標 === 11, '「三模」 is matched to 翰林 10月北北基');
  ok(ms.d === null, 'another exam (中區) never gets 翰林 五標');
  await page.click('#scorePill');
  ok((await page.locator('#ctxSheet .srccard[data-src]').count()) === 5, 'each is a card to switch to');
  // 沒考 on 學測級分 hides that subject in every 模考 too (第一、二次 數A、數B are one paper; many fill both)
  ok(!(await page.locator('#ctxSheet .srccards').innerText()).includes('數A'), 'a subject set to 沒考 is not listed for 模考 either');
  await page.click('#ctxSheet [data-tab="trend"]');
  ok(!(await page.locator('#trend table').first().innerText()).includes('數學A'), 'nor in 模考進退步');
  // saved after the 9月/10月 upgrade but before 7月全國 had every subject: only 數學 there, plus one typed row
  const m1 = { 國: '10', 英: '11', 數A: '', 數B: '7', 社: '12', 自: '', 聽: '' };
  const m3 = await open({ v: 1, ob: 1, mockV: 2, scores: sc, mocks: [
    { id: 'e', n: '第一次學測模擬考', d: '2026-07-29', s: m1, std: { 數A: lv([13, 11, 7, 4, 3]), 數B: lv([13, 11, 7, 4, 3]), 自: lv([15, 14, 13, 12, 11]) } },
    { id: 'f', n: '中區一模', d: '2026-07-29', s: m1, std: { 社: lv([13, 12, 10, 8, 7]) } },
  ] });
  ok(m3.e.國.均標 === 11 && m3.e.英.均標 === 7 && m3.e.社.均標 === 10 && m3.e.自.頂標 === 15, 'saved 第一次 gets 翰林 7月全國 國英社, keeps a typed 自然 row');
  ok(JSON.stringify(Object.keys(m3.f)) === '["社"]', 'another exam is not filled from 翰林');
  // 分科 saved before it was a score of its own: a list of estimates = what you take, any number = your own
  const astOf = async ast => { await open({ v: 1, ob: 1, mockV: 4, scores: sc, mocks: [], ast }); return page.evaluate(() => { const st = window.__app.st(); return [st.astSrc, st.ast, st.astPick && st.astPick.歷, st.astPick && st.astPick.地]; }); };
  const picks = JSON.stringify(await astOf({ 歷: 'e' })), typed = JSON.stringify(await astOf({ 歷: '45', 地: 'e' }));
  ok(picks === '["link",null,1,0]' && typed === '["own",{"歷":"45","地":"e"},null,null]', `old 分科 choices carry over (${picks} ${typed})`);
  // saved before 12月北北基 had its 五標; 第四次全模 was another paper on the same two days
  const m4 = await open({ v: 1, ob: 1, mockV: 3, scores: sc, mocks: [
    { id: 'g', n: '第四次學測模擬考', d: '2026-12-08', s: sc, std: null },
    { id: 'h', n: '四模', d: '2026-12-09', s: sc, std: { 英: lv([14, 12, 9, 6, 3]) } },
    { id: 'i', n: '第四次全模', d: '2026-12-08', s: sc, std: null },
    { id: 'j', n: '示範模考', d: '2026-12-08', s: sc, std: null },
    { id: 'k', n: '第三次學測模擬考', d: '2026-10-28', s: sc, std: { 國: lv([13, 12, 11, 9, 7]) } },
  ] });
  ok(m4.g.英.均標 === 8 && m4.g.數A.底標 === 2 && Object.keys(m4.g).length === 6, 'saved 第四次 without 五標 gets 翰林 12月北北基');
  ok(m4.h.英.頂標 === 14 && m4.h.數B.頂標 === 10, '「四模」 too, keeping the row typed by hand');
  ok(m4.i === null && m4.j === null, '第四次全模, or an unnamed exam on those days, gets none');
  ok(Object.keys(m4.k).join() === '國', 'and an earlier 模考 is left as it was');
  ok(errors.length === 0, 'no console errors after the upgrade' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
});

// Jay 12-08: the tool moved to jaypengx.com/apply/; the old address only forwards, nothing carried ("let it be fresh").
scenario('the old address forwards, fresh', async ok => {
  const ctx = await browser.newContext(devices['iPhone 13']);
  const page_ = readFileSync(join(root, 'dist', 'index.html'));
  await ctx.route(/^https?:/, r => {
    const u = new URL(r.request().url());
    if (u.host === 'jaypengx.github.io') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync(join(root, 'moved', 'index.html')) });
    if (u.host === 'jaypengx.com' && u.pathname === '/apply/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: page_ });
    // (The page's own files beside it: its data file, the service worker.)
    if (u.host === 'jaypengx.com' && /^\/apply\/(data\/[\w.-]+\.gz|sw\.js)$/.test(u.pathname)) return r.fulfill({ contentType: u.pathname.endsWith('.js') ? 'text/javascript' : 'application/gzip', body: readFileSync(join(root, 'dist', u.pathname.slice(7))) });
    return r.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    if (location.host === 'jaypengx.github.io' && !sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('apply116-v1', JSON.stringify({ v: 1, scores: { 國: '13', 英: '12' }, plan: ['001012', '001022'], fav: ['001032'] }));
    }
  });
  await page.goto('https://jaypengx.github.io/Apply-116/');
  await page.waitForURL(/^https:\/\/jaypengx\.com\/apply\/$/);
  await page.waitForFunction(() => window.__app);
  const got = await page.evaluate(() => ({ p: window.__app.st().plan.length, f: window.__app.st().fav.length, s: window.__app.st().scores.國 || '' }));
  ok(got.p === 0 && got.f === 0 && got.s === '', 'the old address sends you on with nothing carried: ' + JSON.stringify(got));
  // An old #moved= link (a forward cached from before) brings nothing in either, and is cleared.
  const old = 'j' + Buffer.from(JSON.stringify({ v: 1, plan: ['001012'] })).toString('base64url');
  await page.goto('https://jaypengx.com/apply/#moved=' + old);
  await page.waitForFunction(() => window.__app && location.hash === '');
  ok((await page.evaluate(() => window.__app.st().plan.length)) === 0 && !(await page.locator('#move[open]').count()), 'an old #moved= link imports nothing and asks nothing');
  // A 校系's link still opens that 校系.
  await page.goto('https://jaypengx.github.io/Apply-116/#d=001012');
  await page.waitForURL(/^https:\/\/jaypengx\.com\/apply\/#d=001012$/);
  await page.waitForSelector('#detail[open]');
  ok(true, 'a 校系 link at the old address opens that 校系 at the new one');
  ok(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();

});

scenario('考古題', async ok => {
  const { ctx, page, errors } = await newPage(devices['iPhone 13']);
  await page.goto(URL_ + '#exam');
  await page.waitForSelector('#exam [data-xsubj]');
  // the subject first, then its years: every paper is reachable, never all 67 at once
  const reach = await page.evaluate(() => {
    const ids = new Set(), each = [];
    for (const sj of [...document.querySelectorAll('#exam [data-xsubj]')].map(b => b.dataset.xsubj)) {
      document.querySelector(`#exam [data-xsubj="${sj}"]`).click();
      const now = [...document.querySelectorAll('#xPapers [data-xpaper]')].map(b => b.dataset.xpaper);
      each.push(now.length); now.forEach(x => ids.add(x));
    }
    return { all: ids.size, most: Math.max(...each), want: window.EXAM_INDEX.filter(p => p.subj !== "國寫").length };
  });
  ok(reach.all === reach.want && reach.want >= 50 && reach.most <= 6, `every paper is under its subject (國寫 needs a bigger screen: desk.mjs): ${JSON.stringify(reach)}`);
  // practice: choose, cross out, check
  await paper(page, 'gsat-115-eng');
  await page.click('#xMode [data-xact="practice"]');
  await page.waitForSelector('#exam .xo-b');
  await page.click('#exam .xo-x[data-xx="A"]');
  ok(await page.locator('#exam .xo.crossed').count() === 1, 'an option can be crossed out');
  await page.click('#exam .xo-b[data-xa="B"]');
  await page.click('#exam [data-xact="check"]');
  ok(/答對/.test(await page.locator('#exam .xv').innerText()), '115 英文 1 is B: 對答案 says so');
  // 文意選填: a blank answered from the shared word bank, marked in the passage
  await page.click('#exam [data-xact="grid"]');
  await page.click('#exam [data-xgo="21"]');
  ok(await page.locator('#exam .xo-b').count() === 10 && await page.locator('#exam u.cur').count() === 1, '文意選填 22: 10 shared choices and the blank marked in the passage');
  await page.click('#exam [data-xact="home"]');
  // 選填: the keypad fills the cells
  await paper(page, 'gsat-115-ma');
  await page.click('#xMode [data-xact="practice"]');
  await page.waitForSelector('#exam .xo-b, #exam .xc');
  await page.click('#exam [data-xact="grid"]');
  await page.click('#exam [data-xgo="12"]');
  await page.waitForSelector('#exam .xc');
  for (const k of ['9', '1', '0']) await page.click(`#exam [data-xkey="${k}"]`);
  await page.click('#exam [data-xact="check"]');
  ok(/答對/.test(await page.locator('#exam .xv').innerText()), '115 數學A 13 (選填 9、1、0) is graded right');
  ok(await page.locator('#exam math').count() > 0, 'formulas are MathML');
  await page.click('#exam [data-xact="home"]');
  // 模擬考 with 非選擇題: marked after 交卷, like the real one
  await page.check('#xOpen');
  await paper(page, 'gsat-115-eng');
  await page.click('#xMode [data-xact="full"]');
  await page.waitForSelector('#xTime');
  ok(/^(100|99):/.test(await page.locator('#xTime').innerText()), 'a mock exam counts down from the official 100 minutes');
  await page.click('#exam [data-xact="grid"]');
  const last = await page.locator('#exam .xgrid button').count();
  await page.click(`#exam [data-xgo="${last - 1}"]`);
  await page.waitForSelector('#xText');
  await page.fill('#xText', 'My essay.');
  ok((await page.locator('#exam [data-xact="grade"]').count()) === 0, '非選擇題: no AI 批改 while the mock exam runs');
  await page.fill('#xAi', '12');
  page.once('dialog', d => d.accept());
  await page.click('#exam [data-xact="submit"]');
  await page.waitForSelector('#exam .xres-big');
  ok(/／/.test(await page.locator('#exam .xres-big').innerText()) && await page.locator('#exam .xrt tbody tr').count() > 40, '交卷 shows the score and every question');
  ok((await page.evaluate(() => window.__app.st().ex.wrong.length)) > 0, 'wrong answers go to the 錯題本');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();

});

// Jay 12-08: "Remove copy for AI, if someone has an orbit account with AI access just port the AI in … make AI useful".
// Jay 12-30: "I log in to my orbit pass then the page just get stuck", "remind the user they can log in to orbit pass
// or they will be confused their data is lost".
scenario('signing in to the Orbit Pass: reminded where the data would be missed, and it comes back', async ok => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const host = 'http://localhost:4174';
  await ctx.route(/^https?:/, async r => {
    const u = new URL(r.request().url());
    if (u.origin !== host) return r.abort();
    // the Pass's frame: signed in at a tap, and hands back the data as the real one does
    if (u.pathname.startsWith('/Orbit-Core/connect/')) return r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><script>
      const tool = parent.orbitSide;
      window.orbitBridge = { async open() { tool.show(true); await tool.take(await tool.decode(parent.sessionStorage.getItem('pass'))); tool.said({ in: true, live: true, at: Date.now(), ai: '' }); tool.show(false); }, now() {} };
      tool.said({ in: false, live: true, at: 0, ai: '' }); tool.ready();
    <\/script>` });
    const f = join(root, 'dist', decodeURIComponent(u.pathname.replace(/^\/apply\//, '')) || 'index.html');
    try { return r.fulfill({ status: 200, path: f.endsWith('dist') ? join(f, 'index.html') : f }); } catch (e) { return r.fulfill({ status: 404 }); }
  });
  const page = await ctx.newPage();
  await page.goto(host + '/apply/index.html');
  await page.waitForSelector('#explore.ob-on .remind');
  ok(/以前用過/.test(await page.locator('.remind').innerText()) && (await page.locator('.remind [data-act="passLater"]').count()) === 0, 'a first visit asks who has been here before');
  // what the Pass holds, made by this page
  await page.evaluate(async () => { const st = window.__app.st(), was = JSON.stringify(st); Object.assign(st.scores, { 國: '12', 英: '11', 社: '13' }); st.plan = ['001012', '001022']; st.at = 5; sessionStorage.setItem('pass', await window.orbitSide.payload()); Object.assign(st, JSON.parse(was)); });
  await page.click('.remind [data-act="passOpen"]');
  await page.waitForFunction(() => !document.querySelector('#explore.ob-on') && document.querySelector('.ans-n'));
  ok((await page.evaluate(() => window.__app.st().plan.length)) === 2, 'signed in on a new device: the data is back and the first question is gone');
  ok((await page.locator('.remind').count()) === 0 && await page.evaluate(() => document.querySelector('.pass-frame').hidden), 'signed in: no reminder, nothing over the page');
  await page.click('[data-by="s"]');
  ok(await page.waitForSelector('[data-school]').then(() => true, () => false), 'and the page answers a tap');
  // signed out with data here: said on 校系 and 志願, put away once for both
  await page.evaluate(() => window.orbitSide.said({ in: false, live: true, at: 0, ai: '' }));
  ok(/只存在這個瀏覽器/.test(await page.locator('#xHead .remind').innerText()), 'signed out with data here: the reminder says where it is kept');
  await page.click('#bottomnav [data-tab="plan"]');
  ok((await page.locator('#plan .remind').count()) === 1, 'on 志願 too');
  await page.click('#plan [data-act="passLater"]');
  await page.click('#bottomnav [data-tab="explore"]');
  ok((await page.locator('.remind').count()) === 0, 'put away on one, gone from both');
  await ctx.close();
});

// A stand-in for the Pass's frame (Orbit-Core site/connect/: orbitBridge.ai asks the family's AI door).
scenario('Orbit AI: 非選擇題 marked, 升學顧問 answers, nothing copied out', async ok => {
  // (no service worker here: its script is fetched past the page's routes, and nothing listens at this host; online.mjs tests it on a real server)
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const host = 'http://localhost:4173';
  const STAND_IN = `<!doctype html><script>
    const tool = parent.orbitSide;
    const state = () => ({ in: !!parent.__in, live: true, at: Date.now(), ai: parent.__lock || '', aiWhy: parent.__lock ? '這個 Orbit Pass 沒有 Orbit AI' : '' });
    window.orbitBridge = {
      open() { parent.__in = true; parent.__opened = (parent.__opened || 0) + 1; tool.said(state()); },
      now() {},
      async ai(feature, input) {
        (parent.__calls = parent.__calls || []).push({ feature, input });
        if (feature === 'apply-grade') return { out: { score: input.pts / 2, pts: input.pts, points: [{ need: '主詞（昆蟲）', max: input.pts / 2, got: 0 }, { need: '對紅色不敏感', max: input.pts / 2, got: input.pts / 2 }], why: '原因對了，但沒寫出主詞。', fix: '寫出「昆蟲對紅色不敏感」。' } };
        const code = (input.facts.match(/（(\\d{6})）/) || [])[1];
        return { out: { answer: '你的第 1 個志願是邊緣，再加一個穩過的。', codes: code ? [code] : [] } };
      }
    };
    tool.said(state());
    tool.ready && tool.ready();
  <\/script>`;
  await ctx.route(/^https?:/, async r => {
    const u = new URL(r.request().url());
    if (u.origin !== host) return r.abort();
    if (u.pathname.startsWith('/Orbit-Core/connect/')) return r.fulfill({ status: 200, contentType: 'text/html', body: STAND_IN });
    const f = join(root, 'dist', decodeURIComponent(u.pathname.replace(/^\/apply\//, '')) || 'index.html');
    try { return r.fulfill({ status: 200, path: f.endsWith('dist') ? join(f, 'index.html') : f }); } catch (e) { return r.fulfill({ status: 404 }); }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('apply116-v1', JSON.stringify({ v: 1, scores: { 國: '13', 英: '12', 數B: '11', 社: '13' }, plan: ['001012', '001022'], ex: { open: true } })); } });
  await page.goto(host + '/apply/index.html#exam');
  await page.waitForSelector('#exam [data-xsubj]');
  await paper(page, 'ast-111-bio');
  await page.click('#xMode [data-xact="practice"]');
  await page.waitForSelector('#exam .xo-b, #exam #xText');
  await page.click('#exam [data-xact="grid"]');
  await page.locator('#exam .xgrid button').filter({ hasText: /^37$/ }).click();
  await page.waitForSelector('#xText');
  ok((await page.locator('#exam [data-xact="ai"], #exam [data-xact="copy"]').count()) === 0 && !/複製.*AI|貼給 AI/.test(await page.locator('#exam').innerText()), 'no copy-for-AI left on a 非選擇題');
  await page.fill('#xText', '因為對紅色不敏感。');
  await page.click('#exam [data-xact="grade"]');
  await page.waitForFunction(() => window.__opened === 1);
  ok(await page.evaluate(() => !(window.__calls || []).length), 'signed out: AI 批改 opens the Orbit Pass sign-in, nothing asked');
  await page.click('#exam [data-xact="grade"]');
  await page.waitForSelector('#exam .xai');
  const call = await page.evaluate(() => window.__calls[0]);
  ok(call.feature === 'apply-grade' && call.input.pts === 2 && call.input.answer === '因為對紅色不敏感。' && /第 37 題/.test(call.input.rubric) && /只寫原因得 1 分|沒有主詞/.test(call.input.rubric), 'signed in: the answer, the points and 大考中心’s whole 評分原則 go to Orbit AI');
  const card = await page.locator('#exam .xai').innerText();
  ok(/1\s*／2 分/.test(card) && /沒寫出主詞/.test(card) && /怎麼拿滿分/.test(card) && (await page.locator('#exam .xai li.lost').count()) === 1, 'the marking shows the score, the part lost, why and what full marks need');
  ok((await page.inputValue('#xAi')) === '1', 'and fills the score in');
  await page.evaluate(() => { window.__lock = 'level'; window.orbitSide.said({ in: true, live: true, at: Date.now(), ai: 'level', aiWhy: '這個 Orbit Pass 沒有 Orbit AI' }); window.__app.render(); });
  await page.click('#exam [data-xact="grade"]');
  await page.waitForFunction(() => document.querySelector('#toast')?.classList.contains('show'));
  ok(/沒有 Orbit AI/.test(await page.locator('#toast').innerText()) && (await page.evaluate(() => window.__calls.length)) === 1, 'a Pass without Orbit AI: a tap says why, nothing asked');
  await page.evaluate(() => { window.__lock = ''; window.orbitSide.said({ in: true, live: true, at: Date.now(), ai: '' }); });
  await page.click('#exam [data-xact="home"]');
  // 加到主畫面 only when asked: a browser without its own install prompt is told how
  await menu(page, '[data-act="install"]');
  ok(/加到主畫面|加入主畫面/.test(await page.locator('#toast').innerText()), '加到主畫面 in the ⋯ menu says how to add it (never asked unprompted)');
  await menu(page, '[data-act="advOpen"]');
  await page.waitForSelector('#advisor[open] .adv-starts');
  await page.click('#advisor [data-ask="幫我檢查 6 個志願"]');
  await page.waitForSelector('#advisor .adv-a');
  const ask = await page.evaluate(() => window.__calls[1]);
  ok(ask.feature === 'apply-ask' && /## 重點/.test(ask.input.facts) && /### 接下來/.test(ask.input.facts) && /## 成績/.test(ask.input.facts) && /001012/.test(ask.input.facts) && ask.input.facts.length <= 9000 && !/https?:\/\//.test(ask.input.facts) && /^\d{4}-\d{2}-\d{2}$/.test(ask.input.today), '升學顧問 reads the report with its 重點 and next steps (no links, within 9,000 characters) and today');
  ok(/邊緣/.test(await page.locator('#advisor .adv-a').innerText()) && (await page.locator('#advisor .adv-a [data-open]').count()) === 1, 'its answer shows, with the 校系 it names as a tap');
  await page.fill('#advQ', '那第 2 個呢？');
  await page.press('#advQ', 'Enter');
  await page.waitForFunction(() => window.__calls.length === 3 && document.querySelectorAll('#advisor .adv-a').length === 2);
  const follow = await page.evaluate(() => window.__calls[2].input.history);
  ok(follow.length === 2 && follow[0].role === 'user' && follow[1].role === 'model', 'a follow-up carries the chat so far');
  await page.click('#advisor .adv-a [data-open]');
  await page.waitForFunction(() => document.querySelector('#detail').open);
  ok(true, 'a 校系 in the answer opens its page');
  await page.evaluate(() => { document.querySelector('#detail').close(); document.querySelector('#advisor').close(); });
  // the report is for people now
  await go(page, 'plan');
  await page.click('#plan [data-act="reportOpen"]');
  await page.waitForSelector('#report .rp-text', { state: 'attached' });
  const rep = await page.locator('#report').innerText() + await page.inputValue('#report .rp-text');
  ok(!/ChatGPT|給 AI|貼給 AI/.test(rep) && (await page.locator('#report [data-rep="ai"]').count()) === 0, 'the 完整報告 has no AI prompt or AI wording');
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();

});

const only = process.env.ONLY || '';
const todo = SCENARIOS.filter(s => s.name.includes(only)), failed = [];
async function worker() {
  for (let s; (s = todo.shift());) {
    const lines = [], t0 = Date.now();
    const ok = (cond, msg) => { lines.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failed.push(`${s.name}: ${msg}`); };
    try { await s.run(ok); } catch (e) { ok(false, 'stopped: ' + String(e.message || e).split('\n').slice(0, 4).join(' ')); }
    console.log(`${s.name} (${((Date.now() - t0) / 1000).toFixed(1)}s)\n${lines.join('\n')}`);
  }
}
await Promise.all([1, 2, 3].map(worker));
await browser.close();
console.log(failed.length ? `\n${failed.length} check(s) failed\n${failed.map(x => '  ✗ ' + x).join('\n')}` : '\nall browser checks passed');
process.exit(failed.length ? 1 : 0);
