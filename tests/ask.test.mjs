// The AI apps' door asked over the site's own files (ask.mjs): the page's search, rules and 考古題 scoring, with no page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { makeAsks, markup } from '../ask.mjs';
import Papers from '../src/papers.js';

const read = async path => new Response(await readFile(new URL(`../docs/${path || 'index.html'}`, import.meta.url)));
const asks = makeAsks(read);
const you = { scores: { 國: 12, 英: 11, 數A: 8, 社: 12, 自: 9, 聽: 'B' }, stdYear: '115' };

test('校系 found as the page finds them, with the 落點 for these scores', async () => {
  const r = await asks.find({ q: '高法', you });
  assert.ok(r.depts.every(d => /高雄/.test(d.name)) && r.depts[0].name.endsWith('法律學系'));
  assert.match(r.depts[0].reach, /有把握|差一點|很難|沒資料/);
  assert.ok(r.depts[0].why && r.depts[0].screening && r.depts[0].interview);
  const south = await asks.find({ where: ['南部'], fields: ['法政'], school: '公立', reach: ['有把握', '差一點'], you, limit: 40 });
  assert.ok(south.found > 0 && south.depts.every(d => /有把握|差一點/.test(d.reach)));
  const uac = await asks.find({ q: '臺大', path: '分發', you, limit: 5 });
  assert.ok(uac.depts.length === 5 && uac.depts.every(d => /^\d{4}$/.test(d.code) && d.name.startsWith('國立臺灣大學')));
  assert.equal((await asks.find({ q: '臺大電機' })).depts[0].reach, undefined, 'no scores: no 落點');
  await assert.rejects(asks.find({ reach: ['有把握'] }), e => e.say);
  await assert.rejects(asks.find({ where: ['火星'], you }), e => e.say);
  assert.match((await asks.find({ q: '高醫法律', you })).note, /分開都有/);
});

test('one 校系 in full, a name that fits several asks which', async () => {
  const { depts: [d] } = await asks.dept({ codes: ['001012'], you });
  assert.equal(d.name, '國立臺灣大學 中國文學系');
  assert.ok(d.secondStage.length && d.documents.length && d.dates.uploadBy && d.official.startsWith('https://') && d.otherPath.length);
  assert.ok(d.documents.flatMap(x => x.items).every(x => typeof x === 'string' && !/^[A-Q]$/.test(x)));
  assert.ok((await asks.dept({ q: '政大企管', you })).depts || (await asks.dept({ q: '政大企管', you })).choose);
  assert.ok((await asks.dept({ q: '法律' })).choose.length > 5);
  assert.equal((await asks.dept({ codes: ['0001'], you })).depts[0].path, '分發入學');
  await assert.rejects(asks.dept({ codes: ['999999'] }), e => e.say);
});

test('a saved list: each named, clashing 甄試 days said', async () => {
  const r = await asks.list({ codes: ['001012', '004442', '000000'], you });
  assert.deepEqual(r.depts.map(d => !!d.unknown), [false, false, true]);
  assert.ok(Array.isArray(r.clashes));
});

test('a 模考 judges by its own 五標, and 翰林’s are filled in', async () => {
  const m = await asks.mock({ name: '第三次學測模擬考', scores: { 國: 12, 英: 9 } });
  assert.equal(m.d, '2026-10-28');
  assert.equal(m.std.國.頂標, 13);
  const own = await asks.mock({ name: '校內模考', date: '2026-11-11', scores: { 國: 12 } });
  assert.equal(own.std, null);
  const byMock = await asks.find({ q: '政大', you: { ...you, mock: m }, limit: 3 });
  assert.ok(byMock.byReach);
  await assert.rejects(asks.mock({ name: 'x', scores: {} }), e => e.say);
});

test('what to study, and which path', async () => {
  const r = await asks.improve({ you, scores: { 英: 14 } });
  assert.equal(r.subjects.length, 6);
  assert.ok(r.subjects.find(s => s.subject === '英文').more[2].betterDepts > 0);
  assert.ok(r.subjects.find(s => s.now === '沒考').more.map(m => m.to).join() === '3,5,9,11', 'a subject not taken: its 標, not 1 級分');
  assert.ok(r.withThoseScores.better > 0 && r.whichPath.verdict);
  await assert.rejects(asks.improve({ you: {} }), e => e.say);
});

test('考古題: listed, picked, one named, no answer until asked', async () => {
  assert.equal((await asks.questions({ list: true })).papers.length, 72);
  const r = await asks.questions({ subject: '數A', count: 4 });
  assert.equal(r.questions.length, 4);
  assert.ok(r.questions.every(q => q.from.endsWith('數學A') && !('answer' in q) && !q.pictures));
  const { questions: [q] } = await asks.questions({ paper: 'gsat-115-ma', numbers: [1], answers: true });
  assert.match(q.question, /機率皆為1\/3/);
  assert.deepEqual([q.answer, q.options['2']], ['2', '30元']);
  assert.ok((await asks.questions({ keys: ['gsat-115-ma#19'], answers: true })).questions[0].markingGuide.includes('法向量'));
  const inPicture = await asks.questions({ paper: 'gsat-115-soc', numbers: [20] });
  assert.deepEqual(inPicture.images.map(i => i.name), inPicture.questions[0].pictures);
  assert.equal(Buffer.from(inPicture.images[0].data, 'base64').toString('latin1', 8, 12), 'WEBP');
  await assert.rejects(asks.questions({ subject: '體育' }), e => e.say);
  await assert.rejects(asks.questions({ paper: '../../x' }), e => e.say);
});

test('an answer is marked as the page marks it', async () => {
  const m = (number, answer, paper = 'gsat-115-ma') => asks.mark({ paper, number, answer });
  assert.deepEqual([(await m(1, '(2)')).right, (await m(1, '3')).right], [true, false]);
  assert.equal((await m(19, 'x')).written, true);
  // every question of every paper, given its own answer, is right
  let n = 0;
  for (const p of JSON.parse(readFileSync(new URL('../docs/exams/index.json', import.meta.url)))) {
    const s = readFileSync(new URL(`../docs/exams/${p.id}.js`, import.meta.url), 'utf8');
    for (const q of Papers.prep(JSON.parse(s.slice(s.indexOf('(') + 1, s.lastIndexOf(')')))).qs) {
      if (q.type === 'open' || q.ans === '＊') continue;
      const r = await m(q.n, Array.isArray(q.ans) ? q.ans.join('') : q.ans, p.id);
      assert.ok(r.right && r.got === q.pts, `${p.id} ${q.n} ${q.ans}`);
      n++;
    }
  }
  assert.ok(n > 2000);
});

test('markup in words: formulas on one line, entities, nothing lost', () => {
  assert.equal(Papers.wordsOf(markup('設<math><mfrac><mn>1</mn><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow></mfrac></math> &lt; 3<br>好')), '設1/(x+1) < 3\n好');
});
