/* What the page and the AI apps' door (ask.mjs) both go by: a 系 in words, how a search is read, the 翰林 模考 and which
 * scores a 落點 is judged on. No page here: app.js draws it. window.Find(D, L): D the data (app-data), L logic.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Find = factory();
})(typeof self !== 'undefined' ? self : this, () => function Find(D, L) {
  'use strict';
  // ------------------------------------------------------------------ reference data
  const SCHOOL = Object.fromEntries(D.schools.map(s => [s.id, s]));
  const BY_CODE = Object.fromEntries(D.depts.map(d => [d.c, d]));
  const REGIONS = Object.keys(D.regions);
  const regionLabel = r => (r === '離島' ? r : r + '部');
  const CITY_REGION = {};
  for (const [r, cs] of Object.entries(D.regions)) cs.forEach(c => { CITY_REGION[c] = r; });
  const DEFAULT_CATS = ['一般', '公費', 'APCS'];
  // 第二階段 filters: the 甄試 chips combine; the 學測 share is one choice (none picked = any share).
  const ST2 = [['noInterview', '不用面試'], ['noWritten', '不用筆試'], ['noVisit', '不用到校甄試']];
  const SAT = [['none', '不計學測', '二階不計學測', d => !d.sp], ['light', '20% 以下', '學測佔二階 20% 以下', d => (d.sp || 0) <= 20], ['heavy', '50% 以上', '學測佔二階 50% 以上', d => (d.sp || 0) >= 50]];
  const SAT_BY = Object.fromEntries(SAT.map(x => [x[0], x]));
  // 一階組合 filter: only 系 whose 倍率篩選 uses exactly this set of subjects (all stages together).
  const COMBO_OF = Object.fromEntries(D.depts.map(d => [d.c, L.comboKey(d)]));
  const COMBO_KEYS = new Set(Object.values(COMBO_OF).filter(Boolean));
  const ST2_TEST = { noInterview: d => !L.hasInterview(d), noWritten: d => !L.hasWritten(d), noVisit: L.noVisit };
  const BL = { good: '有把握', near: '差一點', hard: '很難', none: '沒資料' };
  const TL = { 穩: '穩過', 適中: '應該過', 衝: '邊緣', 難: '機會低', 不符: '過不了', 無資料: '看不出' };
  const SCORE_KEYS = ['國', '英', '數A', '數B', '社', '自'];
  // 審查資料, by the letters 簡章 uses
  const REVIEW = { A: '修課紀錄', B: '書面報告', C: '實作作品', D: '自然科學探究與實作成果', E: '社會領域探究活動成果', F: '自主學習計畫與成果', G: '社團活動經驗', H: '擔任幹部經驗', I: '服務學習經驗', J: '競賽表現', K: '非修課紀錄之成果作品', L: '檢定證照', M: '特殊優良表現證明', N: '多元表現綜整心得', O: '高中學習歷程反思', P: '就讀動機', Q: '未來學習計畫與生涯規劃' };
  const ABBR = { 國: '國', 英: '英', 數A: '數A', 數B: '數B', 社: '社', 自: '自', 識: 'APCS觀念', 實: 'APCS實作' };
  const U = D.uac;
  const UT = U ? { g60: U.g60, ast: U.ast } : null;
  // 申請 系 → the 分發 系組 of the same 系 (a 系 can have several 分發 groups)
  const UTWIN = {};
  if (U) U.depts.forEach(u => { u.isU = true; if (u.twin && BY_CODE[u.twin]) (UTWIN[u.twin] = UTWIN[u.twin] || []).push(u); else u.twin = null; });
  /** The 分科 each 學測 subject leads to. */
  const AST_FROM = [['社', ['歷', '地', '公']], ['自', ['物', '化', '生']], ['數A', ['數甲']], ['數B', ['數乙']]];
  /** Until you choose: every 分科 that goes with your 學測, math too, estimated (Jay 12-31: "it should be default yes"). */
  function astDefault(S) {
    const o = {};
    AST_FROM.forEach(([k, to]) => { if (L.val(S, k) != null) to.forEach(x => { o[x] = 'e'; }); });
    return o;
  }
  const ASTK = L.AST;
  const astName = k => L.AST_NAME[k] || subj(k);
  const uName = k => (L.AST_NAME[k] ? L.AST_NAME[k] : subj(k));

  // ------------------------------------------------------------------ 模考
  // 116 學測模擬考 (115 學年度高三): dates and 範圍 from several high schools' 115 學年度 notices (台南、高雄、新竹).
  // Schools sit the same papers on nearby days, so a school's own notice wins.
  // 翰林 學測模擬考 五標 (頂/前/均/後/底), as 翰林高中試務中心 names them. Primary source: 翰林's own
  // 「115學年度第一／二／三次學測模擬考（翰林）各科成績標準一覽表」 as handed to students (copies from
  // students who sat them, 2026-11-20). Every number was cross-checked against independent public copies:
  //   7月全國 (115-E1): threads.com/@minda_tsu; 數學 row and 級距 6.60317 = 翰林115E1 playlist (約 5.3 萬人).
  //   9月北北基 (115-E2): seventeen5.co/115-1-mock-test-analysis, xuebago.tw/blog/article/parent/115-trme-analysis.html.
  //   10月北北基 (115-E3): threads.com/@116_gsat_ 原始分數與級分五標對照表 (社會 per its correction:
  //     13、12、10、8、7). 報考人數 數A 59616、數B 55802、社會 56679、自然 49241.
  //   12月北北基 (115-E4): the 級距五標對照表 as handed to students (2026-12-30); all 30 五標 and 6 級距 the same in
  //     royalblue-education.com/guides/columns/mock-exam-4-level-cutoffs-115. 第四次全模 (N4), the same two days, is
  //     another paper with other 五標.
  const lv5 = a => ({ 頂標: a[0], 前標: a[1], 均標: a[2], 後標: a[3], 底標: a[4] });
  const H1M = lv5([13, 11, 7, 4, 3]);
  const H1 = { 國: lv5([13, 12, 11, 9, 7]), 英: lv5([12, 10, 7, 5, 4]), 數A: H1M, 數B: H1M, 社: lv5([13, 12, 10, 8, 7]), 自: lv5([12, 10, 8, 5, 4]) };
  const H3 = { 國: lv5([13, 12, 11, 9, 7]), 英: lv5([12, 9, 6, 4, 3]), 數A: lv5([10, 8, 6, 4, 3]), 數B: lv5([12, 10, 6, 4, 3]), 社: lv5([13, 12, 10, 8, 7]), 自: lv5([13, 11, 9, 7, 5]) };
  const H2 = { 國: lv5([14, 13, 12, 10, 9]), 英: lv5([12, 10, 7, 4, 3]), 數A: lv5([11, 9, 6, 4, 3]), 數B: lv5([11, 9, 6, 4, 3]), 社: lv5([13, 11, 10, 8, 7]), 自: lv5([12, 10, 8, 6, 4]) };
  const H4 = { 國: lv5([13, 12, 11, 9, 7]), 英: lv5([13, 12, 8, 5, 3]), 數A: lv5([11, 8, 5, 3, 2]), 數B: lv5([10, 8, 6, 4, 3]), 社: lv5([13, 12, 10, 8, 7]), 自: lv5([12, 10, 8, 6, 5]) };
  const MOCK_REF = [
    { n: '第一次學測模擬考', d: '2026-07-29', org: '7月全國', area: '全國', std: H1, stdNote: '翰林 7月全國模考的五標（數A、數B 同一份考卷）',  when: '7/29–7/30', r: { 國文: '第 1–2 冊', 英文: '第 1–2 冊', 數學: '第 1 冊（數A、數B 不分卷）', 社會: '歷史、地理第 1 冊；公民：社會政治', 自然: '物理、化學、生物、地科必修上半冊' } },
    { n: '第二次學測模擬考', d: '2026-09-02', org: '9月北北基', area: '北區', std: H2, stdNote: '翰林 9月北北基模考的五標（數A、數B 同一份考卷）',  when: '9/2–9/3（有的學校 9/9–9/10）', r: { 國文: '第 1–3 冊', 英文: '第 1–3 冊', 數學: '第 1–2 冊（不分卷）', 社會: '第 1–2 冊；公民：社會政治、法律', 自然: '物化生地必修全（含探究與實作）', 英聽: '英文必修第 1–4 學期' } },
    { n: '第三次學測模擬考', d: '2026-10-28', org: '10月北北基', area: '北區', std: H3, stdNote: '翰林 10月北北基模考（115-E3）的五標',  when: '10/28–10/29', r: { 國文: '第 1–4 冊', 英文: '第 1–4 冊', 數學: '第 1–2 冊＋數A 或數B 第 3 冊', 社會: '第 1–3 冊', 自然: '必修全（含探究與實作）' } },
    { n: '第四次學測模擬考', d: '2026-12-08', org: '12月北北基', area: '北區', std: H4, stdNote: '翰林 12月北北基模考（115-E4）的五標',  when: '12/8–12/9', r: { 國文: '第 1–5 冊', 英文: '第 1–5 冊', 數學: '第 1–2 冊＋數A 或數B 第 3–4 冊', 社會: '第 1–3 冊', 自然: '必修全（含探究與實作）' } },
    { n: '116 學測', d: '2027-01-22', when: '2027/1/22–1/24', r: null },
  ];
  const presetOf = n => MOCK_REF.find(x => x.n === n && x.r);
  const mName = m => { const p = presetOf(m.n); return p ? '翰林' + m.n.replace('學測模擬考', '') + (p.area ? `（${p.area}）` : '') : m.n; };
  /** A 模考's 五標 may cover only some subjects (a subject counts only with all five levels). */
  function cleanStdPart(x) {
    if (!x || typeof x !== 'object') return null;
    const out = {};
    for (const k of SCORE_KEYS) {
      const r = {};
      if (L.LEVELS.every(l => { const n = Number(x[k] && x[k][l]); r[l] = n; return Number.isInteger(n) && n >= 1 && n <= 15; })) out[k] = r;
    }
    return Object.keys(out).length ? out : null;
  }
  function cleanScores(x) {
    const out = { 國: '', 英: '', 數A: '', 數B: '', 社: '', 自: '', 聽: '', 識: '', 實: '' };
    for (const k of Object.keys(out)) {
      const v = x ? x[k] : '';
      if (k === '聽') out[k] = ['A', 'B', 'C', 'F'].includes(String(v).toUpperCase()) ? String(v).toUpperCase() : '';
      else { const n = Number(v); out[k] = v !== '' && v != null && Number.isInteger(n) && n > 0 && n <= (k === '識' || k === '實' ? 5 : 15) ? String(n) : ''; }
    }
    return out;
  }
  const MOCK_KEYS = [[/第?一次|一模|7\s*月/, 0], [/第?二次|二模|9\s*月/, 1], [/第?三次|三模|10\s*月/, 2], [/第?四次|四模|12\s*月/, 3]];
  function mockPreset(m) {
    const ref = MOCK_REF.filter(x => x.r);
    const exact = ref.find(x => x.n === m.n);
    if (exact) return exact;
    // another publisher's or region's exam (中區、南一、樂模、校內…) is never matched to 翰林
    if (/中區|中模|南區|南一|康熹|龍騰|樂學|樂模|校內|段考|全真|晟景|大考中心/.test(m.n)) return null;
    // 全模 after the first is another exam (第四次全模: the same two days as 12月北北基)
    if (/全模|全國/.test(m.n) && !MOCK_KEYS[0][0].test(m.n)) return null;
    const byName = MOCK_KEYS.find(([re]) => re.test(m.n));
    if (byName) return ref[byName[1]];
    const day = iso => Date.parse(iso + 'T00:00:00Z') / 864e5;
    return ref.find(x => { const dd = day(m.d) - day(x.d); return dd >= -3 && dd <= 14; }) || null;
  }

  // ------------------------------------------------------------------ a 系 in words
  const sch = d => SCHOOL[d.sid].n;
  // The short names students use. A monogram, not the school's logo (those are trademarks, and this page is offline).
  const SCH_SHORT = { 國立臺灣大學: '臺大', 國立臺灣師範大學: '師大', 國立中興大學: '興大', 國立成功大學: '成大', 東吳大學: '東吳', 國立政治大學: '政大', 高雄醫學大學: '高醫', 中原大學: '中原', 東海大學: '東海', 國立清華大學: '清大', 中國醫藥大學: '中國醫', 國立陽明交通大學: '陽交', 淡江大學: '淡江', 逢甲大學: '逢甲', 國立中央大學: '中央', 中國文化大學: '文化', 靜宜大學: '靜宜', 大同大學: '大同', 輔仁大學: '輔大', 國立臺灣海洋大學: '海大', 國立高雄師範大學: '高師', 國立彰化師範大學: '彰師', 中山醫學大學: '中山醫', 國立中山大學: '中山', 國立臺北藝術大學: '北藝', 長庚大學: '長庚', 國立臺中教育大學: '中教', 國立臺北教育大學: '北教', 國立臺南大學: '南大', 國立東華大學: '東華', 臺北市立大學: '北市大', 國立屏東大學: '屏大', 國立臺東大學: '東大', 國立體育大學: '體大', 元智大學: '元智', 國立中正大學: '中正', 大葉大學: '大葉', 華梵大學: '華梵', 義守大學: '義守', 銘傳大學: '銘傳', 世新大學: '世新', 實踐大學: '實踐', 長榮大學: '長榮', 國立臺灣藝術大學: '臺藝', 國立暨南國際大學: '暨大', 南華大學: '南華', 國立臺灣體育運動大學: '臺體', 國立臺南藝術大學: '南藝', 玄奘大學: '玄奘', 真理大學: '真理', 國立臺北大學: '北大', 國立嘉義大學: '嘉大', 國立高雄大學: '高大', 慈濟大學: '慈濟', 臺北醫學大學: '北醫', 開南大學: '開南', 康寧大學: '康寧', 中信金融管理學院: '中信', 佛光大學: '佛光', 亞洲大學: '亞洲', 國立宜蘭大學: '宜大', 國立聯合大學: '聯大', 馬偕醫學大學: '馬偕', 國立金門大學: '金大' };
  const schShort = d => SCH_SHORT[sch(d)] || sch(d).replace(/^國立/, '').slice(0, 2);
  const isPub = d => SCHOOL[d.sid].pub;
  const catOf = d => (d.cats.length ? d.cats : ['一般']);
  const subj = k => L.SUBJ_NAME[k] || k;
  const partsLabel = ps => (ps.length === 1 ? subj(ps[0]) : ps.length === 2 ? ps.map(subj).join('+') : ps.map(p => ABBR[p] || p).join('+'));
  const mdOf = s => { const m = /116\.(\d+)\.(\d+)/.exec(s || ''); return m ? String(m[1]).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0') : null; };
  const rocDate = s => { const md = mdOf(s); return md ? L.fmtDay(md) : (s && s !== '--' ? s : '—'); };
  const rocText = s => String(s || '—').replace(/116\.(\d+)\.(\d+)/g, '$1/$2').replace(/116年0?(\d+)月0?(\d+)日\s*/g, '$1/$2 ').replace(/起至/g, '起至 ').trim();
  function consecutive(days) {
    for (let i = 1; i < days.length; i++) {
      const a = new Date(2027, +days[i - 1].slice(0, 2) - 1, +days[i - 1].slice(3));
      const b = new Date(2027, +days[i].slice(0, 2) - 1, +days[i].slice(3));
      if (Math.round((b - a) / 864e5) !== 1) return false;
    }
    return true;
  }
  function daysText(d, bare) {
    const ds = d.idays.slice().sort();
    // 分則 shows "--" when there is no 指定項目甄試 at all (every such 系 is review-only).
    if (!ds.length) return '不用到校甄試';
    const t = ds.length > 1 && consecutive(ds) ? L.fmtDay(ds[0]) + '–' + L.fmtDay(ds[ds.length - 1]) : ds.map(L.fmtDay).join('、');
    return bare ? t : '甄試 ' + t;
  }
  const shortItem = n => (n === '審查資料' ? '審查' : n);
  /** One line for lists, e.g. "學測 40% · 審查 30% · 面試 30%"; leads with 不計學測 when the 二階 total leaves 學測 out. */
  const partsLine = (d, full) => [d.sp ? '' : '不計學測', ...L.stage2(d).map(x => `${full ? x.n : shortItem(x.n)} ${x.p}%`)].filter(Boolean).join(full ? '・' : ' · ');
  /** How a stage's 倍率 and the people it lets through (倍率 × 名額) changed from 115; empty when neither did. */
  function changeTag(s) {
    const t = [];
    if (s.kind === 'mult') t.push(`倍率 ${s.ref.m}→${s.m}`);
    if (s.scaled) t.push(`約 ${s.n115}→${s.n116} 人`);
    else if (s.kind === 'mult' && s.scale != null) t.push('人數差不多');
    return t.join('，');
  }
  function stageCutText(s, r) {
    const name = `${partsLabel(s.parts)} ×${s.m}`;
    if (!r) return name;
    if (s.ref) { const tag = changeTag(s); return `${name}（115 最低 ${s.ref.v}${tag ? '，' + tag : ''}）`; }
    return `${name}（${s.kind === 'open' ? '115 沒有篩掉人' : s.open ? '115 沒有篩掉人，116 收得比較少' : '115 沒有同樣科目'}）`;
  }
  /** 檢定 and the 116 一階 stages (each with its comparable 115 cut), for the copied plan and the CSV. */
  function requirementParts(d) {
    const th = d.sub.filter(s => s.t).map(s => (s.k === '聽' ? '英聽' + s.t : s.apcs ? subj(s.p[0]) + s.t + '級' : subj(s.k).replace('數學', '數') + s.t));
    const A = L.align116(d), r = d.r115;
    let one = A.stages.length ? A.stages.map(s => stageCutText(s, r)).join(' → ') + (A.arts116.length ? '，另有術科篩選' : '')
      : A.arts116.length ? '只用術科篩選' : '不篩學測，通過檢定就進二階';
    if (A.stages.length && r && !r.cut.length) one += '；115 一階沒有篩掉人';
    if (!r) one += `；無 115 資料（${d.why || '116 新設或改名'}）`;
    return { th: th.length ? '檢定 ' + th.join('、') : '無檢定', one };
  }
  function requirementLine(d) {
    const p = requirementParts(d);
    return `${p.th}　|　116 一階 ${p.one}`;
  }
  const hayCache = new Map(); // 申請 codes have six digits, 分發 ones four
  function hay(d) {
    let h = hayCache.get(d.c);
    if (!h) { h = normQ([sch(d), schShort(d), d.n, d.c, d.g.join(' '), ...(d.isU ? [] : [d.rv || '', d.rn || '', d.iv || '', d.notes || '', d.city, d.st2.map(x => x.i).join(' ')])].join(' ')); hayCache.set(d.c, h); }
    return h;
  }
  /** 一般 departments: the default 組別 (no 青儲、扶弱 or 術科 groups), as 校系 shows them before any filter. */
  const catOk = (d, cats) => catOf(d).some(c => cats.includes(c)) && !(d.cats.includes('青儲') && !cats.includes('青儲')) && !(d.cats.includes('扶弱') && !cats.includes('扶弱'));

  // ------------------------------------------------------------------ the search
  const normQ = x => x.toLowerCase().replace(/台/g, '臺');
  /**
   * How each word is read, decided once as it is typed (a Map: word → 'text', 'split' or 'short'):
   * 'name': many 系 have it in their name (法律, 資工): names only.
   * 'text': a word of the 分則 (面試): looked for in everything a 系 says.
   * 'split': a place and a 系 stuck together (高雄法律, 交大資工, 師大英文): names only, so no 系 comes up for a word in its notes.
   * 'short': one letter for the school too (高法, 成電機): only when nothing anywhere has the word as it stands.
   */
  function readWord(t) {
    if (t.length < 2 || !/[\u4e00-\u9fff]/.test(t) || placeWord(t)) return 'text';
    const all = U ? [...D.depts, ...U.depts] : D.depts;
    // (long, and no name has it whole: 企業管理臺北 is a place and a 系, not letters found here and there in a name)
    if (t.length > 3 && !all.some(d => nameHay(d).includes(t)) && all.some(d => splitHit(t, d))) return 'split';
    let n = 0;
    for (const d of D.depts) if (nameHit(t, d) && ++n > 5) return 'name';
    if (!n && U) n = U.depts.filter(d => nameHit(t, d)).length;
    if (all.filter(d => hay(d).includes(t)).length < 10 && !all.some(d => nameHay(d).includes(t)) && all.some(d => shortHit(t, d))) return 'short';
    return n || all.some(d => splitHit(t, d)) ? 'split' : 'text';
  }
  /** a, b, c in order inside s (資工 → 資訊工程, 企管 → 企業管理). */
  const subseq = (t, s) => { let i = 0; for (const ch of s) if (ch === t[i] && ++i === t.length) return true; return false; };
  // what students call a school besides its name and its short name on the tiles
  const NICK = { 國立臺灣大學: 'ntu', 國立政治大學: 'nccu', 國立成功大學: 'ncku', 國立清華大學: 'nthu', 國立中興大學: 'nchu', 國立中山大學: 'nsysu', 國立中正大學: 'ccu', 國立臺北大學: 'ntpu', 國立陽明交通大學: 'nycu 交大 陽明 陽明交大 陽交大', 國立臺灣師範大學: 'ntnu 臺師大 臺灣師大', 國立高雄師範大學: '高師大', 國立彰化師範大學: '彰師大', 國立臺北藝術大學: '北藝大', 國立臺灣藝術大學: '臺藝大', 國立臺南藝術大學: '南藝大', 國立臺中教育大學: '中教大', 國立臺北教育大學: '北教大 國北教 國北教大', 臺北市立大學: '市北大 市北教', 義守大學: '義大', 國立中央大學: 'ncu 中大', 中國文化大學: '文大', 國立臺灣海洋大學: '海洋大學', 國立體育大學: '國體 國體大', 國立臺灣體育運動大學: '臺體 臺體大', 臺北醫學大學: '北醫大', 高雄醫學大學: '高醫大', 中山醫學大學: '中山醫大', 中國醫藥大學: '中國醫大', 亞洲大學: '亞大', 國立聯合大學: '聯大', 國立宜蘭大學: '宜大', 國立金門大學: '金大' };
  // what students type for a school: 東吳大學, 東吳, 臺大, 臺灣大學, 交大
  const ALIAS = new Map();
  const aliasesOf = d => { let a = ALIAS.get(d.sid); if (!a) { const n = sch(d); a = [...new Set([n, n.replace(/^國立/, ''), schShort(d), ...(NICK[n] || '').split(' ').filter(Boolean)])].map(normQ).sort((x, y) => y.length - x.length); ALIAS.set(d.sid, a); } return a; };
  const initialOf = (c, d) => c !== '國' && aliasesOf(d).some(a => a[0] === c);
  let schoolNames = null;
  const isFullAlias = t => (schoolNames = schoolNames || new Set(D.depts.flatMap(aliasesOf))).has(t);
  const schoolPart = new Map(); // (part of a school's name too: 師範大學)
  const isSchoolName = t => { let v = schoolPart.get(t); if (v == null) { v = isFullAlias(t) || [...schoolNames].some(a => a.includes(t)); if (schoolPart.size > 500) schoolPart.clear(); schoolPart.set(t, v); } return v; };
  /**
   * One search word: anywhere in the 校系's text, or a school name stuck to a 系 (東吳法律, 政大企管),
   * or a 系 abbreviation whose characters appear in order in its name (資工, 財金, 外文).
   */
  function termHit(t, d, h) {
    // a school's own name (臺大, 臺灣大學) finds that school, not every 系 whose text has the word in it
    if (/(大(學)?|^[a-z]+)$/.test(t) && isSchoolName(t)) return aliasesOf(d).some(a => (isFullAlias(t) ? a === t : a.includes(t))); // 師大 is not 高師大
    if (h.includes(t)) return true;
    const n = normQ(d.n);
    for (const a of aliasesOf(d)) if (t.length > a.length && t.startsWith(a)) { const r = t.slice(a.length); if (whatHit(r, d) || (r.length > 1 && h.includes(r))) return true; }
    return t.length >= 2 && /[\u4e00-\u9fff]/.test(t) && subseq(t, n);
  }
  /** Where a 系 is, as people say it: part of the school's name (高雄, 師範), its city, 南部, 國立 or 私立. */
  const placeHit = (p, d) => { const k = `${p}|${d.sid}|${d.city}`; let v = placeMemo.get(k); if (v == null) { if (placeMemo.size > 5e4) placeMemo.clear(); placeMemo.set(k, v = isPlace(p, d)); } return v; }, placeMemo = new Map();
  const isPlace = (p, d) => p.length > 1 && p !== '大學' && ((placeWord(p) ? regionLabel(CITY_REGION[d.city]) === p || (isPub(d) ? ['國立', '公立'] : ['私立']).includes(p) : aliasesOf(d).some(a => a.startsWith(p)) || normQ(sch(d)).includes(p) || normQ(d.city).startsWith(p)));
  const WHAT1 = { 法: '法律' }; // (one letter that is more than one thing: not 法國語文)
  /** Is this the 系, by its name: 法律, 法律系, 資工, 法. */
  const whatHit = (w, d) => {
    const r = w.replace(/(科系|系所|學系|系)$/, '') || w, n = normQ(d.n);
    return r.length === 1 ? n.includes(WHAT1[r] || r) : n.includes(r) || d.g.some(g => g.includes(r)) || subseq(r, n);
  };
  /** Every way to cut a word in two, a place first (高雄法律) or last (法律高雄): [place, 系]. */
  const cutMemo = new Map(), wayMemo = new Map();
  const memo = (m, k, f) => { let v = m.get(k); if (!v) { if (m.size > 500) m.clear(); m.set(k, v = f(k)); } return v; };
  const cuts = k => memo(cutMemo, k, t => Array.from({ length: Math.max(0, t.length - 2) }, (_, i) => i + 2).flatMap(i => [[t.slice(0, i), t.slice(i)], ...(t.length - i > 1 ? [[t.slice(-i), t.slice(0, -i)]] : [])]));
  const splitHit = (t, d) => ways(t).some(x => cuts(x).some(([p, w]) => placeHit(p, d) && whatHit(w, d)) || (x.length > 2 && whatHit(x, d)));
  const shortHit = (t, d) => splitHit(t, d) || (initialOf(t[0], d) && ways(t.slice(1)).some(w => whatHit(w, d)));
  const nameHay = d => { let h = nameCache.get(d); if (!h) nameCache.set(d, h = normQ(`${sch(d)} ${schShort(d)} ${d.n} ${d.c} ${d.g.join(' ')}`)); return h; }, nameCache = new Map();
  // one 系, two spellings: 英文系 is 英語學系 at some schools, 都市計畫 is 都市計劃
  const ways = k => memo(wayMemo, k, t => [t, ...[['英文', '英語'], ['英語', '英文'], ['計畫', '計劃']].filter(([a]) => t.includes(a)).map(([a, b]) => t.replace(a, b))]);
  const placeWord = t => ['國立', '公立', '私立'].includes(t) || REGIONS.some(r => regionLabel(r) === t);
  // (a city alone, 高雄 or 高雄市, is every school in it)
  const nameHit = (t, d) => (placeWord(t) ? placeHit(t, d) : (t.length > 1 && normQ(d.city).startsWith(t)) || ways(t).some(x => termHit(x, d, nameHay(d))));
  const wordHit = (read, t, d) => {
    const how = read.get(t);
    return nameHit(t, d) || (how === 'short' ? shortHit(t, d) : how === 'split' ? splitHit(t, d) : how === 'text' && !placeWord(t) && termHit(t, d, hay(d)));
  };
  /** What was typed, read once: {terms, hit(d), near(d), halves(all the 系 on the path)}. */
  function reader(q) {
    const x = normQ(String(q || '').trim());
    const terms = x ? x.split(/[\s,，、+＋]+/).filter(Boolean) : [];
    const how = new Map(terms.map(t => [t, readWord(t)]));
    /** Does what was typed in the search find this 系? */
    const hit = d => terms.every(t => wordHit(how, t, d));
    /** What comes first: the 系 whose name begins with what was typed (醫學系 before 牙醫, 高法: 法律學系 before 政治法律學系), then any name that has it, then a match elsewhere. */
    const near = d => {
      const n = normQ(d.n), leads = t => Array.from({ length: t.length }, (_, i) => t.slice(i)).some(x => x !== '系' && n.startsWith(x));
      return terms.some(leads) ? 0 : terms.every(t => how.get(t) !== 'text' || nameHit(t, d)) ? 1 : 2;
    };
    /** Nothing found: the place and the 系 that were typed do exist, just not together (高醫法律). */
    function halves(all) {
      if (all.some(hit)) return []; // (it does exist: a filter leaves it out)
      const c = terms.length === 1 && terms[0].length > 3 && cuts(terms[0]).find(([p, w]) => all.some(d => placeHit(p, d)) && w.length > 1 && all.some(d => whatHit(w, d)));
      return c || [];
    }
    return { terms, hit, near, halves };
  }

  // ------------------------------------------------------------------ in order, and the two paths
  const isGood = t => t === '穩' || t === '適中';
  // How hard a 系 was in 115, as 前 x% of 115 考生 (smaller = harder); 分發 on the same scale. Not your scores: once.
  const TOP = new Map();
  const xTop = d => {
    if (!TOP.has(d)) { const x = d.isU ? L.uacSelectivity(d, UT) : L.cutTop(d, D.pct); TOP.set(d, d.isU ? (x == null ? null : 100 - x) : x); }
    return TOP.get(d);
  };
  // hardest to get into first; no 115 門檻 last
  const hardFirst = (a, b) => (xTop(a) ?? 101) - (xTop(b) ?? 101);
  /** A list in one of the orders 校系 has (key); near(d): what a search puts first. */
  function inOrder(list, k, tierOf, near = () => 0) {
    const day = d => (d.idays && d.idays.length ? d.idays.slice().sort()[0] : '99'), tier = new Map(list.map(d => [d, L.TIERS.indexOf(tierOf(d))]));
    // no 115 門檻, no 甄試 and no 名額 go last; a 系 whose 檢定 you miss goes after the ones you could still reach
    const blocked = (a, b) => (tierOf(a) === '不符' ? 1 : 0) - (tierOf(b) === '不符' ? 1 : 0);
    const by = {
      hard: (a, b) => blocked(a, b) || hardFirst(a, b),
      easy: (a, b) => blocked(a, b) || (xTop(b) ?? -1) - (xTop(a) ?? -1),
      safe: (a, b) => tier.get(a) - tier.get(b) || hardFirst(a, b),
      date: (a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : hardFirst(a, b)),
      quota: (a, b) => (b.q ?? -1) - (a.q ?? -1) || hardFirst(a, b),
      sat: (a, b) => (b.sp ?? -1) - (a.sp ?? -1) || hardFirst(a, b),
      satLow: (a, b) => (a.sp || 0) - (b.sp || 0) || hardFirst(a, b),
      code: () => 0,
    }[k];
    return list.slice().sort((a, b) => near(a) - near(b) || by(a, b) || (a.c < b.c ? -1 : 1));
  }

  // ------------------------------------------------------------------ what a 系 asks
  function thFailParts(th) {
    const out = [];
    const either = th.items.filter(i => i.either);
    if (either.length && !either[0].groupOk) {
      const same = either.every(i => i.label === either[0].label);
      const taken = either.filter(i => i.mine != null);
      const gaps = taken.filter(i => i.need != null).map(i => i.need - i.mine);
      out.push({
        // you took only one of them: it is the one that has to reach its 標
        what: taken.length === 1 ? `${subj(taken[0].k)} ${taken[0].label}` : same ? `數A或數B ${either[0].label}` : either.map(i => `${ABBR[i.k]} ${i.label}`).join(' 或 '),
        // the line already names the subject you took: just its numbers (要 6・你 3)
        need: taken.length === 1 ? String(taken[0].need ?? '?') : same && either.every(i => i.need === either[0].need) ? String(either[0].need ?? '?') : either.map(i => `${ABBR[i.k]} ${i.need ?? '?'}`).join(' 或 '),
        mine: taken.length === 1 ? String(taken[0].mine) : taken.length ? taken.map(i => `${ABBR[i.k]} ${i.mine}`).join('、') : '都沒考',
        gap: gaps.length ? Math.min(...gaps) : null,
      });
    }
    th.items.filter(i => !i.either && !i.ok).forEach(i => out.push({
      what: `${subj(i.k)} ${i.label}`,
      need: i.k === '聽' ? i.need + ' 級' : String(i.need ?? '?'),
      mine: i.mine == null ? '沒考' : String(i.mine),
      gap: i.k !== '聽' && i.mine != null && i.need != null ? i.need - i.mine : null,
    }));
    return out;
  }
  /** What keeps you out of a 系 altogether: each 檢定 not reached, each subject not taken. */
  function blockersOf(d, e) {
    if (!e || e.tier !== '不符') return [];
    if (d.isU) return [...e.thFail.map(alts => alts.map(a => (a.k === '聽' ? '英聽 ' : subj(a.k) + ' ') + a.t).join(' 或 ')), ...e.missing.map(k => '沒考' + uName(k))];
    return e.th.ok ? ['沒考要篩選的科目'] : thFailParts(e.th).map(x => x.what);
  }
  /** What other scores do to a list: how many move up, how many open, how many are 有把握 then. */
  function gain(scope, was, then) {
    let up = 0, unlock = 0, good = 0;
    for (const d of scope) {
      const t0 = was(d), t1 = then(d);
      if (L.TIERS.indexOf(t1) < L.TIERS.indexOf(t0) && t1 !== '無資料') up++;
      if (t0 === '不符' && t1 !== '不符') unlock++;
      if (isGood(t1)) good++;
    }
    return { up, unlock, good };
  }
  // the 系 open on both paths, in one order of difficulty (logic.js routeScale). Not your scores: once.
  let RSCALE = null;
  const routeOrder = () => RSCALE || (RSCALE = L.routeScale(Object.keys(UTWIN).map(c => {
    const a = L.cutTop(BY_CODE[c], D.pct), u = UTWIN[c].map(x => L.uacSelectivity(x, UT)).filter(x => x != null);
    return a == null || !u.length ? null : { c, a: 100 - a, u: Math.max(...u) };
  }).filter(Boolean)));
  /**
   * 申請 vs 分發 on the 系 open both ways. low(k): the 分發 tiers with every estimated 分科 k 級分 lower.
   * lead(k): how much harder 分發's best are than 申請's then (logic.js routeLead).
   */
  function pathCompare(scope, us, tA, tU, low) {
    const appGood = scope.filter(d => isGood(tA(d)));
    const appSet = new Set(appGood.map(d => d.c));
    const uGood = us.filter(d => isGood(tU(d)));
    const uOnly = uGood.filter(d => !d.twin || !appSet.has(d.twin));
    const uTwins = new Set(uGood.map(d => d.twin).filter(Boolean));
    const aOnly = appGood.filter(d => !uTwins.has(d.c));
    const order = routeOrder(), inScope = new Set(scope.map(d => d.c)), both = us.filter(u => u.twin && order.has(u.twin) && inScope.has(u.twin));
    const open = new Set(both.map(u => u.twin)), A = appGood.map(d => d.c).filter(x => open.has(x));
    const lead = k => { const t = k ? low(k) : tU; return L.routeLead(A, [...new Set(both.filter(u => isGood(t(u))).map(u => u.twin))], order); };
    return {
      app: appGood, uac: uGood, aOnly, uOnly, lead,
      aBest: appGood.slice().sort(hardFirst).slice(0, 3),
      uBest: uGood.slice().sort((x, y) => (L.uacSelectivity(y, UT) || 0) - (L.uacSelectivity(x, UT) || 0)).slice(0, 3),
    };
  }
  // 分發 is ahead when its best are this many places harder, and still are with every estimated 分科 AST_SLIP 級分 lower
  const LEAD = 4, AST_SLIP = 6;
  /** One sentence: which path suits these scores better (or what is missing to tell). */
  function pathVerdict(p, hasAst) {
    if (!hasAst) return ['先選要考的分科，才能比分發', 'even'];
    if (!p.uac.length && !p.app.length) return ['兩條路現在都很難，先把成績拉上來', 'bad'];
    if (!p.uac.length) return ['申請比較有機會，分科當備案', 'app'];
    const now = p.lead(0);
    if (now <= -LEAD) return ['申請比較有利，分科當備案', 'app'];
    if (now < LEAD) return ['兩條路差不多，先試申請', 'even'];
    return p.lead(AST_SLIP) >= LEAD ? ['分科可能讓你上更好的系，值得拚', 'uac'] : ['分科要考得很好才划算，先準備申請', 'if'];
  }

  // ------------------------------------------------------------------ whose scores
  const optsFor = c => ({ std: c.std, thS: c.thS, stdByYear: D.std, stdYear: c.stdYear, pct: D.pct });
  /** get(): the saved state ({scores, stdYear, stdCustom, src, mocks, astSrc, astPick, ast}), as it is when asked. */
  function judge(get) {
    /** The 學測 五標 used for 檢定 with 學測 級分: a 學年度's, or the user's own (自訂, e.g. 116 once published). */
    const STD = () => (get().stdYear === 'custom' ? get().stdCustom : D.std[get().stdYear]);
    const stdName = () => (get().stdYear === 'custom' ? '自訂五標' : `${get().stdYear} 學年度學測五標`);
    /**
     * The scores every 落點 is judged on ("context"), from st.src:
     * - 學測級分: S = what you typed; 檢定 against the chosen 學測 五標.
     * - a 模考: 檢定 compares the 模考's own 級分 (thS) with that 模考's own 五標 (std; a subject without them
     *   falls back to the 學測 五標), and 倍率篩選 uses the 模考 read as 學測 級分 by rank (S), since the 115 cuts
     *   are 學測 級分. 英聽 and APCS come from the 模考 when it has them, else from your 學測 entries.
     */
    const srcMock = () => (get().src !== 'test' && get().mocks.find(m => m.id === get().src)) || null;
    /** Subjects you set to 沒考 on 學測級分 (once you filled any): left out everywhere, a 模考's score in them too. */
    const skipped = () => (SCORE_KEYS.some(k => L.val(get().scores, k) != null) ? SCORE_KEYS.filter(k => L.val(get().scores, k) == null) : []);
    /** A 模考's scores without the subjects you do not take (第一、二次 數A、數B are one paper: many fill both). */
    function msc(m) {
      const sk = skipped();
      if (!sk.length || !sk.some(k => L.val(m.s, k) != null)) return m.s;
      const s = { ...m.s };
      sk.forEach(k => { s[k] = ''; });
      return s;
    }
    function ctxFor(m) {
      if (!m) return { key: 'test', S: get().scores, thS: get().scores, std: STD(), stdYear: get().stdYear, mock: null, eq: {}, own: [], name: '學測級分', stdName: stdName() };
      const { S: conv, eq } = mockAsTest(m);
      const ms = msc(m), extra = { 聽: m.s.聽 || get().scores.聽, 識: get().scores.識, 實: get().scores.實 };
      const base = STD(), std = {};
      for (const k of SCORE_KEYS) std[k] = (m.std && m.std[k]) || base[k];
      const own = SCORE_KEYS.filter(k => m.std && m.std[k]);
      return { key: m.id, S: { ...cleanScores(conv), ...extra }, thS: { ...cleanScores(ms), ...extra }, std, stdYear: null, mock: m, eq, own, name: mName(m), stdName: own.length ? `${mName(m)}的五標` : stdName() };
    }
    /**
     * What-ifs (試算, 怎麼進步) are typed on the scale you see: with a 模考 in use, that 模考's own 級分 against its own
     * 五標 (檢定), converted by rank to 學測 級分 only for 倍率篩選, exactly as the 模考 itself is judged.
     */
    function atRaw(c, R) {
      if (!c.mock) return { S: R, thS: R };
      const S = { ...R };
      for (const k of SCORE_KEYS) { const e = L.mockToTest(c.mock.std, k, L.val(R, k), D.pct); if (e) S[k] = String(e.g); }
      return { S, thS: R };
    }
    const evalAt = (d, c, R) => { const x = atRaw(c, R); return L.evaluate(d, x.S, { ...optsFor(c), thS: x.thS }); };
    function mockAsTest(m) {
      const ms = msc(m), S = { ...ms }, eq = {};
      for (const k of SCORE_KEYS) {
        const e = L.mockToTest(m.std, k, L.val(ms, k), D.pct);
        if (e) { eq[k] = e; S[k] = String(e.g); }
      }
      return { S, eq };
    }
    /** The 分科 that count: your own numbers (own), or estimates for what goes with the 學測 in use (S) and what you changed about it. */
    function astPlan(S, own = get().astSrc === 'own') {
      if (own) return get().ast || {};
      const o = astDefault(S);
      for (const [k, y] of Object.entries(get().astPick || {})) if (y) o[k] = 'e'; else delete o[k];
      return o;
    }
    return { STD, stdName, srcMock, skipped, msc, ctxFor, atRaw, evalAt, mockAsTest, astPlan };
  }
  return {
    SCHOOL, BY_CODE, REGIONS, regionLabel, CITY_REGION, DEFAULT_CATS, ST2, SAT, SAT_BY, COMBO_OF, COMBO_KEYS, ST2_TEST,
    BL, TL, SCORE_KEYS, ABBR, U, UT, UTWIN, AST_FROM, astDefault, H4, MOCK_REF, presetOf,
    mName, cleanStdPart, cleanScores, MOCK_KEYS, mockPreset, sch, SCH_SHORT, schShort, isPub, catOf, subj, partsLabel,
    mdOf, rocDate, rocText, daysText, shortItem, partsLine, requirementParts, requirementLine, catOk, aliasesOf, ways,
    optsFor, ASTK, astName, uName, isGood, xTop, hardFirst, inOrder, thFailParts, blockersOf, gain, routeOrder, comparePaths: pathCompare, LEAD, REVIEW, pathVerdict,
    reader, judge,
  };
});
