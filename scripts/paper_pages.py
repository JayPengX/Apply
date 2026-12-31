#!/usr/bin/env python3
"""The printed pages for 像真的考試: 大考中心's own 題本, page by page, and the boxes of its own 答題卷.

From data/raw/exams (fetch_exams.py --pages), for every paper in docs/exams/index.json:
  docs/exams/pages/<id>-<n>.webp      each page of the 題本 (grey, 1500 px wide)
  docs/exams/pages/<id>-b<n>-<k>.webp the box(es) of the 答題卷 a 非選擇題 is written in, as printed
  docs/exams/pages/<id>.js            window.paperLoaded({ id, n, r, at, box }):
     n pages, r their height ÷ width; at[q] = [page, y, x] where the question starts (parts of the page),
     box[q] = [[file, width in cm, height ÷ width], …]

Usage: python3 scripts/paper_pages.py [id …]   (all when none is given)
"""
import io
import json
import re
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pdfplumber
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from parse_exams import OUT, RAW, Pdf, locate, norm_text  # noqa: E402

PAGES = OUT / 'pages'
W = 1500
# the 答題卷 is A3 folded once: on each side two A4 halves, the 題號 column then the box
HALVES = ((42.5, 71, 553), (638, 666, 1148))
CM = 72 / 2.54


def raster(path, page, res, box=None, grey=False):
    """One page (or a box of it, in points) as a picture."""
    cut = []
    if box:
        x0, y0, x1, y1 = (v * res / 72 for v in box)
        cut = ['-x', str(round(x0)), '-y', str(round(y0)), '-W', str(round(x1 - x0)), '-H', str(round(y1 - y0))]
    out = subprocess.run(['pdftoppm', '-r', str(res), '-f', str(page + 1), '-l', str(page + 1), *cut, *(['-gray'] if grey else []), str(path)], capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(out))


def save(im, name):
    """Printed text is smallest and sharpest kept exact in 8 greys (or 16 colours); a page of photos, compressed."""
    few = im.point(lambda v: round(round(v * 7 / 255) * 255 / 7)).convert('RGB') if im.mode == 'L' else im.quantize(16, dither=Image.Dither.NONE).convert('RGB')
    a, b = io.BytesIO(), io.BytesIO()
    few.save(a, 'WEBP', lossless=True, quality=100, method=6)
    im.save(b, 'WEBP', quality=50, method=6)
    (PAGES / name).write_bytes(min(a.getvalue(), b.getvalue(), key=len))
    return name


def boxes(sheet, opens):
    """{question: [(page, x0, y0, x1, y1), …]} for the 非選擇題 of one 答題卷."""
    out = {}
    with pdfplumber.open(str(sheet)) as pdf:
        for pi, page in enumerate(pdf.pages):
            words, rects = page.extract_words(), page.rects + page.lines
            for x0, xm, x1 in HALVES:
                near = lambda a, b: abs(a - b) < 3
                for r in rects:
                    if not (near(r['x0'], xm) and near(r['x1'], x1) and r['bottom'] - r['top'] > 20):
                        continue
                    # its number stands in the middle of the 題號 column
                    nums = [w['text'] for w in words if x0 - 2 < w['x0'] and w['x1'] < xm + 2 and re.fullmatch(r'\d{1,2}', w['text']) and r['top'] < (w['top'] + w['bottom']) / 2 < r['bottom']]
                    if len(nums) == 1 and int(nums[0]) in opens:
                        b = (pi, xm, r['top'], x1, r['bottom'])
                        if b not in out.setdefault(int(nums[0]), []):
                            out[int(nums[0])].append(b)
                # 英文: 中譯英 and 英文作文 have ruled lines across the whole half, under their own title
                for q in opens:
                    if isinstance(q, str) and re.search('中譯英|作文', q):
                        t = next((w for w in words if q in w['text'] and x0 - 3 < w['x0'] < xm + 10), None)
                        if t:
                            r = next(r for r in rects if near(r['x0'], x0) and near(r['x1'], x1) and r['top'] < t['top'] < r['bottom'] and r['bottom'] - r['top'] > 60)
                            out.setdefault(q, []).append((pi, x0, r['top'], x1, r['bottom']))
                            nxt = [r for r in rects if x0 < 100 and near(r['x0'], 638) and near(r['x1'], 1148) and r['bottom'] - r['top'] > 600] if '作文' in q else []
                            # 英文作文 goes on over the next half
                            for r in nxt[:1]:
                                out[q].append((pi, 638, r['top'], 1148, r['bottom']))
    return out


