"""Render a marble figure on a red field as coloured ASCII.

The figure is found by colour (marble is far less saturated than the field behind it), then every cell is drawn as
one Onest character: dense and light on the figure, chosen by how much light falls there; sparse and faint on the
field, which is redrawn as the Hermes field (umber night, #160b08).

  python3 figure.py SOURCE OUT.jpg --width 2880 --font 24
  python3 figure.py SOURCE OUT.png --width 1200 --font 16 --alpha   (the figure alone, transparent around it)
"""

import argparse
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

# Onest SemiBold characters, by how much of their cell they fill, leaving out the ones wider than a cell
RAMP = " .-:*~+=xo0#8"

# Light on the marble, dark to bright: umber shade, then gold, then cream, as the figures are lit in Reni's Aurora. The
# dawn's gold also catches the edge that faces it (RIM).
MARBLE = [
    (0.00, (46, 25, 14)),
    (0.30, (120, 79, 47)),
    (0.55, (192, 150, 103)),
    (0.80, (240, 213, 164)),
    (1.00, (255, 244, 217)),
]
RIM = (255, 196, 92)


def ramp(stops, t):
    t = max(0.0, min(1.0, t))
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0) if t1 > t0 else 0
            return tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
    return stops[-1][1]


def warm(c, k):
    """A colour of the marble turned towards the dawn by k, 0 to 1."""
    k = max(0.0, min(1.0, k * 1.5))
    return tuple(round(a + (b - a) * k) for a, b in zip(c, RIM))


