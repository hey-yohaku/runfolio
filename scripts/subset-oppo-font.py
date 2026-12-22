#!/usr/bin/env python3
"""Regenerate curated OPPO Sans 4.0 400/600 WOFF2 subsets from the variable TTF.

Requirements:
  python3 -m pip install fonttools brotli

Usage:
  OPPO_SANS_TTF="/path/to/OPPO Sans 4.0.ttf" npm run fonts:subset
"""
import json
import os
import pathlib
import re
import sys

try:
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont
    from fontTools.subset import Subsetter, Options
except ImportError:
    sys.exit('缺少 fonttools/brotli，请先运行：python3 -m pip install fonttools brotli')

ROOT = pathlib.Path(__file__).resolve().parent.parent
CSS_PATH = ROOT / 'src/index.css'
FONT_DIR = ROOT / 'public/fonts/oppo-sans'
DATA_PATH = ROOT / 'public/data/activities.json'
DEFAULT_TTF = os.path.expanduser('~/Library/Fonts/OPPO Sans 4.0.ttf')

def main():
    ttf = os.environ.get('OPPO_SANS_TTF', DEFAULT_TTF)
    if not os.path.exists(ttf):
        sys.exit(f'找不到 OPPO Sans 4.0 TTF：{ttf}，请通过 OPPO_SANS_TTF 指定路径')

    css = CSS_PATH.read_text()
    cps = set()
    if 'unicode-range:' in css:
        ranges = re.findall(r'U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?', css.split('unicode-range:')[1])
        for a, b in ranges:
            lo = int(a, 16)
            hi = int(b, 16) if b else lo
            cps.update(range(lo, hi + 1))

    used = set()
    for pattern in ('src/**/*.ts', 'src/**/*.tsx'):
        for p in ROOT.glob(pattern):
            if 'fonts/oppo/index.css' in str(p):
                continue
            used.update(p.read_text())
    used.update((ROOT / 'index.html').read_text())
    if DATA_PATH.exists():
        for a in json.loads(DATA_PATH.read_text()):
            for k in ('name', 'city', 'location', 'note'):
                if a.get(k):
                    used.update(str(a[k]))
    cps.update(ord(c) for c in used if ord(c) >= 32 and ord(c) != 0x7f)
    cps = sorted(cps)

    for weight in (400, 600):
        font = TTFont(ttf)
        inst = instantiateVariableFont(font, {'wght': weight}, inplace=False)
        for tag in ('fvar', 'gvar', 'avar', 'STAT', 'HVAR', 'MVAR'):
            if tag in inst:
                del inst[tag]
        opts = Options()
        opts.flavor = 'woff2'
        opts.layout_features = ['*']
        opts.name_IDs = ['*']
        opts.notdef_outline = True
        sub = Subsetter(options=opts)
        sub.populate(unicodes=cps)
        sub.subset(inst)
        out = FONT_DIR / f'oppo-subset-{weight}.woff2'
        inst.flavor = 'woff2'
        inst.save(out)
        print(f'{out.relative_to(ROOT)}: {inst["maxp"].numGlyphs} glyphs, {out.stat().st_size} bytes')

    parts = []
    i = 0
    while i < len(cps):
        j = i
        while j + 1 < len(cps) and cps[j + 1] == cps[j] + 1:
            j += 1
        if i == j:
            parts.append(f'U+{cps[i]:X}')
        elif j == i + 1:
            parts.append(f'U+{cps[i]:X}, U+{cps[j]:X}')
        else:
            parts.append(f'U+{cps[i]:X}-{cps[j]:X}')
        i = j + 1
    if 'unicode-range:' in css:
        CSS_PATH.write_text(re.sub(r'unicode-range: [^;]+;', f'unicode-range: {", ".join(parts)};', css))
    print(f'subset complete: {len(cps)} codepoints')

if __name__ == '__main__':
    main()
