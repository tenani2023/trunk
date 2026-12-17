# A 案: ワードマーク TRUNK を SVG のパスにする（Archivo Variable〔OFL〕の 幅62%・太さ800 の固定インスタンスから）。
# 可変フォントの幅の軸に頼らず、どのブラウザでも同じ形・同じ幅で出すため。
#   python designs/a/tools/make-mark.py  → designs/a/src/components/TrunkMark.astro
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen

f = TTFont('node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2')
inst = instantiateVariableFont(f, {'wdth': 62, 'wght': 800})
gs = inst.getGlyphSet()
cmap = inst.getBestCmap()
upm = inst['head'].unitsPerEm
x = 0
paths = []
for ch in 'TRUNK':
    g = cmap[ord(ch)]
    pen = SVGPathPen(gs)
    gs[g].draw(pen)
    paths.append((x, pen.getCommands()))
    x += gs[g].width
cap = inst['OS/2'].sCapHeight
# 字間 0：左右の余白を詰めるために全体の外接矩形を測る
bp = BoundsPen(gs)
xmin = None; xmax = None
off = 0
for ch in 'TRUNK':
    g = cmap[ord(ch)]
    b = BoundsPen(gs); gs[g].draw(b)
    if b.bounds:
        l, _, r, _ = b.bounds
        xmin = l + off if xmin is None else min(xmin, l + off)
        xmax = r + off if xmax is None else max(xmax, r + off)
    off += gs[g].width
w = xmax - xmin
body = ''.join(f'<path transform="translate({px - xmin} {cap}) scale(1 -1)" d="{d}"/>' for px, d in paths)
out = f'''---
/** ワードマーク TRUNK（tools/make-mark.py で生成。Archivo 〔SIL OFL 1.1〕 幅62%・800 の輪郭）。幅いっぱいに伸び、高さは字の高さちょうど。 */
interface Props {{ class?: string }}
const {{ class: cls }} = Astro.props;
---
<svg class={{cls}} viewBox="0 0 {w} {cap}" preserveAspectRatio="xMinYMax meet" role="img" aria-label="TRUNK" fill="currentColor">{body}</svg>
'''
open('designs/a/src/components/TrunkMark.astro', 'w', encoding='utf-8').write(out)
print('ratio w/cap', w / cap)
