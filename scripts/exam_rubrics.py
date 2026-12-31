"""Each 非選擇題's own part of 大考中心's 評分原則, where parse_exams.py keeps the whole paper's, a cut of
its introduction, or one stopped at a page break: what Orbit AI marks by, and what 「評分原則」 shows. Run after parse_exams.py / paper_pages.py:
python3 scripts/exam_rubrics.py [--dry] [--words] [id …]
The text goes in the paper's file; a guide that is a drawing or formulas also as pictures (pages/<id>-g<n>-<k>.webp)."""
import json, re, sys, unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

DIR = Path(__file__).resolve().parent.parent / 'docs' / 'exams'
ANS = r'滿\s*分\s*參\s*考\s*答\s*案'


# The PDFs' Symbol font comes out as private characters: the signs they are (a lost − or √ is a wrong answer). Bracket pieces
# of a tall formula, and its size marks, say nothing in a line of text.
SYMBOL = {0x28: '(', 0x29: ')', 0x2b: '+', 0x2d: '−', 0x3a: ':', 0x3c: '<', 0x3d: '=', 0x3e: '>', 0x44: 'Δ', 0x47: 'Γ', 0x4c: 'Λ', 0x50: 'Π', 0x52: 'Ρ', 0x53: 'Σ', 0x57: 'Ω',
          0x5b: '[', 0x5c: '∴', 0x5d: ']', 0x5e: '⊥', 0x61: 'α', 0x62: 'β', 0x64: 'δ', 0x65: 'ε', 0x67: 'γ', 0x6c: 'λ', 0x6d: 'μ', 0x6e: 'ν', 0x6f: '°', 0x70: 'π', 0x71: 'θ', 0x72: 'ρ',
          0x73: 'σ', 0x74: 'τ', 0x77: 'ω', 0xa2: '′', 0xa3: '≤', 0xa5: '∞', 0xae: '→', 0xb0: '°', 0xb1: '±', 0xb3: '≥', 0xb4: '×', 0xb9: '≠', 0xbb: '≈', 0xce: '∈', 0xd0: '∠', 0xd6: '√',
          0xd7: '·', 0xde: '⇒', 0xe5: 'Σ', 0xf2: '∫'}
CJK = r'\u3000-\u303f\u3400-\u9fff\uff00-\uffef'
unspace = lambda t: re.sub(f'(?<=[{CJK}])[ \\t]+(?=[{CJK}])', '', t)
signs = lambda t: re.sub(r'[\ue000-\uf8ff]', lambda m: SYMBOL.get(ord(m[0]) - 0xf000, ''), t)
# (some fonts give a character's look-alike: 零 as U+F9B2, a radical for the character)
plain = lambda t: re.sub(r'[\u2e80-\u2fdf\uf900-\ufaff]', lambda m: unicodedata.normalize('NFKC', m[0]), t)


def tidy(t):
    t = signs(re.sub(r'\n\s*\d{1,2}\s*(?=\f|\Z)', '\n', t)).replace('\f', '\n')  # page numbers go too
    t = re.sub(r'\n[^\n]*(?:學科能力測驗|分科測驗|各題的)[^\n]*(?:\n[^\n]*)?說明如下\s*[：:。]?\s*$', '', unspace(plain(t)).strip())
    t = re.sub(r'\n[ \t]*(?:[一二貳參]、?|第\s*\d+\s*-\s*\d+\s*題|第[壹貳參]部分[^\n]*)\s*$', '', t)
    return re.sub(r'\n{2,}', '\n', re.sub(r'(?m)^[ \t]+$|[ \t]+$', '', t)).strip()


# 英文作文's 表一, whose columns come out of the PDF in pieces (the same table every year, 111-115)
TABLE = """表一、英文作文評分指標（四項各 5 分，合計 20 分；特優 19-20、優 15-18、可 10-14、差 5-9、劣 0-4）
內容：優（5-4 分）主題（句）清楚切題，並有具體、完整的相關細節支持。可（3 分）主題不夠清楚或突顯，部分相關敘述發展不全。差（2-1 分）主題不明，大部分相關敘述發展不全或與主題無關。劣（0 分）文不對題或沒寫（其他各項均以零分計算）。
組織：優（5-4 分）重點分明，有開頭、發展、結尾，前後連貫，轉承語使用得當。可（3 分）重點安排不妥，前後發展比例與轉承語使用欠妥。差（2-1 分）重點不明、前後不連貫。劣（0 分）全文毫無組織或未按提示寫作。
文法、句構：優（5-4 分）全文幾無文法、格式、標點錯誤，文句結構富變化。可（3 分）文法、格式、標點錯誤少，且未影響文意之表達。差（2-1 分）文法、格式、標點錯誤多，且明顯影響文意之表達。劣（0 分）全文文法錯誤嚴重，導致文意不明。
字彙、拼字：優（5-4 分）用字精確、得宜，且幾無拼字、大小寫錯誤。可（3 分）字詞單調、重複，用字偶有不當，少許拼字、大小寫錯誤，但不影響文意之表達。差（2-1 分）用字、拼字、大小寫錯誤多，明顯影響文意之表達。劣（0 分）只寫出或抄襲與題意有關的零碎字詞。
字數明顯不足者，扣總分 1 分；未分段者，亦扣總分 1 分。"""


