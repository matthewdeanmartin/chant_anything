# chant-anything

Make any text chantable: one note, one syllable to a beat, no rehearsal.
[Try it in your browser](https://matthewdeanmartin.github.io/chant_anything/).

```js
import { chant, toText } from 'chant-anything';

const sheet = chant('Form is emptiness; emptiness is form.', { beats: 8 });
console.log(toText(sheet, { dots: 'all' }));
// Form is emp·ti·ness;  – – ○
// emp·ti·ness is form.  – – ○
```

`chant` returns plain data: stanzas of lines, each with its words, their syllables and beats, how long to hold
the last syllable, and whether to breathe. `sheet.guesses` lists words that were not in the dictionary.

Options: `beats` (4 to 24), `pace` (`even` or `flowing`), `newlines` (`auto`, `keep` or `reflow`) and
`overrides`, such as `{ every: 'ev·er·y' }`.

There are no dependencies. It gives the same results as the
[Python package](https://github.com/matthewdeanmartin/chant_anything), which can also make PDFs and practice audio.
