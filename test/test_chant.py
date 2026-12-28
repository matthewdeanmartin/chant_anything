import json
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from chant_anything import chant, syllabify, to_text
from chant_anything.layout import MAX_BEATS, MIN_BEATS

CONFORMANCE = Path(__file__).parent.parent / "conformance"


def read(name):
    return json.loads((CONFORMANCE / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize(("case", "expected"), list(zip(read("cases.json"), read("expected.json"), strict=True)))
def test_conformance(case, expected):
    assert chant(case["text"], **case.get("options", {})).to_dict() == expected


@pytest.mark.parametrize(
    "dotted",
    (
        "our ev·ery fire with·out soft·ware some·thing sci·ence cre·a·tion found·ed lit·tle a·ble "
        "re·ci·pe pa·tience did·n't con·scious·ness a·va·lo·ki·tesh·va·ra praj·na·pa·ra·mi·ta "
        "non·in·fringe·ment in·clud·ing loved"
    ).split(),
)
def test_splits(dotted):
    assert "·".join(syllabify(dotted.replace("·", "")).pieces) == dotted


def test_diacritics_are_kept_and_ignored():
    assert syllabify("Prajñā").pieces == ("Praj", "ñā")
    assert syllabify("Prajn\u0303a\u0304").beats == 2


def test_dots_in_the_text_win():
    assert syllabify("fi·re").beats == 2


def test_unclear_split_keeps_the_count():
    found = syllabify("rhythm", {"rhythm": 3})
    assert (found.pieces, found.beats) == (("rhythm",), 3)


def test_readme_example():
    text = "All that we are is the result of what we have thought: it is founded on our thoughts, it is made up of our thoughts."
    assert to_text(chant(text)).splitlines() == [
        "All that we are is the result",
        "of what we have thought:  – – ○",
        "it is founded on our thoughts,  ○",
        "it is made up of our thoughts.  ○",
    ]


def test_verse_numbers_are_not_chanted():
    stanza = chant("12. Go forth.").stanzas[0]
    assert stanza.label == "12"
    assert [word.text for word in stanza.lines[0].words] == ["Go", "forth"]


@pytest.mark.parametrize("options", [{"beats": 3}, {"beats": 25}, {"pace": "slow"}, {"newlines": "no"}])
def test_bad_options(options):
    with pytest.raises(ValueError, match="must be"):
        chant("om", **options)


@given(st.text(), st.integers(MIN_BEATS, MAX_BEATS))
def test_even_lines_are_even_and_nothing_is_lost(text, beats):
    sheet = chant(text, beats=beats)
    for stanza in sheet.stanzas:
        for line in stanza.lines:
            assert line.beats % beats == 0
            assert line.beats == beats or len(line.words) == 1
            assert all(word.beats >= len(word.syllables) >= 1 for word in line.words)


@given(st.lists(st.sampled_from("the mind is like water, bodhisattva. go; every (thing)".split()), min_size=1))
def test_words_survive_in_order(words):
    sheet = chant(" ".join(words))
    result = [w.lead + w.text + w.trail for s in sheet.stanzas for line in s.lines for w in line.words]
    assert result == words
