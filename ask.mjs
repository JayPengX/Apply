// 大學選系's own answers for the AI apps' door (Orbit-Core mcp/apply.js; run as the private Worker orbit-ask-apply,
// Orbit-Core deploy/ask-worker.mjs, put up by apply-site.yml). The same rules, search and 考古題 scoring as the page
// (src/logic.js, find.js, papers.js), over the files the page itself reads. It is never told whose question it is: only
// the 級分 to judge by (`you`) and what is asked about.
import L from './src/logic.js';
import Find from './src/find.js';
import Papers from './src/papers.js';

const SITE = 'https://jaypengx.com/apply/';
const HOUR = 3_600_000;
const say = message => { throw Object.assign(new Error(message), { say: true }); };
const cap = (v, d, max) => Math.max(1, Math.min(max, Math.round(Number(v)) || d));
const short = (t, n) => { const s = String(t || '').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
const REACH = { good: '有把握', near: '差一點', hard: '很難', none: '沒資料' };
const KIND = { gsat: '學測', ast: '分科' };
const TYPE = { single: '單選', multi: '多選', fill: '選填', open: '非選擇題' };
const AST_OF = { 數甲: '數學甲', 數乙: '數學乙', 物: '物理', 化: '化學', 生: '生物', 歷: '歷史', 地: '地理', 公: '公民與社會' };
const SUBJECT = { 國: '國綜', 國文: '國綜', 作文: '國寫', 英: '英文', 數A: '數學A', 數a: '數學A', 數B: '數學B', 數b: '數學B', 社: '社會', 自: '自然', 公民: '公民與社會', ...AST_OF, english: '英文', matha: '數學A', mathb: '數學B' };

/** Markup → the shape Papers.wordsOf walks ({nodeType, localName, childNodes, children, data}): the papers' own, simple and closed. */
export function markup(html) {
  const root = { nodeType: 1, localName: '', childNodes: [], children: [] }, open = [root];
  const text = t => t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : +e.slice(1)) : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' }[e] || m));
  for (const [, close, name, rest, data] of String(html || '').matchAll(/<(\/?)([a-z][\w-]*)([^>]*)>|([^<]+|<)/gi)) {
    const at = open[open.length - 1];
    if (data != null) { at.childNodes.push({ nodeType: 3, data: text(data) }); continue; }
    const tag = name.toLowerCase();
    if (close) { const i = open.findLastIndex(n => n.localName === tag); if (i > 0) open.length = i; continue; }
    const n = { nodeType: 1, localName: tag, childNodes: [], children: [] };
    at.childNodes.push(n); at.children.push(n);
    if (!/\/$/.test(rest) && !/^(br|img|hr|mspace|wbr)$/.test(tag)) open.push(n);
  }
  return root;
}
const words = html => Papers.wordsOf(markup(html));