def blanks(pdf, items, pos):
    """Where a 克漏字／文意選填 blank (a number in the passage) stands: [page, y, x] per question."""
    out = {}
    for i, it in enumerate(items):
        if it['k'] != 'q' or not it.get('blank') or not isinstance(it.get('n'), int):
            continue
        g = next((j for j in range(i, -1, -1) if items[j]['k'] == 'g' and pos[j]), None)
        if g is None:
            continue
        for pi in range(pos[g][0], min(pos[g][0] + 2, len(pdf.pdf.pages))):
            w = next((w for w in pdf.words(pi) if re.fullmatch(rf'_*{it["n"]}_*[.,;?!]?', w['text']) and (pi, w['top']) > pos[g] and w['x0'] > 70), None)
            if w:
                out[it['n']] = (pi, w['top'], w['x0'])
                break
    return out


def essay(y):
    """國寫 (two essays, no key to check): its paper file and index entry, made here, since only 像真的考試 has it."""
    stem, pid = f'gsat-{y}-國寫', f'gsat-{y}-ess'
    text = lambda what: re.sub(r'[ \t]{2,}', ' ', subprocess.run(['pdftotext', '-layout', str(RAW / f'{stem}-{what}.pdf'), '-'], capture_output=True, text=True).stdout)
    # the running heads and page numbers out
    t = re.sub(r'(?m)^.*(第 \d 頁|共 \d 頁|^\s*- \d -\s*$|背面還有試題|^\s*國語文寫作能力測驗\s*$).*\n', '', text('pdf'))
    t = t[re.search(r'非 選 擇 題', t).start():]
    a, b = (re.search(rf'(?m)^\s*{k}、', t).start() for k in '一二')
    pdf = Pdf(RAW / f'{stem}-pdf.pdf')
    at = []
    for k in '一二':
        at.append(next((pi, w['top']) for pi in range(len(pdf.pdf.pages)) for w in pdf.words(pi) if pi and w['text'].startswith(f'{k}、') and w['x0'] < 70))
    qs = [{'k': 'q', 'sec': 0, 'n': k, 'type': 'open', 'pts': 25, 'text': re.sub(r'\n{3,}', '\n\n', s).strip()} for k, s in (('一', t[a:b]), ('二', t[b:]))]
    d = {'id': pid, 'kind': 'gsat', 'y': y, 'subj': '國寫', 'min': 90, 'rules': '', 'secs': [{'name': '非選擇題', 'pts': 50}], 'items': qs, 'ref': '', 'rubric': re.sub(r'\n{2,}', '\n', text('rubric')).strip()}
    # the question as its page shows it (its pictures are part of it), for the marking
    for i, q in enumerate(qs):
        q['img'] = [f'pages/{pid}-{n + 1}.webp' for n in range(at[i][0], at[1][0] if i == 0 else len(pdf.pdf.pages))][:2]
    (OUT / f'{pid}.js').write_text('window.examLoaded(' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + ');\n', encoding='utf-8')
    names, r = pages(pdf, RAW / f'{stem}-pdf.pdf', pid)
    box = {}
    # its 答題卷 is one big grid a side, written downwards from the right
    for i, x0 in enumerate((28, 57)):
        x1 = x0 + 1117
        im = raster(RAW / f'{stem}-sheet.pdf', i, 170, (x0 - 2, 137, x1 + 2, 778)).convert('RGB')
        box['一二'[i]] = [[save(im, f'{pid}-b{i}-0.webp'), round((x1 - x0 + 4) / CM, 1), round(641 / (x1 - x0 + 4), 4)]]
    write(pid, len(names), r, {q['n']: [at[i][0] + 1, round(float(at[i][1]) / float(pdf.pdf.pages[0].height), 4), 0.08] for i, q in enumerate(qs)}, box)
    return {'stem': stem, 'id': pid, 'kind': 'gsat', 'y': y, 'subj': '國寫', 'min': 90, 'n': 2, 'cats': {}, 'auto': 0, 'open': 2}


