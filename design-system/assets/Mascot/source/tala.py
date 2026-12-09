"""Flat vector Tala, the Hermes mascot, drawn over the plush master's proportions (render coordinates, 1344x756 frame)."""
import math, re, os, zlib
WING = re.search(r' d="([^"]+)"', open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../Logos/hermes-wing.svg")).read()).group(1)
C = dict(body='#d2693f', shade='#b9552f', hat='#f5e6c6', hat_shade='#e2c99f', band='#c0532c',
         wing='#f0b84f', wing_shade='#d9973a', env='#fbf2de', env_line='#dcc59c', seal='#e3a23b', seal_dark='#b97a22',
         line='#2b140e', eye='#2b140e', glint='#fffaf0', blush='#e8865c')

def cap(x1, y1, x2, y2, w, col):
    return f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{col}" stroke-width="{w:.1f}" stroke-linecap="round"/>'

def wing(rx, ry, side, c, lw, detail=True, spread=0):
    """Three stacked feathers fanning up and out from a root tucked under the crown. side=-1 left, +1 right."""
    feathers = [(66 + spread, 88), (42 + spread, 78), (18 + spread, 62)]  # angle above horizontal, length
    t = 42
    tips = []
    for a, L in feathers:
        r = math.radians(a)
        tips.append((rx + side * L * math.cos(r), ry - L * math.sin(r)))
    out = ''.join(cap(rx, ry, x, y, t + 2 * lw, c['line']) for x, y in tips)
    fill = ''
    for i, (x, y) in enumerate(tips):  # back to front: each feather's outline shows over the one behind
        if i:
            fill += cap(rx, ry, x, y, t + 2 * lw, c['line'])
        fill += cap(rx, ry, x, y, t, c['wing'] if i == 0 or not detail else (c['wing'] if i == 1 else c['wing']))
    bx, by = rx + side * 16, ry - 14
    blob = f'<ellipse cx="{bx}" cy="{by}" rx="34" ry="30" fill="{c["line"]}" stroke="{c["line"]}" stroke-width="{2*lw}"/>'
    blob_fill = f'<ellipse cx="{bx}" cy="{by}" rx="34" ry="30" fill="{c["wing"]}"/>'
    return f'<g>{blob}{out}{fill}{blob_fill}</g>'

def eyes_svg(kind, c, lw, detail):
    s = []
    for x in (625, 737):
        y = 346
        if kind == 'open':
            s.append(f'<circle cx="{x}" cy="{y}" r="18" fill="{c["eye"]}"/>')
            if detail:
                s.append(f'<circle cx="{x-6}" cy="{y-7}" r="5.5" fill="{c["glint"]}"/>')
        elif kind == 'shut':  # resting arcs
            s.append(f'<path d="M{x-16} {y} Q{x} {y+12} {x+16} {y}" fill="none" stroke="{c["eye"]}" stroke-width="{lw}" stroke-linecap="round"/>')
        elif kind == 'happy':  # upturned arcs
            s.append(f'<path d="M{x-16} {y+4} Q{x} {y-14} {x+16} {y+4}" fill="none" stroke="{c["eye"]}" stroke-width="{lw}" stroke-linecap="round"/>')
        elif kind == 'look':  # looking up and to the side, thinking
            s.append(f'<circle cx="{x+6}" cy="{y-5}" r="18" fill="{c["eye"]}"/>')
            if detail:
                s.append(f'<circle cx="{x+1}" cy="{y-12}" r="5.5" fill="{c["glint"]}"/>')
        elif kind == 'worry':  # open eyes, brows tilted up in the middle
            s.append(f'<circle cx="{x}" cy="{y+2}" r="16" fill="{c["eye"]}"/>')
            if detail:
                s.append(f'<circle cx="{x-5}" cy="{y-4}" r="5" fill="{c["glint"]}"/>')
            d = 1 if x < 681 else -1
            s.append(f'<path d="M{x-18*d} {y-30} L{x+14*d} {y-40}" fill="none" stroke="{c["line"]}" stroke-width="{lw*0.8}" stroke-linecap="round"/>')
    return ''.join(s)

MOUTHS = {
    'smile': 'M655 372 Q681 390 707 372',
    'grin': 'M651 368 Q681 368 711 368 Q706 398 681 398 Q656 398 651 368 Z',
    'flat': 'M664 378 L698 378',
    'o': None,
    'wobble': 'M659 382 Q670 372 681 380 Q692 388 703 378',
}

def mouth_svg(kind, c, lw):
    if kind == 'o':
        return f'<ellipse cx="681" cy="380" rx="11" ry="13" fill="{c["line"]}"/>'
    d = MOUTHS[kind]
    if kind == 'grin':
        return f'<path d="{d}" fill="{c["line"]}" stroke="{c["line"]}" stroke-width="{lw*0.6}" stroke-linejoin="round"/>'
    return f'<path d="{d}" fill="none" stroke="{c["line"]}" stroke-width="{lw}" stroke-linecap="round" stroke-linejoin="round"/>'

def envelope(cx, cy, rot, c, o, lw, detail, open_=False, w=196, h=126):
    x, y = cx - w / 2, cy - h / 2
    s = [f'<g transform="rotate({rot} {cx} {cy})">']
    if open_:  # flap up, nothing inside
        s.append(f'<path d="M{x} {y+4} L{cx} {y-h*0.55} L{x+w} {y+4} Z" fill="{c["env_line"]}" {o}/>')
    s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{c["env"]}" {o}/>')
    if open_:
        if detail:
            s.append(f'<path d="M{x+10} {y+h-10} L{cx} {y+h*0.42} L{x+w-10} {y+h-10}" fill="none" stroke="{c["env_line"]}" stroke-width="{lw*0.7}" stroke-linecap="round" stroke-linejoin="round"/>')
    else:
        if detail:
            s.append(f'<path d="M{x+10} {y+10} L{cx} {y+h*0.56} L{x+w-10} {y+10}" fill="none" stroke="{c["env_line"]}" stroke-width="{lw*0.7}" stroke-linecap="round" stroke-linejoin="round"/>')
        s.append(f'<circle cx="{cx}" cy="{y+h*0.56}" r="30" fill="{c["seal"]}" {o}/>')
        if detail:  # the Hermes wing pressed in the wax, drawn as three strokes
            k = 0.03
            s.append(f'<path transform="translate({cx - 1135.83*k/2 + 1:.1f} {y + h*0.56 - 1405.6*k/2:.1f}) scale({k})" d="{WING}" fill="{c["seal_dark"]}"/>')
    s.append('</g>')
    return ''.join(s)

ARMS = {  # (shoulder, hand, in_front)
    'stand':  (((506, 430), (454, 522), 0), ((844, 430), (896, 522), 0)),
    'cheer':  (((512, 420), (424, 304), 0), ((838, 420), (926, 304), 0)),
    'wave':   (((506, 430), (454, 522), 0), ((838, 420), (930, 292), 0)),
    'think':  (((548, 478), (614, 424), 1), ((844, 430), (896, 522), 0)),
    'worry':  (((516, 440), (590, 506), 1), ((834, 440), (772, 506), 1)),
    'empty':  (((516, 440), (590, 512), 1), ((834, 440), (772, 512), 1)),
    'sleep':  (((506, 436), (462, 528), 0), ((844, 436), (888, 528), 0)),
    'walk_a': (((506, 430), (478, 528), 0), ((844, 430), (906, 506), 0)),
    'walk_b': (((506, 430), (444, 506), 0), ((844, 430), (872, 528), 0)),
}
ENV = {'stand': (688, 488, -8), 'wave': (688, 488, -8), 'think': (716, 500, -8), 'sleep': (688, 494, -4),
       'walk_a': (688, 488, -8), 'walk_b': (688, 488, -8), 'worry': (681, 500, 4)}

def arm(a, c, lw, t=76):
    (x1, y1), (x2, y2), _ = a
    return cap(x1, y1, x2, y2, t + 2 * lw, c['line']) + cap(x1, y1, x2, y2, t, c['body'])

def zed(x, y, k, c, lw):
    d = f'M{x-14*k:.0f} {y-14*k:.0f} L{x+14*k:.0f} {y-14*k:.0f} L{x-14*k:.0f} {y+14*k:.0f} L{x+14*k:.0f} {y+14*k:.0f}'
    return (f'<path d="{d}" fill="none" stroke="{c["line"]}" stroke-width="{lw*2.6:.0f}" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="{c["hat"]}" stroke-width="{lw*0.9:.0f}" stroke-linecap="round" stroke-linejoin="round"/>')

def tala(c=C, lw=10, detail=True, pose='stand', eyes='open', mouth='smile', tilt=0, hat=True, prop=None):
    o = f'stroke="{c["line"]}" stroke-width="{lw}" stroke-linejoin="round" stroke-linecap="round"'
    s = []
    legs = {'walk_a': ((552, 560), (696, 584)), 'walk_b': ((568, 584), (682, 560))}.get(pose, ((562, 578), (690, 578)))
    for lx, ly in legs:
        s.append(f'<rect x="{lx}" y="{ly}" width="94" height="104" rx="44" fill="{c["body"]}" {o}/>')
    g = [f'<g transform="rotate({tilt} 675 600)">']
    arms = ARMS[pose]
    g += [arm(a, c, lw) for a in arms if not a[2]]
    body = 'M675 236 C792 236 864 338 864 442 C864 552 782 614 675 614 C568 614 486 552 486 442 C486 338 558 236 675 236 Z'
    g.append(f'<path d="{body}" fill="{c["body"]}" {o}/>')
    if detail:
        g.append(f'<path d="M838 372 C868 432 862 520 806 574 C842 520 852 446 838 372 Z" fill="{c["shade"]}"/>')
    g.append(eyes_svg(eyes, c, lw, detail))
    if detail and eyes in ('open', 'happy', 'shut', 'look'):
        g.append(f'<ellipse cx="584" cy="392" rx="20" ry="11" fill="{c["blush"]}" opacity=".55"/><ellipse cx="778" cy="392" rx="20" ry="11" fill="{c["blush"]}" opacity=".55"/>')
    g.append(mouth_svg(mouth, c, lw))
    if pose in ENV:
        ex, ey, er = ENV[pose]
        g.append(envelope(ex, ey, er, c, o, lw, detail))
    elif pose == 'empty':
        g.append(envelope(681, 506, 0, c, o, lw, detail, open_=True))
    g += [arm(a, c, lw) for a in arms if a[2]]
    if prop == 'coin':  # misuse tile only
        g.append(f'<circle cx="688" cy="488" r="74" fill="{c["seal"]}" {o}/><circle cx="688" cy="488" r="50" fill="none" stroke="{c["seal_dark"]}" stroke-width="{lw}"/>')
    if pose == 'worry':  # a bead of sweat at the temple
        g.append(f'<path d="M832 320 C846 342 852 354 852 364 A20 20 0 0 1 812 364 C812 354 818 342 832 320 Z" fill="{c["glint"]}" {o}/>')
    if not hat:
        g.append('</g>')
        s.append(''.join(g))
        return ''.join(s)
    # hat
    spread = 12 if pose in ('cheer', 'wave') else (-14 if pose == 'sleep' else 0)
    g.append(wing(556, 226, -1, c, lw, detail, spread))
    g.append(wing(790, 226, 1, c, lw, detail, spread))
    g.append(f'<ellipse cx="673" cy="264" rx="232" ry="40" fill="{c["hat"]}" {o}/>')
    if detail:
        g.append(f'<path d="M470 278 Q673 334 876 278" fill="none" stroke="{c["hat_shade"]}" stroke-width="{lw*1.2}" stroke-linecap="round"/>')
    crown = 'M550 268 C546 176 598 120 673 120 C748 120 800 176 796 268 Z'
    cid = f'cr{zlib.crc32(repr((pose, lw, detail)).encode()) % 99999}'
    g.append(f'<clipPath id="{cid}"><path d="{crown}"/></clipPath>')
    g.append(f'<path d="{crown}" fill="{c["hat"]}"/>')
    g.append(f'<rect x="540" y="214" width="266" height="30" fill="{c["band"]}" clip-path="url(#{cid})"/>')
    g.append(f'<path d="{crown}" fill="none" {o}/>')
    g.append(f'<path d="M552 214 L794 214" stroke="{c["line"]}" stroke-width="{lw*0.8}"/>')
    g.append(f'<path d="M550 262 Q673 286 796 262" fill="none" stroke="{c["line"]}" stroke-width="{lw*0.8}" stroke-linecap="round"/>')
    if pose == 'sleep':
        g.append(zed(866, 150, 1.0, c, lw) + zed(916, 82, 1.35, c, lw))
    g.append('</g>')
    s.append(''.join(g))
    return ''.join(s)

VB = '360 36 630 660'
def svg(body, w=None, vb=VB, title='Tala, the Hermes mascot'):
    _, _, W, H = map(float, vb.split())
    size = f' width="{w}" height="{w*H/W:.0f}"' if w else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"{size}><title>{title}</title>{body}</svg>'


def avatar(c=C, lw=10, detail=True, eyes='open', mouth='smile', bg='#2a160f', ring='#c9a46a', square=False):
    """Hat and face in a circle: Tala's Telegram picture and other round slots. square=True fills the corners for upload."""
    cid = f'av{zlib.crc32(repr((lw, detail, eyes, mouth, bg, square)).encode()) % 99999}'
    body = tala(c, lw, detail, 'stand', eyes, mouth)
    plate = f'<rect x="407" y="32" width="536" height="536" fill="{bg}"/>' if square else f'<circle cx="675" cy="300" r="268" fill="{bg}"/>'
    clip = '<rect x="407" y="32" width="536" height="536"/>' if square else '<circle cx="675" cy="300" r="268"/>'
    ring_svg = f'<circle cx="675" cy="300" r="256" fill="none" stroke="{ring}" stroke-width="{max(6, lw*0.8)}"/>' if ring and not square else ''
    return f'<clipPath id="{cid}">{clip}</clipPath>{plate}<g clip-path="url(#{cid})">{body}</g>{ring_svg}'

AVB = '407 32 536 536'
