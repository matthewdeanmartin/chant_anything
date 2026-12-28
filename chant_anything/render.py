"""Chant sheets as plain text, Markdown and HTML."""

from __future__ import annotations

from html import escape
from typing import Literal

from chant_anything.layout import Line, Sheet, Word
from chant_anything.syllables import DOT

Dots = Literal["hard", "all", "none"]
Layout = Literal["lines", "grid"]

HOLD = "–"
BREATH = "○"
INSTRUCTIONS = (
    "One note, one syllable to a beat. Hold the last syllable through each –. Breathe at each ○, "
    "or whenever you need to: the others will carry the line."
)

CSS = """\
:root { color-scheme: light dark; --ink: #18231f; --paper: #fbfcfa; --faint: #5d6b65; --mark: #17694f; }
@media (prefers-color-scheme: dark) {
  :root { --ink: #e3ebe6; --paper: #131a17; --faint: #92a39b; --mark: #7fcfae; }
}
body { margin: 0 auto; padding: 2rem 1.25rem; max-width: 46rem; background: var(--paper); color: var(--ink);
  font: 1.35rem/1.7 "Gentium Book Plus", Charter, "Iowan Old Style", Georgia, serif; }
h1 { font-size: 1.9rem; font-weight: 500; line-height: 1.2; }
.how, .guesses { color: var(--faint); font-size: 1rem; line-height: 1.5; }
.stanza { margin: 0 0 1.8rem; break-inside: avoid; }
.label { color: var(--faint); font-size: 1rem; }
.line { margin: 0; padding-left: 1.5em; text-indent: -1.5em; }
.rest { color: var(--mark); white-space: nowrap; }
.dot { color: var(--mark); }
.guess { text-decoration: underline dotted var(--mark); text-underline-offset: .2em; }
.grid .line { display: grid; grid-template-columns: repeat(var(--beats), minmax(0, 1fr)); padding: 0; text-indent: 0;
  font-size: 1.05rem; text-align: center; }
.grid .line > span { border-left: 1px solid color-mix(in srgb, var(--faint) 35%, transparent); padding: .2rem 0; }
@media print { :root { --ink: #000; --paper: #fff; --faint: #555; --mark: #000; } body { padding: 0; max-width: none; } }
"""


def spell(word: Word, dots: Dots) -> str:
    """Write a word, with dots between its syllables where they help."""
    hard = len(word.syllables) > 2 or word.source in ("guess", "lexicon", "given")
    return DOT.join(word.syllables) if dots == "all" or (dots == "hard" and hard) else word.text


def _rest(line: Line) -> str:
    return " ".join([HOLD] * line.hold + [BREATH] * line.breath)


def to_text(sheet: Sheet, *, title: str = "", dots: Dots = "hard") -> str:
    """Render a sheet as plain text."""
    blocks = [title] if title else []
    for stanza in sheet.stanzas:
        rows = [f"{stanza.label}."] if stanza.label else []
        for line in stanza.lines:
            words = " ".join(word.lead + spell(word, dots) + word.trail for word in line.words)
            rows.append(f"{words}  {_rest(line)}".rstrip())
        blocks.append("\n".join(rows))
    return "\n\n".join(blocks) + "\n"


def to_markdown(sheet: Sheet, *, title: str = "", dots: Dots = "hard") -> str:
    """Render a sheet as Markdown with hard line breaks."""
    heading = f"# {title}\n\n" if title else ""
    body = to_text(sheet, dots=dots)
    for char in "\\*_[]<>`#":
        body = body.replace(char, "\\" + char)
    paragraphs = ("\\\n".join(block.split("\n")) for block in body.rstrip("\n").split("\n\n"))
    return f"{heading}*{INSTRUCTIONS}*\n\n" + "\n\n".join(paragraphs) + "\n"


def _html_word(word: Word, dots: Dots) -> str:
    spelled = escape(spell(word, dots)).replace(DOT, f'<span class="dot">{DOT}</span>')
    if word.source == "guess":
        spelled = f'<span class="guess">{spelled}</span>'
    return escape(word.lead) + spelled + escape(word.trail)


def cells(line: Line) -> list[tuple[str, int]]:
    """Return what is chanted on the grid, as (text, beats)."""
    result: list[tuple[str, int]] = []
    for word in line.words:
        last = len(word.syllables) - 1
        for i, syllable in enumerate(word.syllables):
            text = (word.lead if i == 0 else "") + syllable
            text += word.trail if i == last else "" if syllable.endswith("-") else "-"
            result.append((text, word.beats - last if i == last else 1))
    return result + [(HOLD, 1)] * line.hold + [(BREATH, 1)] * line.breath


def _html_line(line: Line, dots: Dots, layout: Layout) -> str:
    if layout == "lines":
        words = " ".join(_html_word(word, dots) for word in line.words)
        return f'<p class="line">{words} <span class="rest">{_rest(line)}</span></p>'
    items = []
    for text, beats in cells(line):
        kind = ' class="rest"' if text in (HOLD, BREATH) else ""
        span = f' style="grid-column: span {beats}"' if beats > 1 else ""
        items.append(f"<span{kind}{span}>{escape(text)}</span>")
    return f'<p class="line">{"".join(items)}</p>'


def to_html(sheet: Sheet, *, title: str = "", dots: Dots = "hard", layout: Layout = "lines") -> str:
    """Render a sheet as one self-contained, printable HTML page."""
    name = escape(title or "Chant")
    stanzas = []
    for stanza in sheet.stanzas:
        label = f'<div class="label">{escape(stanza.label)}</div>' if stanza.label else ""
        lines = "\n".join(_html_line(line, dots, layout) for line in stanza.lines)
        stanzas.append(f'<section class="stanza">{label}\n{lines}\n</section>')
    guesses = ""
    if sheet.guesses:
        guesses = f'<p class="guesses">Guessed, so check these first: {escape(", ".join(sheet.guesses))}.</p>\n'
    body = "\n".join(stanzas)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{name}</title>
<style>
{CSS}</style>
</head>
<body class="{layout}" style="--beats: {sheet.beats}">
<h1>{name}</h1>
<p class="how">{INSTRUCTIONS}</p>
{body}
{guesses}</body>
</html>
"""
