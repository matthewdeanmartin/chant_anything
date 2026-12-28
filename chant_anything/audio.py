"""A practice track: a wooden drum on every beat, with bells at the ends."""

from __future__ import annotations

import io
import math
import random
import sys
import wave
from array import array

from chant_anything.layout import Sheet

RATE = 22050
COUNT_IN = 4
MIN_BPM = 30
MAX_BPM = 240


def _wood() -> list[float]:
    noise = random.Random(8)  # noqa: S311 - a drum, not a secret
    samples = []
    phase = 0.0
    for i in range(int(RATE * 0.22)):
        t = i / RATE
        phase += 2 * math.pi * (260 + 140 * math.exp(-t * 60)) / RATE
        body = math.sin(phase) + 0.35 * math.sin(phase * 2.4)
        samples.append(0.5 * body * math.exp(-t * 28) + 0.25 * noise.uniform(-1, 1) * math.exp(-t * 350))
    return samples


def _bell() -> list[float]:
    partials = ((1, 0.5, 0.9), (2.71, 0.25, 1.5), (5.15, 0.12, 2.6), (1.004, 0.3, 0.8))
    return [
        0.55
        * min(1, i / 60)
        * sum(a * math.sin(2 * math.pi * 330 * r * i / RATE) * math.exp(-d * i / RATE) for r, a, d in partials)
        for i in range(RATE * 5)
    ]


def to_wav(sheet: Sheet, *, bpm: float = 90) -> bytes:
    """Render the beat of a sheet as a mono WAV file.

    A bell and four drumbeats lead in. A bell closes each stanza.

    Args:
        sheet: The chant.
        bpm: Beats, and so syllables, a minute.

    Returns:
        The WAV file.

    Raises:
        ValueError: If the tempo is out of range.
    """
    if not MIN_BPM <= bpm <= MAX_BPM:
        raise ValueError(f"bpm must be from {MIN_BPM} to {MAX_BPM}")
    seconds = 60 / bpm
    wood, bell = _wood(), _bell()
    start = 2.5
    first = start + COUNT_IN * seconds
    mix = array("d", bytes(8 * int((first + sheet.total_beats * seconds + 5.5) * RATE)))

    def strike(sound: list[float], at: float, volume: float) -> None:
        offset = int(at * RATE)
        for i, sample in enumerate(sound):
            mix[offset + i] += sample * volume

    strike(bell, 0, 1)
    for beat in range(COUNT_IN + sheet.total_beats):
        strike(wood, start + beat * seconds, 0.8)
    done = 0
    for stanza in sheet.stanzas:
        done += sum(line.beats for line in stanza.lines)
        strike(bell, first + done * seconds, 1 if done == sheet.total_beats else 0.35)
    samples = array("h", (int(32767 * math.tanh(sample)) for sample in mix))
    if sys.byteorder == "big":
        samples.byteswap()
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes(samples.tobytes())
    return buffer.getvalue()
