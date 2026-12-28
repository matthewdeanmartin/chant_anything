"""Printable PDF chant sheets. Needs the `pdf` extra."""

from __future__ import annotations

from importlib import resources
from typing import TYPE_CHECKING

from chant_anything.layout import Line, Sheet
from chant_anything.render import BREATH, HOLD, INSTRUCTIONS, Dots, Layout, cells, spell

if TYPE_CHECKING:
    from fpdf import FPDF

FONT = "Gentium"
MARGIN = 20.0
FAINT = (93, 107, 101)
INK = (0, 0, 0)
MARK = (23, 105, 79)


def _rests(pdf: FPDF, line: Line, x: float, y: float, height: float, step: float) -> None:
    pdf.set_draw_color(*MARK)
    for i in range(line.hold + line.breath):
        center = x + step * (i + 0.5)
        if i < line.hold:
            pdf.line(center - 1.2, y + height / 2, center + 1.2, y + height / 2)
        else:
            pdf.circle(center, y + height / 2, 1.1)


def _draw_lines(pdf: FPDF, line: Line, size: float, dots: Dots) -> None:
    height = size * 0.55
    pdf.set_font(FONT, size=size)
    text = " ".join(word.lead + spell(word, dots) + word.trail for word in line.words)
    room = pdf.epw - 5 * (line.hold + line.breath) - 2
    if (width := pdf.get_string_width(text)) > room:
        pdf.set_font(FONT, size=size * max(0.4, room / width))
    pdf.cell(pdf.get_string_width(text) + 2, height, text)
    _rests(pdf, line, pdf.get_x(), pdf.get_y(), height, 5)
    pdf.ln(height)


def _draw_grid(pdf: FPDF, line: Line, size: float, beats: int) -> None:
    height = size * 0.6
    column = pdf.epw / beats
    left = pdf.l_margin
    used = 0
    for text, span in cells(line):
        if used and used % beats == 0:
            pdf.ln(height)
            left = pdf.l_margin - used * column
        if text in (HOLD, BREATH):
            break
        x, y = left + used * column, pdf.get_y()
        pdf.set_draw_color(215, 208, 200)
        pdf.line(x, y + 1, x, y + height - 1)
        pdf.set_font(FONT, size=size)
        if (width := pdf.get_string_width(text)) > column * span - 1:
            pdf.set_font(FONT, size=size * max(0.3, (column * span - 1) / width))
        pdf.set_x(x)
        pdf.cell(column * span, height, text, align="C")
        used += span
    _rests(pdf, line, left + used * column, pdf.get_y(), height, column)
    pdf.ln(height)


def to_pdf(
    sheet: Sheet,
    *,
    title: str = "",
    dots: Dots = "hard",
    layout: Layout = "lines",
    size: float = 17,
    paper: str = "letter",
) -> bytes:
    """Render a sheet as a PDF.

    Args:
        sheet: The chant.
        title: Heading and document title.
        dots: Which words show their syllables. The grid always shows them.
        layout: "lines" reads like a poem; "grid" gives every beat a column.
        size: Type size in points. Try 24 for large print.
        paper: Any fpdf2 page format, such as "letter" or "a4".

    Returns:
        The PDF file.

    Raises:
        RuntimeError: If fpdf2 is not installed.
    """
    try:
        from fpdf import FPDF
    except ImportError as error:
        raise RuntimeError('PDF needs an extra: pip install "chant-anything[pdf]"') from error

    class Document(FPDF):
        """A page with its number at the foot."""

        def footer(self) -> None:
            """Write the page number."""
            self.set_y(-14)
            self.set_font(FONT, size=10)
            self.set_text_color(*FAINT)
            self.cell(0, 8, str(self.page_no()), align="C")
            self.set_text_color(*INK)

    pdf = Document(format=paper)
    pdf.set_margins(MARGIN, MARGIN)
    pdf.set_auto_page_break(True, MARGIN)
    with resources.as_file(resources.files("chant_anything") / "fonts" / "GentiumBookPlus-Regular.ttf") as font:
        pdf.add_font(FONT, fname=font)
    pdf.set_title(title or "Chant")
    pdf.set_lang("en")
    pdf.add_page()
    if title:
        pdf.set_font(FONT, size=size * 1.5)
        pdf.multi_cell(0, size * 0.7, title, new_x="LMARGIN", new_y="NEXT")
        pdf.ln(2)
    pdf.set_font(FONT, size=11)
    pdf.set_text_color(*FAINT)
    pdf.multi_cell(0, 5, INSTRUCTIONS.replace(BREATH, "circle"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(*INK)
    pdf.ln(6)
    row = size * 0.6
    room = pdf.eph
    for stanza in sheet.stanzas:
        needed = row * len(stanza.lines) + 8
        # Keep a stanza on one page when it fits there; otherwise just avoid a lone first line.
        if pdf.will_page_break(needed if needed < room else row * 3):
            pdf.add_page()
        if stanza.label:
            pdf.set_font(FONT, size=11)
            pdf.set_text_color(*FAINT)
            pdf.cell(0, 5, stanza.label, new_x="LMARGIN", new_y="NEXT")
            pdf.set_text_color(*INK)
        for line in stanza.lines:
            if pdf.will_page_break(row):
                pdf.add_page()
            if layout == "grid":
                _draw_grid(pdf, line, size * 0.85, sheet.beats)
            else:
                _draw_lines(pdf, line, size, dots)
        pdf.ln(6)
    return bytes(pdf.output())
