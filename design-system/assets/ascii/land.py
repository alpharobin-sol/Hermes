"""Render the land of a landscape as coloured ASCII, transparent above the skyline.

The sky is left to the page (a CSS gradient), so the product panel can sit between the sky and the land. Each cell
of the land is one Onest character, centred in its cell,, chosen by how much light falls there, over a darker copy of the land.

  python3 land.py SOURCE OUT.png --width 3120 --font 24 [--crop x0,y0,x1,y1]
"""

import argparse
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Onest SemiBold characters, by how much of their cell they fill, leaving out the ones wider than a cell
RAMP = " .-:*~+=xo0#8"

# Light on the land, dark to bright, for each theme, in the colours of Reni's Aurora. Night: umber folds, then sienna,
# apricot and gold where the dawn lands; each step turns from red towards yellow as it brightens, so it glows rather
# than going flat brown. Day: pale stone in morning light, with the characters set darker than their ground, like an
# engraving.
LANDS = {
    "night": [
        (0.00, (17, 8, 6)),
        (0.30, (43, 23, 12)),
        (0.55, (120, 68, 26)),
        (0.78, (232, 166, 80)),
        (1.00, (255, 234, 184)),
    ],
    "day": [
        (0.00, (239, 229, 212)),
        (0.30, (246, 239, 225)),
        (0.55, (251, 243, 226)),
        (0.78, (253, 231, 180)),
        (1.00, (255, 245, 214)),
    ],
}


# By day the characters are ink on the plaster: umber in the shade, gold where the sun lands
INK = [(0.00, (146, 117, 92)), (0.35, (172, 142, 112)), (0.60, (190, 150, 98)), (0.80, (200, 144, 58)), (1.00, (216, 170, 88))]


def ramp(stops, t):
    t = max(0.0, min(1.0, t))
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0) if t1 > t0 else 0
            return tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
    return stops[-1][1]