def cut(whole, n):
    """第 n 題, whole: up to the next one's heading, over any page break (parse_exams.py stopped at those)."""
    if isinstance(n, int):
        heads = [m for m in re.finditer(r'(?m)^[ \t\f]*第\s*(\d+)\s*(?:[（(]\s*\d\s*[)）]\s*)?題(?=[^\n]{0,30}$)', whole) if re.search(ANS + r'|評\s*分', whole[m.end():m.end() + 160])]
        if n == 64 and '第 63 題' in whole and not any(int(m[1]) == 64 for m in heads):  # (gsat-114-soc: 大考中心 printed 第 64 題 as a second 「第 63 題」)
            return whole[[m for m in heads if int(m[1]) == 63][-1].start():].strip()
        mine = [i for i, m in enumerate(heads) if int(m[1]) == n]  # (第 24 (1) 題, 第 24 (2) 題: both)
        if mine:
            e = (mine[0] if n == 63 else mine[-1]) + 1
            return whole[heads[mine[0]].start():heads[e].start() if e < len(heads) else len(whole)].strip()
    return None


def english(whole, n):
    """英文's 混合題 share one short table of answers and rules; the 作文 has what this year's asks for, then 表一."""
    if n == '中譯英':
        w = unspace(whole)
        ask = re.search(r'(中譯英部分.*?)英文作文部分', re.sub(r'\s*\n\s*', '', w), re.S)
        m = re.search(r'第參部分、非選擇題(.*?)(?=(?m:^[ \t]*(?:[一二]、\s*)?英文作文\s*$))', w, re.S)
        return '\n'.join(x for x in (ask and ask[1], m and m[1]) if x) or None
    if n == '英文作文':
        ask = re.search(r'英文作文部分，(.*?)請參閱', re.sub(r'\s+', '', whole))
        return (f'今年的作文：{ask[1]}\n\n' if ask else '') + TABLE
    m = re.search(r'第貳部分、混合題(.*?)第參部分', unspace(whole), re.S)
    return ('混合題（下表依題號）' + re.sub(r'\n{2,}', '\n', m[1])).strip() if m else None


def essay(whole, n):
    """國寫: this 大題's own table or paragraph."""
    w = unspace(whole)
    b = [i.start() for i in re.finditer(r'(?m)^[ \t\f]*(?:（二）第二大題|第二大題要求)', w)][-1]
    a = [i.start() for i in re.finditer(r'(?m)^[ \t\f]*(?:（一）第一大題|第一大題分二小題)', w) if i.start() < b]
    # (級分 first, then this one's rules: how a marker is told to place an essay, 114-115's own words)
    how = '閱卷先分 A、B、C 三等，再判斷屬於原級或＋級，最後在該級的分數裡依表現（內容、錯別字、標點）選最適當的分數。\n'
    return how + re.sub(r'(?m)^\s*\d\s*$\n?', '', w[a[0]:b] if n == '一' else w[b:]).strip()


# Where the words of the guide aren't the whole of it: formulas (their fractions fall apart as text) and answers that are drawings.
DRAWN = re.compile(r'畫出|繪出|繪製|作圖|繪圖|結構式|標示|圈選|箭頭|符號|曲線')
FORMULAS = {'數學A', '數學B', '數學甲', '數學乙', '物理', '化學', '自然'}


