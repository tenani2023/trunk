# -*- coding: utf-8 -*-
"""
D案（QUIET LIGHT）: Shippori Mincho B1（SIL OFL 1.1）を、この案で使う文字だけの 1 ファイルにまとめる。

fontsource の分割ファイル（unicode-range ごと約 120 個）を、そのまま使うと 1 ページで
数十ファイル（〜1 MB）を取りに行くため、分割ファイルを結合 → 使う文字で subset して
designs/d/public/type/shippori-<w>.woff2 を作る。

対象の文字 = designs/d/src・src/data・src/content・src/lib の文字 + ASCII + かな全部 + 約物。
文字を増やしたら再実行: python designs/d/tools/subset-shippori.py 400 500
"""
import glob, os, sys, io
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.merge import Merger

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PKG = os.path.join(ROOT, 'node_modules', '@fontsource', 'shippori-mincho-b1', 'files')
OUT = os.path.join(ROOT, 'designs', 'd', 'public', 'type')

chars = set()
for pat in ('designs/d/src/**/*.astro', 'designs/d/src/**/*.ts', 'src/data/**/*.ts', 'src/content/**/*.md', 'src/lib/**/*.ts'):
    for f in glob.glob(os.path.join(ROOT, pat), recursive=True):
        with open(f, encoding='utf8') as fh:
            chars.update(fh.read())
def rng(a, b): return {chr(c) for c in range(a, b + 1)}
chars |= rng(0x20, 0x7e) | rng(0x3040, 0x309f) | rng(0x30a0, 0x30ff) | rng(0x3000, 0x303f) | rng(0xff01, 0xff5e) | set('〜・—–…“”‘’「」『』【】〈〉《》→←↑↓×°')
codepoints = {ord(c) for c in chars if ord(c) > 0x1f}

os.makedirs(OUT, exist_ok=True)
for w in sys.argv[1:] or ['500']:
    files = sorted(glob.glob(os.path.join(PKG, f'shippori-mincho-b1-*-{w}-normal.woff2')))
    parts = []
    for f in files:
        font = TTFont(f)
        cmap = font.getBestCmap() or {}
        if not (set(cmap) & codepoints):
            continue
        opts = subset.Options(); opts.layout_features = ['*']; opts.notdef_outline = True; opts.name_IDs = ['*']
        sub = subset.Subsetter(opts); sub.populate(unicodes=set(cmap) & codepoints); sub.subset(font)
        font.flavor = None
        buf = io.BytesIO(); font.save(buf); buf.seek(0)
        tmp = os.path.join(OUT, f'_part-{w}-{len(parts)}.ttf')
        with open(tmp, 'wb') as fh: fh.write(buf.read())
        parts.append(tmp)
    merged = Merger().merge(parts)
    for p in parts: os.remove(p)
    merged.flavor = 'woff2'
    out = os.path.join(OUT, f'shippori-{w}.woff2')
    merged.save(out)
    print(f'[d fonts] Shippori Mincho B1 {w}: {len(parts)} parts -> {out} ({os.path.getsize(out)//1024} KB)')
