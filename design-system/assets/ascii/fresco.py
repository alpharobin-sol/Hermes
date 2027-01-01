"""Redraw Guido Reni's Aurora (1614) in characters, each one in the painting's own colour.

Every other picture here is drawn in one of Hermes's palettes. This one keeps the fresco's gold, rose, green and blue, because
it is where the palette comes from. Each cell is one Onest character, chosen by how much light falls there, over a darker
copy of the painting.

  python3 fresco.py sources/aurora-reni-1614.jpg OUT.png --width 2880 --font 14
  python3 fresco.py sources/aurora-reni-1614.jpg OUT.png --crop 0,230,460,500 --width 1600 --font 14
"""

import argparse
import colorsys
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Onest SemiBold characters, by how much of their cell they fill, leaving out the ones wider than a cell
RAMP = " .-:*~+=xo0#8"
UMBER = (22, 11, 8)  # #160b08, the dark theme's ground


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source")
    ap.add_argument("out")
    ap.add_argument("--crop", default=None, help="left,top,right,bottom in the source")
    ap.add_argument("--width", type=int, default=2880)
    ap.add_argument("--font", type=float, default=14)
    ap.add_argument("--ground", type=float, default=0.86, help="the painting under the characters, 0 to 1")
    ap.add_argument("--sat", type=float, default=1.0)
    ap.add_argument("--gamma", type=float, default=0.85)
    ap.add_argument("--local", type=float, default=0.15, help="contrast within a small area, so faces and folds read")
    ap.add_argument("--glyph", type=float, default=1.2, help="how much lighter a character is than the painting under it")
    ap.add_argument("--dither", type=float, default=0.05)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--fontfile", default=str(Path(__file__).resolve().parents[3] / "frontend/assets/fonts/Onest-600.ttf"))
    args = ap.parse_args()

    src = Image.open(args.source).convert("RGB")
    if args.crop:
        src = src.crop(tuple(int(v) for v in args.crop.split(",")))
    W = args.width
    H = round(src.height * W / src.width)
    cw, ch = args.font * 0.6, args.font
    cols, rows = int(W // cw), int(H // ch)
    ox = (W - cols * cw) / 2

    cells = src.filter(ImageFilter.UnsharpMask(3, 130, 2)).resize((cols, rows), Image.BOX)
    gray = cells.convert("L")
    vals = sorted(gray.getdata())
    lo, hi = vals[int(len(vals) * 0.02)], vals[int(len(vals) * 0.985)]
    light = gray.point([round(255 * max(0.0, min(1.0, (v - lo) / max(1, hi - lo))) ** args.gamma) for v in range(256)])
    around = light.filter(ImageFilter.GaussianBlur(9)).load()
    lp, cp = light.load(), cells.load()

    def shade(x, y):
        t = lp[x, y] / 255
        return max(0.0, min(1.0, t + (t - around[x, y] / 255) * args.local))

    def colour(rgb, t):
        # The old varnish has turned the sky a greenish yellow: bring it back to the gold of the palette (37 degrees)
        h, s, _ = colorsys.rgb_to_hsv(*(v / 255 for v in rgb))
        deg = h * 360
        if 20 < deg < 75:
            deg = 35 + (deg - 35) * 0.35
        return colorsys.hsv_to_rgb(deg / 360, min(1.0, s * args.sat), 0.08 + 0.9 * t)

    lit = [[shade(x, y) for x in range(cols)] for y in range(rows)]
    hue = [[colour(cp[x, y], lit[y][x]) for x in range(cols)] for y in range(rows)]

    ground = Image.new("RGB", (cols, rows))
    gp = ground.load()
    for y in range(rows):
        for x in range(cols):
            k = args.ground
            gp[x, y] = tuple(round(u + (c * 255 - u) * k) for u, c in zip(UMBER, hue[y][x]))
    canvas = ground.resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(cw * 0.35))

    draw = ImageDraw.Draw(canvas)
    font = ImageFont.truetype(args.fontfile, round(args.font))
    rnd = random.Random(args.seed)
    for y in range(rows):
        for x in range(cols):
            t = max(0.0, min(0.999, lit[y][x] + (rnd.random() - 0.5) * 2 * args.dither))
            glyph = RAMP[int(t * len(RAMP))]
            if glyph == " ":
                continue
            fill = tuple(min(255, round(c * 255 * args.glyph)) for c in hue[y][x])
            draw.text((ox + x * cw + cw / 2, y * ch + ch / 2), glyph, font=font, fill=fill, anchor="mm")
    canvas.save(args.out)
    print(f"{W}x{H}, {cols}x{rows} cells of {cw:.1f}x{ch:.1f}")


if __name__ == "__main__":
    main()
