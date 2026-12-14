#!/usr/bin/env python3
"""Generate the app icons in icons/ (needs Pillow): python3 tools/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
S = 1024  # draw large, then downscale for smooth edges


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def master(rounded):
    top, bottom = (31, 191, 143), (10, 128, 140)
    grad = Image.new("RGB", (S, S))
    px = grad.load()
    for y in range(S):
        for x in range(S):
            px[x, y] = lerp(top, bottom, (x * 0.4 + y * 0.6) / S)
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    if rounded:
        md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    else:
        md.rectangle([0, 0, S, S], fill=255)
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img)
    # white "test paper" card
    card = [S * 0.24, S * 0.2, S * 0.76, S * 0.8]
    d.rounded_rectangle([card[0] + 18, card[1] + 26, card[2] + 18, card[3] + 26], radius=60, fill=(0, 60, 60, 60))
    d.rounded_rectangle(card, radius=60, fill=(255, 255, 255, 255))
    # lines on the card
    for i, w in enumerate((0.3, 0.24, 0.27)):
        y = S * (0.29 + i * 0.07)
        d.rounded_rectangle([S * 0.32, y, S * (0.32 + w), y + 26], radius=13, fill=(208, 226, 220, 255))
    # big check mark
    pts = [(S * 0.36, S * 0.6), (S * 0.46, S * 0.7), (S * 0.66, S * 0.5)]
    d.line(pts, fill=(15, 157, 120, 255), width=int(S * 0.075), joint="curve")
    r = S * 0.0375
    for x, y in (pts[0], pts[2]):
        d.ellipse([x - r, y - r, x + r, y + r], fill=(15, 157, 120, 255))
    # yellow badge with a green leaf in the corner
    cx, cy = S * 0.74, S * 0.24
    d.ellipse([cx - 100, cy - 100, cx + 100, cy + 100], fill=(255, 209, 102, 255))
    leaf = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ld = ImageDraw.Draw(leaf)
    ld.ellipse([S / 2 - 38, S / 2 - 80, S / 2 + 38, S / 2 + 80], fill=(15, 157, 120, 255))
    ld.line([(S / 2, S / 2 - 60), (S / 2, S / 2 + 95)], fill=(255, 209, 102, 255), width=12)
    leaf = leaf.rotate(-40, resample=Image.BICUBIC, center=(S / 2, S / 2))
    img.alpha_composite(leaf, (int(cx - S / 2), int(cy - S / 2)))
    return img


def main():
    OUT.mkdir(exist_ok=True)
    square = master(rounded=False)  # iOS rounds the corners itself
    rounded = master(rounded=True)
    square.convert("RGB").resize((180, 180), Image.LANCZOS).save(OUT / "apple-touch-icon.png", optimize=True)
    square.convert("RGB").resize((512, 512), Image.LANCZOS).save(OUT / "icon-512.png", optimize=True)
    square.convert("RGB").resize((192, 192), Image.LANCZOS).save(OUT / "icon-192.png", optimize=True)
    rounded.resize((32, 32), Image.LANCZOS).save(OUT / "favicon-32.png", optimize=True)
    rounded.resize((64, 64), Image.LANCZOS).save(OUT / "favicon-64.png", optimize=True)
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