def pages(pdf, f, pid):
    ps = pdf.pdf.pages
    w, h = float(ps[0].width), float(ps[0].height)
    return [save(raster(f, i, W * 72 / w, grey=True).convert('L'), f'{pid}-{i + 1}.webp') for i in range(len(ps))], round(h / w, 4)


def write(pid, n, r, at, box):
    (PAGES / f'{pid}.js').write_text('window.paperLoaded(' + json.dumps({'id': pid, 'n': n, 'r': r, 'at': at, 'box': box}, ensure_ascii=False, separators=(',', ':')) + ');\n', encoding='utf-8')


def one(p):
    pid, stem = p['id'], p['stem']
    src = (OUT / f'{pid}.js').read_text(encoding='utf-8')
    d = json.loads(src[src.index('(') + 1:src.rindex(')')])
    f = RAW / f'{stem}-pdf.pdf'
    pdf = Pdf(f)
    n = len(pdf.pdf.pages)
    pw, ph = pdf.pdf.pages[0].width, pdf.pdf.pages[0].height
    names, ratio = pages(pdf, f, pid)
    pos, _ = locate(pdf, d['items'], '')
    gaps, at = blanks(pdf, d['items'], pos), {}
    last = None
    for it, at0 in zip(d['items'], pos):
        if at0:
            last = at0
        if it['k'] != 'q':
            continue
        b = gaps.get(it['n'])
        xy = b or (at0 and (*at0, 50)) or None
        # (found nowhere: the page the text before it is on)
        at[it['n']] = [xy[0] + 1, round(float(xy[1]) / float(ph), 4), round(float(xy[2]) / float(pw), 4)] if xy else [last[0] + 1 if last else 1]
    opens = [it['n'] for it in d['items'] if it['k'] == 'q' and it['type'] == 'open']
    box, bs = {}, boxes(RAW / f'{stem}-sheet.pdf', opens)
    for q, rs in bs.items():
        k = opens.index(q)
        for j, (pi, x0, y0, x1, y1) in enumerate(rs):
            im = raster(RAW / f'{stem}-sheet.pdf', pi, 170, (x0 + 1, y0 + 1, x1 - 1, y1 - 1)).convert('RGB')
            box.setdefault(q, []).append([save(im, f'{pid}-b{k}-{j}.webp'), round((x1 - x0) / CM, 1), round((y1 - y0) / (x1 - x0), 4)])
    write(pid, n, ratio, at, box)
    kb = sum((PAGES / x).stat().st_size for x in names) // 1024
    return f"{pid}: {n} pages {kb} KB; not found {[q for q, v in at.items() if len(v) == 1]}; no box {[q for q in opens if q not in box]}"


if __name__ == '__main__':
    PAGES.mkdir(parents=True, exist_ok=True)
    ids = sys.argv[1:]
    index = json.loads((OUT / 'index.json').read_text(encoding='utf-8'))
    for f in sorted(RAW.glob('gsat-*-國寫-pdf.pdf'), reverse=True):
        y = int(f.name.split('-')[1])
        if not ids or f'gsat-{y}-ess' in ids:
            e = essay(y)
            index = [x for x in index if x['id'] != e['id']]
            index.insert(next(i for i, x in enumerate(index) if x['kind'] == 'gsat' and x['y'] == y and x['subj'] == '國綜') + 1, e)
            print(e['id'], 'done', flush=True)
    (OUT / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=0), encoding='utf-8')
    todo = [p for p in index if (not ids or p['id'] in ids) and p['subj'] != '國寫']
    with ProcessPoolExecutor() as ex:
        for line in ex.map(one, todo):
            print(line, flush=True)
