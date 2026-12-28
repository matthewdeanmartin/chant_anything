"""Count and split syllables.

js/src/syllables.ts is a line-by-line port. Change both, then run `make parity`.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache
from importlib import resources
from itertools import pairwise

DOT = "·"
VOWELS = "aeiouy"
# Splits that are obvious to readers when the stem is itself a known word.
SUFFIXES = tuple(
    (
        "selves where thing right ings ness less ment ware self side time more eth est ful ing n't out day ed es ly"
    ).split()
)
PREFIXES = ("non", "sub", "un")
# Vowel pairs that can be two syllables, most likely first.
HIATUS = ("ia", "io", "iu", "eo", "ua", "uo", "ea", "ie", "oe", "ii", "ao", "ui", "ei", "oi", "ue", "ae", "ai", "ya")
ONSETS = frozenset(
    "bh bl br ch cl cr dh dr dw fl fr gh gl gr jh kh kl kr ph pl pr sh shr th thr tr tw wh wr qu".split()
)
S_ONSETS = frozenset("sc sk sl sm sn sp st sw sq str spr scr spl".split())
INDIC_MARKS = frozenset("āīūṃṁṇñṭḍśṣḥḷṛṅ")
DIGIT_BEATS = {"0": 2, "7": 2}
# Longer "words" are pasted data. Splitting takes quadratic time, so leave them whole.
MAX_SPLIT = 60


@dataclass(frozen=True)
class Syllables:
    """How one word is chanted. An unsplittable word is one piece with several beats."""

    pieces: tuple[str, ...]
    beats: int
    source: str


@dataclass(frozen=True)
class Lexicon:
    """The word lists that ship with the package."""

    words: Mapping[str, tuple[int, ...]]
    phrases: Mapping[str, tuple[tuple[tuple[int, ...], ...], ...]]
    phrase_keys: Mapping[str, tuple[tuple[str, ...], ...]]
    counts: Mapping[str, tuple[int, ...]]


def _lengths(entry: str) -> tuple[int, ...]:
    return tuple(len(piece) for piece in entry.split(DOT))


@cache
def load_lexicon() -> Lexicon:
    """Read the packaged word lists, once."""
    data = resources.files("chant_anything") / "data"
    counts: dict[str, tuple[int, ...]] = {}
    for line in (data / "syllables.txt").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            key, *names = line.split(" ")
            value = tuple(int(part) for part in key.split("/"))
            counts.update(dict.fromkeys(names, value))
    words: dict[str, tuple[int, ...]] = {}
    phrases: dict[str, list[tuple[tuple[int, ...], ...]]] = {}
    phrase_keys: dict[str, list[tuple[str, ...]]] = {}
    for line in (data / "lexicon.txt").read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        entries = line.split(" ")
        keys = tuple(entry.replace(DOT, "") for entry in entries)
        if len(entries) == 1:
            words[keys[0]] = _lengths(line)
        else:
            phrases.setdefault(keys[0], []).append(tuple(_lengths(entry) for entry in entries))
            phrase_keys.setdefault(keys[0], []).append(keys)
    return Lexicon(
        words,
        {key: tuple(value) for key, value in phrases.items()},
        {key: tuple(value) for key, value in phrase_keys.items()},
        counts,
    )


def letters(text: str) -> list[str]:
    """Split text into letters, keeping combining marks with their letter."""
    result: list[str] = []
    for char in unicodedata.normalize("NFC", text):
        if result and unicodedata.category(char).startswith("M"):
            result[-1] += char
        else:
            result.append(char)
    return result


def _plain(letter: str) -> str:
    base = unicodedata.normalize("NFD", letter)[0].lower()[0]
    return "'" if base in "’ʼ" else base


def normalize(text: str) -> str:
    """Return the lookup key: lower case, no diacritics, straight apostrophes."""
    return "".join(_plain(letter) for letter in letters(text))


def _is_digit(char: str) -> bool:
    return unicodedata.category(char).startswith("N")


def _is_vowel(word: str, i: int) -> bool:
    char = word[i]
    if char == "u" and i > 0 and word[i - 1] == "q":
        return False
    if char == "y":
        return i > 0 and not (i + 1 < len(word) and word[i + 1] in "aeiou")
    return char in "aeiou"


def _nuclei(word: str) -> list[tuple[int, int]]:
    runs: list[tuple[int, int]] = []
    for i in range(len(word)):
        if not _is_vowel(word, i):
            continue
        if runs and runs[-1][1] == i:
            runs[-1] = (runs[-1][0], i + 1)
        else:
            runs.append((i, i + 1))
    return runs


def _silent_ending(word: str, runs: list[tuple[int, int]]) -> bool:
    """Whether the last vowel is a silent e, as in "made", "saved" or "makes"."""
    if len(runs) < 2:
        return False
    start, end = runs[-1]
    if word[start:end] != "e":
        return False
    before, after = word[:start], word[end:]
    if after == "":
        return not (before.endswith("l") and before[-2:-1] not in ("", *VOWELS, "l"))
    if after == "d":
        return before[-1] not in "td"
    if after == "s":
        return before[-1] not in "scgzx" and before[-2:] not in ("sh", "ch")
    return False


def _hiatus(word: str, run: tuple[int, int]) -> int | None:
    """Return the rank of the likeliest two-syllable vowel pair in a run."""
    start, end = run
    if end - start < 2:
        return None
    pair = word[start : start + 2]
    if pair in ("io", "ia", "ie") and start > 0 and word[start - 1] in "tscg" and word[end : end + 1] in ("n", "l"):
        return None if word[start - 1] != "c" or start > 2 else 0
    return HIATUS.index(pair) if pair in HIATUS else None


def _boundary(word: str, left: tuple[int, int], right: tuple[int, int]) -> int:
    """Return where to split the consonants between two vowels."""
    cluster = word[left[1] : right[0]]
    size = len(cluster)
    if "'" in cluster:
        return left[1] + cluster.index("'")
    if size <= 1:
        return right[0] if cluster == "x" else left[1]
    if cluster.startswith("ck"):
        return left[1] + 2
    if word[right[0] :] in ("e", "es", "ed") and cluster[-1] == "l":
        return right[0] - 2
    for take in range(min(3, size), 1, -1):
        onset = cluster[-take:]
        if onset in ONSETS or (onset in S_ONSETS and size > take):
            return right[0] - take
    return right[0] - 1


def split_points(word: str, beats: int, counts: Mapping[str, tuple[int, ...]]) -> list[int] | None:
    """Find where to split a normalized word into `beats` syllables, or None if unclear."""
    if beats == 1:
        return []
    if len(word) > MAX_SPLIT:
        return None
    for prefix in PREFIXES:
        rest = word[len(prefix) :]
        if word.startswith(prefix) and len(rest) > 3 and beats - 1 in counts.get(rest, ()):
            inner = split_points(rest, beats - 1, counts)
            return None if inner is None else [len(prefix), *(len(prefix) + point for point in inner)]
    for suffix in SUFFIXES:
        stem = word[: -len(suffix)]
        doubled = len(stem) > 1 and stem[-1] == stem[-2] and stem[-1] not in "lsfz"
        if not word.endswith(suffix) or len(stem) < 3 or doubled:
            continue
        if beats - 1 in counts.get(stem, ()) or (
            suffix in ("ing", "ings", "ed", "es", "est", "eth") and beats - 1 in counts.get(stem + "e", ())
        ):
            inner = split_points(stem, beats - 1, counts)
            return None if inner is None else [*inner, len(stem)]
    runs = _nuclei(word)
    dropped = runs.pop() if _silent_ending(word, runs) else None
    while len(runs) < beats:
        ranked = [(rank, i) for i, run in enumerate(runs) if (rank := _hiatus(word, run)) is not None]
        if not ranked:
            break
        i = min(ranked)[1]
        start, end = runs[i]
        runs[i : i + 1] = [(start, start + 1), (start + 1, end)]
    if len(runs) < beats and dropped:
        runs.append(dropped)
    silent: set[int] = set()
    for i in range(1, len(runs) - 1):
        start, end = runs[i]
        if len(runs) - len(silent) > beats and word[start:end] == "e":
            silent.add(i)
    if len(runs) - len(silent) != beats:
        return None
    points: list[int] = []
    for i in range(1, len(runs)):
        if i in silent:
            continue
        points.append(runs[i - 1][1] if i - 1 in silent else _boundary(word, runs[i - 1], runs[i]))
    return points


def _derived(word: str, counts: Mapping[str, tuple[int, ...]]) -> int | None:
    """Count an inflected form of a word that is in the dictionary."""

    def stem(size: int) -> int | None:
        base = word[:-size]
        found = counts.get(base) or counts.get(base + "e")
        return found[0] if found and len(base) > 2 else None

    for prefix in PREFIXES:
        rest = word[len(prefix) :]
        if word.startswith(prefix) and len(rest) > 3 and rest in counts:
            return counts[rest][0] + 1
    for suffix in ("ness", "less", "ful", "ing", "eth", "est", "ly"):
        if word.endswith(suffix) and (found := stem(len(suffix))):
            return found + 1
    for suffix in ("'s", "s"):
        if word.endswith(suffix) and (found := stem(len(suffix))):
            base = word[: -len(suffix)]
            return found + (base[-1] in "sxz" or base[-2:] in ("sh", "ch", "ce", "ge", "se", "ze"))
    if word.endswith("ed") and (found := stem(2)):
        return found + (word[-3] in "td")
    return None


def estimate(word: str) -> int:
    """Guess the syllable count of an unknown normalized English word."""
    runs = _nuclei(word)
    if not runs:
        return max(1, sum(3 if char == "w" else 1 for char in word if char != "'"))
    if _silent_ending(word, runs):
        runs.pop()
    extra = sum((rank := _hiatus(word, run)) is not None and rank < 6 for run in runs)
    return len(runs) + extra


def _estimate_indic(word: str) -> int:
    return max(1, len(re.findall(r"ai|au|[aeiou]|(?<![aeiou])r(?![aeiouh])", word)))


def _cut(parts: list[str], points: list[int]) -> tuple[str, ...]:
    edges = [0, *points, len(parts)]
    return tuple("".join(parts[a:b]) for a, b in pairwise(edges))


def _from_lengths(parts: list[str], lengths: tuple[int, ...]) -> tuple[str, ...]:
    points, total = [], 0
    for length in lengths[:-1]:
        total += length
        points.append(total)
    return _cut(parts, points)


def _lexicon_entry(word: str, words: Mapping[str, tuple[int, ...]]) -> tuple[int, ...] | None:
    if word in words:
        return words[word]
    for suffix in ("'s", "s"):
        base = word[: -len(suffix)]
        if word.endswith(suffix) and base in words and base[-1] not in "sxz":
            return (*words[base][:-1], words[base][-1] + len(suffix))
    return None


def syllabify(
    text: str,
    overrides: Mapping[str, str | int] | None = None,
    phrase: tuple[int, ...] | None = None,
) -> Syllables:
    """Split one word. Middle dots in the text win: "ga·te" is always two beats.

    Args:
        text: A single word without surrounding punctuation.
        overrides: Lookup key to either a dotted spelling or a beat count.
        phrase: Syllable lengths already decided by a phrase match.

    Returns:
        The pieces, the number of beats, and where the answer came from.
    """
    if DOT in text:
        pieces = tuple(piece for piece in text.split(DOT) if piece)
        return Syllables(pieces or (text,), max(1, len(pieces)), "given")
    lexicon = load_lexicon()
    parts = letters(text)
    key = normalize(text)
    custom = overrides or {}
    possessive = key not in custom and key.endswith("'s")
    override = custom.get(key[:-2] if possessive else key)
    if isinstance(override, str):
        lengths = _lengths(override + "'s" if possessive else override)
        if sum(lengths) == len(parts) and all(lengths):
            return Syllables(_from_lengths(parts, lengths), len(lengths), "given")
        override = len(lengths)
    source = "given"
    beats = override
    if beats is None:
        entry = phrase or _lexicon_entry(key, lexicon.words)
        if entry:
            return Syllables(_from_lengths(parts, entry), len(entry), "lexicon")
        found = lexicon.counts.get(key)
        if found:
            beats, source = found[0], "dictionary" if len(found) == 1 else "varies"
        elif derived := _derived(key, lexicon.counts):
            beats, source = derived, "dictionary"
        elif any(_is_digit(char) for char in key):
            return Syllables((text,), sum(DIGIT_BEATS.get(char, 1) for char in key if _is_digit(char)), "guess")
        elif any(char in INDIC_MARKS for char in unicodedata.normalize("NFC", text).lower()):
            beats, source = _estimate_indic(key), "guess"
        else:
            beats, source = estimate(key), "guess"
    beats = max(1, beats)
    points = split_points(key, beats, lexicon.counts)
    pieces = (text,) if points is None else _cut(parts, points)
    return Syllables(pieces, beats, source)
