"""Command line: chant-anything sutra.txt -o sutra.pdf."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from collections.abc import Sequence
from pathlib import Path

from chant_anything.__about__ import __version__
from chant_anything.audio import to_wav
from chant_anything.layout import Sheet, chant
from chant_anything.pdf import to_pdf
from chant_anything.render import to_html, to_markdown, to_text
from chant_anything.syllables import DOT

FORMATS = {
    ".txt": "text",
    ".md": "markdown",
    ".html": "html",
    ".htm": "html",
    ".json": "json",
    ".pdf": "pdf",
    ".wav": "wav",
}


def _pronunciation(value: str) -> tuple[str, str | int]:
    word, equals, spelling = value.partition("=")
    if equals and spelling.isdecimal() and int(spelling) > 0:
        return word, int(spelling)
    dotted = spelling if equals else word
    if not dotted.replace(DOT, ""):
        raise argparse.ArgumentTypeError(f"expected ev{DOT}ery or every=2, not {value!r}")
    return dotted.replace(DOT, ""), dotted


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="chant-anything", description="Make any text chantable: one syllable, one beat."
    )
    parser.add_argument("file", nargs="?", default="-", help="text file, or - for standard input (default)")
    parser.add_argument("-o", "--output", type=Path, help="write here; the extension picks the format")
    parser.add_argument(
        "-f", "--format", choices=sorted(set(FORMATS.values())), help="default: from --output, else text"
    )
    parser.add_argument("-b", "--beats", type=int, default=8, help="beats in a line, 4-24 (default 8)")
    parser.add_argument(
        "--pace", choices=("even", "flowing"), default="even", help="equal lines, or only pause to breathe"
    )
    parser.add_argument(
        "--newlines", choices=("auto", "keep", "reflow"), default="auto", help="what line ends in the text mean"
    )
    parser.add_argument("--dots", choices=("hard", "all", "none"), default="hard", help="which words show syllables")
    parser.add_argument(
        "--layout", choices=("lines", "grid"), default="lines", help="html and pdf: a poem, or a column a beat"
    )
    parser.add_argument("--title", default="", help="heading for the sheet")
    parser.add_argument("--size", type=float, default=17, help="pdf: type size in points (24 for large print)")
    parser.add_argument("--paper", choices=("letter", "a4", "a5"), default="letter", help="pdf: page size")
    parser.add_argument("--bpm", type=float, default=90, help="wav: beats a minute (default 90)")
    parser.add_argument(
        "--say",
        type=_pronunciation,
        action="append",
        default=[],
        metavar=f"ev{DOT}er{DOT}y",
        help="set a pronunciation; every=3 also works",
    )
    parser.add_argument("--version", action="version", version=__version__)
    return parser


def _render(sheet: Sheet, kind: str, args: argparse.Namespace) -> bytes:
    if kind == "pdf":
        return to_pdf(sheet, title=args.title, dots=args.dots, layout=args.layout, size=args.size, paper=args.paper)
    if kind == "wav":
        return to_wav(sheet, bpm=args.bpm)
    if kind == "html":
        text = to_html(sheet, title=args.title, dots=args.dots, layout=args.layout)
    elif kind == "markdown":
        text = to_markdown(sheet, title=args.title, dots=args.dots)
    elif kind == "json":
        text = json.dumps(sheet.to_dict(), ensure_ascii=False, indent=2) + "\n"
    else:
        text = to_text(sheet, title=args.title, dots=args.dots)
    return text.encode("utf-8")


def main(argv: Sequence[str] | None = None) -> int:
    """Run the command line.

    Args:
        argv: Arguments, or None for the process's own.

    Returns:
        The exit status.
    """
    args = _parser().parse_args(argv)
    logging.getLogger("fontTools").setLevel(logging.ERROR)  # it reports every table it leaves out
    kind = args.format or (FORMATS.get(args.output.suffix.lower(), "text") if args.output else "text")
    if kind in ("pdf", "wav") and not args.output:
        print(f"chant-anything: {kind} needs --output", file=sys.stderr)
        return 2
    try:
        raw = sys.stdin.buffer.read() if args.file == "-" else Path(args.file).read_bytes()
        sheet = chant(
            raw.decode("utf-8-sig"), beats=args.beats, pace=args.pace, newlines=args.newlines, overrides=dict(args.say)
        )
        result = _render(sheet, kind, args)
        if args.output:
            args.output.write_bytes(result)
        else:
            sys.stdout.buffer.write(result)
    except (OSError, ValueError, RuntimeError) as error:
        print(f"chant-anything: {error}", file=sys.stderr)
        return 1
    if sheet.guesses:
        print(f"Guessed, so check these: {', '.join(sheet.guesses)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
