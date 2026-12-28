"""Turn text into lines a group can chant on a steady beat.

js/src/layout.ts is a line-by-line port. Change both, then run `make parity`.
"""

from __future__ import annotations

import math
import re
import unicodedata
from collections.abc import Mapping
from dataclasses import asdict, dataclass, field
from typing import Any, Literal

from chant_anything.syllables import DOT, load_lexicon, normalize, syllabify

Newlines = Literal["auto", "keep", "reflow"]
Pace = Literal["even", "flowing"]

MIN_BEATS = 4
MAX_BEATS = 24
# In "auto", a paragraph whose lines are all this short is verse. Email and
# Project Gutenberg wrap prose at about 72.
VERSE_WIDTH = 60
# Good words to start a line with.
OPENERS = frozenset(
    ("and or but nor yet so that which who whom whose where when while if as than because though until unless").split()
)
PREPOSITIONS = frozenset(
    ("of in on at by with for from to into upon through without within between among like is are was were").split()
)
# Words that sound cut off at the end of a line.
CLINGERS = frozenset(
    (
        "a an the of in on at by with for from to into upon and or but nor that which who if as than my "
        "our your his her its their this these no not is are was were be been am do does did has have had "
        "will shall may can must would should could very all like"
    ).split()
)
# What it costs to run on past punctuation, by strength.
CROSSING = (0, 4, 8, 14)


@dataclass
class Word:
    """One written word, with the punctuation around it."""

    lead: str
    syllables: list[str]
    trail: str
    beats: int
    source: str

    @property
    def text(self) -> str:
        """The word without punctuation."""
        return "".join(self.syllables)


@dataclass
class Line:
    """One line: its words, then beats to hold the last syllable, then a breath."""

    words: list[Word]
    hold: int
    breath: int

    @property
    def syllables(self) -> int:
        """Beats with a syllable on them."""
        return sum(word.beats for word in self.words)

    @property
    def beats(self) -> int:
        """All beats in the line, held and silent ones included."""
        return self.syllables + self.hold + self.breath


@dataclass
class Stanza:
    """A paragraph or verse. The label is its verse number, which is not chanted."""

    label: str
    lines: list[Line]


@dataclass
class Sheet:
    """A whole chant."""

    beats: int
    pace: Pace
    stanzas: list[Stanza]
    guesses: list[str] = field(default_factory=list)

    @property
    def total_beats(self) -> int:
        """Every beat in the chant."""
        return sum(line.beats for stanza in self.stanzas for line in stanza.lines)

    def to_dict(self) -> dict[str, Any]:
        """Return plain data, in the shape the JavaScript library uses."""
        return asdict(self)


def _is_word_char(char: str) -> bool:
    return unicodedata.category(char)[0] in "LMN"


def _pieces(core: str) -> list[tuple[str, str]]:
    """Split "self-nature" into ("self", "-") and ("nature", "")."""
    result: list[tuple[str, str]] = []
    word = joiner = ""
    for char in core:
        if _is_word_char(char) or char in "'’ʼ" + DOT:
            if joiner:
                result.append((word, joiner))
                word = joiner = ""
            word += char
        else:
            joiner += char
    return [*result, (word, joiner)]


def _tokens(text: str) -> list[tuple[str, str, str]]:
    """Split text into (lead, core, trail)."""
    tokens: list[tuple[str, str, str]] = []
    pending = ""
    for chunk in re.sub(r"--+|[—–]", "— ", text).split():
        inside = [i for i, char in enumerate(chunk) if _is_word_char(char) or chunk == "&"]
        if inside:
            first, last = inside[0], inside[-1] + 1
            tokens.append((pending + chunk[:first], chunk[first:last], chunk[last:]))
            pending = ""
        elif tokens:
            lead, core, trail = tokens[-1]
            tokens[-1] = (lead, core, f"{trail} {chunk}")
        else:
            pending += chunk
    return tokens


def _words(text: str, overrides: Mapping[str, str | int]) -> list[Word]:
    tokens = _tokens(text)
    lexicon = load_lexicon()
    keys = [normalize(core) for _, core, _ in tokens]
    matched: dict[int, tuple[int, ...]] = {}
    for i, key in enumerate(keys):
        for names, lengths in zip(lexicon.phrase_keys.get(key, ()), lexicon.phrases.get(key, ()), strict=True):
            if tuple(keys[i : i + len(names)]) == names:
                matched.update({i + offset: length for offset, length in enumerate(lengths)})
    words: list[Word] = []
    for i, (lead, core, trail) in enumerate(tokens):
        syllables: list[str] = []
        beats = 0
        sources: list[str] = []
        for piece, joiner in _pieces(core):
            found = syllabify(piece, overrides, matched.get(i))
            syllables += found.pieces
            syllables[-1] += joiner
            beats += found.beats
            sources.append(found.source)
        ranked = ("guess", "varies", "given", "lexicon", "dictionary")
        words.append(Word(lead, syllables, trail, beats, min(sources, key=ranked.index)))
    return words


