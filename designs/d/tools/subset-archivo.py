# -*- coding: utf-8 -*-
"""D案: Archivo（SIL OFL 1.1、可変 wdth 62–125 / wght 100–900）を ASCII と少しの記号だけにする。
   python designs/d/tools/subset-archivo.py  → designs/d/public/type/archivo-wdth.woff2"""
import os
from fontTools.ttLib import TTFont
from fontTools import subset
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
SRC = os.path.join(ROOT, 'node_modules', '@fontsource-variable', 'archivo', 'files', 'archivo-latin-wdth-normal.woff2')
OUT = os.path.join(ROOT, 'designs', 'd', 'public', 'type', 'archivo-wdth.woff2')
f = TTFont(SRC)
opts = subset.Options(); opts.layout_features = ['kern', 'liga', 'tnum', 'lnum']; opts.flavor = 'woff2'; opts.name_IDs = ['*']
s = subset.Subsetter(opts)
s.populate(unicodes=set(range(0x20, 0x7f)) | {ord(c) for c in '¥—–’“”·×→←↑↓©°№•'})
s.subset(f)
f.flavor = 'woff2'; f.save(OUT)
print('archivo', os.path.getsize(OUT) // 1024, 'KB', [a.axisTag for a in f['fvar'].axes])
