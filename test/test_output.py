import io
import json
import wave
from html.parser import HTMLParser

import pytest

from chant_anything import chant, to_html, to_markdown, to_pdf, to_wav
from chant_anything.__main__ import main

TEXT = "Form is emptiness; <b>emptiness</b> is form.\n\n2. Gate gate pāragate zyzzogeton."


@pytest.mark.parametrize("layout", ["lines", "grid"])
def test_html_escapes_the_text(layout):
    page = to_html(chant(TEXT), title="<Heart>", layout=layout)
    seen = []

    class Tags(HTMLParser):
        def handle_starttag(self, tag, attrs):
            seen.append(tag)

    Tags().feed(page)
    assert "b" not in seen
    assert "&lt;Heart&gt;" in page
    assert "zyz" in page


def test_markdown_escapes_the_text():
    assert "\\<b\\>" in to_markdown(chant(TEXT), dots="none")


@pytest.mark.parametrize("layout", ["lines", "grid"])
@pytest.mark.parametrize("beats", [4, 24])
def test_pdf(layout, beats):
    pytest.importorskip("fpdf")
    assert to_pdf(chant(TEXT * 30, beats=beats), title="Heart", layout=layout).startswith(b"%PDF")


def test_wav_is_as_long_as_the_chant():
    sheet = chant(TEXT)
    with wave.open(io.BytesIO(to_wav(sheet, bpm=120))) as track:
        seconds = track.getnframes() / track.getframerate()
    assert seconds == pytest.approx(2.5 + 5.5 + (4 + sheet.total_beats) * 0.5, abs=0.01)
    with pytest.raises(ValueError, match="bpm"):
        to_wav(sheet, bpm=0)


def test_cli(tmp_path, capsys):
    source = tmp_path / "in.txt"
    source.write_text(TEXT, encoding="utf-8")
    target = tmp_path / "out.json"
    assert main([str(source), "-o", str(target), "--say", "zyz·zo·ge·ton", "--say", "form=2"]) == 0
    assert json.loads(target.read_text(encoding="utf-8"))["stanzas"][0]["lines"][0]["words"][0]["beats"] == 2
    assert main([str(source), "-f", "pdf"]) == 2
    assert main([str(tmp_path / "missing.txt")]) == 1
    assert "missing.txt" in capsys.readouterr().err
    with pytest.raises(SystemExit):
        main([str(source), "--say", "="])
