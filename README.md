# chant_anything

Make any text chantable, by anyone, at first sight.

**[Use it in your browser](https://matthewdeanmartin.github.io/chant_anything/)**. Nothing to install, and your text stays on your device.

Or go straight to a chant: the [Heart Sutra mantra](https://matthewdeanmartin.github.io/chant_anything/heart-sutra-mantra/),
the [Dhammapada](https://matthewdeanmartin.github.io/chant_anything/dhammapada/), or the
[MIT License](https://matthewdeanmartin.github.io/chant_anything/mit/).

This is the plainest kind of Zen service chanting: one note, one syllable to a beat, a wooden drum keeping
time. There is no melody to learn. What usually trips up a group is not knowing where to breathe, how long to
wait, or how many syllables a word gets, so the sheet tells you:

```text
All that we are is the result
of what we have thought:  – – ○
it is founded on our thoughts,  ○
it is made up of our thoughts.  ○
```

Each line is eight beats. Hold the last syllable through each `–`, and breathe at each `○`. Breathe anywhere
else you need to, too: the others will carry the line.

## Python

```shell
pip install "chant-anything[pdf]"

chant-anything vows.txt                               # plain text, to the terminal
chant-anything vows.txt -o vows.pdf --size 24         # large print
chant-anything vows.txt -o vows.html --layout grid    # one column a beat
chant-anything vows.txt -o vows.wav --bpm 80          # drum and bells to practice with
chant-anything vows.txt --beats 12 --say ev·er·y      # longer lines, your pronunciation
```

```python
from chant_anything import chant, to_text

sheet = chant("Form is emptiness; emptiness is form.")
print(to_text(sheet, dots="all"))
```

The PDF needs the `pdf` extra. Everything else uses only the standard library.

## JavaScript

```shell
npm install chant-anything
```

```js
import { chant, toText } from 'chant-anything';

const sheet = chant('Form is emptiness; emptiness is form.', { beats: 8 });
console.log(toText(sheet, { dots: 'all' }));
```

It has no dependencies and works in browsers and Node 22 or newer. The dictionary makes it about 1 MB, or
370 KB compressed.

## How it decides

**Syllables.** Your own pronunciations come first, then a [short hand-checked list](chant_anything/data/lexicon.txt)
with common Buddhist terms, then the CMU Pronouncing Dictionary. Anything else is an estimate, and the
sheet lists those words so you can check them. To fix one in the text itself, type the dots: `ga·te`.

**Lines.** All the breaks in a passage are chosen together. It prefers punctuation, then the start of a phrase,
and avoids ending on words like "the". It never splits a word to make the count come out even.

**Limits.** It is for English, with Sanskrit and Pali words mixed in. The dots are there to help you read, and
may not match a dictionary's hyphenation. Numbers are read digit by digit, so write them out as words.

## Development

You need [uv](https://docs.astral.sh/uv/), Node 26 and make. `make help` lists the targets; `make check` runs what CI runs.

The Python and TypeScript versions are line-by-line ports. After changing how either one counts or breaks,
change the other, then run `make conformance` to update the shared expected results and `make parity` to compare
them on the whole dictionary.

The website needs no server. Its ready-made chants are in `js/site/samples.json`: each entry becomes a page, a
menu link and a sitemap line. Run `make share-cards` after changing one. People and models who work on the project
go in `js/site/credits.json`, one entry a session, which feeds `/ai/` and `humans.txt`. The browser tests need Chrome.

## Licenses

The code is MIT. Syllable counts come from the [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict)
(BSD-2-Clause), and PDFs use [Gentium Book Plus](https://software.sil.org/gentium/) (SIL Open Font License).
The Dhammapada on the site is F. Max Müller's translation, which is in the public domain.

Most modern translations are under copyright. Ask before you publish a sheet made from one.