/** read(path) → a Response of one of the site's files (tests read them from docs/). */
export function makeAsks(read) {
  const kept = new Map();
  // (Read once for whoever asks next, a while; a failed read is never kept.)
  const once = (key, ms, make) => {
    const m = kept.get(key);
    if (m && Date.now() - m.at < ms) return m.p;
    const p = make();
    kept.set(key, { at: Date.now(), p });
    p.catch(() => kept.get(key)?.p === p && kept.delete(key));
    return p;
  };
  const file = async path => { const r = await read(path); if (!r.ok) throw new Error(`${path} ${r.status}`); return r; };
  const jsonOf = async res => {
    const u8 = new Uint8Array(await res.arrayBuffer());
    const raw = u8[0] === 0x1f && u8[1] === 0x8b ? new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))) : new Response(u8);
    return raw.json();
  };
  // The page names its data file by its hash: a new one is read when the page has it.
  const data = async () => {
    const src = await once('page', HOUR, async () => /id="app-data"[^>]*data-src="\.\/([^"]+)"/.exec(await (await file('')).text())?.[1] || Promise.reject(new Error('no data file named')));
    if (kept.get('data')?.src !== src) kept.delete('data');
    const p = once('data', Infinity, async () => { const D = await jsonOf(await file(src)); return { D, F: Find(D, L) }; });
    kept.get('data').src = src;
    return p;
  };
  const papers = () => once('papers', 6 * HOUR, async () => (await file('exams/index.json')).json());
  const paper = id => {
    if (!/^(gsat|ast)-\d{3}-[a-z]+$/.test(id)) say(`沒有 ${short(id, 30)} 這份考卷。`);
    if (kept.size > 40) for (const k of kept.keys()) if (/^p:/.test(k)) kept.delete(k);
    return once('p:' + id, 6 * HOUR, async () => { const s = await (await file(`exams/${id}.js`)).text(); return Papers.prep(JSON.parse(s.slice(s.indexOf('(') + 1, s.lastIndexOf(')')))); });
  };

  // ---------------------------------------------------------------- whose scores: `you`, as the app would judge them
  /** you: {scores, stdYear, stdCustom, mock: {s, std}, ast: {src, pick, own}}. mock: judged on it; else on the 學測 級分. */
  function judged({ D, F }, you) {
    const y = you || {}, scores = F.cleanScores(y.scores);
    const st = {
      scores, stdYear: y.stdYear === 'custom' && y.stdCustom ? 'custom' : D.std[y.stdYear] ? String(y.stdYear) : '115', stdCustom: y.stdCustom,
      src: y.mock ? 'm' : 'test', mocks: y.mock ? [{ id: 'm', n: '模考', d: '', s: F.cleanScores(y.mock.s), std: F.cleanStdPart(y.mock.std) }] : [],
      astSrc: y.ast?.src === 'own' ? 'own' : 'link', astPick: y.ast?.pick || null, ast: y.ast?.own || null,
    };
    const J = F.judge(() => st), c = J.ctxFor(J.srcMock()), has = F.SCORE_KEYS.some(k => L.val(c.S, k) != null);
    const at = R => {
      const x = R ? J.atRaw(c, R) : { S: c.S, thS: c.thS }, o = { ...F.optsFor(c), thS: x.thS }, memo = new Map();
      const M = has && F.U ? L.scores60(x.S, J.astPlan(x.S), F.UT) : null;
      const of = d => { let e = memo.get(d); if (e === undefined) memo.set(d, (e = !has ? null : d.isU ? L.evaluateUac(d, M, x.thS, c.std) : L.evaluate(d, x.S, o))); return e; };
      return { of, tier: d => of(d)?.tier ?? null, M, thS: x.thS, low: k => { const m = L.lower60(M, k); return u => L.evaluateUac(u, m, x.thS, c.std).tier; } };
    };
    return { c, has, now: at(null), at };
  }
  const needs = you => { if (!you.has) say('還沒有成績。先給級分（scores），或在大學選系填上。'); };
  // (二階 採計 a subject not taken: the page leaves it out until asked.)
  const untaken = e => !!(e && e.tier !== '不符' && ((e.miss && e.miss.weight.length) || (e.screenZero && e.screenZero.length)));

  const byCode = ({ F }, code) => { const c = String(code || '').trim(); return F.BY_CODE[c] || F.U?.depts.find(u => u.c === c) || null; };
  /** One 校系 in a line or two. */
  function row({ F }, d, you) {
    const e = you.now.of(d);
    return {
      code: d.c, name: `${F.sch(d)} ${d.n}`, city: d.city, places: d.q,
      ...(e ? { reach: REACH[L.bucketOf(e.tier)], why: d.isU ? L.reasonLineUac(d, e) : L.reasonLine(d, e) } : {}),
      ...(d.isU ? { counts: useLine(F, d) } : { screening: F.requirementParts(d).one, secondStage: F.partsLine(d), interview: F.daysText(d, true) }),
    };
  }
  const useLine = (F, d) => d.use.map(u => `${u.x === '術科' ? '術科' + u.k : F.uName(u.k)}（${u.x}）×${u.w}`).join('、');

  // ---------------------------------------------------------------- which 系 (the page's own filters)
  const REGION = r => ({ 北部: '北', 中部: '中', 南部: '南', 東部: '東', north: '北', central: '中', south: '南', east: '東', islands: '離島' }[String(r).toLowerCase()] || r);
  function scope({ D, F }, a, you) {
    const uac = a.path === '分發' || a.path === 'uac';
    const all = uac ? F.U.depts : D.depts;
    const where = (a.where || []).map(REGION).map(x => String(x).replace(/台/g, '臺'));
    const cities = [...new Set(D.depts.map(d => d.city))];
    for (const w of where) if (!F.REGIONS.includes(w) && !cities.some(c => c.startsWith(w))) say(`沒有「${short(w, 20)}」這個地方。可以用 ${F.REGIONS.join('、')}，或縣市名。`);
    const groups = [...new Set(all.flatMap(d => d.g))];
    const fields = (a.fields || []).map(g => groups.find(x => x === g || x.includes(g) || String(g).includes(x)) || say(`沒有「${short(g, 20)}」這個學群。有：${groups.join('、')}。`));
    const kinds = a.kinds && a.kinds.length ? a.kinds : F.DEFAULT_CATS;
    const own = { 公立: true, 國立: true, public: true, 私立: false, private: false }[a.school];
    return all.filter(d =>
      (!where.length || where.some(w => F.CITY_REGION[d.city] === w || d.city.startsWith(w))) &&
      (!fields.length || fields.some(g => d.g.includes(g))) &&
      (own === undefined || !!F.isPub(d) === own) &&
      (d.isU || (F.catOk(d, kinds) &&
        !(a.without || []).some(k => ({ 面試: L.hasInterview, 筆試: L.hasWritten, 到校: x => !L.noVisit(x) }[k] || (() => false))(d)) &&
        !(a.skip || []).some(k => L.stage1Uses(d, [k])) &&
        (a.withUntaken || !untaken(you.now.of(d))))));
  }
  const tally = (list, tier) => { const c = {}; for (const b of L.BUCKETS) c[REACH[b]] = 0; for (const d of list) { const b = L.bucketOf(tier(d)); if (b) c[REACH[b]]++; } return c; };

  // ---------------------------------------------------------------- 考古題
  const subjectOf = s => { const x = String(s || '').trim(); return SUBJECT[x] || SUBJECT[x.toLowerCase().replace(/\s/g, '')] || x; };
  const pictures = (d, q) => {
    const g = q.g != null ? d.items[q.g] : null, out = [...(g?.img || []), ...(q.img || [])];
    for (const h of [g?.html, q.html, ...(q.optList || []).map(o => o[1])]) for (const m of String(h || '').matchAll(/<img[^>]+src="(img\/[^"]+)"/g)) out.push(m[1]);
    return [...new Set(out)];
  };
  const answerOf = q => (q.type === 'fill' ? (q.ans || []).join(' ') : q.ans === '＊' ? '（送分）' : q.ans || null);
  function question(d, q, seen, answers) {
    const g = q.g != null ? d.items[q.g] : null, pics = pictures(d, q);
    const passage = g ? (g.html ? words(g.html) : g.text || '') : '', first = g && !seen.has(d.id + g.i);
    if (g) seen.set(d.id + g.i, seen.get(d.id + g.i) || q.n);
    return {
      paper: d.id, from: `${d.y} ${KIND[d.kind]}${d.subj}`, number: q.n, type: TYPE[q.type], points: q.pts, ...(q.topic ? { topic: q.topic } : {}),
      ...(passage ? (first ? { passage } : { samePassageAs: seen.get(d.id + g.i) }) : {}),
      question: (q.html ? words(q.html) : q.text) || '（題目在圖裡）',
      ...(q.optList && q.html ? { options: Object.fromEntries(q.optList.map(o => [o[0], words(o[1])])) } : q.labels ? { options: q.labels.join(' ') } : {}),
      ...(q.type === 'fill' ? { blanks: q.ans.length } : {}),
      ...(pics.length ? { pictures: pics.map(p => 'exams/' + p) } : {}),
      ...(answers ? { answer: answerOf(q), ...(q.rubric ? { markingGuide: short(q.rubric, 3500) } : {}) } : {}),
    };
  }
  // The questions' own pictures (a figure, a table, a whole question), for an AI that can look.
  const PICTURES = 6;
  async function withImages(out) {
    const paths = [...new Set(out.questions.flatMap(q => q.pictures || []))];
    const images = (await Promise.all(paths.slice(0, PICTURES).map(async name => {
      const u8 = await file(name).then(async r => new Uint8Array(await r.arrayBuffer())).catch(() => null);
      let b = '';
      for (let i = 0; i < (u8?.length || 0); i += 0x8000) b += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return b && { name, mimeType: 'image/webp', data: btoa(b) };
    }))).filter(Boolean);
    return { ...out, ...(images.length ? { images } : {}), ...(paths.length > images.length ? { note: `${paths.length} 張圖裡附了 ${images.length} 張；其他的一次問少一點題目再看。` } : {}) };
  }
  const plainAnswer = x => String(x ?? '').normalize('NFKC').replace(/[－−–—]/g, '-').replace(/[＋]/g, '+').trim();

  return {
    /** 校系 by words and filters, with the 落點 for these scores. */
    async find(a) {
      const all = await data(), { D, F } = all, you = judged(all, a.you);
      const uac = a.path === '分發' || a.path === 'uac';
      const r = F.reader(a.q || ''), inScope = scope(all, a, you);
      const said = r.terms.length ? inScope.filter(r.hit) : inScope;
      const want = new Set((a.reach || []).map(x => ({ 有把握: 'good', 差一點: 'near', 很難: 'hard', 沒資料: 'none' }[x] || x)));
      if (want.size) needs(you);
      const list = F.inOrder(want.size ? said.filter(d => want.has(L.bucketOf(you.now.tier(d)))) : said, a.sort || (you.has && !r.terms.length ? 'safe' : 'hard'), you.now.tier, r.terms.length ? r.near : undefined);
      const n = cap(a.limit, 15, 40), from = Math.max(0, Math.round(Number(a.from)) || 0);
      // (Only the filters left them out, or the two words exist but not together: said, not an empty answer.)
      const outside = !said.length && r.terms.length ? (uac ? F.U.depts : D.depts).filter(r.hit).length : 0;
      const halves = !said.length && !outside && r.terms.length ? r.halves(uac ? F.U.depts : D.depts) : [];
      return {
        path: uac ? '分發入學' : '個人申請', found: list.length, ...(you.has ? { byReach: tally(said, you.now.tier) } : {}),
        depts: list.slice(from, from + n).map(d => row(all, d, you)),
        ...(list.length > from + n ? { more: `還有 ${list.length - from - n} 個；from: ${from + n}` } : {}),
        ...(outside ? { note: `有 ${outside} 個符合這個名字，但不在這些篩選裡（預設不含術科、扶弱、青儲，和二階要用到沒考的科目的系）。` } : {}),
        ...(halves.length ? { note: `沒有這個校系；「${halves.join('」和「')}」分開都有。` } : {}),
      };
    },

    /** Named 校系 in one line each: a saved list. */
    async list({ codes = [], you: y }) {
      const all = await data(), { F } = all, you = judged(all, y);
      const ds = codes.slice(0, 80).map(c => byCode(all, c));
      const mine = ds.filter(d => d && !d.isU);
      return {
        depts: codes.slice(0, 80).map((c, i) => (ds[i] ? { ...row(all, ds[i], you), schoolId: ds[i].sid, limit: F.SCHOOL[ds[i].sid].lim || null, deadline: F.rocDate(ds[i].dd) } : { code: c, unknown: true })),
        clashes: L.conflicts(mine.slice(0, 12)).map(x => ({ codes: [x.a, x.b], days: x.days.map(L.fmtDay), certain: x.sure })),
      };
    },

    /** One 校系 in full, or up to four side by side. */
    async dept({ codes = [], q = '', you: y }) {
      const all = await data(), { D, F } = all, you = judged(all, y);
      let ds = codes.map(c => byCode(all, c) || say(`沒有代碼 ${short(c, 12)} 的校系。`));
      if (!ds.length) {
        const r = F.reader(q);
        if (!r.terms.length) say('給一個校系代碼，或校名和系名。');
        const hits = F.inOrder(D.depts.filter(r.hit), 'hard', you.now.tier, r.near);
        if (!hits.length) say(`找不到「${short(q, 40)}」。試試校名加系名，例如 中央資工。`);
        const top = hits.filter(d => r.near(d) === r.near(hits[0]));
        if (top.length > 1) return { choose: top.slice(0, 12).map(d => row(all, d, you)), note: `有 ${top.length} 個像「${short(q, 40)}」，用 code 選一個。` };
        ds = [hits[0]];
      }
      return {
        depts: ds.slice(0, 4).map(d => {
          const e = you.now.of(d), S = F.SCHOOL[d.sid], base = { ...row(all, d, you), path: d.isU ? '分發入學' : '個人申請', fields: d.g, public: !!S.pub };
          const other = d.isU ? (d.twin ? [F.BY_CODE[d.twin]] : []) : F.UTWIN[d.c] || [];
          const twin = other.length ? { otherPath: other.map(x => ({ code: x.c, path: x.isU ? '分發入學' : '個人申請', name: x.n, ...(you.has ? { reach: REACH[L.bucketOf(you.now.tier(x))] } : {}) })) } : {};
          const level = e ? { level: F.TL[e.tier] } : {};
          if (d.isU) {
            return {
              ...base, ...level, ...twin, checks: d.th.map(alts => alts.map(x => (x.k === '聽' ? `英聽 ${x.t}` : F.subj(x.k) + x.t)).join(' 或 ')),
              ...(d.r115?.cut != null ? { lastYear: { lowest: d.r115.cut, admitted: d.r115.adm } } : {}),
              ...(e && e.total ? { yours: { total: Math.round(e.total * 10) / 10, comparedWith: e.cut != null ? Math.round(e.cut * 10) / 10 : null, estimated: e.est, range: [Math.round(e.lo), Math.round(e.hi)] } } : {}),
              note: short(d.note, 700),
            };
          }
          const req = F.requirementParts(d);
          return {
            ...base, ...level, checks: req.th, screening: req.one, ...twin,
            ...(e ? { reasons: e.reasons, ...(e.warnings.length ? { watch: e.warnings } : {}) } : {}),
            secondStage: L.stage2(d).map(x => ({ item: x.n, percent: x.p })),
            documents: L.reviewGroups(d.rv).map(g => ({ part: g.g, items: [...g.codes.map(c => F.REVIEW[c] || c), ...g.items.map(i => i.t)] })), ...(d.rn && d.rn !== '(無)' ? { documentsNote: short(d.rn, 700) } : {}),
            interviewAbout: short(d.iv, 700), tieBreak: short(d.tbT || d.tbS, 300),
            dates: { pay: S.pay || null, uploadBy: F.rocDate(d.dd), interview: F.daysText(d, true), interviewDates: d.idays.map(x => `2027-${x}`), results: F.rocDate(d.rd) },
            fee: d.fee, schoolLimit: S.lim ? `這所學校最多報 ${S.lim} 個系` : null, notes: short(d.notes, 900), official: d.url,
          };
        }),
      };
    },

    /** What to study: 1–5 more 級分 in each subject, what other scores would do, and which path suits these. */
    async improve({ you: y, scores, codes = [], ...a }) {
      const all = await data(), { F } = all, you = judged(all, y);
      needs(you);
      const list = codes.length ? codes.map(c => byCode(all, c)).filter(Boolean) : scope(all, a, you);
      const now = you.now, counts = tally(list, now.tier), R = you.c.thS, std = you.c.std || {};
      const subjects = F.SCORE_KEYS.map(k => {
        const at = L.val(R, k) || 0, steps = [];
        // (A subject never taken: what each 標 of it would do; 1 or 2 級分 open nothing.)
        const goals = at ? [1, 2, 3, 4, 5].map(n => at + n).filter(n => n <= 15) : [...new Set(['後標', '均標', '前標', '頂標'].map(t => +(std[k] || {})[t]).filter(Boolean))];
        for (const to of goals) { const g = F.gain(list, now.tier, you.at({ ...R, [k]: String(to) }).tier); steps.push({ to, betterDepts: g.up, opened: g.unlock, 有把握: g.good }); }
        return { subject: F.subj(k), now: at || '沒考', more: steps };
      });
      const stop = {};
      for (const d of list) for (const w of F.blockersOf(d, now.of(d))) stop[w] = (stop[w] || 0) + 1;
      const out = { path: a.path === '分發' ? '分發入學' : '個人申請', of: list.length, now: counts, subjects, blockedBy: Object.entries(stop).sort((x, z) => z[1] - x[1]).slice(0, 8).map(([what, depts]) => ({ what, depts })) };
      if (scores) {
        const then = you.at({ ...R, ...Object.fromEntries(Object.entries(F.cleanScores(scores)).filter(([, v]) => v !== '')) });
        const better = list.filter(d => L.TIERS.indexOf(then.tier(d)) < L.TIERS.indexOf(now.tier(d)) && then.tier(d) !== '無資料').sort(F.hardFirst);
        out.withThoseScores = { counts: tally(list, then.tier), better: better.length, hardest: better.slice(0, 12).map(d => ({ code: d.c, name: `${F.sch(d)} ${d.n}`, from: REACH[L.bucketOf(now.tier(d))], to: REACH[L.bucketOf(then.tier(d))] })) };
      }
      if (F.U && !codes.length) {
        const apps = scope(all, { ...a, path: '申請' }, you), us = scope(all, { ...a, path: '分發' }, you), hasAst = F.ASTK.some(k => now.M[k]);
        const p = F.comparePaths(apps, us, now.tier, now.tier, now.low);
        out.whichPath = { verdict: F.pathVerdict(p, hasAst)[0], 個人申請有把握: p.app.length, 分發入學有把握: p.uac.length, astScores: Object.fromEntries(F.ASTK.filter(k => now.M[k]).map(k => [F.astName(k), Math.round(now.M[k].v)])), astEstimated: F.ASTK.some(k => now.M[k]?.kind === 'est') };
      }
      return out;
    },

    /** The papers there are, or questions: named ones (keys "gsat-115-ma#3"), or picked by subject. */
    async questions({ keys = [], subject, year, exam, topic, type, count, paper: id, numbers = [], answers = false, withPictures = false, list = false }) {
      const index = await papers(), subj = subject ? subjectOf(subject) : '';
      if (subj && !index.some(p => p.subj === subj)) say(`沒有「${short(subject, 20)}」的考古題。有：${[...new Set(index.map(p => p.subj))].join('、')}。`);
      const kind = { 學測: 'gsat', 分科: 'ast' }[exam] || exam || '';
      const fits = index.filter(p => (!subj || p.subj === subj) && (!year || p.y === Number(year)) && (!kind || p.kind === kind));
      if (list) return { papers: fits.map(p => ({ paper: p.id, name: `${p.y} ${KIND[p.kind]}${p.subj}`, minutes: p.min, questions: p.n, written: p.open, topics: p.cats })) };
      const seen = new Map(), n = cap(count, 5, 20);
      let picked = [];
      if (keys.length) {
        for (const k of keys.slice(-n)) { const [pid, nn] = k.split('#'); const d = await paper(pid).catch(() => null), q = d?.qs.find(x => String(x.n) === nn); if (q) picked.push([d, q]); }
      } else if (id) {
        const d = await paper(id), at = numbers.map(String);
        picked = d.qs.filter(q => (at.length ? at.includes(String(q.n)) : true)).slice(0, at.length ? 20 : n).map(q => [d, q]);
        if (!picked.length) say(`${d.y} ${KIND[d.kind]}${d.subj} 沒有這一題，題號是 ${d.qs.map(q => q.n).join('、')}。`);
      } else {
        if (!subj) say('給一個科目（subject），或一份考卷（paper）。');
        const open = type === '非選擇題', t = { 單選: 'single', 多選: 'multi', 選填: 'fill' }[type];
        const pool = [];
        for (const d of await Promise.all(fits.map(p => paper(p.id)))) for (const q of d.qs) if ((open ? q.type === 'open' : q.type !== 'open' && q.ans) && (!t || q.type === t) && (!topic || String(q.topic || '').includes(topic)) && (withPictures || !pictures(d, q).length)) pool.push([d, q]);
        if (!pool.length) say(topic ? `「${short(topic, 20)}」沒有題目。這科分成：${[...new Set(fits.flatMap(p => Object.keys(p.cats || {})))].join('、')}。` : '沒有符合的題目。');
        for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
        picked = pool.slice(0, n);
      }
      return withImages({ questions: picked.map(([d, q]) => question(d, q, seen, answers)) });
    },

    /** An answer marked by 大考中心's rules. A 非選擇題 comes back with its guide, for whoever asks to mark by. */
    async mark({ paper: id, number, answer }) {
      const d = await paper(id), q = d.qs.find(x => String(x.n) === String(number)) || say(`這份考卷沒有第 ${short(number, 8)} 題。`);
      const base = { key: Papers.qKey(d, q), subject: d.subj, from: `${d.y} ${KIND[d.kind]}${d.subj} 第 ${q.n} 題`, points: q.pts };
      if (q.type === 'open') return { ...base, written: true, markingGuide: short(q.rubric, 3500) };
      const t = plainAnswer(answer);
      let a;
      if (q.type === 'fill') {
        // (Blank by blank: each a digit, − or ±; the paper writes the minus its own way.)
        const cells = [...t.replace(/[\s,、/]/g, '')], minus = x => plainAnswer(x);
        a = q.ans.map((x, i) => (minus(x) === cells[i] ? x : cells[i] || ''));
        if (cells.length !== q.ans.length) return { ...base, right: false, got: 0, answer: answerOf(q), note: `這題有 ${q.ans.length} 格。` };
      } else {
        const L1 = q.labels || [], letters = [...new Set([...t.toUpperCase()].filter(x => L1.includes(x)))].sort();
        if (!letters.length) say(`答案用選項的代號：${L1.join('、')}。`);
        a = q.type === 'single' ? (letters.length === 1 ? letters[0] : '') : letters;
      }
      return { ...base, right: Papers.isRight(q, a), got: Papers.score(q, a), answer: answerOf(q) };
    },

    /** A 模考 as the app would keep it: its scores checked, and 翰林's own 五標 where it is one of theirs. */
    async mock({ name, date, scores, standards }) {
      const { F } = await data(), m = { n: String(name || '模考').trim().slice(0, 30), d: date };
      const s = F.cleanScores(scores);
      if (!F.SCORE_KEYS.some(k => s[k])) say('至少要有一科級分（1–15）。');
      const p = F.mockPreset(m), own = F.cleanStdPart(standards);
      return { n: p ? p.n : m.n, d: date || p?.d || null, s, std: own || p?.std || null, standardsFrom: own ? 'given' : p?.std ? p.stdNote : null };
    },
  };
}

export default makeAsks(path => fetch(SITE + path));
