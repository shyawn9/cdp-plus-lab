# CDP+ Reading Lab

An interactive model of the CDP+ model of reading aloud
(Perry, Ziegler & Zorzi, 2007, *Psychological Review*, 114, 273–315).

Type any letter string (up to 8 letters). The model runs cycle by cycle and the page plays the run back over
1–30 seconds (10 s by default), showing every component of Figure 4 and the pathways between them as activation
flows. It is the second lab in a series; the first is the
[DRC Reading Lab](https://shyawn9.github.io/drc-reading-lab/).

## Open it

- **Online:** https://shyawn9.github.io/cdp-plus-lab/ (nothing to install; share this link).
- **Double-click `dist/cdp-plus-lab.html`** (after a build). It runs in any modern browser. It needs an internet
  connection the first time, to load the Three.js 3D library and the fonts.

## What's where

| Path | What it is |
|---|---|
| `docs/SPEC.md` | The model as the 2007 paper specifies it, with a page for every mechanism and parameter, and every place where we had to choose (D1–D13). |
| `docs/MASTER_PROMPT.md` | The brief this lab was built to. Kept in this folder only (it describes the working setup, so it is left out of the public repository). |
| `docs/index.html` | The built page GitHub Pages serves (one file, so a reload never mixes old and new code). |
| `src/cdp.js` | **CDP+ only.** The simulation engine: lexical route, serial graphemic parsing, the two-layer network, pooling in the output buffer, the settling rule, and the paper's variants and lesions. |
| `src/stage.js` | **CDP+ only.** The architecture drawn as in Figure 4: enclosed components, pathways with per-cycle pulses, the attention window, the graphemic buffer, the network's learned connections and graded output, the output-buffer buckets. |
| `src/app.js`, `src/common.js`, `index.html` | **CDP+ only.** Key moments and captions, inspector, hover and click, model controls. |
| `src/ui3d.js`, `src/nav.js`, `src/player.js` | **Shared across the series**, with no knowledge of CDP+: drawing kit, head-on camera with drag-to-pan and pinch zoom, playback clock with the time warp, non-blocking key-press stepping, the cascade timeline. |
| `src/data.js` | Lexicon, graphemes, phonemes, letter features and network weights, generated from `data/`. |
| `data/cdp-release/` | The authors' own release (CDP.zip, release 11/06, from ccnl.psy.unipd.it/CDP.html): lexicon, grapheme lists, trained weights, parameter file, user guide. Kept in the local folder only: download CDP.zip from the authors and put its text files here to regenerate `src/data.js`. The Windows program is never run. |
| `tests/sanity.js` | Engine checks against the paper, each with its page. |
| `tests/smoke_page.py` | Runs the whole page script headlessly through many strings, every model setting, inspector selections and rapid key presses. |

## Rebuild after changes

Run these from this folder. No installs are needed; they use the Python and JavaScriptCore that ship with macOS.

```bash
python3 -I tools/build_data.py
python3 tools/build.py
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/sanity.js
python3 tests/smoke_page.py
```

To look at it while working, serve this folder (`python3 -m http.server 8766`) and open
`http://localhost:8766/dist/cdp-plus-lab.html`. In the browser console, `__cdp` gives
`start(word)`, `seek(cycle)`, `select({ component })`, `setCfg({ variant, lesion, criterion, parseInterval })` and `bench()`.

## Publish

GitHub Pages serves `docs/index.html` from the `main` branch of `shyawn9/cdp-plus-lab`. To update:
build, commit, `git push`, wait about a minute, then hard-reload (Cmd+Shift+R) and check the build stamp at the
bottom of "Details & settings".

## Fidelity notes

- The lexicon (7,383 spellings, 6,663 pronunciations), the 70 complex graphemes and the trained network are the
  authors' own files. Nothing is a stand-in and nothing was retrained. The only borrowed piece is the 14-feature
  letter font, taken from the DRC 1.2 language files because the paper says the feature level is DRC's.
- Parameters are Appendix B (p. 310); the release's parameter file holds the same values.
- The engine reproduces the paper's own examples exactly (the parses of *black*, *sloiched*, *check* and *match*;
  the errors *wulch* → /wʌl/ and *glect* → /glest/; *jinje* failing) and its group results in the right ballpark
  (see `docs/SPEC.md` §9). It is a re-implementation from the paper, so individual latencies may differ from the
  original Windows program by a few cycles.
- CDP+ reads one-syllable strings only (p. 304). For anything else the page shows what the mechanism does and
  says why the string does not fit.