def median(values):
    s = sorted(values)
    return s[len(s) // 2]


def skyline(gray, start_share=0.35, drop=0.75):
    """Per column of the source: the first row, below start_share of the height, where it turns sharply darker."""
    w, h = gray.size
    px = gray.load()
    start = int(h * start_share)
    line = []
    for x in range(w):
        found = h
        for y in range(start + 10, h):
            above = median([px[x, yy] for yy in range(y - 10, y)])
            if px[x, y] < above * drop and px[x, min(h - 1, y + 3)] < above * drop:
                found = y
                break
        line.append(found)
    # a median then a short mean, so a stray blade of grass doesn't cut a notch
    med = [median(line[max(0, x - 6): x + 7]) for x in range(w)]
    out = []
    for x in range(w):
        win = med[max(0, x - 4): x + 5]
        out.append(sum(win) / len(win))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source")
    ap.add_argument("out")
    ap.add_argument("--width", type=int, default=3120)
    ap.add_argument("--font", type=float, default=24)
    ap.add_argument("--line", type=float, default=1.0)
    ap.add_argument("--crop", default=None)
    ap.add_argument("--ground", type=float, default=0.55)
    ap.add_argument("--glyph", type=float, default=1.22)
    ap.add_argument("--blur", type=float, default=0.8)
    ap.add_argument("--dither", type=float, default=0.07)
    ap.add_argument("--gamma", type=float, default=0.9)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--theme", choices=LANDS, default="night")
    ap.add_argument("--fontfile", default=str(Path(__file__).resolve().parents[3] / "frontend/assets/fonts/Onest-600.ttf"))
    ap.add_argument("--preview", default=None, help="also write a flattened preview over a sky gradient")
    ap.add_argument("--sky-out", default=None, help="also write the sky's faint characters, for behind the panel")
    args = ap.parse_args()
    land = LANDS[args.theme]
    day = args.theme == "day"

    src = Image.open(args.source).convert("RGB")
    if args.crop:
        src = src.crop(tuple(int(v) for v in args.crop.split(",")))
    gray = src.convert("L")
    sky = skyline(gray)
    # Sky pixels take the land's value just under the skyline, so a cell on the crest reads as land, not glare
    gp = gray.load()
    for x in range(src.width):
        edge = min(src.height - 1, int(sky[x]) + 8)
        v = gp[x, edge]
        for y in range(0, edge):
            gp[x, y] = v

    W = args.width
    scale = W / src.width
    H = round(src.height * scale)

    # The land's own light, stretched across its range
    land_px = [gray.getpixel((x, y)) for x in range(0, src.width, 4) for y in range(int(sky[x]) + 6, src.height, 4)]
    land_px.sort()
    lo = land_px[int(len(land_px) * 0.02)]
    hi = land_px[int(len(land_px) * 0.995)]

    def light(v):
        return max(0.0, min(1.0, (v - lo) / max(1, hi - lo))) ** args.gamma

    # The mask: everything under the skyline, drawn at the output size
    mask = Image.new("L", (W, H), 0)
    poly = [(0, H)] + [(x * scale, sky[x] * scale) for x in range(src.width)] + [(W, sky[-1] * scale), (W, H)]
    ImageDraw.Draw(mask).polygon(poly, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(0.7))

    # The ground: the land in its colours, darkened and a touch soft
    colour = Image.new("RGB", gray.size)
    colour.putdata([ramp(land, light(v)) for v in gray.getdata()])
    fs = args.font
    cw, ch = fs * 0.6, fs * args.line
    ground = colour.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(args.blur * cw))
    ground = ground.point(lambda v: round(v * args.ground))
    canvas = ground.convert("RGBA")

    cols, rows = int(W // cw), int(H // ch) + 1
    ox = (W - cols * cw) / 2
    cells = gray.resize((cols, rows), Image.BOX).load()
    font = ImageFont.truetype(args.fontfile, round(fs))
    # Glyphs on their own layer, every cell that touches the land
    glyphs = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glyphs)
    rnd = random.Random(args.seed)
    sky_at = [sky[min(src.width - 1, int((ox + (c + 0.5) * cw) / scale))] * scale for c in range(cols)]
    for r in range(rows):
        y = r * ch
        for c in range(cols):
            if y + ch < sky_at[c]:  # wholly in the sky
                continue
            t = light(cells[c, min(r, rows - 1)])
            g = max(0.0, min(0.999, t + (rnd.random() - 0.5) * 2 * args.dither))
            glyph = RAMP[int(g * len(RAMP))]
            if glyph == " ":
                continue
            base = ramp(land, t)
            # Night sets its characters brighter than the ground, day sets them in ink, deepest in the shade
            if day:
                fill = ramp(INK, t)
            else:
                fill = tuple(min(255, round(v * args.glyph + 14)) for v in base)
            draw.text((ox + (c + 0.5) * cw, y + ch / 2), glyph, font=font, fill=fill + (255,), anchor="mm")
    # One smooth silhouette cuts both the ground and the characters, so the crest is a clean line like a hill's,
    # and the characters read as the hill's texture
    canvas = Image.alpha_composite(canvas, glyphs)
    canvas.putalpha(mask)

    # The sky's texture, for the layer behind the panel: a few faint characters, thicker towards the horizon
    if args.sky_out:
        sky_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sky_layer)
        srnd = random.Random(args.seed + 1)
        for r in range(rows):
            y = r * ch
            for c in range(cols):
                horizon = sky_at[c]
                if y + ch / 2 >= horizon:
                    continue
                near = max(0.0, 1 - (horizon - y) / (H * 0.62))  # 0 high up, 1 at the horizon
                if srnd.random() > 0.05 + 0.55 * near ** 1.6:
                    continue
                glyph = srnd.choice(".:.:'+-.")
                alpha = round(255 * (0.07 + 0.22 * near ** 1.4))
                sd.text((ox + (c + 0.5) * cw, y + ch / 2), glyph, font=font, fill=(255, 240, 210, alpha), anchor="mm")
        sky_layer.save(args.sky_out)

    canvas.save(args.out)
    print(f"{W}x{H}, {cols}x{rows} cells of {cw:.1f}x{ch:.1f}; skyline at centre {sky[src.width // 2] / src.height:.3f} of height")

    if args.preview:
        bg = Image.new("RGB", (W, H))
        top, mid, low = (22, 11, 8), (110, 62, 20), (242, 189, 104)
        bd = ImageDraw.Draw(bg)
        for y in range(H):
            t = y / H
            c = ramp([(0, top), (0.42, mid), (0.62, low), (1, low)], t)
            bd.line([(0, y), (W, y)], fill=c)
        if args.sky_out:
            sl = Image.open(args.sky_out)
            bg.paste(sl, (0, 0), sl)
        bg.paste(canvas, (0, 0), canvas)
        bg.resize((W // 2, H // 2), Image.LANCZOS).save(args.preview)


if __name__ == "__main__":
    main()
