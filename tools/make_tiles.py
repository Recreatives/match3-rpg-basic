"""Generates the board tiles: cut stones in bronze settings.

Every type has its own SILHOUETTE as well as its own color, so the board
reads at a glance and for colorblind players:

  sword     a pale steel lozenge with a blade laid over it
  heart     a ruby cut as a heart
  shield    a sapphire cut as a heater shield, a gold cross on it
  energy    an amber hexagon with a lightning bolt
  skull     a round of black obsidian with a bone skull, red eyes
  teamheal  an emerald-cut emerald with a white plus (co-op only)

A stone = its outline, a bronze setting around it, and a "brilliant" cut:
the rim's corners and a smaller table inside are joined by triangles, each
shaded by the way it faces the light (top left). Bold on purpose: a tile
is 37-60px on screen.

Vector, so crisp at every size / pixel ratio. Writes assets/tiles/<t>.svg
and inlines each into style.css as a data: URI (a new board never paints
blank cells waiting on image requests).

Run: py tools/make_tiles.py  (also: --preview writes tools/tiles-board.html)
"""
import math
import os
import re
import sys
import urllib.parse

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'assets', 'tiles')
INK = '#0b0c14'
LIGHT = (-0.48, -0.88)  # where the light comes from

# per type: (glint, light, mid, dark). Hues are spread around the wheel and
# kept saturated; sword is the one LIGHT stone and skull the one DARK one,
# so those two separate by brightness alone.
STONE = {
    'sword':    ('#ffffff', '#f1f5fb', '#b4c1d2', '#5d6b80'),
    'heart':    ('#ffd3dc', '#ff6a86', '#dc1742', '#6d0420'),
    'shield':   ('#d2e8ff', '#5fa9ff', '#1c62dc', '#0a2468'),
    'energy':   ('#fffbd0', '#ffd83d', '#ee9a0a', '#8a4300'),
    'skull':    ('#b9aed6', '#5d5577', '#2a2638', '#0b0912'),
    'teamheal': ('#dcffe8', '#58ea93', '#12a551', '#03461f'),
}


# the flat top: three tones, light to dark (default: the stone's own)
TABLE = {'sword': ('#5b6f9c', '#35446e', '#1b2444')}


def rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def mix(a, b, t):
    return '#' + ''.join('%02x' % round(x + (y - x) * t) for x, y in zip(rgb(a), rgb(b)))


def tone(kind, v):
    """v from 0 (darkest) to 1 (glint)."""
    g, l, m, d = STONE[kind]
    stops = [(0, d), (.45, m), (.8, l), (1, g)]
    v = max(0, min(1, v))
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if v <= b:
            return mix(ca, cb, (v - a) / (b - a))
    return g


def n(v):
    return ('%.1f' % v).rstrip('0').rstrip('.')


def poly(points):
    return 'M' + ' L'.join(n(x) + ' ' + n(y) for x, y in points) + 'Z'


def regular(sides, r, turn=0.0, cx=50, cy=50):
    return [(cx + r * math.cos(2 * math.pi * i / sides + turn), cy + r * math.sin(2 * math.pi * i / sides + turn)) for i in range(sides)]


def _hexagon():
    return regular(6, 45, -math.pi / 2)


