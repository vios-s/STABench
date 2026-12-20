"""Build the social card assets/img/og.png (1200 x 630, light theme).

Run from the project root:  python -P tools/make-og.py
Uses Pillow and the fonts in assets/fonts (Pillow reads the woff2 files
directly; if a build of Pillow cannot, convert them with fontTools into
tools/.cache/, never into assets/). Colours are the light-theme tokens in
css/tokens.css; the robot is assets/img/px/robot.webp.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "assets" / "fonts"
OUT = ROOT / "assets" / "img" / "og.png"

W, H = 1200, 630
MARGIN = 60                      # no text closer than this to any edge
BG = "#eef1ea"                   # --bg (light)
SURFACE = "#ffffff"              # --surface-1
SURFACE_2 = "#f6f8f2"            # --surface-2
INK = "#16202a"                  # --stroke-1 / --text
MUTED = "#4f5a64"                # --text-muted
ACCENT = "#3454f2"               # --accent
FLAG = "#ffc83d"                 # --flag

HEADLINE = [("Can AI tell what a", None), ("surgeon will do ", None)]
SMALL = "15 vision-language models \u00b7 7,120 examples \u00b7 arXiv 2612.24762"


def font(name, size, weight=None):
    f = ImageFont.truetype(str(FONTS / name), size)
    if weight is not None:
        try:
            f.set_variation_by_axes([weight])
        except (OSError, AttributeError):
            pass
    return f


def main():
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)

    # Card: 2px ink border with a hard offset shadow (the page's --shadow)
    x0, y0, x1, y1 = 36, 34, W - 46, H - 44
    d.rectangle([x0 + 10, y0 + 10, x1 + 10, y1 + 10], fill=INK)
    d.rectangle([x0, y0, x1, y1], fill=SURFACE, outline=INK, width=2)

    # Robot picture on a pale square, right side
    plate = (812, 112, 1100, 400)
    d.rectangle(plate, fill=SURFACE_2, outline=INK, width=2)
    robot = Image.open(ROOT / "assets" / "img" / "px" / "robot.webp").convert("RGBA")
    side = plate[2] - plate[0] - 28
    robot = robot.resize((side, side), Image.LANCZOS)
    im.paste(robot, (plate[0] + 14, plate[1] + 14), robot)

    # Wordmark: Pixelify Sans, with the nav's flag-yellow cursor block
    tx = 96
    wm = font("PixelifySans-Variable.ttf", 46, weight=700)
    d.text((tx, 92), "STABench", font=wm, fill=INK, anchor="lt")
    wx = d.textbbox((tx, 92), "STABench", font=wm, anchor="lt")[2]
    d.rectangle([wx + 8, 122, wx + 30, 134], fill=FLAG, outline=INK, width=2)

    # Headline: IBM Plex Sans Bold, "next" in the accent with an underline
    hf = font("IBMPlexSans-Bold-Latin1.woff2", 66)
    line_h = 82
    y = 186
    d.text((tx, y), HEADLINE[0][0], font=hf, fill=INK, anchor="lt")
    y += line_h
    d.text((tx, y), HEADLINE[1][0], font=hf, fill=INK, anchor="lt")
    nx = d.textbbox((tx, y), HEADLINE[1][0], font=hf, anchor="lt")[2]
    d.text((nx, y), "next", font=hf, fill=ACCENT, anchor="lt")
    nb = d.textbbox((nx, y), "next", font=hf, anchor="lt")
    d.text((nb[2] + 2, y), "?", font=hf, fill=INK, anchor="lt")
    d.rectangle([nb[0], nb[3] + 8, nb[2], nb[3] + 13], fill=FLAG)

    # One small line, Plex Medium, muted
    sf = font("IBMPlexSans-Medium-Latin1.woff2", 27)
    d.line([(tx, 452), (tx + 64, 452)], fill=INK, width=2)
    d.text((tx, 482), SMALL, font=sf, fill=MUTED, anchor="lt")

    # Every text box must sit at least MARGIN px from each edge
    boxes = {
        "wordmark": d.textbbox((tx, 92), "STABench", font=wm, anchor="lt"),
        "headline1": d.textbbox((tx, 186), HEADLINE[0][0], font=hf, anchor="lt"),
        "headline2": (tx, 186 + line_h, nb[2] + 2 + d.textlength("?", font=hf), nb[3] + 13),
        "small": d.textbbox((tx, 482), SMALL, font=sf, anchor="lt"),
    }
    for k, (a, b, c, e) in boxes.items():
        assert a >= MARGIN and b >= MARGIN and c <= W - MARGIN and e <= H - MARGIN, (k, (a, b, c, e))
        assert c <= plate[0] - 16 or e <= plate[1] or b >= plate[3], f"{k} runs into the robot"

    im.save(OUT, "PNG", optimize=True)
    print(OUT.relative_to(ROOT), f"{OUT.stat().st_size / 1024:.1f} KB", boxes)


if __name__ == "__main__":
    main()