def field(x, y, w, h):
    """The Hermes field at a point: umber night, #160b08, with a little of the dawn low on the left."""
    top, mid, low = (22, 11, 8), (27, 14, 9), (74, 39, 16)
    t = y / h
    base = tuple(round(a + (b - a) * t) for a, b in zip(top, mid))
    glow = max(0.0, 1 - (((x / w) / 0.55) ** 2 + ((1 - t) / 0.6) ** 2) ** 0.5)
    return tuple(round(b + (c - b) * glow * 0.85) for b, c in zip(base, low))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source")
    ap.add_argument("out")
    ap.add_argument("--width", type=int, default=2880)
    ap.add_argument("--font", type=float, default=24)
    ap.add_argument("--line", type=float, default=1.0)
    ap.add_argument("--crop", default=None)
    ap.add_argument("--ground", type=float, default=0.5, help="the figure's ground against its own colour")
    ap.add_argument("--glyph", type=float, default=1.1)
    ap.add_argument("--dither", type=float, default=0.06)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--alpha", action="store_true", help="only the figure, transparent around it")
    ap.add_argument("--map", default=None, help="also write the figure's light as a small picture: grey is light, alpha is the figure")
    ap.add_argument("--mirror", action="store_true", help="flip the source left to right")
    ap.add_argument("--pad-top", type=int, default=0, help="source pixels of the backdrop to add above, for more sky")
    ap.add_argument("--fontfile", default=str(Path(__file__).resolve().parents[3] / "frontend/assets/fonts/Onest-600.ttf"))
    args = ap.parse_args()

    src = Image.open(args.source).convert("RGB")
    if args.crop:
        src = src.crop(tuple(int(v) for v in args.crop.split(",")))
    if args.mirror:
        src = ImageOps.mirror(src)
    if args.pad_top:
        # More of the backdrop above the figure: the source's top row, stretched upwards
        tall = Image.new("RGB", (src.width, src.height + args.pad_top))
        tall.paste(src.crop((0, 0, src.width, 1)).resize((src.width, args.pad_top)), (0, 0))
        tall.paste(src, (0, args.pad_top))
        src = tall
    W = args.width
    H = round(src.height * W / src.width)

    # The figure: low saturation and not dark, cleaned of specks and small holes
    work = src.resize((1024, round(1024 * src.height / src.width)), Image.LANCZOS)
    hsv = work.convert("HSV").load()
    mask = Image.new("L", work.size, 0)
    mp = mask.load()
    for y in range(work.height):
        for x in range(work.width):
            _, s, v = hsv[x, y]
            mp[x, y] = 255 if (s < 160 and v > 60) else 0
    mask = mask.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    gray = work.convert("L")
    # Where the dawn catches the figure: a soft band just inside each edge that faces left
    reach = 11
    shifted = ImageChops.offset(mask, reach, reach // 3)
    rim = ImageChops.subtract(mask, shifted).filter(ImageFilter.GaussianBlur(4))

    fs = args.font
    cw, ch = fs * 0.6, fs * args.line
    cols, rows = int(W // cw), int(H // ch) + 1
    ox = (W - cols * cw) / 2
    cell_l = gray.resize((cols, rows), Image.BOX).load()
    cell_m = mask.resize((cols, rows), Image.BOX).load()
    cell_r = rim.resize((cols, rows), Image.BOX).load()

    # Light on the figure, stretched across its own range
    vals = sorted(v for v, m in zip(gray.getdata(), mask.getdata()) if m > 128)
    lo, hi = vals[int(len(vals) * 0.02)], vals[int(len(vals) * 0.995)]

    def light(v):
        return max(0.0, min(1.0, (v - lo) / max(1, hi - lo))) ** 0.85

    if args.map:
        # For the hero's lens, which draws its own characters: the light on the figure and where the figure is
        size = (128, round(128 * work.height / work.width))
        lit = Image.new("L", work.size)
        lit.putdata([round(light(v) * 255) for v in gray.getdata()])
        Image.merge("LA", (lit.resize(size, Image.BOX), mask.resize(size, Image.BOX))).save(args.map)

    # The ground: the field everywhere, and under the figure a darker copy of the marble, softened
    ground = Image.new("RGB", (W, H))
    gp = ground.load()
    step = 4
    small = Image.new("RGB", (W // step + 1, H // step + 1))
    sp = small.load()
    gl, ml, rl = gray.load(), mask.load(), rim.load()
    for y in range(small.height):
        for x in range(small.width):
            sx = min(work.width - 1, int(x * step * work.width / W))
            sy = min(work.height - 1, int(y * step * work.height / H))
            f = field(x * step, y * step, W, H)
            m = ml[sx, sy] / 255
            lit = light(gl[sx, sy])
            marble = tuple(round(c * args.ground) for c in warm(ramp(MARBLE, lit), rl[sx, sy] / 255 * lit))
            sp[x, y] = tuple(round(a * (1 - m) + b * m) for a, b in zip(f, marble))
    ground = small.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(cw * 0.45))

    canvas = ground.convert("RGBA")
    glyphs = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glyphs)
    font = ImageFont.truetype(args.fontfile, round(fs))
    rnd = random.Random(args.seed)
    for r in range(rows):
        y = r * ch
        for c in range(cols):
            x = ox + c * cw
            m = cell_m[c, min(r, rows - 1)] / 255
            if m > 0.45:
                t = light(cell_l[c, min(r, rows - 1)])
                g = max(0.0, min(0.999, t + (rnd.random() - 0.5) * 2 * args.dither))
                glyph = RAMP[int(g * len(RAMP))]
                if glyph == " ":
                    continue
                lit = warm(ramp(MARBLE, t), cell_r[c, min(r, rows - 1)] / 255 * (0.35 + 0.65 * t))
                fill = tuple(min(255, round(v * args.glyph + 8)) for v in lit)
                draw.text((x + cw / 2, y + ch / 2), glyph, font=font, fill=fill + (255,), anchor="mm")
            elif not args.alpha:
                # the field: a few faint characters, thicker low on the left where the light is
                f = field(x, y, W, H)
                warmth = (sum(f) - 36) / 200
                if rnd.random() > 0.05 + 0.35 * max(0.0, warmth):
                    continue
                draw.text((x + cw / 2, y + ch / 2), rnd.choice(".:.:'+-."), font=font, anchor="mm", fill=(226, 228, 232, round(255 * (0.08 + 0.2 * max(0.0, warmth)))))
    if args.alpha:
        # The figure's own ground, cut to its silhouette, under its characters; nothing around it
        body = mask.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(cw * 0.6))
        ground.putalpha(body)
        Image.alpha_composite(ground, glyphs).save(args.out)
    else:
        Image.alpha_composite(canvas, glyphs).convert("RGB").save(args.out, quality=92)
    print(f"{W}x{H}, {cols}x{rows} cells of {cw:.1f}x{ch:.1f}")


if __name__ == "__main__":
    main()