# outline: the stone's edge as a path; rim: the corners its cut starts from
# (None = the outline's own corners); center and table: where the flat top
# sits and how big it is
LOZENGE = [(50, 5), (58, 8), (92, 42), (95, 50), (92, 58), (58, 92), (50, 95), (42, 92), (8, 58), (5, 50), (8, 42), (42, 8)]
EMERALD = [(31, 6), (69, 6), (87, 24), (87, 76), (69, 94), (31, 94), (13, 76), (13, 24)]
SHAPES = {
    'sword': dict(d=poly(LOZENGE), rim=[(50, 4), (74, 26), (96, 50), (74, 74), (50, 96), (26, 74), (4, 50), (26, 26)], center=(50, 50), table=.8),
    'heart': dict(d='M50 92C20 72 5 54 6 33C7 16 20 8 31 8C40 8 47 13 50 21C53 13 60 8 69 8C80 8 93 16 94 33C95 54 80 72 50 92Z',
                  rim=[(50, 20), (69, 7), (90, 18), (95, 40), (78, 70), (50, 93), (22, 70), (5, 40), (10, 18), (31, 7)], center=(50, 46), table=.56),
    'shield': dict(d='M50 4L88 14Q91 15 91 19V46C91 70 73 86 50 96C27 86 9 70 9 46V19Q9 15 12 14Z',
                   rim=[(50, 3), (91, 14), (92, 48), (76, 80), (50, 97), (24, 80), (8, 48), (9, 14)], center=(50, 46), table=.66),
    'energy': dict(d=poly(_hexagon()), rim=None, pts=_hexagon(), center=(50, 50), table=.68),
    'skull': dict(d='M50 5A45 45 0 1 1 49.9 5Z', rim=regular(12, 46, math.pi / 12), center=(50, 50), table=.74),
    'teamheal': dict(d=poly(EMERALD), rim=None, pts=EMERALD, center=(50, 50), table=.64),
}


def facets(kind):
    s = SHAPES[kind]
    rim = s['rim'] or s['pts']
    cx, cy = s['center']
    k = len(rim)
    # the table's corners sit between the rim's corners
    table = []
    for i in range(k):
        (x0, y0), (x1, y1) = rim[i], rim[(i + 1) % k]
        table.append((cx + ((x0 + x1) / 2 - cx) * s['table'], cy + ((y0 + y1) / 2 - cy) * s['table']))
    out = []

    def face(pts, lift):
        mx = sum(p[0] for p in pts) / 3 - cx
        my = sum(p[1] for p in pts) / 3 - cy
        r = math.hypot(mx, my) or 1
        v = .5 + .44 * (mx / r * LIGHT[0] + my / r * LIGHT[1]) + lift
        out.append(f'<path d="{poly(pts)}" fill="{tone(kind, v)}"/>')

    for i in range(k):
        # the rim triangles catch a little less light than the kites
        face([rim[i], rim[(i + 1) % k], table[i]], -.1 if i % 2 else -.02)
        face([table[i - 1], rim[i], table[i]], .08 if i % 2 else 0)
    return ''.join(out), table


def emblem_sword():
    return f'''
<defs>
  <linearGradient id="bl" x1="0" x2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#f3f7fc"/><stop offset=".5" stop-color="#b3c1d4"/><stop offset="1" stop-color="#8798b0"/></linearGradient>
  <linearGradient id="go" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#e8ad36"/><stop offset="1" stop-color="#8a4f0a"/></linearGradient>
</defs>
<g transform="translate(50 50) rotate(45) scale(1.06) translate(-50 -48)" stroke="{INK}" stroke-width="3" stroke-linejoin="round">
  <path d="M50 2L57.500 14V62H42.500V14Z" fill="url(#bl)"/>
  <path d="M46 72h8v15h-8z" fill="#8c3527"/>
  <path d="M27 60Q28 57 32 58L50 61L68 58Q72 57 73 60L72 68Q70 71 66 70L50 72L34 70Q30 71 28 68Z" fill="url(#go)"/>
  <circle cx="50" cy="91" r="5.500" fill="url(#go)"/>
  <circle cx="50" cy="65.500" r="3.600" fill="#e0324a" stroke-width="1.800"/>
</g>'''


def emblem_heart():
    return ''


def emblem_shield():
    return f'''
<defs><linearGradient id="go" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#fff6c4"/><stop offset=".5" stop-color="#f0bb45"/><stop offset="1" stop-color="#98590c"/></linearGradient></defs>
<path d="M43.500 22H56.500V37H72V49H56.500V77L50 81L43.500 77V49H28V37H43.500Z" fill="url(#go)" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/>
<path d="M46.500 25V40H31" stroke="#fff" stroke-opacity=".8" stroke-width="1.800" fill="none"/>'''


