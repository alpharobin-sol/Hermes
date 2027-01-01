"""Hermes views: original scenes drawn in characters, for the app, Docs, the whitepaper and the brand kit.

Each scene is drawn here in code (a temple front, a single column, a sun going down behind hills, layered hills) or cut from the seated Hermes (sources/hermes-seated-553836.webp, a bust from its head and
shoulders). Then every cell becomes one Onest SemiBold character, chosen by the light there, in one of three palettes:

  night  the dark theme: near-black, white marble, and a line of the dawn's gold on each edge that faces it
  gold   the dawn: a bright gold ground, the subject in ink, densest where it is darkest
  paper  the light theme: near-white, the subject in ink, densest where it is darkest

  python3 views.py temple OUT.png --palette ink --width 2400 --height 800 --font 16
  python3 views.py bust OUT.png --palette paper --width 1200 --height 1200 --font 14

Needs Pillow only. The fonts are the repo's own (frontend/assets/fonts, SIL OFL 1.1).
"""

import argparse
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[3]
RAMP = " .-:*~+=xo0#8"

PALETTES = {
    "night": {
        "top": (11, 12, 13),
        "low": (16, 18, 20),
        "glow": (34, 39, 42),
        "glyph": [(0.00, (34, 36, 39)), (0.30, (92, 94, 97)), (0.55, (162, 161, 157)), (0.80, (224, 221, 213)), (1.00, (255, 253, 247))],
        "ground": 0.55,
        "dust": (214, 218, 224),
        "invert": False,
    },
    "gold": {
        "top": (236, 188, 98),
        "low": (241, 200, 116),
        "glow": (252, 228, 166),
        "glyph": [(0.00, (202, 148, 58)), (0.28, (150, 108, 42)), (0.52, (86, 66, 36)), (0.78, (38, 34, 28)), (1.00, (14, 15, 16))],
        "ground": 0.0,
        "dust": (120, 86, 30),
        "invert": True,
    },
    "paper": {
        "top": (250, 250, 251),
        "low": (243, 244, 246),
        "glow": (238, 240, 242),
        # by darkness: pale stone to ink, all in grey
        "glyph": [(0.00, (208, 211, 216)), (0.35, (158, 162, 169)), (0.60, (98, 102, 109)), (0.82, (46, 49, 54)), (1.00, (12, 13, 14))],
        "ground": 0.0,
        "dust": (120, 126, 134),
        "invert": True,
    },
}


# The dawn, on night views: the gold that catches the edges facing left, and the sun itself
RIM = (255, 196, 92)
DAWN = [(0.00, (26, 29, 32)), (0.35, (70, 72, 72)), (0.58, (150, 132, 96)), (0.78, (240, 190, 98)), (1.00, (255, 236, 186))]


def warm(c, k):
    """A colour turned towards the dawn by k, 0 to 1."""
    return mix(c, RIM, max(0.0, min(1.0, k * 1.5)))


def ramp(stops, t):
    t = max(0.0, min(1.0, t))
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0) if t1 > t0 else 0
            return tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
    return stops[-1][1]


def mix(a, b, k):
    return tuple(round(x + (y - x) * k) for x, y in zip(a, b))


def field(p, x, y, w, h):
    """The palette's ground at a point: its top colour overhead, a glow low on the left."""
    t = y / h
    base = mix(p["top"], p["low"], t)
    glow = max(0.0, 1 - (((x / w) / 0.6) ** 2 + ((1 - t) / 0.65) ** 2) ** 0.5)
    return mix(base, p["glow"], glow * 0.85)


# ---------------------------------------------------------------- scenes: each returns (light, mask), both mode "L"


def shade_strip(width, height, lit=0.34, lo=0.22, hi=0.95, flutes=0):
    """A round shaft lit from the left: light across its width, with flutes as faint dark lines."""
    img = Image.new("L", (width, height))
    px = img.load()
    for x in range(width):
        u = (x + 0.5) / width
        v = math.cos((u - lit) * math.pi * 0.95)
        v = lo + (hi - lo) * max(0.0, v) ** 0.8
        if flutes:
            f = (u * flutes) % 1
            if f < 0.16:
                v *= 0.78
        for y in range(height):
            px[x, y] = round(255 * v)
    return img


