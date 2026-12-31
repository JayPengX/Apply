/* Writing by hand (像真的考試): strokes on a sheet of paper, with Apple Pencil, a finger or a mouse.
 * A stroke is kept as points (parts of the sheet's width, so it is drawn sharp at any size), on this device only
 * (IndexedDB): it is far too big for the Orbit Pass. */
window.Ink = function (ctx) {
  'use strict';
  const { onChange, finger } = ctx;
  const U = 10000;                       // the sheet's width in a stroke's units
  const DB = 'apply-ink', AREA = 11e6;   // iPad: a canvas past ~16 million pixels draws nothing
  const PEN = { black: '#15181f', blue: '#1f46c8', red: '#d3222a', mark: '#ffe14a' };
  const tool = { is: 'pen', color: 'black' };
  const mem = new Map();                 // key → strokes
  const pads = new Set();
  let undoStack = [], penAt = 0, sawPen = false, run = '';

  // ---------------------------------------------------------------- kept on the device
  let dbP = null;
  const db = () => dbP || (dbP = new Promise(done => {
    try {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => q.result.createObjectStore('ink');
      q.onsuccess = () => done(q.result);
      q.onerror = q.onblocked = () => done(null);
    } catch (e) { done(null); }
  }));
  const tx = async (mode, f) => {
    const d = await db();
    if (!d) return null;
    return new Promise(done => {
      try {
        const t = d.transaction('ink', mode), r = f(t.objectStore('ink'));
        t.oncomplete = () => done(r && r.result);
        t.onerror = t.onabort = () => done(null);
      } catch (e) { done(null); }
    });
  };
  const store = key => { const k = run + '|' + key, v = mem.get(key) || []; return tx('readwrite', s => (v.length ? s.put(v, k) : s.delete(k))); };
  const range = id => IDBKeyRange.bound(id + '|', id + '|\uffff');
  /** Everything written in one run of a paper, read in once; from then on it is in memory. */
  async function open(id) {
    if (run === id) return;
    run = id; mem.clear(); undoStack = [];
    const [keys, vals] = [await tx('readonly', s => s.getAllKeys(range(id))), await tx('readonly', s => s.getAll(range(id)))];
    if (run !== id || !keys || !vals) return;
    keys.forEach((k, i) => { const key = String(k).slice(id.length + 1); if (key[0] !== '!' && !mem.has(key)) mem.set(key, vals[i]); });
  }
  // (a run's name is its paper's and a mark of its own, 'gsat-115-ma:k3j9x': one written copy of each paper is kept)
  const all = pid => IDBKeyRange.bound(pid + ':', pid + ':\uffff');
  async function wipeOthers(pid, id) {
    const keys = await tx('readonly', s => s.getAllKeys(all(pid)));
    return keys && tx('readwrite', s => { keys.filter(k => !String(k).startsWith(id + '|')).forEach(k => s.delete(k)); });
  }
  /** A finished run's answers, beside what was written (key '!run'): 看上次寫的. */
  const keepRun = (id, v) => tx('readwrite', s => s.put(v, id + '|!run'));
  async function lastRun(pid) {
    const keys = await tx('readonly', s => s.getAllKeys(all(pid))), k = (keys || []).find(x => String(x).endsWith('|!run'));
    return k ? tx('readonly', s => s.get(k)) : null;
  }

  // ---------------------------------------------------------------- drawing
  const wide = (st, p) => st.w * (st.t === 'mark' ? 1 : .55 + .9 * p);
  /** A stroke's piece from its i-th point: a curve between the middles of the points, as wide as the pen was pressed. */
  function piece(g, st, i, k) {
    const p = st.p, at = j => [p[j * 3] * k, p[j * 3 + 1] * k, p[j * 3 + 2] / 100];
    const b = at(i), a = i ? at(i - 1) : b, z = i > 1 ? at(i - 2) : a;
    g.beginPath();
    g.lineWidth = Math.max(.6, wide(st, (a[2] + b[2]) / 2) * k);
    g.moveTo((z[0] + a[0]) / 2, (z[1] + a[1]) / 2);
    if (i) g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    else g.lineTo(b[0] + .01, b[1]);
    g.stroke();
  }
  function tail(g, st, k) {
    const n = st.p.length / 3;
    if (n < 2) return;
    const p = st.p, a = n - 2, b = n - 1;
    g.beginPath();
    g.lineWidth = Math.max(.6, wide(st, p[b * 3 + 2] / 100) * k);
    g.moveTo((p[a * 3] + p[b * 3]) / 2 * k, (p[a * 3 + 1] + p[b * 3 + 1]) / 2 * k);
    g.lineTo(p[b * 3] * k, p[b * 3 + 1] * k);
    g.stroke();
  }
  function pen(g, st) { g.strokeStyle = PEN[st.c] || PEN.black; g.lineCap = g.lineJoin = 'round'; }
  function whole(g, st, k) { pen(g, st); for (let i = 0; i < st.p.length / 3; i++) piece(g, st, i, k); tail(g, st, k); }

  // ---------------------------------------------------------------- a sheet to write on
  /** el: the sheet (positioned). key: which sheet. Its canvases lie over what is printed; a highlighter's under the ink. */
  function pad(el, key, more = {}) {
    const mk = c => { const v = document.createElement('canvas'); v.className = 'ink ' + c; v.setAttribute('aria-hidden', 'true'); return v; };
    const under = mk('ink-mark'), over = mk('ink-pen');
    el.append(under, over);
    const gs = { mark: under.getContext('2d'), pen: over.getContext('2d') };
    let k = 0, live = null, rub = null, box = null;
    const list = () => mem.get(key) || [];
    const self = { key, el, draw, size, off, swap: to => { key = self.key = to; draw(); } };
    function size() {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const s = Math.min(Math.min(window.devicePixelRatio || 1, 2.5), Math.sqrt(AREA / (w * h)));
      const W = Math.round(w * s), H = Math.round(h * s);
      if (over.width === W && over.height === H) return;
      for (const c of [under, over]) { c.width = W; c.height = H; }
      k = W / U;
      draw();
    }
    function draw() {
      for (const t of ['mark', 'pen']) {
        gs[t].clearRect(0, 0, over.width, over.height);
        for (const st of list()) if ((st.t === 'mark') === (t === 'mark')) whole(gs[t], st, k);
      }
    }
    const at = e => { const f = U / box.width; return [Math.round((e.clientX - box.left) * f), Math.round((e.clientY - box.top) * f)]; };
    const press = e => (e.pointerType === 'pen' ? Math.round(Math.max(.05, e.pressure || .5) * 100) : 50);
    const each = e => { const c = e.getCoalescedEvents ? e.getCoalescedEvents() : []; return c.length ? c : [e]; };
    function add(e) {
      const [x, y] = at(e), p = live.p, n = p.length;
      // (points closer than a hair are one point)
      if (n && Math.abs(p[n - 3] - x) + Math.abs(p[n - 2] - y) < 6) return;
      p.push(x, y, n > 2 ? Math.round((p[n - 1] * 2 + press(e)) / 3) : press(e));
      piece(gs[live.t], live, p.length / 3 - 1, k);
    }
    /** The strokes under the eraser go whole, as a real correction does. */
    function rubAt(e) {
      const [x, y] = at(e), r = 14 * U / box.width, l = list();
      const hit = st => { const p = st.p, rr = r + st.w / 2; for (let i = 0; i < p.length; i += 3) { const j = i + 3 < p.length ? i + 3 : i, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], t = dx || dy ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / (dx * dx + dy * dy))) : 0; if (Math.hypot(p[i] + t * dx - x, p[i + 1] + t * dy - y) < rr) return true; } return false; };
      const gone = l.filter(hit);
      if (!gone.length) return;
      rub.push(...gone);
      mem.set(key, l.filter(st => !gone.includes(st)));
      draw();
    }
    const writes = e => (e.pointerType === 'pen' || e.pointerType === 'mouse' && e.button === 0 || e.pointerType === 'touch' && finger() && !sawPen);
    function down(e) {
      if (e.pointerType === 'pen') { sawPen = true; penAt = Date.now(); }
      if (!writes(e) || more.locked && more.locked() || live || rub) return;
      e.preventDefault();
      box = el.getBoundingClientRect();
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* a pointer already gone */ }
      // a pen's own eraser end or side button rubs out, whatever is picked
      if (tool.is === 'rub' || e.buttons & 32 || e.pointerType === 'pen' && e.buttons & 2) { rub = []; rub.id = e.pointerId; rubAt(e); return; }
      const t = tool.is === 'mark' ? 'mark' : 'pen';
      live = { t, c: t === 'mark' ? 'mark' : tool.color, w: Math.round((t === 'mark' ? .46 : .068) * U / (more.cm || 21)), p: [] };
      Object.defineProperty(live, 'id', { value: e.pointerId, enumerable: false });
      pen(gs[t], live);
      add(e);
    }
    function move(e) {
      if (e.pointerType === 'pen') penAt = Date.now();
      if (live && live.id === e.pointerId) each(e).forEach(add);
      else if (rub && rub.id === e.pointerId) each(e).forEach(rubAt);
    }
    function up(e) {
      if (e.pointerType === 'pen') penAt = Date.now();
      if (live && live.id === e.pointerId) {
        const st = live; live = null;
        // (a second finger turned it into a pinch: what the first one began is not writing)
        if (e.type === 'pointercancel' && e.pointerType === 'touch') { draw(); return; }
        tail(gs[st.t], st, k);
        mem.set(key, [...list(), { t: st.t, c: st.c, w: st.w, p: st.p }]);
        did({ key, add: [mem.get(key).at(-1)], del: [] });
      } else if (rub && rub.id === e.pointerId) { const del = [...rub]; rub = null; if (del.length) did({ key, add: [], del }); }
    }
    const drop = () => { if (live) { live = null; draw(); } };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    const ro = new ResizeObserver(() => { if (!self.hold) size(); });
    ro.observe(el);
    function off() { ro.disconnect(); pads.delete(self); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); under.remove(); over.remove(); under.width = over.width = 0; }
    self.drop = drop;
    pads.add(self);
    size();
    return self;
  }
  function did(op, silent) {
    if (!silent) { undoStack.push(op); if (undoStack.length > 200) undoStack.shift(); }
    store(op.key);
    onChange(op.key, (mem.get(op.key) || []).length);
  }
  function undo() {
    const op = undoStack.pop();
    if (!op) return null;
    const l = (mem.get(op.key) || []).filter(st => !op.add.includes(st));
    mem.set(op.key, [...l, ...op.del]);
    pads.forEach(p => { if (p.key === op.key) p.draw(); });
    did(op, true);
    return op.key;
  }
  /** While a pen writes (and a moment after), a touch is the hand resting on the paper. */
  const palm = t => Date.now() - penAt < 500 || !!t && Math.max(t.radiusX || 0, t.radiusY || 0) > 42;
  const penDown = () => Date.now() - penAt < 60;

  /** What is written on a sheet as pictures for the marker, over its printed boxes, cut to what is written.
   *  parts 2: a sheet too wide for one picture (國寫), its right half first, as it is read. */
  async function pictures(key, src, ratio, parts = 1) {
    const l = (mem.get(key) || []).filter(st => st.t !== 'mark');
    if (!l.length) return [];
    let top = 1e9, end = 0, left = 1e9;
    for (const st of l) for (let i = 0; i < st.p.length; i += 3) { top = Math.min(top, st.p[i + 1]); end = Math.max(end, st.p[i + 1]); left = Math.min(left, st.p[i]); }
    const H = ratio * U, pad = 500;
    top = parts > 1 || top < 1500 ? 0 : Math.max(0, top - pad); end = parts > 1 ? H : Math.min(H, end + pad);
    const im = await new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });
    const out = [], span = U / parts;
    for (let n = parts - 1; n >= 0; n--) {
      const x0 = n * span;
      if (parts > 1 && left > x0 + span) break;
      const W = 1300, kk = W / span, c = document.createElement('canvas');
      c.width = W; c.height = Math.max(40, Math.round((end - top) * kk));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.translate(-x0 * kk, -top * kk);
      if (im) { g.globalAlpha = .75; g.drawImage(im, 0, 0, U * kk, H * kk); g.globalAlpha = 1; }
      l.forEach(st => whole(g, st, kk));
      out.push({ mime_type: 'image/jpeg', data: c.toDataURL('image/jpeg', .82).split(',')[1] || '' });
    }
    return out;
  }
  return { tool, pad, open, wipeOthers, undo, palm, penDown, pictures, keepRun, lastRun, sawPen: () => sawPen, count: key => (mem.get(key) || []).length, canUndo: () => undoStack.length > 0, strokes: key => mem.get(key) || [], sizeAll: () => pads.forEach(p => { p.hold = false; p.size(); }), hold: () => pads.forEach(p => { p.hold = true; }), dropAll: () => pads.forEach(p => p.drop()) };
};
