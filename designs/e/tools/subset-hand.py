# -*- coding: utf-8 -*-
"""
E案の手書き書体（Klee One SemiBold・SIL OFL 1.1・Fontworks）をサブセット化する。
原本は Git に入れない（https://github.com/google/fonts/tree/main/ofl/kleeone から取得）。
収録：この案のソース（designs/e/src）と共有データ（src/data・src/content）に出る文字 + ASCII + かな + 約物。
  python designs/e/tools/subset-hand.py <KleeOne-SemiBold.ttf>
"""
import glob, sys
from fontTools import subset
from fontTools.ttLib import TTFont

src = sys.argv[1]
out = 'designs/e/src/fonts/hand.woff2'
chars = set()
for pat in ('designs/e/src/**/*.astro', 'designs/e/src/**/*.ts', 'src/data/*.ts', 'src/content/**/*.md'):
    for f in glob.glob(pat, recursive=True):
        chars.update(open(f, encoding='utf8').read())
rng = lambda a, b: ''.join(chr(c) for c in range(a, b + 1))
base = rng(0x20, 0x7E) + rng(0x3041, 0x3096) + rng(0x30A1, 0x30FA) + '、。・「」『』（）〜ー―…‥：！？％°¥￥→←↑↓○●×＋－　'
text = ''.join(sorted((set(base) | chars) - {'\n', '\r', '\t'}))
opts = subset.Options()
opts.flavor = 'woff2'
opts.layout_features = ['kern', 'palt', 'liga']
opts.name_IDs = ['*']
opts.notdef_outline = True
font = TTFont(src)
s = subset.Subsetter(opts)
s.populate(text=text)
s.subset(font)
font.flavor = 'woff2'
font.save(out)
print(out, len(text), 'chars')
