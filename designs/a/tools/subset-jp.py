# A 案「LIQUID」: 和文 しっぽり明朝 B1 500（見出し）と Zen Kaku Gothic New 400（本文）（ともに SIL OFL 1.1）を、このサイトで使う字だけの 1 ファイルずつにまとめる。
# fontsource の分割ファイル（unicode-range 120 片）を必要な字だけに削って結合する。SP 初回の和文が約 500KB → 約 150KB。
# 字の出どころ: src/data・src/content・src/lib・designs/a/src ＋ ASCII・ひらがな・カタカナ・全角記号。
# 文章を変えたら実行し直す（含まれない字は、その字だけ端末の書体になる）。
#   python designs/a/tools/subset-jp.py  → designs/a/public/fonts/mincho-500.woff2, zkg-400.woff2, archivo-v.woff2
import glob, os, tempfile
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.merge import Merger, Options as MO

chars = set()
for pat in ('src/data/**/*.ts', 'src/content/**/*.md', 'src/lib/**/*.ts', 'designs/a/src/**/*.astro', 'designs/a/src/**/*.ts'):
    for f in glob.glob(pat, recursive=True):
        chars |= set(open(f, encoding='utf-8').read())
cps = {ord(c) for c in chars} | set(range(0x20, 0x7f)) | set(range(0x3000, 0x3100)) | set(range(0xff01, 0xff5f))
os.makedirs('designs/a/public/fonts', exist_ok=True)
for pkg, w, outname in (('shippori-mincho-b1', '500', 'mincho-500'), ('zen-kaku-gothic-new', '400', 'zkg-400')):
    files = sorted(glob.glob(f'node_modules/@fontsource/{pkg}/files/{pkg}-*-{w}-normal.woff2'))
    tmp = tempfile.mkdtemp(); parts = []; covered = set()
    for i, f in enumerate(files):
        ft = TTFont(f); cs = (cps & set(ft.getBestCmap())) - covered
        if not cs: continue
        covered |= cs
        opt = subset.Options(); opt.layout_features = []; opt.notdef_outline = True; opt.name_IDs = ['*']
        opt.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'vhea', 'vmtx', 'VORG']
        s = subset.Subsetter(opt); s.populate(unicodes=cs); s.subset(ft)
        ft.flavor = None; p = os.path.join(tmp, f'p{i}.ttf'); ft.save(p); parts.append(p)
    font = Merger(options=MO(drop_tables=['vhea', 'vmtx'])).merge(parts)
    font.flavor = 'woff2'
    out = f'designs/a/public/fonts/{outname}.woff2'; font.save(out)
    print(out, len(covered), 'chars', os.path.getsize(out) // 1024, 'KB')

# 欧文 Archivo（可変・幅と太さの軸を残す）も ASCII と使う記号だけに
src = 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2'
ft = TTFont(src)
opt = subset.Options(); opt.layout_features = ['kern', 'tnum', 'lnum']; opt.name_IDs = ['*']; opt.flavor = 'woff2'
s = subset.Subsetter(opt); s.populate(unicodes=set(range(0x20, 0x7f)) | {0xa5, 0xb7, 0x2014, 0x2013, 0x2190, 0x2192, 0x2193, 0x2019, 0xd7})
s.subset(ft); ft.flavor = 'woff2'; ft.save('designs/a/public/fonts/archivo-v.woff2')
print('archivo', os.path.getsize('designs/a/public/fonts/archivo-v.woff2') // 1024, 'KB')
