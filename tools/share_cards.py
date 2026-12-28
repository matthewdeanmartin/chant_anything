"""Draw the 1200x630 previews that social sites show for each page. Needs the `pdf` extra for Pillow."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from chant_anything import chant

ROOT = Path(__file__).parent.parent
FONT = ROOT / "chant_anything" / "fonts" / "GentiumBookPlus-Regular.ttf"
SITE = ROOT / "js" / "site"
PAPER, INK, FAINT, MARK = "#fbfcfa", "#18231f", "#56645e", "#17694f"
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


def main() -> None:
    """Draw a card for the home page and one for each preset."""
    samples = json.loads((SITE / "samples.json").read_text(encoding="utf-8"))
    card("home", "Chant Anything", samples[0]["text"].partition(" ")[2])
    for sample in samples:
        card(sample["slug"], sample["heading"], sample["text"])


if __name__ == "__main__":
    main()
