"""Make any text chantable: one note, one syllable to a beat, no rehearsal."""

from chant_anything.__about__ import __version__
from chant_anything.audio import to_wav
from chant_anything.layout import Line, Sheet, Stanza, Word, chant
from chant_anything.pdf import to_pdf
from chant_anything.render import to_html, to_markdown, to_text
from chant_anything.syllables import Syllables, syllabify

__all__ = [
    "Line",
    "Sheet",
    "Stanza",
    "Syllables",
    "Word",
    "__version__",
    "chant",
    "syllabify",
    "to_html",
    "to_markdown",
    "to_pdf",
    "to_text",
    "to_wav",
]