def _strength(word: Word) -> int:
    if re.search(r"[.?!…]", word.trail):
        return 3
    if re.search(r"[;:—]", word.trail):
        return 2
    return 1 if re.search(r"[,)\]]", word.trail) else 0


def _break_cost(word: Word, following: Word) -> int:
    strength = _strength(word)
    if strength:
        return 1 if strength == 1 else 0
    opener = normalize(following.text)
    cost = 4 if opener in OPENERS else 5 if opener in PREPOSITIONS else 9
    return cost + (12 if normalize(word.text) in CLINGERS else 0)


def _padding(syllables: int, beats: int) -> int:
    return math.ceil(syllables / beats) * beats - syllables


def _slack_cost(slack: int, beats: int) -> float:
    # One spare beat is ideal: it leaves room to breathe.
    return 1 if slack == 0 else (slack - 1) * slack * 32 / (beats * beats)


def _break_lines(words: list[Word], beats: int) -> list[list[Word]]:
    """Choose the cheapest set of line breaks for the whole passage, not line by line."""
    size = len(words)
    best: list[float] = [0.0] * (size + 1)
    after = [size] * (size + 1)
    for i in range(size - 1, -1, -1):
        best[i] = math.inf
        syllables = 0
        crossed = 0
        for j in range(i, size):
            syllables += words[j].beats
            if syllables > beats and j > i:
                break
            cost = _slack_cost(_padding(syllables, beats), beats) + crossed + best[j + 1]
            if j + 1 < size:
                cost += _break_cost(words[j], words[j + 1])
            if cost < best[i]:
                best[i], after[i] = cost, j + 1
            crossed += CROSSING[_strength(words[j])]
    lines = []
    i = 0
    while i < size:
        lines.append(words[i : after[i]])
        i = after[i]
    return lines


def _line(words: list[Word], beats: int, pace: Pace) -> Line:
    if pace == "flowing":
        return Line(words, 0, 1 if _strength(words[-1]) else 0)
    padding = _padding(sum(word.beats for word in words), beats)
    return Line(words, max(0, padding - 1), min(1, padding))


def chant(
    text: str,
    *,
    beats: int = 8,
    pace: Pace = "even",
    newlines: Newlines = "auto",
    overrides: Mapping[str, str | int] | None = None,
) -> Sheet:
    """Make any text chantable: one syllable, one beat.

    Args:
        text: The text. Blank lines separate stanzas.
        beats: Beats in a line, from 4 to 24.
        pace: "even" gives every line the same number of beats by holding the last
            syllable. "flowing" adds only a breath after punctuation.
        newlines: "keep" ends a line at every newline, "reflow" ignores them, and
            "auto" keeps them in paragraphs that look like verse.
        overrides: Your own pronunciations: {"every": "ev·er·y"} or {"every": 3}.

    Returns:
        The laid-out chant.

    Raises:
        ValueError: If an option is out of range.
    """
    if not MIN_BEATS <= beats <= MAX_BEATS:
        raise ValueError(f"beats must be from {MIN_BEATS} to {MAX_BEATS}")
    if pace not in ("even", "flowing"):
        raise ValueError("pace must be 'even' or 'flowing'")
    if newlines not in ("auto", "keep", "reflow"):
        raise ValueError("newlines must be 'auto', 'keep' or 'reflow'")
    custom = {normalize(key.replace(DOT, "")): value for key, value in (overrides or {}).items()}
    stanzas: list[Stanza] = []
    for block in re.split(r"\n[ \t]*\n", unicodedata.normalize("NFC", re.sub(r"\r\n?", "\n", text))):
        block = block.strip()
        number = re.match(r"\(?([0-9]+)[.)]\s+", block)
        label = number.group(1) if number else ""
        rows = block[number.end() if number else 0 :].split("\n")
        verse = newlines == "keep" or (newlines == "auto" and all(len(row.strip()) <= VERSE_WIDTH for row in rows))
        lines: list[Line] = []
        for row in rows if verse else [" ".join(rows)]:
            lines += [_line(words, beats, pace) for words in _break_lines(_words(row, custom), beats)]
        if lines:
            stanzas.append(Stanza(label, lines))
    guesses: dict[str, str] = {}
    for stanza in stanzas:
        for line in stanza.lines:
            for word in line.words:
                if word.source == "guess":
                    guesses.setdefault(normalize(word.text), word.text)
    return Sheet(beats, pace, stanzas, list(guesses.values()))