def emblem_energy():
    return f'''
<defs><linearGradient id="bo" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff9b8"/><stop offset="1" stop-color="#ffdf4a"/></linearGradient></defs>
<path d="M60 10L25 55H45L38 90L76 41H55Z" fill="url(#bo)" stroke="#5c2a00" stroke-width="4" stroke-linejoin="round"/>'''


def emblem_skull():
    return f'''
<defs>
  <radialGradient id="bn" cx="38%" cy="26%" r="85%"><stop offset="0" stop-color="#fffdf2"/><stop offset=".6" stop-color="#e9dcbd"/><stop offset="1" stop-color="#a08a63"/></radialGradient>
  <radialGradient id="ey"><stop offset="0" stop-color="#ffd9a0"/><stop offset=".45" stop-color="#ff3a22"/><stop offset="1" stop-color="#4a0606"/></radialGradient>
</defs>
<path d="M50 17C32 17 21 29 21 45C21 55 26 61 33 64V77Q33 82 38 82H62Q67 82 67 77V64C74 61 79 55 79 45C79 29 68 17 50 17Z" fill="url(#bn)" stroke="{INK}" stroke-width="3.200" stroke-linejoin="round"/>
<path d="M30 47Q32 37 45 43Q47 56 37 56Q30 55 30 47Z" fill="{INK}"/><path d="M70 47Q68 37 55 43Q53 56 63 56Q70 55 70 47Z" fill="{INK}"/>
<circle cx="38.500" cy="49" r="5" fill="url(#ey)"/><circle cx="61.500" cy="49" r="5" fill="url(#ey)"/>
<path d="M50 56L45.500 65H54.500Z" fill="{INK}"/>
<path d="M42 71V82M50 71V82M58 71V82" stroke="{INK}" stroke-width="2.600"/>'''


def emblem_teamheal():
    return f'''
<path d="M41 23H59V41H77V59H59V77H41V59H23V41H41Z" fill="#fbfff9" stroke="#04381a" stroke-width="3.600" stroke-linejoin="round"/>
<path d="M57 74V57H74V59H59V75H43V72Z" fill="#8fd8ab"/>'''


EMBLEMS = {'sword': emblem_sword, 'heart': emblem_heart, 'shield': emblem_shield,
           'energy': emblem_energy, 'skull': emblem_skull, 'teamheal': emblem_teamheal}
GLOSS = {  # a soft shine along the upper left edge, and a star of light
    'sword': ('M15 46L45 16', (30, 34)), 'heart': ('M16 34Q16 19 30 17', (72, 22)), 'shield': ('M17 40V22L40 15', (78, 25)),
    'energy': ('M18 46V33L40 20', (74, 30)), 'skull': ('M15 41Q21 20 41 14', (80, 32)), 'teamheal': ('M20 50V28L34 13', (74, 22)),
}


def tile_svg(kind):
    s = SHAPES[kind]
    cut, table = facets(kind)
    gloss, (sx, sy) = GLOSS[kind]
    ta = TABLE.get(kind) or (tone(kind, .92), tone(kind, .55), tone(kind, .36))
    star = f'M{sx} {sy - 8}l1.800 6.200 6.200 1.800-6.200 1.800-1.800 6.200-1.800-6.200-6.200-1.800 6.200-1.800z'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs>
  <linearGradient id="se" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9ae"/><stop offset=".42" stop-color="#c08a3e"/><stop offset="1" stop-color="#4c2d0c"/></linearGradient>
  <linearGradient id="ta" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{ta[0]}"/><stop offset=".5" stop-color="{ta[1]}"/><stop offset="1" stop-color="{ta[2]}"/></linearGradient>
  <clipPath id="cl"><path d="{s['d']}"/></clipPath>
