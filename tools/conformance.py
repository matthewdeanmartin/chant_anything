"""Check that Python and TypeScript agree.

`write` regenerates conformance/expected.json, which both test suites compare against.
`parity` splits every dictionary word, and some misspelled ones, in both languages.
"""

from __future__ import annotations

import json
import subprocess  # nosec B404
import sys
from pathlib import Path
from typing import Any

from chant_anything import chant, syllabify
from chant_anything.syllables import load_lexicon

ROOT = Path(__file__).parent.parent


def expected() -> list[dict[str, Any]]:
    """Lay out every shared case."""
    cases = json.loads((ROOT / "conformance" / "cases.json").read_text(encoding="utf-8"))
    return [chant(case["text"], **case.get("options", {})).to_dict() for case in cases]


def write() -> None:
    """Regenerate the expected results. Review the diff before committing it."""
    text = json.dumps(expected(), ensure_ascii=False, indent=1) + "\n"
    (ROOT / "conformance" / "expected.json").write_text(text, encoding="utf-8", newline="\n")


def parity() -> None:
    """Compare both implementations word by word."""
    lexicon = load_lexicon()
    known = [*lexicon.words, *lexicon.counts]
    # Unknown words exercise the estimator: reversed and suffixed real ones will do.
    words = known + [word[::-1] for word in known] + [word + "ness" for word in known] + [word + "ā" for word in known]
    node = subprocess.run(  # nosec B603 B607
        ["node", str(ROOT / "js" / "scripts" / "parity.ts")],
        input="\n".join(words).encode(),
        capture_output=True,
        check=True,
    )
    theirs = node.stdout.decode().splitlines()
    ours = []
    for word in words:
        found = syllabify(word)
        if "".join(found.pieces) != word:
            raise SystemExit(f"letters lost in {word}: {found}")
        ours.append(f"{'·'.join(found.pieces)} {found.beats} {found.source}")
    different = [(a, b) for a, b in zip(ours, theirs, strict=True) if a != b]
    for a, b in different[:20]:
        print(f"python: {a}   typescript: {b}")
    if different:
        raise SystemExit(f"{len(different)} of {len(words)} words differ")
    print(f"{len(words)} words agree")


if __name__ == "__main__":
    {"write": write, "parity": parity}[sys.argv[1]]()
