# -*- coding: utf-8 -*-
"""
C 案（第5版）：明朝（Zen Old Mincho 600, SIL OFL 1.1）を、このサイトで使う文字だけの 1 ファイルにする。
fontsource の分割ファイル（unicode-range ごと）から必要な文字を含むものだけを部分化し、fontTools.merge で 1 つに結合する。
明朝は縦書きの主コピーと章タイトルにしか使わないが、タイトルはデータ（事例名・コラム名・氏名）から来るため、
データとこの案のソースに出てくる文字をすべて含める。足りない字は端末の明朝で表示される。
  python designs/c/tools/subset-mincho.py   → designs/c/public/fonts/zen-old-mincho-600.c.woff2
"""
import glob, os, sys, io
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.merge import Merger

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
os.chdir(ROOT)
chars = set()
# 明朝が使われるのは見出しだけ：この案のソース、施術・髪型・氏名などのラベル、事例とコラムの題と見出し（## 行）
for pat in ('designs/c/src/**/*.astro', 'designs/c/src/**/*.ts', 'src/data/works.ts', 'src/data/staff.ts', 'src/data/menu.ts', 'src/data/site.ts'):
    for f in glob.glob(pat, recursive=True):
        chars.update(open(f, encoding='utf8').read())
for f in glob.glob('src/content/**/*.md', recursive=True):
    for line in open(f, encoding='utf8'):
        if line.startswith('title:') or line.startswith('#'):
            chars.update(line)
chars.update(chr(c) for c in range(0x20, 0x7F))
chars.update(chr(c) for c in range(0x3041, 0x3097))
chars.update(chr(c) for c in range(0x30A1, 0x30FB))
chars.update('、。・「」『』（）？！ー〜…―／')
cps = {ord(c) for c in chars if ord(c) > 0x1F}

parts = []
for f in sorted(glob.glob('node_modules/@fontsource/zen-old-mincho/files/zen-old-mincho-*-600-normal.woff2')):
    font = TTFont(f)
    have = set(font.getBestCmap().keys()) & cps
    if not have:
        continue
    opts = subset.Options(); opts.layout_features = ['*']; opts.flavor = None; opts.name_IDs = ['*']; opts.notdef_outline = True
    sub = subset.Subsetter(options=opts); sub.populate(unicodes=have); sub.subset(font)
    p = f'.astro-designs/c-mincho-part-{len(parts)}.ttf'
    os.makedirs('.astro-designs', exist_ok=True)
    font.flavor = None; font.save(p); parts.append(p)

merged = Merger().merge(parts)
merged.flavor = 'woff2'
out = 'designs/c/public/fonts/zen-old-mincho-600.c.woff2'
os.makedirs(os.path.dirname(out), exist_ok=True)
merged.save(out)
for p in parts: os.remove(p)
print(out, os.path.getsize(out) // 1024, 'KB', len(parts), 'parts', len(cps), 'codepoints')
