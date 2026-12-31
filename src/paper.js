/* 像真的考試: a whole paper as it is on the day. Two sheets on a desk: 大考中心's own printed 題本, page by page, written on
 * by hand, and the 答題卷 beside it (its bubbles, and the very boxes the 非選擇題 are written in), against the clock.
 * The run is the same one exam.js keeps (answers, clock, 交卷, score, 錯題本): this file only shows it another way. */
window.PaperUI = function (X) {
  'use strict';
  const { esc, icon, toast, save } = X;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** Room for two sheets of paper: an iPad or a computer, not a phone (either way up). */
  const fits = () => innerWidth >= 700 && innerHeight >= 560;
  const beside = () => innerWidth >= 960 && innerWidth > innerHeight;
  const sheets = {}, coming = {};
  let root = null, run = null, info = null, pagePad = null, boxPads = [], lock = null, z = { page: 1, sheet: 1 }, busyAll = null;
  const pref = () => { const e = X.ex(); if (!e.pen || typeof e.pen !== 'object') e.pen = {}; return e.pen; };
  const ink = window.Ink({ finger: () => !!pref().finger, onChange: wrote });

  // ---------------------------------------------------------------- the printed pages
  window.paperLoaded = d => { sheets[d.id] = d; (coming[d.id] || []).forEach(f => f(d)); delete coming[d.id]; };
  function load(id) {
    if (sheets[id]) return Promise.resolve(sheets[id]);
    return new Promise((res, rej) => {
      const first = !coming[id];
      (coming[id] = coming[id] || []).push(res);
      if (!first) return;
      const s = document.createElement('script');
      s.src = 'exams/pages/' + id + '.js';
      s.onerror = () => { delete coming[id]; s.remove(); rej(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  /** The printed question itself, for whoever marks it: from the end of the question before its passage to the next question, cut from
   *  its pages (at most 3 pictures, the nearest). */
  async function asked(d, q) {
    const p = await load(d.id), qs = d.qs || d.items.filter(x => x.k === 'q'), i = qs.findIndex(x => x.n === q.n), at = p && p.at[q.n];
    if (!at) return [];
    let j = i;
    while (j > 0 && q.g != null && qs[j - 1].g === q.g) j--;
    // (a passage prints above its first question: from where the one before starts, that one's own words with it)
    const from = q.g != null ? (j ? p.at[qs[j - 1].n] : [2, 0]) : at, next = qs[i + 1] && p.at[qs[i + 1].n];
    const end = next && next[0] === at[0] && next[1] > at[1] ? next[1] : 1, out = [];
    for (let n = Math.max(from[0], at[0] - 2); n <= at[0]; n++) {
      const im = await new Promise(done => { const x = new Image(); x.onload = () => done(x); x.onerror = () => done(null); x.src = `exams/pages/${d.id}-${n}.webp`; });
      if (!im) continue;
      const W = im.naturalWidth, H = im.naturalHeight, y0 = Math.max(0, (n === from[0] ? from[1] : 0) - .012) * H, y1 = Math.min(1, n === at[0] ? end + .004 : 1) * H;
      if (y1 - y0 < 30) continue;
      const c = document.createElement('canvas');
      c.width = W; c.height = Math.round(y1 - y0);
      c.getContext('2d').drawImage(im, 0, y0, W, y1 - y0, 0, 0, W, c.height);
      out.push({ mime_type: 'image/jpeg', data: c.toDataURL('image/jpeg', .8).split(',')[1] || '' });
    }
    return out;
  }
  /** 大考中心's own marking guide as printed, for the questions whose guide is formulas or a drawing: its pictures' addresses. */
  const guide = (id, n) => ((sheets[id] && sheets[id].guide && sheets[id].guide[n]) || []).map(([f, r]) => ['exams/pages/' + f, r]);
  const pageSrc = n => `exams/pages/${run.pid}-${n}.webp`;
  const pagesOf = n => Object.keys(info.at).filter(q => info.at[q][0] === n);

  // ---------------------------------------------------------------- opening and closing the desk
  const isOpen = () => !!root;
  /** Shows this run on the desk. review: marked, after 交卷. */
  function show(s, review) {
    if (!sheets[s.pid]) {
      load(s.pid).then(() => X.draw(), () => { X.leave(); toast('考卷載入失敗，請確認網路連線'); });
      return;
    }
    const again = root && run === s && root.dataset.review === String(!!review);
    if (again) { sync(); return; }
    close();
    run = s; info = sheets[s.pid];
    z = { page: 1, sheet: 1 };
    s.pg = Math.min(info.n, Math.max(1, s.pg || 1));
    root = document.createElement('div');
    root.id = 'desk';
    root.className = 'pd';
    root.dataset.review = !!review;
    ink.tool.is = 'pen'; ink.tool.color = review ? 'red' : 'black';
    root.dataset.big = 'page';
    root.dataset.side = 'page';
    root.style.cssText = X.look(X.paper(s).subj).css;
    root.innerHTML = frame(s, review);
    document.body.append(root);
    document.documentElement.classList.add('desk-on');
    if (ink.sawPen()) root.classList.add('has-pen');
    gestures($('#pdPage'), 'page');
    gestures($('#pdSheet'), 'sheet');
    bubbles();
    tools();
    ink.open(s.rid).then(() => {
      if (run !== s || !root) return;
      pagePad = ink.pad($('#pdPaper'), 'p' + s.pg, { cm: 21, locked: () => !!s.wait });
      boxPads = $$('.ps-box', root).map(b => ink.pad(b, b.dataset.box, { cm: +b.dataset.cm, locked: () => !!s.wait || review }));
      $$('.ps-wide', root).forEach(w => { w.scrollLeft = w.scrollWidth; });
    });
    // the other pages come in quietly, so a turn is at once (and the paper is all here without network)
    setTimeout(() => { if (run === s) for (let i = 1; i <= info.n; i++) new Image().src = pageSrc(i); }, 600);
    awake(!review);
    turn(s.pg, 0, true);
    sync();
  }
  function close() {
    if (!root) return;
    if (pagePad) pagePad.off();
    boxPads.forEach(p => p.off());
    pagePad = null; boxPads = [];
    root.remove(); root = null; run = null;
    document.documentElement.classList.remove('desk-on');
    awake(false);
  }
  /** The screen stays on while the clock runs. */
  async function awake(want) {
    if (!want) { if (lock) lock.release().catch(() => {}); lock = null; return; }
    try { lock = await navigator.wakeLock.request('screen'); if (!root) awake(false); } catch (e) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root && root.dataset.review === 'false') awake(true); });
  addEventListener('resize', () => { if (root && !fits()) X.draw(); });

  // ---------------------------------------------------------------- what it is made of
  const G = {
    pen: '<path d="M14.5 5.5 18.5 9.5M4 20l1-5L15.5 4.5a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L9 19z"/>',
    mark: '<path d="m9.5 14.5-3-3L15 3.8a1.5 1.5 0 0 1 2.1 0l3 3a1.5 1.5 0 0 1 0 2.1z"/><path d="M6.5 11.5 5 15.5l3.5 3.5 4-1.5M3 21h9"/>',
    rub: '<path d="M8 20h12M5.4 15.9l9.2-10.2a1.6 1.6 0 0 1 2.3-.1l3 2.9a1.6 1.6 0 0 1 0 2.2L11.5 20H8.4l-3-2.9a.9.9 0 0 1 0-1.2z"/><path d="m10 11 6 5.6"/>',
    undo: '<path d="M8 5 3.8 9.2 8 13.4"/><path d="M4 9.2h10a5.4 5.4 0 0 1 0 10.8h-3"/>',
    hand: '<path d="M9 11V5.2a1.6 1.6 0 0 1 3.2 0V10l5 1.1a2.4 2.4 0 0 1 1.9 2.7l-.7 4.3a3 3 0 0 1-3 2.4h-3a4 4 0 0 1-3.2-1.6l-3.7-5a1.5 1.5 0 0 1 2.2-2z"/>',
    swap: '<path d="M4 8h13M13.5 4.5 17 8l-3.5 3.5M20 16H7M10.5 12.5 7 16l3.5 3.5"/>',
    keys: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><path d="M7 10v.1M10.3 10v.1M13.7 10v.1M17 10v.1M8.5 14h7"/>',
  };
  const g = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${G[n]}</svg>`;
  const TICK = '<svg class="rk ok" viewBox="0 0 40 34" aria-hidden="true"><path d="M4 19c4 3 7 7 9 11C18 19 26 9 37 3"/></svg>', CROSS = '<svg class="rk no" viewBox="0 0 34 34" aria-hidden="true"><path d="M5 6c8 6 16 14 23 23M28 5C20 12 12 20 6 29"/></svg>';

  function frame(s, review) {
    const d = X.paper(s), mins = Math.round((s.dur || 0) / 60);
    return `<header class="pd-bar"><button class="icon-btn" type="button" data-xact="${review ? 'result' : 'home'}" aria-label="${review ? '回成績' : '離開'}">${icon('x')}</button>
        <b class="pd-t">${esc(s.title)}</b>
        <div class="segctl pd-seg" role="group" aria-label="看哪一張"><button type="button" data-pside="page">題本</button><button type="button" data-pside="sheet">答題卷</button></div>
        ${review ? `<span class="pd-score"><b>${s.got}</b>／${s.max}</span>` : `<span class="xr-time pd-time" id="xTime" role="timer"></span><button class="btn sm pd-in" type="button" data-xact="submit">交卷</button>`}</header>
      <div class="pd-desk">
        <section class="pd-page" id="pdPage" aria-label="題本"><div class="pd-z"><div class="pd-paper" id="pdPaper" style="aspect-ratio:1/${info.r}"><img id="pdImg" alt="" draggable="false"><div class="pd-marks" id="pdMarks"></div></div></div></section>
        <section class="pd-sheet" id="pdSheet" aria-label="答題卷"><div class="pd-z"><div class="ps">${review ? '<div class="ps-all" hidden></div>' : ''}${sheetHTML(s, d, review)}</div></div></section>
      </div>
      <div class="pd-tools" id="pdTools"></div>
      ${s.wait && !review ? `<div class="pd-start"><p>${mins} 分鐘・${d.qs.length} 題</p><button class="btn primary" type="button" data-pact="start">開始作答</button></div>` : ''}`;
  }
  const secHead = n => n.replace(/^第([壹貳參肆伍])部分[、，]?\s*/, '第$1部分　').replace(/選擇$/, '選擇（填）題');
  /** The 答題卷: rows of bubbles, and for a 非選擇題 the box it has on the real one. */
  function sheetHTML(s, d, review) {
    let out = '', rows = '', sec = -1;
    const flush = () => { if (rows) out += `<div class="ps-rows">${rows}</div>`; rows = ''; };
    for (const q of d.qs) {
      if (q.sec !== sec) {
        // the part's name, once, as on the real sheet (單選, 多選… are the 題本's own headings)
        const from = sec; sec = q.sec;
        for (let i = from + 1; i <= sec; i++) if (d.secs[i] && (d.secs[i].part || d.secs.length === 1)) { flush(); out += `<h3 class="ps-h">${esc(secHead(d.secs[i].name))}${d.secs[i].pts ? `<small>占 ${d.secs[i].pts} 分</small>` : ''}</h3>`; }
      }
      const no = `<button type="button" class="ps-n" data-pq="${esc(q.n)}" aria-label="第 ${esc(q.n)} 題，翻到那一頁">${esc(q.n)}</button>`;
      if (q.type === 'open') { flush(); out += openBox(s, d, q, no, review); continue; }
      if (q.type === 'fill') { q.cells.forEach((c, i) => { rows += `<div class="ps-r" data-r="${esc(q.n)}"><button type="button" class="ps-n" data-pq="${esc(q.n)}">${esc(c)}</button>${bub(q, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '±'], i)}</div>`; }); continue; }
      rows += `<div class="ps-r" data-r="${esc(q.n)}">${no}${bub(q, q.labels, -1)}</div>`;
    }
    flush();
    return out;
  }
  const bub = (q, ls, cell) => `<span class="ps-b" data-n="${ls.length}">${ls.map(l => `<button type="button" class="pb" data-pb="${esc(q.n)}" data-l="${esc(l)}" data-c="${cell}" aria-pressed="false"><small>${l === '-' ? '−' : esc(l)}</small><i></i></button>`).join('')}</span><span class="ps-v"></span>`;
  function openBox(s, d, q, no, review) {
    const bs = info.box[q.n] || [];
    return `<div class="ps-o" data-r="${esc(q.n)}"><div class="ps-oh">${no}<span>${X.ptsOf(q)} 分</span>${review ? '' : `<button type="button" class="ps-k" data-pkey="${esc(q.n)}" aria-pressed="false">${g('keys')}<span>打字</span></button>`}</div>
      <div class="ps-ink">${bs.map(([src, cm, r], i) => { const b = `<div class="ps-box" data-box="b${esc(q.n)}-${i}" data-q="${esc(q.n)}" data-cm="${cm}" style="aspect-ratio:1/${r}"><img src="exams/pages/${src}" alt="第 ${esc(q.n)} 題的作答區" draggable="false"></div>`; return cm > 25 ? `<div class="ps-wide">${b}</div>` : b; }).join('')}</div>
      <textarea class="ps-t" data-ptext="${esc(q.n)}" rows="5" aria-label="第 ${esc(q.n)} 題的作答" ${review ? 'readonly' : ''} hidden></textarea>
      <div class="ps-g"></div></div>`;
  }
  function tools() {
    const t = ink.tool, on = (k, c) => t.is === k && (!c || t.color === c);
    const touch = navigator.maxTouchPoints > 0 && !ink.sawPen();
    const review = root.dataset.review === 'true';
    $('#pdTools').innerHTML = `<div class="pt-g" role="group" aria-label="筆">
        ${(review ? ['red'] : ['black', 'blue']).map(c => `<button type="button" data-ptool="pen" data-c="${c}" aria-pressed="${on('pen', c)}" aria-label="${{ black: '黑筆', blue: '藍筆', red: '紅筆' }[c]}" class="pt-${c}">${g('pen')}</button>`).join('')}
        <button type="button" data-ptool="mark" aria-pressed="${on('mark')}" aria-label="螢光筆" class="pt-mark">${g('mark')}</button>
        <button type="button" data-ptool="rub" aria-pressed="${on('rub')}" aria-label="橡皮擦">${g('rub')}</button>
        <button type="button" data-pact="undo" aria-label="復原" ${ink.canUndo() ? '' : 'disabled'}>${g('undo')}</button>
        ${touch ? `<button type="button" data-pact="finger" aria-pressed="${!!pref().finger}" aria-label="用手指寫">${g('hand')}</button>` : ''}</div>
      <div class="pt-g pt-p" role="group" aria-label="頁"><button type="button" data-pturn="-1" aria-label="上一頁">${icon('back')}</button><span id="pdNo"></span><button type="button" data-pturn="1" aria-label="下一頁">${icon('chevR')}</button></div>
      <div class="pt-g pt-s"><button type="button" data-pact="swap" aria-label="放大另一張">${g('swap')}</button></div>`;
    pageNo();
  }

  // ---------------------------------------------------------------- what changes while you write
  function pageNo() {
    const n = $('#pdNo');
    if (!n) return;
    n.textContent = `${run.pg}/${info.n}`;
    $('[data-pturn="-1"]', root).disabled = run.pg <= 1 || !!run.wait;
    $('[data-pturn="1"]', root).disabled = run.pg >= info.n || !!run.wait;
  }
  function turn(n, dir, first) {
    if (n < 1 || n > info.n || run.wait && !first) return;
    run.pg = n;
    const img = $('#pdImg'), box = $('#pdPage');
    img.src = pageSrc(n);
    img.alt = `題本第 ${n} 頁`;
    if (pagePad) pagePad.swap('p' + n);
    if (!first) { box.scrollTop = 0; box.scrollLeft = 0; save(); }
    if (dir && !calm.matches) $('#pdPaper').animate([{ transform: `translateX(${dir * 46}px)`, opacity: .25 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.32,.72,0,1)' });
    pageNo();
    marks();
    const here = pagesOf(n);
    $$('.here', root).forEach(e => e.classList.remove('here'));
    $$('[data-r]', root).forEach(e => { if (here.includes(e.dataset.r)) e.classList.add('here'); });
    // the 答題卷 beside it comes along to this page's first question
    const at = beside() && here.length && $$('[data-r]', root).find(e => here.includes(e.dataset.r));
    if (at && !first) { const s = $('#pdSheet'); s.scrollTo({ top: s.scrollTop + at.getBoundingClientRect().top - s.getBoundingClientRect().top - 60, behavior: calm.matches ? 'auto' : 'smooth' }); }
  }
  function goTo(q) {
    const at = info.at[q];
    if (!at) return;
    side('page');
    if (at[0] !== run.pg) turn(at[0], at[0] > run.pg ? 1 : -1);
    const p = $('#pdPage');
    p.scrollTo({ top: Math.max(0, (at[1] || 0) * $('#pdPaper').offsetHeight - 40), behavior: 'auto' });
  }
  function side(k) { root.dataset.side = k; $$('[data-pside]', root).forEach(b => b.setAttribute('aria-pressed', b.dataset.pside === k)); }
  /** Bubbles, boxes, marks and scores as the run has them now. */
  function sync() {
    if (!root) return;
    const s = run, d = X.paper(s), review = root.dataset.review === 'true';
    side(root.dataset.side);
    for (const b of $$('.pb', root)) {
      const a = s.a[key(b.dataset.pb)], c = +b.dataset.c;
      const on = c >= 0 ? Array.isArray(a) && a[c] === b.dataset.l : Array.isArray(a) ? a.includes(b.dataset.l) : a === b.dataset.l;
      b.setAttribute('aria-pressed', on);
      if (review) {
        const q = q0(d, b.dataset.pb), right = q.ans === '＊' ? false : c >= 0 ? q.ans[c] === b.dataset.l : String(q.ans || '').includes(b.dataset.l);
        b.classList.toggle('right', right);
        b.disabled = true;
      }
    }
    for (const o of $$('.ps-o', root)) {
      const n = o.dataset.r, v = s.a[key(n)] && typeof s.a[key(n)] === 'object' ? s.a[key(n)] : {}, t = $('.ps-t', o), typing = !!v.kb;
      t.hidden = !typing; $('.ps-ink', o).hidden = typing;
      if (t !== document.activeElement) t.value = v.text || '';
      const k = $('.ps-k', o);
      if (k) { k.setAttribute('aria-pressed', typing); $('span', k).textContent = typing ? '手寫' : '打字'; }
      if (review) {
        const at = $('.ps-g', o), html = X.gradeUI(d, q0(d, n), v, v.ink && !ink.count(`b${n}-0`) && !ink.count(`b${n}-1`));
        if (at._h !== html) { at._h = html; at.innerHTML = html; }
      }
    }
    if (review) for (const r of $$('.ps-r', root)) {
      const q = q0(d, r.dataset.r), a = s.a[key(q.n)], v = $('.ps-v', r);
      if (q.type === 'fill' && r !== $(`.ps-r[data-r="${CSS.escape(String(q.n))}"]`, root)) continue;
      v.innerHTML = (X.isRight(q, a) || q.ans === '＊' ? TICK : CROSS) + (X.score(q, a) > 0 && !X.isRight(q, a) ? `<em>+${X.score(q, a)}</em>` : '');
    }
    const all = $('.ps-all', root);
    if (all) {
      const n = busyAll ? 1 : toGrade().length, html = n ? `<p><b>${busyAll || `${n} 題手寫還沒批改`}</b><span>Orbit AI 讀你寫的字，照大考中心的評分原則給分。</span></p>${busyAll ? '' : X.aiBtn('全部批改', 'data-pact="all"')}` : '';
      if (all._h !== html) { all._h = html; all.innerHTML = html; all.hidden = !n; }
    }
    const sc = $('.pd-score b', root);
    if (sc) { sc.textContent = s.got; sc.nextSibling.textContent = '／' + s.max; }
    marks();
  }
  /** The marker's red pen on the 題本, beside each question's number. */
  function marks() {
    const m = $('#pdMarks');
    if (!m || root.dataset.review !== 'true') return;
    const d = X.paper(run);
    m.innerHTML = pagesOf(run.pg).filter(n => info.at[n].length > 1).map(n => {
      const q = q0(d, n), a = run.a[key(n)], [, y, x] = info.at[n];
      const got = q.type === 'open' ? a && a.ai != null ? `<em>${a.ai}</em>` : '' : X.isRight(q, a) || q.ans === '＊' ? TICK : CROSS;
      return got ? `<span style="left:${((x > .1 ? x : .078) * 100).toFixed(1)}%;top:${(y * 100).toFixed(2)}%">${got}</span>` : '';
    }).join('');
  }
  const key = n => run.pid + '#' + n;
  const q0 = (d, n) => d.qs.find(q => String(q.n) === String(n));

  /** A bubble pressed: one answer where one is asked, any number where 多選. */
  function fill(b, only) {
    if (run.wait || run.done) return;
    const q = q0(X.paper(run), b.dataset.pb), k = key(q.n), l = b.dataset.l, c = +b.dataset.c, on = b.getAttribute('aria-pressed') === 'true';
    if (only != null && on === only) return;
    if (c >= 0) { const a = Array.isArray(run.a[k]) ? run.a[k].slice() : q.cells.map(() => ''); a[c] = on ? '' : l; run.a[k] = a; }
    else if (q.type === 'multi') { const a = new Set(run.a[k] || []); on ? a.delete(l) : a.add(l); run.a[k] = q.labels.filter(x => a.has(x)); }
    else run.a[k] = on ? '' : l;
    save();
    sync();
  }
  /** With a pen, a bubble is shaded or tapped: any stroke begun on it counts (a click would be lost when the pen moves). */
  function bubbles() {
    let at = null;
    const s = $('#pdSheet');
    s.addEventListener('pointerdown', e => {
      const b = e.pointerType === 'pen' && e.target.closest('.pb');
      if (!b || b.disabled) return;
      e.preventDefault();
      at = { b, x: e.clientX, y: e.clientY, far: 0 };
    });
    s.addEventListener('pointermove', e => { if (at && e.pointerType === 'pen') { at.far += Math.hypot(e.clientX - at.x, e.clientY - at.y); at.x = e.clientX; at.y = e.clientY; if (at.far > 10 && ink.tool.is !== 'rub') fill(at.b, true); } });
    const end = e => {
      if (!at || e.pointerType !== 'pen') return;
      const { b, far } = at;
      at = null;
      penClick = Date.now();
      // shading one that is already filled goes over it again; a tap, or the eraser, takes it away
      if (ink.tool.is === 'rub') fill(b, false); else if (far <= 10) fill(b);
    };
    s.addEventListener('pointerup', end);
    s.addEventListener('pointercancel', end);
  }
  let penClick = 0;
  /** Something was written or rubbed out. */
  function wrote(k, n) {
    if (!run) return;
    const m = /^b(.+)-\d$/.exec(k);
    if (m && !run.done) {
      const kk = key(m[1]), v = run.a[kk] && typeof run.a[kk] === 'object' ? run.a[kk] : {}, any = [0, 1].some(i => ink.count(`b${m[1]}-${i}`));
      if (!!v.ink !== any) { if (any) v.ink = 1; else delete v.ink; run.a[kk] = v; save(); }
    }
    const u = $('[data-pact="undo"]', root);
    if (u) u.disabled = !ink.canUndo();
    if (ink.sawPen() && !root.classList.contains('has-pen')) { root.classList.add('has-pen'); tools(); }
  }

  // ---------------------------------------------------------------- fingers: scroll, pinch, turn, undo
  function gestures(box, which) {
    const inner = $('.pd-z', box);
    let two = null, one = null;
    const mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)];
    const stylus = e => [...e.changedTouches].some(t => t.touchType === 'stylus') || ink.penDown();
    const inkable = e => !!e.target.closest('.pd-paper, .ps-box');
    box.addEventListener('touchstart', e => {
      if (e.target.closest('textarea')) return;
      const pen = stylus(e);
      // the pen writes and the hand rests: neither may move the paper
      if (ink.penDown() || pen && (inkable(e) || e.target.closest('.pb')) || !pen && ink.palm(e.changedTouches[0])) { if (e.cancelable) e.preventDefault(); one = null; return; }
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        ink.dropAll();
        const [x, y, d] = mid(e.touches), r = box.getBoundingClientRect();
        two = { x, y, d, z: z[which], t: Date.now(), moved: 0, px: (box.scrollLeft + x - r.left) / inner.offsetWidth, py: (box.scrollTop + y - r.top) / inner.offsetHeight };
        ink.hold();
        one = null;
      } else if (e.touches.length === 1) {
        const t = e.touches[0];
        one = { x: t.clientX, y: t.clientY, t: Date.now() };
        if (pref().finger && !ink.sawPen() && inkable(e) && e.cancelable) { e.preventDefault(); one = null; }
      }
    }, { passive: false });
    box.addEventListener('touchmove', e => {
      if (stylus(e) && (inkable(e) || e.target.closest('.pb'))) { if (e.cancelable) e.preventDefault(); return; }
      if (!two || e.touches.length < 2) return;
      if (e.cancelable) e.preventDefault();
      const [x, y, d] = mid(e.touches), r = box.getBoundingClientRect();
      two.moved = Math.max(two.moved, Math.abs(d - two.d), Math.hypot(x - two.x, y - two.y));
      z[which] = Math.min(4, Math.max(1, two.z * d / two.d));
      inner.style.setProperty('--z', z[which]);
      box.scrollLeft = two.px * inner.offsetWidth - (x - r.left);
      box.scrollTop = two.py * inner.offsetHeight - (y - r.top);
    }, { passive: false });
    const end = e => {
      if (two && e.touches.length < 2) {
        const quick = Date.now() - two.t < 280 && two.moved < 12;
        two = null;
        ink.sizeAll();
        if (quick && e.type === 'touchend') undo();
        return;
      }
      if (one && e.type === 'touchend' && which === 'page' && !e.touches.length) {
        const t = e.changedTouches[0], dx = t.clientX - one.x, dy = t.clientY - one.y;
        // a sideways flick turns the page, once the whole width is on the screen
        if (z.page < 1.02 && Date.now() - one.t < 600 && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turn(run.pg + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
      }
      one = null;
    };
    box.addEventListener('touchend', end);
    box.addEventListener('touchcancel', end);
    // (Safari's own page zoom, and a trackpad's pinch)
    box.addEventListener('gesturestart', e => e.preventDefault());
    box.addEventListener('wheel', e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = box.getBoundingClientRect(), px = (box.scrollLeft + e.clientX - r.left) / inner.offsetWidth, py = (box.scrollTop + e.clientY - r.top) / inner.offsetHeight;
      z[which] = Math.min(4, Math.max(1, z[which] * Math.exp(-e.deltaY / 200)));
      inner.style.setProperty('--z', z[which]);
      box.scrollLeft = px * inner.offsetWidth - (e.clientX - r.left);
      box.scrollTop = py * inner.offsetHeight - (e.clientY - r.top);
    }, { passive: false });
  }
  function undo() {
    const k = ink.undo();
    // what came back or went away on another page is shown there
    if (k && k[0] === 'p' && +k.slice(1) !== run.pg) turn(+k.slice(1), +k.slice(1) > run.pg ? 1 : -1);
    const u = $('[data-pact="undo"]', root);
    if (u) u.disabled = !ink.canUndo();
  }

  // ---------------------------------------------------------------- taps and keys
  function onClick(b) {
    const ds = b.dataset;
    if (ds.pb) { if (Date.now() - penClick > 400) fill(b); return true; }
    if (ds.pq) { goTo(ds.pq); return true; }
    if (ds.pside) { side(ds.pside); return true; }
    if (ds.pturn) { turn(run.pg + +ds.pturn, +ds.pturn); return true; }
    if (ds.ptool) { ink.tool.is = ds.ptool; if (ds.c) ink.tool.color = ds.c; tools(); return true; }
    if (ds.pkey) {
      const k = key(ds.pkey), v = run.a[k] && typeof run.a[k] === 'object' ? run.a[k] : {};
      if (v.kb) delete v.kb; else v.kb = 1;
      run.a[k] = v; save(); sync();
      const t = $(`[data-ptext="${CSS.escape(ds.pkey)}"]`, root);
      if (v.kb) t.focus();
      return true;
    }
    if (ds.pgrade) { X.grade(run, [run.pid, q0(X.paper(run), ds.pgrade).n]); return true; }
    if (ds.pact === 'all') { gradeAll(); return true; }
    const act = ds.pact;
    if (act === 'start') {
      delete run.wait;
      run.t0 = Date.now(); run.paused = 0; run.pauseAt = null;
      save();
      b.closest('.pd-start').remove();
      ink.wipeOthers(run.pid, run.rid);
      X.tick(); pageNo(); turn(Math.min(2, info.n), 1);
      return true;
    }
    if (act === 'undo') { undo(); return true; }
    if (act === 'finger') { pref().finger = pref().finger ? 0 : 1; save(); tools(); toast(pref().finger ? '手指可以寫字了，兩指捲動' : '手指用來捲動和翻頁'); return true; }
    if (act === 'swap') { root.dataset.big = root.dataset.big === 'page' ? 'sheet' : 'page'; return true; }
    return false;
  }
  function onInput(t) {
    if (t.dataset.ptext) {
      const k = key(t.dataset.ptext), v = run.a[k] && typeof run.a[k] === 'object' ? run.a[k] : {};
      v.text = t.value; run.a[k] = v; save();
      return true;
    }
    if (t.dataset.pai) {
      const k = key(t.dataset.pai), v = run.a[k] && typeof run.a[k] === 'object' ? run.a[k] : {}, q = q0(X.paper(run), t.dataset.pai);
      v.ai = t.value === '' ? null : Math.max(0, Math.min(q.pts, +t.value)); run.a[k] = v;
      X.recount(run); sync();
      return true;
    }
    return false;
  }
  /** Every written answer without a score yet, one after another. */
  const toGrade = () => X.paper(run).qs.filter(q => { const v = q.type === 'open' && run.a[key(q.n)]; return v && v.ai == null && (v.text || v.ink && [0, 1].some(i => ink.count(`b${q.n}-${i}`))); });
  async function gradeAll() {
    const s = run, l = toGrade();
    for (let i = 0; i < l.length && run === s; i++) {
      busyAll = `批改中 ${i + 1}／${l.length}`; sync();
      if (!(await X.grade(s, [s.pid, l[i].n]))) break;
    }
    busyAll = null; sync();
  }
  function onKey(e) {
    if (/^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return false;
    if ((e.metaKey || e.ctrlKey) && e.key === 'z') { undo(); return true; }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === '/') return true;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { turn(run.pg + 1, 1); return true; }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { turn(run.pg - 1, -1); return true; }
    return false;
  }

  /** Opens on a marked question. */
  const at = n => { if (root && n != null) goTo(n); };
  /** What was written by hand for a 非選擇題, as pictures (Orbit AI reads them), at most three. */
  async function pictures(s, n) {
    await load(s.pid); await ink.open(s.rid);
    const out = [];
    for (const [i, [src, cm, r]] of (sheets[s.pid].box[n] || []).entries()) out.push(...await ink.pictures(`b${n}-${i}`, 'exams/pages/' + src, r, cm > 25 ? 2 : 1));
    return out.slice(0, 3);
  }
  return { asked, guide, has: id => !!sheets[id], fits, isOpen, show, close, sync, goTo: at, load, onClick, onInput, onKey, pictures, keep: s => ink.keepRun(s.rid, JSON.parse(JSON.stringify(s))), last: id => ink.lastRun(id), side, contains: e => !!root && root.contains(e) };
};