</defs>
<g transform="translate(50 50) scale(.93) translate(-50 -50)">
<path d="{s['d']}" transform="translate(0 3.500)" fill="#000" fill-opacity=".5" stroke="#000" stroke-opacity=".5" stroke-width="5" stroke-linejoin="round"/>
<path d="{s['d']}" fill="{INK}" stroke="{INK}" stroke-width="9" stroke-linejoin="round"/>
<path d="{s['d']}" fill="{INK}" stroke="url(#se)" stroke-width="5.500" stroke-linejoin="round"/>
<g transform="translate(50 50) scale(.93) translate(-50 -50)">
<path d="{s['d']}" fill="{tone(kind, .4)}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/>
<g clip-path="url(#cl)">{cut}<path d="{poly(table)}" fill="url(#ta)" stroke="{tone(kind, .95)}" stroke-opacity=".55" stroke-width="1.200"/></g>
{EMBLEMS[kind]()}
<path d="{gloss}" stroke="#fff" stroke-opacity=".85" stroke-width="3.600" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<path d="{star}" fill="#fff"/>
</g></g></svg>'''


def data_uri(svg):
    compact = re.sub(r'(\.\d*?)0+(?=[^\d.])', lambda m: m.group(1) if len(m.group(1)) > 1 else '', svg)
    compact = re.sub(r'\s+', ' ', compact).replace('> <', '><').strip()
    # '#', '%', '(', ')' and '"' must be percent-encoded: an unencoded '#'
    # ends a URL (fragment), and parens/quotes would end the CSS url("...").
    return 'data:image/svg+xml,' + urllib.parse.quote(compact, safe=" =:/,.-_';")


def write_preview():
    import random
    rnd = random.Random(7)
    kinds = list(EMBLEMS)
    cells = ''.join(f'<img src="../assets/tiles/{rnd.choice(kinds[:5] if rnd.random() > .12 else kinds)}.svg">' for _ in range(64))
    big = ''.join(f'<img src="../assets/tiles/{k}.svg" width="150">' for k in kinds)
    html = f'''<!doctype html><html><head><meta charset="utf-8"><title>Taş tahtası</title><style>
body{{margin:0;background:#10131f;padding:12px;font:14px sans-serif;color:#dde}}
.w{{display:flex;flex-wrap:wrap;gap:12px}}
.b{{display:grid;grid-template-columns:repeat(8,var(--t));background:#23283c;border:4px solid #2b2230;border-radius:8px;width:max-content;padding:2px}}
.b img{{width:var(--t);height:var(--t);display:block}} .g{{filter:grayscale(1)}}</style></head><body>
<div>{big}</div><div class="w"><div class="b" style="--t:40px">{cells}</div><div class="b g" style="--t:40px">{cells}</div><div class="b" style="--t:60px">{cells}</div></div></body></html>'''
    write(os.path.join(ROOT, 'tools', 'tiles-board.html'), html)


def write(path, text):
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for kind in EMBLEMS:
        write(os.path.join(OUT, kind + '.svg'), tile_svg(kind))
    if '--preview' in sys.argv:
        write_preview()
        print('wrote tools/tiles-board.html')
        sys.exit(0)
    css_path = os.path.join(ROOT, 'style.css')
    with open(css_path, encoding='utf-8') as f:
        css = f.read()
    for kind in EMBLEMS:
        uri = data_uri(tile_svg(kind))
        css, count = re.subn(r'(\.tile\[data-type="%s"\] \{ background-image: url\()[^)]*(\); \})' % kind,
                             lambda m: m.group(1) + '"' + uri + '"' + m.group(2), css, count=1)
        assert count == 1, kind
    write(css_path, css)
    print('wrote', len(EMBLEMS), 'tiles to', os.path.abspath(OUT), '+ inlined into style.css')