def temple(w, h):
    light = Image.new("L", (w, h), 0)
    mask = Image.new("L", (w, h), 0)
    d, m = ImageDraw.Draw(light), ImageDraw.Draw(mask)
    bw = int(w * 0.64)
    x0 = (w - bw) // 2
    base = int(h * 0.9)
    # three steps, each lit on its top edge
    step_h = int(h * 0.035)
    for i in range(3):
        sx0 = x0 - int(bw * 0.035) * (3 - i)
        sx1 = x0 + bw + int(bw * 0.035) * (3 - i)
        y1 = base - i * step_h
        d.rectangle([sx0, y1 - step_h, sx1, y1], fill=round(255 * (0.5 + 0.08 * i)))
        d.rectangle([sx0, y1 - step_h, sx1, y1 - step_h + max(2, step_h // 4)], fill=round(255 * 0.86))
        m.rectangle([sx0, y1 - step_h, sx1, y1], fill=255)
    floor = base - 3 * step_h
    # the cella behind the columns, in shadow
    top = int(h * 0.34)
    d.rectangle([x0 + int(bw * 0.02), top, x0 + bw - int(bw * 0.02), floor], fill=round(255 * 0.12))
    m.rectangle([x0 + int(bw * 0.02), top, x0 + bw - int(bw * 0.02), floor], fill=255)
    # columns
    n = 8
    pitch = bw / n
    cw = int(pitch * 0.56)
    cap_h = int(h * 0.035)
    shaft_top = top + int(h * 0.11) + cap_h
    for i in range(n):
        cx = int(x0 + pitch * (i + 0.5))
        shaft = shade_strip(cw, floor - shaft_top, flutes=7)
        light.paste(shaft, (cx - cw // 2, shaft_top))
        m.rectangle([cx - cw // 2, shaft_top, cx + cw // 2, floor], fill=255)
        # capital: a slab and the echinus under it
        d.rectangle([cx - int(cw * 0.72), shaft_top - cap_h, cx + int(cw * 0.72), shaft_top - cap_h // 2], fill=round(255 * 0.84))
        d.rectangle([cx - int(cw * 0.6), shaft_top - cap_h // 2, cx + int(cw * 0.6), shaft_top], fill=round(255 * 0.66))
        m.rectangle([cx - int(cw * 0.72), shaft_top - cap_h, cx + int(cw * 0.72), shaft_top], fill=255)
    # entablature: architrave, frieze with triglyphs, cornice
    ent0 = top + int(h * 0.02)
    arch_y = shaft_top - cap_h
    d.rectangle([x0, ent0 + int(h * 0.055), x0 + bw, arch_y], fill=round(255 * 0.74))
    d.rectangle([x0, ent0 + int(h * 0.022), x0 + bw, ent0 + int(h * 0.055)], fill=round(255 * 0.58))
    tri_w = max(3, int(pitch * 0.18))
    for i in range(n * 2 + 1):
        tx = int(x0 + i * pitch / 2) - tri_w // 2
        d.rectangle([tx, ent0 + int(h * 0.024), tx + tri_w, ent0 + int(h * 0.053)], fill=round(255 * 0.3))
    d.rectangle([x0 - int(bw * 0.02), ent0, x0 + bw + int(bw * 0.02), ent0 + int(h * 0.022)], fill=round(255 * 0.92))
    m.rectangle([x0 - int(bw * 0.02), ent0, x0 + bw + int(bw * 0.02), arch_y], fill=255)
    # pediment
    apex = int(h * 0.12)
    tri = [(x0 - int(bw * 0.03), ent0), (x0 + bw + int(bw * 0.03), ent0), (x0 + bw // 2, apex)]
    d.polygon(tri, fill=round(255 * 0.82))
    inner = [(x0 + int(bw * 0.06), ent0 - int(h * 0.012)), (x0 + bw - int(bw * 0.06), ent0 - int(h * 0.012)), (x0 + bw // 2, apex + int(h * 0.04))]
    d.polygon(inner, fill=round(255 * 0.42))
    m.polygon(tri, fill=255)
    # light falls from the left: a soft fall-off to the right across the whole front
    fall = Image.linear_gradient("L").rotate(90).resize((w, h))
    fall = ImageChops.invert(fall).point(lambda v: round(150 + v * 105 / 255))
    light = ImageChops.multiply(light, fall)
    return light, mask


def column(w, h):
    light = Image.new("L", (w, h), 0)
    mask = Image.new("L", (w, h), 0)
    d, m = ImageDraw.Draw(light), ImageDraw.Draw(mask)
    cw = int(w * 0.36)
    cx = w // 2
    top, bottom = int(h * 0.12), int(h * 0.9)
    cap = int(h * 0.05)
    shaft = shade_strip(cw, bottom - top - cap * 2, flutes=9)
    # a slight taper: narrower at the top
    shaft = shaft.transform(shaft.size, Image.QUAD, (cw * 0.05, 0, 0, shaft.height, cw, shaft.height, cw * 0.95, 0), Image.BILINEAR)
    light.paste(shaft, (cx - cw // 2, top + cap))
    m.rectangle([cx - cw // 2, top + cap, cx + cw // 2, bottom - cap], fill=255)
    d.rectangle([cx - int(cw * 0.78), top, cx + int(cw * 0.78), top + cap // 2], fill=round(255 * 0.9))
    d.rectangle([cx - int(cw * 0.62), top + cap // 2, cx + int(cw * 0.62), top + cap], fill=round(255 * 0.62))
    d.rectangle([cx - int(cw * 0.7), bottom - cap, cx + int(cw * 0.7), bottom - cap // 2], fill=round(255 * 0.7))
    d.rectangle([cx - int(cw * 0.82), bottom - cap // 2, cx + int(cw * 0.82), bottom], fill=round(255 * 0.82))
    m.rectangle([cx - int(cw * 0.78), top, cx + int(cw * 0.78), top + cap], fill=255)
    m.rectangle([cx - int(cw * 0.82), bottom - cap, cx + int(cw * 0.82), bottom], fill=255)
    return light, mask


def hills(w, h, layers, seed=3):
    """Layered hills: far ones paler and higher, near ones darker, each lit along its crest."""
    rnd = random.Random(seed)
    light = Image.new("L", (w, h), 0)
    mask = Image.new("L", (w, h), 0)
    for k, (level, amp, tone) in enumerate(layers):
        phases = [rnd.random() * math.tau for _ in range(3)]
        freqs = [1.1 + rnd.random() * 0.6, 2.3 + rnd.random(), 5.1 + rnd.random() * 2]
        ridge = []
        for x in range(w):
            u = x / w
            y = level + amp * (0.55 * math.sin(u * math.tau * freqs[0] / 2 + phases[0]) + 0.3 * math.sin(u * math.tau * freqs[1] / 2 + phases[1]) + 0.08 * math.sin(u * math.tau * freqs[2] / 2 + phases[2]))
            ridge.append(int(h * y))
        layer = Image.new("L", (w, h), 0)
        lm = Image.new("L", (w, h), 0)
        lp, mp = layer.load(), lm.load()
        for x in range(w):
            for y in range(max(0, ridge[x]), h):
                depth = (y - ridge[x]) / max(1, h - ridge[x])
                # lit along the crest and from the left, falling into shadow below
                v = tone * (1.35 - 0.95 * min(1.0, depth * 3) ** 0.55) * (1.12 - 0.3 * x / w)
                lp[x, y] = round(255 * max(0.0, min(1.0, v)))
                mp[x, y] = 255
        light.paste(layer, (0, 0), lm)
        mask.paste(lm, (0, 0), lm)
    return light, mask


def sun(w, h):
    light = Image.new("L", (w, h), 0)
    mask = Image.new("L", (w, h), 0)
    r = int(h * 0.26)
    cx, cy = int(w * 0.5), int(h * 0.58)
    disc = Image.radial_gradient("L").resize((2 * r, 2 * r))
    disc = disc.point(lambda v: round(255 * (1.0 - 0.18 * (v / 255) ** 2)))
    circ = Image.new("L", (2 * r, 2 * r), 0)
    ImageDraw.Draw(circ).ellipse([0, 0, 2 * r - 1, 2 * r - 1], fill=255)
    light.paste(disc, (cx - r, cy - r), circ)
    mask.paste(circ, (cx - r, cy - r), circ)
    hl, hm = hills(w, h, [(0.6, 0.12, 0.74), (0.7, 0.14, 0.62), (0.82, 0.12, 0.52)], seed=7)
    light.paste(hl, (0, 0), hm)
    mask.paste(hm, (0, 0), hm)
    return light, mask


def bust(w, h):
    """The seated Hermes's head and shoulders, cut from the source by colour (marble on a red field)."""
    src = Image.open(Path(__file__).parent / "sources/hermes-seated-553836.webp").convert("RGB")
    crop = src.crop((960, 40, 1520, 600))
    crop = crop.resize((w, round(w * crop.height / crop.width)), Image.LANCZOS)
    canvas = Image.new("RGB", (w, h), (150, 30, 30))
    canvas.paste(crop, (0, h - crop.height))
    hsv = canvas.convert("HSV")
    s, v = hsv.getchannel("S"), hsv.getchannel("V")
    mask = ImageChops.multiply(s.point(lambda x: 255 if x < 160 else 0), v.point(lambda x: 255 if x > 60 else 0))
    mask = mask.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    gray = canvas.convert("L")
    vals = sorted(g for g, mm in zip(gray.getdata(), mask.getdata()) if mm > 128)
    lo, hi = vals[int(len(vals) * 0.02)], vals[int(len(vals) * 0.995)]
    light = gray.point(lambda g: round(255 * max(0.0, min(1.0, (g - lo) / max(1, hi - lo))) ** 0.85))
    return light, mask


# The catalogue: marble subjects on a red field, each cut from its source by colour. The field is pure red, so whatever
# carries green is the subject. Each: the file, how much green against red counts, and how dark it may be.
CUTS = {
    "amphorae": ("amphorae-710003.webp", 0.31, 26),
    "coins": ("coins-710007.webp", 0.52, 14),
    "columns": ("columns-710008.webp", 0.42, 44),
    "olive": ("olive-710006.webp", 0.46, 34),
    "owl": ("owl-710001.webp", 0.34, 22),
    "sandal": ("sandal-710004.webp", 0.42, 44),
    "scales": ("scales-710002.webp", 0.40, 34),
    "ship": ("ship-710005.webp", 0.36, 34),
}


def cut(name):
    """A scene made from one of the catalogue's sources, covering the frame from the middle."""
    file, green, dark = CUTS[name]

    def scene(w, h):
        src = Image.open(Path(__file__).parent / "sources" / file).convert("RGB")
        k = max(w / src.width, h / src.height)
        src = src.resize((round(src.width * k), round(src.height * k)), Image.LANCZOS)
        x, y = (src.width - w) // 2, (src.height - h) // 2
        src = src.crop((x, y, x + w, y + h))
        r, g, _ = src.split()
        rp, gp = r.load(), g.load()
        mask = Image.new("L", (w, h), 0)
        mp = mask.load()
        for yy in range(h):
            for xx in range(w):
                if gp[xx, yy] > dark and gp[xx, yy] > rp[xx, yy] * green:
                    mp[xx, yy] = 255
        mask = mask.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
        gray = src.convert("L")
        vals = sorted(v for v, mm in zip(gray.getdata(), mask.getdata()) if mm > 128)
        lo, hi = vals[int(len(vals) * 0.02)], vals[int(len(vals) * 0.99)]
        light = gray.point(lambda v: round(255 * max(0.0, min(1.0, (v - lo) / max(1, hi - lo))) ** 0.9))
        return light, mask

    return scene


SCENES = {"temple": temple, "column": column, "sun": sun, "bust": bust, **{name: cut(name) for name in CUTS},
          "hills": lambda w, h: hills(w, h, [(0.42, 0.14, 0.62), (0.56, 0.16, 0.5), (0.72, 0.14, 0.4)], seed=5)}


# ---------------------------------------------------------------- render


def render(scene, out, palette, W, H, fs, seed=11, dither=0.06, dust=1.0, alpha=False):
    p = PALETTES[palette]
    work_w = min(W, 1400)
    work_h = round(work_w * H / W)
    light, mask = SCENES[scene](work_w, work_h)
    night = palette == "night"
    # Where the dawn catches the subject: a soft band just inside each edge that faces left. The sun and the hills
    # are the dawn themselves, so they take its colours by how bright they are.
    dawn = night and scene in ("sun", "hills")
    tones = DAWN if dawn else p["glyph"]
    reach = max(3, round(work_w * 0.0075))
    rim = ImageChops.subtract(mask, ImageChops.offset(mask, reach, reach // 3)).filter(ImageFilter.GaussianBlur(reach * 0.4))
    if not night or dawn:
        rim = Image.new("L", mask.size, 0)
    cw, ch = fs * 0.6, fs
    cols, rows = int(W // cw), int(H // ch) + 1
    ox = (W - cols * cw) / 2
    cell_l = light.resize((cols, rows), Image.BOX).load()
    cell_m = mask.resize((cols, rows), Image.BOX).load()
    cell_r = rim.resize((cols, rows), Image.BOX).load()

    # the ground: the palette's field, and under the subject a darker copy of its light (none on paper)
    step = 4
    small = Image.new("RGB", (W // step + 1, H // step + 1))
    sp = small.load()
    ll, ml, rl = light.load(), mask.load(), rim.load()
    for y in range(small.height):
        for x in range(small.width):
            sx = min(work_w - 1, int(x * step * work_w / W))
            sy = min(work_h - 1, int(y * step * work_h / H))
            f = field(p, x * step, y * step, W, H)
            mm = ml[sx, sy] / 255
            t = ll[sx, sy] / 255
            if p["invert"]:
                under = mix(f, ramp(p["glyph"], (1 - t) * 0.5), 0.22)
            else:
                under = tuple(round(c * p["ground"]) for c in warm(ramp(tones, t), rl[sx, sy] / 255 * t))
            sp[x, y] = mix(f, under, mm)
    ground = small.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(cw * 0.45))

    glyphs = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glyphs)
    font = ImageFont.truetype(str(ROOT / "frontend/assets/fonts/Onest-600.ttf"), round(fs))
    rnd = random.Random(seed)
    for r in range(rows):
        y = r * ch
        for c in range(cols):
            x = ox + c * cw
            mm = cell_m[c, min(r, rows - 1)] / 255
            if mm > 0.45:
                t = cell_l[c, min(r, rows - 1)] / 255
                # on paper the lit side still carries a few marks, so a form keeps its edge
                density = 0.2 + 0.8 * (1 - t) if p["invert"] else t
                g = max(0.0, min(0.999, density + (rnd.random() - 0.5) * 2 * dither))
                glyph = RAMP[int(g * len(RAMP))]
                if glyph == " ":
                    continue
                fill = ramp(tones, density)
                if night:
                    fill = warm(fill, cell_r[c, min(r, rows - 1)] / 255 * (0.35 + 0.65 * t))
                draw.text((x + cw / 2, y + ch / 2), glyph, font=font, fill=fill + (255,), anchor="mm")
            elif not alpha and dust > 0:
                warmth = max(0.0, 1 - (((x / W) / 0.6) ** 2 + ((1 - y / H) / 0.65) ** 2) ** 0.5)
                if rnd.random() > (0.04 + 0.3 * warmth) * dust:
                    continue
                a = round(255 * (0.07 + 0.18 * warmth) * (0.8 if p["invert"] else 1))
                draw.text((x + cw / 2, y + ch / 2), rnd.choice(".:.:'+-."), font=font, anchor="mm", fill=p["dust"] + (a,))
    if alpha:
        body = mask.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(cw * 0.6))
        ground.putalpha(body)
        Image.alpha_composite(ground, glyphs).save(out)
    else:
        img = Image.alpha_composite(ground.convert("RGBA"), glyphs).convert("RGB")
        img.save(out, quality=92)
    print(f"{scene} {palette}: {W}x{H}, {cols}x{rows} cells")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene", choices=sorted(SCENES))
    ap.add_argument("out")
    ap.add_argument("--palette", choices=sorted(PALETTES), default="night")
    ap.add_argument("--width", type=int, default=2400)
    ap.add_argument("--height", type=int, default=800)
    ap.add_argument("--font", type=float, default=16)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--dust", type=float, default=1.0, help="how many faint characters in the ground, 0 for none")
    ap.add_argument("--alpha", action="store_true", help="the subject alone, transparent around it")
    a = ap.parse_args()
    render(a.scene, a.out, a.palette, a.width, a.height, a.font, seed=a.seed, dust=a.dust, alpha=a.alpha)


if __name__ == "__main__":
    main()