def drawn(p):
    """{n: [[file, height ÷ width], …]}: that part of the 評分原則 as 大考中心 printed it, a picture a page."""
    import pdfplumber
    from PIL import ImageChops, Image
    from paper_pages import PAGES, RAW, raster, save
    f = RAW / f"{p['stem']}-rubric.pdf"
    s = (DIR / f"{p['id']}.js").read_text(encoding='utf-8'); d = json.loads(s[s.index('(') + 1:s.rindex(')')])
    want = [q['n'] for q in d['items'] if q['k'] == 'q' and q['type'] == 'open' and isinstance(q['n'], int) and (d['subj'] in FORMULAS or d['subj'] != '英文' and DRAWN.search(q.get('rubric') or ''))]
    if not want or not f.exists():
        return p['id'], {}, []
    heads, ends = [], []
    with pdfplumber.open(str(f)) as pdf:
        for pi, page in enumerate(pdf.pages):
            lines = []
            for w in sorted(page.extract_words(), key=lambda w: w['bottom']):
                if lines and w['bottom'] - lines[-1][-1]['bottom'] < 2.5:
                    lines[-1].append(w)
                else:
                    lines.append([w])
            rows = [(min(w['top'] for w in l), re.sub(r'\s', '', ''.join(w['text'] for w in sorted(l, key=lambda w: w['x0'])))) for l in lines]
            foot = [y for y, t in rows if re.fullmatch(r'-?\d{1,2}-?', t) and y > float(page.height) - 90]
            ends.append(min(foot) - 3 if foot else float(page.height) - 40)
            for k, (y, t) in enumerate(rows):
                m = re.match(r'第(\d+)(?:[（(]\d[)）])?題', t)
                near = ''.join(t for _, t in rows[k:k + 6])
                if m and len(t) < 32 and re.search('參考答案|評分', near):
                    heads.append((pi, y, int(m[1])))
        wide = float(pdf.pages[0].width)
    if p['id'] == 'gsat-114-soc':  # (its 第 64 題 is printed 「第 63 題」 again)
        heads[-1] = (*heads[-1][:2], 64)
    out, miss = {}, []
    for n in want:
        mine = [i for i, h in enumerate(heads) if h[2] == n]
        if not mine:
            miss.append(f"{p['id']}#{n}"); continue
        (pi, y, _), nxt = heads[mine[0]], heads[mine[-1] + 1] if mine[-1] + 1 < len(heads) else (len(ends) - 1, ends[-1], 0)
        for pg in range(pi, nxt[0] + 1):
            y0, y1 = (y - 4 if pg == pi else 40), (nxt[1] - 4 if pg == nxt[0] else ends[pg])
            if y1 - y0 < 12:
                continue
            im = raster(f, pg, 125, (40, y0, wide - 40, y1), grey=True).convert('L')
            b = ImageChops.difference(im, Image.new('L', im.size, 255)).point(lambda v: 255 if v > 60 else 0).getbbox()
            if not b or b[3] - b[1] < 14:
                continue
            im = im.crop((0, max(0, b[1] - 6), im.width, min(im.height, b[3] + 6)))
            out.setdefault(n, []).append([save(im, f"{p['id']}-g{n}-{len(out.get(n, []))}.webp"), round(im.height / im.width, 4)])
    keep = {n for v in out.values() for n, _ in v}
    for old in PAGES.glob(f"{p['id']}-g*.webp"):  # (an earlier run's)
        if old.name not in keep:
            old.unlink()
    j = PAGES / f"{p['id']}.js"
    t = j.read_text(encoding='utf-8'); o = json.loads(t[t.index('(') + 1:t.rindex(')')])
    o['guide'] = out
    j.write_text('window.paperLoaded(' + json.dumps(o, ensure_ascii=False, separators=(',', ':')) + ');\n', encoding='utf-8')
    return p['id'], out, miss


if __name__ == '__main__':
    dry, left, ids = '--dry' in sys.argv, [], [a for a in sys.argv[1:] if a[0] != '-']
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    for f in sorted(DIR.glob('*.js')):
        s = f.read_text(encoding='utf-8'); d = json.loads(s[s.index('(') + 1:s.rindex(')')]); done = []
        for q in d['items']:
            if q['k'] != 'q' or q['type'] != 'open':
                continue
            by = essay if d['subj'] == '國寫' else english if d['subj'] == '英文' else cut
            r = tidy(by(d.get('rubric') or '', q['n']) or '')
            if r and r != q.get('rubric'):
                q['rubric'] = r; done.append(f"{q['n']}:{len(r)}")
            elif r:
                pass
            else:
                left.append(f"{d['id']}#{q['n']} kept")
        for q in d['items']:
            if q.get('rubric') and tidy(q['rubric']) != q['rubric']:
                q['rubric'] = tidy(q['rubric']); done.append(f"{q['n']}~")
        if done:
            print(d['id'], *done)
            if not dry:
                f.write_text('window.examLoaded(' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + ');\n', encoding='utf-8')
    print('left', left)
    if not dry and '--words' not in sys.argv:
        with ProcessPoolExecutor() as ex:
            for pid, out, miss in ex.map(drawn, [p for p in json.loads((DIR / 'index.json').read_text(encoding='utf-8')) if not ids or p['id'] in ids]):
                if out or miss:
                    print(pid, {n: len(v) for n, v in out.items()}, 'MISSING ' + str(miss) if miss else '')
