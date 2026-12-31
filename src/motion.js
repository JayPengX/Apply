/* Motion: what moves when something changes, in one place. The page is already right when any of this starts: a tap is
 * looked at before (where things were) and just before the next paint (where they are), and the difference is played.
 * Nothing waits for it, nothing is read from it, and with 減少動態效果 on nothing here runs. */
window.Motion = (function () {
  'use strict';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const on = () => !calm.matches && !document.hidden && !!Element.prototype.animate;
  const EASE = 'cubic-bezier(.32,.72,0,1)', SPRING = 'cubic-bezier(.35,.8,0,1.15)'; // (Orbit's own curves, as the kit's)
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const play = (el, frames, duration, more) => { try { return el.animate(frames, { duration, easing: EASE, ...more }); } catch (e) { return null; } };
  const near = r => r.width > 0 && r.bottom > -80 && r.top < innerHeight + 80;
  const ITEMS = '.flds > li, .row, .slots > li, .xt, .gi, .srccard, .pw-rows > li', BARS = '.fbar i, .pw-bar i, .tierbar';
  const keyOf = el => {
    const d = [el, ...el.querySelectorAll('[data-code],[data-field],[data-school],[data-src]')].map(x => x.dataset).find(x => x.code || x.field || x.school || x.src || x.subj);
    return d ? el.className.split(' ')[0] + '|' + (d.code || d.field || d.school || d.src || d.subj) : '';
  };
  const groupKey = g => (g.closest('.view, dialog') || document.body).id + '|' + (g.id || g.getAttribute('aria-label') || g.getAttribute('aria-labelledby'));
  const barKey = (b, i) => { const at = b.closest(ITEMS); return (at ? keyOf(at) : (b.closest('.view') || {}).id + i) + '|' + b.parentElement.className; };
  let place = () => '', before = null, queued = false;
  const ticked = {};

  /** Where things are now. */
  function look() {
    const s = { place: place(), on: new Map(), at: new Map(), bar: new Map(), title: '' };
    $$('.segctl, #tabs, #bottomnav').forEach(g => {
      const b = g.querySelector('[aria-pressed="true"], [aria-current="page"]');
      const r = b && b.getBoundingClientRect();
      if (r && r.width) s.on.set(groupKey(g), { b, r, box: g.getBoundingClientRect() });
    });
    $$('.view:not([hidden]) :is(' + ITEMS + '), dialog[open] .srccard').forEach(el => {
      const r = el.getBoundingClientRect(), k = near(r) && keyOf(el);
      if (k) s.at.set(k, { el, r, top: r.top + scrollY });
    });
    $$('.view:not([hidden]) :is(' + BARS + ')').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (near(r)) s.bar.set(barKey(el, i), { el, w: r.width });
    });
    const d = document.querySelector('#detail[open] #dTitle');
    s.title = d ? d.textContent : '';
    return s;
  }
  /** Before a tap (or a way back) changes the page: remember it, and play the difference before the next paint. */
  function watch() {
    if (queued || !on()) return;
    before = look();
    queued = true;
    requestAnimationFrame(() => { queued = false; const a = before; before = null; if (on()) differ(a, look()); });
  }
  function differ(a, z) {
    // a switch's knob glides from the old choice to the new one
    z.on.forEach((n, k) => {
      const o = a.on.get(k);
      if (!o) return;
      const l = (o.r.left - o.box.left) - (n.r.left - n.box.left), r = (n.r.right - n.box.left) - (o.r.right - o.box.left);
      if (Math.abs(l) < 1 && Math.abs(r) < 1) return;
      const nav = n.b.classList.contains('bnav');
      play(n.b, nav ? [{ transform: `translateX(${l}px)` }, { transform: 'none' }] : [{ left: l + 'px', right: r + 'px' }, { left: '0px', right: '0px' }], 340, { pseudoElement: '::before', easing: SPRING });
    });
    if (a.place !== z.place) { enter(z, a.place, z.place, a); return; }
    // the same page: what stayed glides to its new place, what is new fades in, a bar moves to its new length
    const typing = document.activeElement && document.activeElement.matches('input');
    let fresh = 0;
    z.at.forEach((n, k) => {
      const o = a.at.get(k);
      if (o) {
        const x = o.r.left - n.r.left, y = o.top - n.top;
        if (Math.abs(x) > 1 || Math.abs(y) > 1) play(n.el, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], 380);
      } else if (a.at.size && !typing) play(n.el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 260, { delay: Math.min(fresh++, 12) * 18, fill: 'backwards' });
    });
    bars(z, a);
    tick();
    if (z.title && a.title && a.title !== z.title) $$('#dBody > *').forEach(el => play(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 260));
  }
  function bars(z, a) {
    z.bar.forEach((n, k) => {
      const o = a && a.bar.get(k), from = o ? o.w : 0;
      if (!n.w || Math.abs(from - n.w) < 1) return;
      if (n.el.classList.contains('tierbar')) {
        if (!o) play(n.el, [{ clipPath: 'inset(0 100% 0 0 round 999px)' }, { clipPath: 'inset(0 0 0 0 round 999px)' }], 620);
        return;
      }
      play(n.el, [{ transform: `scaleX(${(from / n.w).toFixed(3)})`, transformOrigin: '0 50%' }, { transform: 'none', transformOrigin: '0 50%' }], 520, { delay: o ? 0 : 60, fill: 'backwards' });
    });
  }
  /** Another page: a level deeper comes from the right, the way back from the left, a tab or another list rises. */
  function enter(z, from, to, a) {
    const [tabA, inA, dA] = from.split('|'), [tabB, inB, dB] = to.split('|'), way = Math.sign((+dB || 0) - (+dA || 0));
    // Only what this change drew is moved, never the page that holds it: the page outlives the change, and a Chrome of 2024
    // then keeps it as it was under the last sheet, so nothing on it could be tapped (12-31, GitHub's test found it).
    const off = way && (tabA !== tabB || inA !== inB) ? `translateX(${way * 28}px)` : 'translateY(14px)';
    $$('.view:not([hidden]) :is(.fhead, .hero)').forEach(el => play(el, [{ opacity: 0, transform: off }, { opacity: 1, transform: 'none' }], 300));
    let i = 0;
    z.at.forEach(n => {
      if (n.el.closest('dialog') || i > 15) return;
      play(n.el, [{ opacity: 0, transform: off }, { opacity: 1, transform: 'none' }], 340, { delay: 30 + i++ * 20, fill: 'backwards' });
    });
    bars(z, tabA === tabB && inA === inB ? a : null);
    tick();
  }
  /** A big number counts to its new value. The real text is there from the start (what a screen reader reads); the count is painted over it. */
  function tick() {
    $$('.view:not([hidden]) [data-tick]').forEach(el => {
      const k = el.dataset.tick, to = parseInt(el.textContent.replace(/,/g, ''), 10), was = ticked[k] || 0;
      ticked[k] = to;
      if (!(Math.abs(to - was) > 1)) return;
      const t0 = performance.now();
      const step = t => {
        const p = Math.min(1, Math.max(0, (t - t0) / 520));
        el.dataset.now = Math.round(was + (to - was) * (1 - (1 - p) ** 3)).toLocaleString('en-US');
        el.classList.toggle('ticking', p < 1);
        if (p < 1 && el.isConnected) requestAnimationFrame(step);
      };
      step(t0);
    });
  }
  /** One small number changed: it rolls in, from below when it rose. */
  const roll = (el, up) => { if (on()) play(el, [{ opacity: 0, transform: `translateY(${up ? 60 : -60}%)` }, { opacity: 1, transform: 'none' }], 320, { easing: SPRING }); };
  /** Something was added: its button answers. */
  const pop = sel => {
    if (on()) requestAnimationFrame(() => $$(sel).forEach(b => play(b, [{ transform: 'scale(.9)' }, { transform: 'scale(1.06)', offset: 0.5 }, { transform: 'none' }], 340)));
  };

  // a fold opens and closes at a walk, not a jump (closing: it is shut once it has got there)
  const shutting = new WeakSet();
  let opening = null;
  function fold(ev) {
    const s = ev.target.closest && ev.target.closest('summary'), d = s && s.parentElement;
    if (!d || d.tagName !== 'DETAILS' || !on() || ev.defaultPrevented) return;
    const h = d.getBoundingClientRect().height;
    if (!d.open) { opening = { d, id: d.id, h }; return; }
    ev.preventDefault();
    if (shutting.has(d)) return;
    const c = getComputedStyle(d), end = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, p) => n + parseFloat(c[p]), s.getBoundingClientRect().height);
    const a = play(d, [{ height: h + 'px', overflow: 'clip' }, { height: end + 'px', overflow: 'clip' }], 200);
    if (!a) { d.open = false; return; }
    shutting.add(d);
    a.onfinish = a.oncancel = () => { shutting.delete(d); d.open = false; };
  }
  function opened(ev) {
    const o = opening;
    if (!o || ev.target !== o.d) return;
    opening = null;
    requestAnimationFrame(() => {
      const d = o.d.isConnected ? o.d : o.id && document.getElementById(o.id); // (some folds draw what is in them once open)
      if (d && d.open) play(d, [{ height: o.h + 'px', overflow: 'clip' }, { height: d.getBoundingClientRect().height + 'px', overflow: 'clip' }], 300);
    });
  }
  return {
    roll, pop,
    /** where(): the page as "tab|what is open in it|how deep|list", so a change of page and its way are known. */
    start(where) {
      place = where;
      window.addEventListener('click', watch, true);
      window.addEventListener('change', watch, true);
      window.addEventListener('popstate', watch, true);
      window.addEventListener('hashchange', watch, true);
      window.addEventListener('click', fold);
      window.addEventListener('toggle', opened, true);
      if (on()) requestAnimationFrame(() => enter(look(), '||0', place()));
    },
  };
})();
