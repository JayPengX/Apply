/* 考古題 without a page: a paper's questions made ready, 大考中心's scoring, a question in plain words. The page (exam.js) and the
 * AI apps' door (ask.mjs) both go by it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Papers = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  /** Points, option labels and the passage of every question. */
  function prep(d) {
    const qs = d.items.filter(x => x.k === 'q');
    d.items.forEach((x, i) => { x.i = i; });
    for (const q of qs) {
      const sec = d.secs[q.sec] || {};
      if (!q.pts) {
        const m = /每題\s*(\d+(?:\.\d+)?)\s*分/.exec(sec.note || '');
        if (m) q.pts = +m[1];
        else if (sec.pts) { const n = qs.filter(x => x.sec === q.sec).length; q.pts = Math.round((sec.pts / n) * 100) / 100; }
        else q.pts = 0;
      }
      // the passage: the 題組 that covers this number, or the passage right before it in the same section
      let g = null;
      for (let i = q.i - 1; i >= 0; i--) {
        const x = d.items[i];
        if (x.k !== 'g') continue;
        if (x.sec !== q.sec && !(x.to && q.n <= x.to)) break;
        if (!x.to || (typeof q.n === 'number' && q.n >= (x.from || 0) && q.n <= x.to)) { g = x; break; }
      }
      if (q.shared != null) g = d.items[q.shared];
      q.g = g ? g.i : null;
      const opts = q.opts || (g && q.blank && g.opts) || null;
      q.optList = opts;
      q.labels = opts ? opts.map(o => o[0]) : q.labels || defaultLabels(q, d);
    }
    d.qs = qs;
    return d;
  }
  function defaultLabels(q, d) {
    if (q.type !== 'single' && q.type !== 'multi') return null;
    const a = q.ans || '';
    if (/^[1-9]+$/.test(a)) return ['1', '2', '3', '4', '5'];
    // options only in a picture: up to the last answer letter, at least A–D (英文) or A–E; a 多選 picking stores A–F
    let last = d.subj === '英文' && q.type === 'single' ? 'D' : q.type === 'multi' && !q.img ? 'F' : 'E';
    for (const c of a) if (c > last && c <= 'L') last = c;
    const out = [];
    for (let c = 65; c <= last.charCodeAt(0); c++) out.push(String.fromCharCode(c));
    return out;
  }
  const qKey = (d, q) => d.id + '#' + q.n;


  // ---------------------------------------------------------------- scoring (大考中心 rules)
  function score(q, a) {
    if (q.type === 'open') return a && a.ai != null ? Math.max(0, Math.min(q.pts, +a.ai)) : null;
    if (q.ans === '＊') return q.pts; // 大考中心 voided this question: everyone got its points
    if (!q.ans || a == null || a === '' || (Array.isArray(a) && !a.some(x => x))) return 0;
    if (q.type === 'single') return a === q.ans ? q.pts : 0;
    if (q.type === 'multi') {
      // each option judged on its own: k options, w of them wrong → (k − 2w)/k of the points, never below 0
      const k = q.labels ? q.labels.length : 5, sel = new Set(a), right = new Set(q.ans.split(''));
      let w = 0;
      for (const l of q.labels || []) if (sel.has(l) !== right.has(l)) w++;
      return Math.max(0, Math.round(((q.pts * (k - 2 * w)) / k) * 100) / 100);
    }
    if (q.type === 'fill') return q.ans.every((x, i) => String(a[i] || '') === x) ? q.pts : 0;
    return 0;
  }
  const isRight = (q, a) => q.type !== 'open' && score(q, a) === q.pts && q.pts > 0;

  /** Its children in words, formulas on one line: (a+b)/2, x^2, √(3). A DOM node, or anything shaped like one. */
  function wordsOf(content) {
    const wrap = x => (/^[\w.°′πθαβ]*$/.test(x) ? x : `(${x})`);
    const kids = n => [...n.childNodes].map(walk).join('');
    function walk(n) {
      if (n.nodeType === 3) return n.data;
      if (n.nodeType !== 1) return '';
      const [x, y, z] = [...n.children].map(c => walk(c).trim());
      switch (n.localName) {
        case 'mfrac': return `${wrap(x)}/${wrap(y)}`;
        case 'msup': return `${wrap(x)}^${wrap(y)}`;
        case 'msub': return `${x}_${wrap(y)}`;
        case 'msubsup': case 'munderover': return `${x}_${wrap(y)}^${wrap(z)}`;
        case 'msqrt': return `√(${kids(n).trim()})`;
        case 'mroot': return `${wrap(y)}√(${x})`;
        case 'sup': return `^${wrap(kids(n).trim())}`;
        case 'sub': return `_${wrap(kids(n).trim())}`;
        case 'mtr': case 'tr': return [...n.children].map(c => walk(c).trim()).join(' | ') + '\n';
        case 'mtable': return `\n${kids(n)}`;
        case 'br': return '\n';
        case 'img': return '〔圖〕';
        case 'p': case 'div': return kids(n) + '\n';
        case 'mspace': return ' ';
        case 'u': return kids(n).trim() ? `【${kids(n)}】` : '＿＿';
        default: return kids(n);
      }
    }
    return walk({ nodeType: 1, localName: '', children: [], childNodes: content.childNodes }).replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  return { prep, qKey, score, isRight, wordsOf };
});
