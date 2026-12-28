"""Draw the app icons, and the 1200x630 previews that social sites show for each page. Needs the `pdf` extra for Pillow."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from chant_anything import chant

ROOT = Path(__file__).parent.parent
FONT = ROOT / "chant_anything" / "fonts" / "GentiumBookPlus-Regular.ttf"
SITE = ROOT / "js" / "site"
PAPER, INK, FAINT, MARK = "#ffffff", "#1b1b1b", "#565c65", "#0f6460"
MARGIN = 90
LINES = 4


def font(size: int) -> ImageFont.FreeTypeFont:
    """Load the sheet font at a size."""
    return ImageFont.truetype(FONT, size)


def card(name: str, heading: str, text: str) -> None:
    """Draw one card: a heading, the first lines, and where to find the rest."""
    image = Image.new("RGB", (1200, 630), PAPER)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 24, 630), fill=MARK)
    draw.text((MARGIN, 62), heading, font=font(68), fill=MARK)
    size, step = 46, 74
    y = 190
    for line in chant(text).stanzas[0].lines[:LINES]:
        words = " ".join(word.lead + word.text + word.trail for word in line.words)
        draw.text((MARGIN, y), words, font=font(size), fill=INK)
        x = MARGIN + draw.textlength(words, font=font(size)) + 34
        middle = y + size * 0.88
        for i in range(line.hold + line.breath):
            if i < line.hold:
                draw.line((x - 12, middle, x + 12, middle), fill=MARK, width=4)
            else:
                draw.ellipse((x - 12, middle - 12, x + 12, middle + 12), outline=MARK, width=4)
            x += 44
        y += step
    draw.text((MARGIN, 536), "Chant Anything: one note, one syllable to a beat", font=font(32), fill=FAINT)
    image.save(SITE / "share" / f"{name}.png", optimize=True)


def icon(name: str, size: int, *, ring: float, corner: float = 0) -> None:
    """Draw the circle of icon.svg, for devices that want pixels."""
    big = size * 4  # Pillow draws jagged curves, so shrink a larger one.
    image = Image.new("RGBA", (big, big))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((0, 0, big - 1, big - 1), big * corner, fill=MARK)
    edge = big * (0.5 - ring)
    draw.ellipse((edge, edge, big - edge, big - edge), outline=PAPER, width=round(big * ring * 0.34))
    image.resize((size, size), Image.Resampling.LANCZOS).save(SITE / "icons" / f"{name}.png", optimize=True)


def main() -> None:
    """Draw the app icons, a card for the home page and one for each text."""
    (SITE / "icons").mkdir(exist_ok=True)
    icon("192", 192, ring=0.32, corner=0.22)
    icon("512", 512, ring=0.32, corner=0.22)
    # Phones cut these to their own shape.
    icon("apple", 180, ring=0.3)
    icon("maskable", 512, ring=0.27)
    texts = json.loads((SITE / "texts.json").read_text(encoding="utf-8"))
    card("home", "Chant Anything", texts[0]["text"].partition(" ")[2])
    for text in texts:
        card(text["slug"], text["heading"], text["text"])


if __name__ == "__main__":
    main()
