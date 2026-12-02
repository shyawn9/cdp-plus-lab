# CDP+ (2007) — Implementation Specification

Source: Perry, C., Ziegler, J. C., & Zorzi, M. (2007). Nested incremental modeling in the development of
computational theories: The CDP+ model of reading aloud. *Psychological Review, 114*(2), 273–315.
Page numbers are journal pages. Everything the engine (`src/cdp.js`) does is listed here. Anything the paper
leaves open is under **Decisions** (§10) with the reading we chose. Only CDP+ as published in 2007 is built:
not CDP (1998), CDP++ (2010), CDP++.parser (2013) or ffCDP+ (Zorzi, 2010).

## 0. Where this differs from the master prompt and the user's notes

The paper wins in each case.

| Topic | Prompt / notes said | Paper says | Followed |
|---|---|---|---|
| Layout | "Lay the model out like Figure 4" and "visual input is at the top" (the prompt contradicts itself) | Figure 4 (p. 280) puts print at the **bottom** and speech at the **top** | First built as Figure 4; **flipped to print at the top on the user's decision** (D14) |
| TLA input size | 8 × 96 = 768 nodes | Same in the text (p. 281). The released weight file has 8 × **97** = 776 rows: the 97th is the unused "qqq" placeholder the user guide says must stay in the coda list | 776 rows; the placeholder is never activated, so behaviour is as published |
| Training | Train the TLA network offline | The authors' own trained weights are in the release | Authors' weights, no retraining (D1) |
| Surface dyslexia | "Frequency scaling 0.8 for MP, 1.0 for KT" | Also: phonological lexicon → buffer excitation .128 → **.055** and inhibition → **0** (p. 288) | All three changes |
| Feedforward variant | (not detailed) | All feedback = 0, **and** lexicon → buffer excitation .128 → .135, letter → word inhibition .55 → 1.00 (p. 297) | All of them |
| Unique patterns | 7,383 CELEX monosyllables | 7,383 unique **orthographic** and 6,663 unique **phonological** patterns (p. 281) | Both; the release matches exactly |

## 1. Architecture (Figure 4, p. 280; pp. 279–283)

| Component | Units | Receives from | Sends to |
|---|---|---|---|
| Feature detectors | 8 positions × 14 features (DRC's, from McClelland & Rumelhart, 1981) (p. 279) | print | letters: excitation and inhibition |
| Letter nodes | 8 positions × 27 (26 letters + null letter). The null letter fills every empty position and is coded with all features on (p. 279) | features; orthographic lexicon (feedback) | orthographic lexicon (excite / inhibit); graphemic parser |
| Orthographic lexicon | 7,383 units, one per spelling (p. 281) | letters; phonological lexicon | letters (feedback); phonological lexicon (excitation only, p. 280) |
| Phonological lexicon | 6,663 units, one per pronunciation; no null characters; **phonological** frequencies (pp. 280, 284) | orthographic lexicon; output buffer (feedback) | orthographic lexicon; output buffer (excite / inhibit) |
| Graphemic buffer | 8 slots (O1 O2 O3 V C1 C2 C3 C4) × 96 grapheme nodes = 26 letters + 70 complex graphemes (pp. 280–281, Appendix A) | letters, through serial graphemic parsing | TLA network (it *is* the network's input layer) |
| TLA sublexical network | two layers, fully connected, no hidden units: 768 inputs → 344 outputs (p. 281) | graphemic buffer | output buffer |
| Phonological output buffer | 8 slots (O1 O2 O3 V C1 C2 C3 C4) × 43 phonemes = 344 nodes; **no null phoneme** (pp. 280–281) | phonological lexicon + TLA network, summed (p. 283) | phonological lexicon (feedback); speech |
| Semantics | drawn dashed in Figure 4 | — | **not implemented** (p. 303) |

"Feedback occurs by means of recurrent connections that exist among all levels" of the lexical route (p. 280).
The sublexical route is feed-forward only. "The breakdown of input and output nodes into slots does not imply a
built-in network structure … any given input node has the potential to activate any given output" (p. 281): so a
coda grapheme can change the vowel's output. That is where body-level consistency effects come from.

## 2. Lexical route dynamics (p. 280; equations of Coltheart et al., 2001, p. 215)

- Net input: `n_i = Σ excitatory − Σ inhibitory` inputs, with one fixed weight per pair of levels.
- Update: `a_i(t+1) = a_i(t) + rate × n_i × (1 − a_i)` if `n_i ≥ 0`, else `+ rate × n_i × a_i`; clipped to [0, 1].
  Rate = 0.2. Appendix B lists no decay.
- Letters → words: position-specific, one to one. A letter excites every word that has it in that position
  and inhibits every other word (p. 280). Null letters count, so every word is eight letters long (p. 279).
- Orthographic ↔ phonological lexicon: excitation only, "no inhibition between these levels" (p. 280).
- Phonological lexicon → buffer: an entry excites its phonemes and inhibits the others (p. 280).
- Frequency: `(log10(f + 1) / log10(f_max + 1) − 1) × frequency scaling`, a constant added to a word unit's net
  input (normalisation of Coltheart et al., 2001, p. 216; "coded between 0 and 0.4", p. 288). Orthographic
  frequency in the orthographic lexicon, phonological frequency in the phonological lexicon (p. 284).

## 3. The graphemic buffer and serial parsing (pp. 281–283)

- **Template:** 3 onset slots, 1 vowel slot, 4 coda slots. The first consonant grapheme goes to O1, the next to
  O2 and O3; the vowel grapheme to V; what follows the vowel to C1…C4. `black` = b-l-\*-a-ck-\*-\*-\*;
  `sloiched` = s-l-\*-oi-ch-e-d-\* (p. 281).
- **Conjunctive coding:** when letters form a complex grapheme, the grapheme node is activated *instead of* the
  letters (p. 280). Complex graphemes (Appendix A, p. 310): 10 onset (ch gh gn kn ph qu sh th wh wr), 41 vowel
  (air ai ar au aw ay ear eau eir eer ea ee ei er eu ew ey ier ieu iew ie ir oar oor our oa oe oi oo ou or ow
  oy uar ua ue ui ur uy ye yr), 19 coda (ght tch que ch ck dd dg ff gh gn ll mb ng ph sh ss th tt zz).
- **Start:** parsing begins when a letter in the first position is above **.21** (p. 282).
- **Speed:** one letter position is examined every **15 cycles**; the single most active letter in it is
  selected (p. 282). It stops at the first position whose most active letter is the null letter, or after
  position 8.
- **Window:** an attentional window three letters wide (the leftmost letter available and the next two),
  because the largest graphemes have three letters. Its right edge starts on the first letter (p. 282).
- **Scan all and revise:** all letters in the window are segmented into graphemes at every step, so an early
  parse can be wrong and is then revised: `match` gives -a, -t-, -c, then -tch (p. 282, fn. 4).
- **Full activation:** graphemes placed in the buffer are fully active and stay active, even if the letters they
  came from are not (pp. 282–283). This is the difference from DRC's GPC route.
- After every step "a forward pass of the network activates the corresponding phonemes" (p. 282).

## 4. The TLA network (p. 281; Appendix C, p. 310)

- Net input `net_i = Σ_j w_ij a_j`, with input units clamped at 1 or 0.
- Output `o_i = 1 / (1 + e^(−τ (net_i − 1)))`, τ = 3. Values below 0.05 are set to 0.
- Learning (done by the authors): delta rule `Δw_ij = ε (t_i − o_i) a_j`, ε = 0.05.
- Training (pp. 281–282): 50 epochs on 115 grapheme–phoneme correspondences (Appendix D, p. 311), then 100
  epochs on the 7,383-word corpus, with the learning rate multiplied by `log(f + 1) / log(f_the + 1)`.
- A grapheme that never occurred in a slot during training has no weights from that slot and "does not map to
  any phoneme": `jinje` cannot be named correctly because j never occurs in a coda (p. 281).

## 5. Pooling and naming (p. 283)

- The buffer's net input is the **sum** of lexical input and `0.085 × o_i` from the TLA network, minus lateral
  inhibition (0.04) from the other phonemes in the same slot, passed through the interactive-activation
  equations. "The network was updated at each cycle."
- **Settling rule.** Processing stops when (a) at least one phoneme is above the naming criterion (**.67**) and
  (b) in every slot where no phoneme is above it, no phoneme changed by **.0023** or more since the previous
  cycle. Latency = that cycle. No response after 250 cycles counts as an outlier (Appendix B).
- **Pronunciation.** The most active phoneme in each slot, which must be above the criterion, except the vowel,
  which is taken whatever its activation.

## 6. Parameters (Appendix B, p. 310)

The release's parameter file `2006.3.txt` holds the same values, with the signs the PDF text loses.

| Parameter | Value | Parameter | Value |
|---|---|---|---|
| Feature → letter excitation | 0.005 | Phonology → phonology inhibition | −0.160 |
| Feature → letter inhibition | −0.150 | Phonology → phoneme excitation | 0.128 |
| Letter → letter inhibition | 0 | Phonology → phoneme inhibition | −0.010 |
| Letter → orthography excitation | 0.075 | Phonology → orthography excitation | 1.100 |
| Letter → orthography inhibition | −0.550 | Phoneme → phoneme inhibition | −0.040 |
| Orthography → orthography inhibition | −0.06 | Phoneme → phonology excitation | 0.098 |
| Orthography → phonology excitation | 1.40 | Phoneme → phonology inhibition | −0.060 |
| Orthography → letter excitation | 0.30 | Overall activation rate | 0.2 |
| Lexicon frequency scaling | 0.4 | Phoneme naming activation criterion | 0.67 |
| Cycle-to-cycle stopping criterion | 0.0023 | Maximum cycles | 250 |
| Network → output buffer activation | 0.085 | Cycles per letter | 15 |
| Letter level needed before parsing | .21 | Temperature τ / learning rate ε | 3 / 0.05 |

Different from DRC 2001 in every lexical-route weight except feature → letter, orthography → letter and
orthography → orthography; the big changes are orthography ↔ phonology (1.40 and 1.10 against .20), frequency
scaling (.4 against .05) and the criterion (.67 against .43).

## 7. Variants and lesions the paper runs

| Name | Change | Page |
|---|---|---|
| Lenient nonword list | criterion .67 → .50 | 285 |
| Pure pseudohomophone list / mixed list | criterion .73 / .64 | 293 |
| Strategy (hard filler condition) | 15 → 17 cycles per letter | 295 |
| Parallel CDP+ | all graphemes presented at the same time | 296 |
| Feedforward CDP+ | phoneme → phonology (exc and inh), phonology → orthography, orthography → letter all 0; phonology → phoneme excitation .128 → .135; letter → orthography inhibition .55 → 1.00 | 297 |
| Lexical route only | "turned off the nonlexical part" | 297 |
| Sublexical route only | "lexical route switched off" | 296–297 |
| Surface dyslexia, MP | phonology → phoneme excitation .128 → .055, inhibition → 0; frequency scaling .4 → .8 | 288 |
| Surface dyslexia, KT | as MP, frequency scaling → 1.0 | 289 |
| Phonological dyslexia, LB | network → buffer .085 → .06; every inhibitory connection halved | 295 |

## 8. Limits the paper states

- Monosyllables only (p. 304). No learning in the lexical route (p. 303). Semantics not implemented (p. 303).
- A grapheme never seen in a slot maps to nothing (p. 281). Very odd or illegal nonwords (`scklyb`, `ghroumn`)
  "may still be a problem"; people probably read those by a different strategy (p. 296).
- The lexical route inherits the interactive-activation model's known problems (p. 303).

## 9. Benchmarks (`tests/sanity.js`)

Targets are ballpark. Paper values in brackets.

| Check | Page | This engine |
|---|---|---|
| Parsing examples black, sloiched, check, match | 279–282 | identical |
| First grapheme when letter 1 passes .21; then every 15 cycles | 282 | cycles 19, 34, 49, … |
| Words faster than nonwords | 293 | ≈ 85 vs 145 cycles [≈ 75–100 vs 120–190] |
| Nonword length effect, 3 → 6 letters | 289–290, App. H | 120, 145, 148, 160 [120, 131, 151, 161] |
| Parallel version loses it | 296 | 94, 98, 89, 102 |
| Graded vowel output for an inconsistent body; coda shifts the vowel | 285–287, 281 | bead: /iː/ .61, /e/ .31 (bea: /iː/ .95) |
| Exception slower than regular | 286 | PINT 119, MINT 98 |
| Pseudohomophone advantage; needs feedback | 293, 302 | TRANE 143 vs PRANE 163; feedforward 155 vs 163 [137.4 vs 145.2] |
| Criterion .50 / .64 / .67 / .73 | 285, 293 | 122 / 142 / 148 / 160 cycles |
| 17 cycles per letter | 295 | nonwords +8.4, words +1.9 [+7.94, +2.94] |
| Each route alone | 296–298 | lexical: no nonwords; sublexical: PINT → /pɪnt/ |
| The paper's own errors | 285, 296 | wulch → /wʌl/, glect → /glest/, jinje fails: all identical |
| Word accuracy | 285 | ≈ 99% of a 1-in-61 sample [98.67%] |
| Sublexical route alone on words | 297 | ≈ 89% [90.45%] |
| Lesions MP, KT, LB | 288–289, 295 | PINT and HEAD regularised, HAVE survives; LB slows nonwords more than words |

Not targeted: item-level variance (Tables 2–3) and the accuracy figures of the LB simulation (72.5% vs 32.5%),
whose stimuli are not in the release.

## 10. Decisions

- **D1. Authors' trained weights, not retrained.** `EnglishZorziWeights.txt` in the release is the trained TLA
  network. Using it is more faithful than retraining with an unknown word order. No trainer is shipped.
- **D2. Layout of the weight file (not documented).** 266,944 numbers = 776 input rows × 344 output columns.
  Row = input slot × 97 + grapheme, with graphemes ordered onsets (10), vowels (41), codas (20, the first being
  "qqq"), letters a–z (26). Column = output slot × 43 + phoneme, with phonemes ordered
  `1 2 3 4 5 6 7 8 9 D E I J N Q S T U V Z b d f g h i j k l m n p r s t u v w x z # { _`. Recovered by running
  every lexicon word through the weights and reading off which output unit each stored phoneme switches on;
  confirmed because the network then reproduces 89.7% of the lexicon alone (paper: 90.45%) and the paper's two
  named errors.
- **D3. Parsing rule in full.** Letters before the first vowel letter are onset graphemes; `y` counts as a
  vowel letter except at the start of the string. Largest grapheme first (three letters, then two, then one),
  using the onset list in the onset, the vowel list for the vowel and the coda list in the coda. Everything
  after the vowel grapheme goes to the coda slots, vowel letters included (`sloiched`: e in C2). This rule
  parses all but 2 of the 7,383 words into the template (`glimpsed`, `waltzed` have five coda graphemes).
- **D4. Frequencies.** Column 3 of `Spokefre2` is the orthographic frequency, column 4 the phonological one
  (the file is named for it). A pronunciation shared by several spellings pools their phonological
  frequencies; +1 before the log, as on p. 282.
- **D5. No null phoneme: what a word does to slots it leaves empty.** A phonological entry inhibits (−.010)
  every phoneme it does not contain, including all phonemes in slots it leaves empty. A phoneme in the buffer
  inhibits (−.060) every entry that does not have it in that slot, including entries with nothing there.
- **D6. Timing of the first grapheme.** The parser reads the letter level of the previous cycle. The first
  grapheme therefore enters the buffer on the cycle after letter 1 passes .21, and the network's output reaches
  the output buffer on that same cycle.
- **D7. Parallel CDP+.** All letters are parsed at once at the moment serial parsing would have started.
- **D8. Switching a route off.** Sublexical route off: parser and network do nothing. Lexical route off: the
  two lexicons stay at zero.
- **D9. "All inhibitory connections halved"** (LB): the eight inhibitory parameters of Appendix B.
- **D10. Parser reset** (fn. 3, p. 282) happens only with priming, which is not built.
- **D11. Letter features.** The release keeps its font inside `CDP.exe`. The 14-feature font comes from the
  DRC 1.2 language files, since the paper says the feature level is DRC's.
- **D12. Strings that do not fit.** Graphemes beyond the third onset or fourth coda slot are left out and the
  app says so. Nothing is invented: whatever the mechanism then produces is shown, with the paper's reason.
- **D14. Orientation: print at the top, speech at the bottom.** Figure 4 is drawn bottom-up, and the lab was first
  built that way. The user found it confusing next to the DRC lab, which runs top-down (as Coltheart et al.'s Fig. 7
  does), and decided on 2026-12-02 that it should read top to bottom. Every component and connection of Figure 4 is
  kept; only the drawing direction changes, which is not a claim of the model. The legend says that Figure 4 itself
  is drawn the other way round.
- **D15. Layout by processing stage and by the paper's own groups** (user request, 2026-12-02). The paper groups the
  components into four units, and the diagram draws each as a tinted, labelled frame:
  - *Shared input*: the feature and letter levels. They are levels of DRC's network, counted in the lexical route
    (p. 279), but the letter level is also the sublexical route's input (p. 282), so they sit above both routes.
  - *Lexical route*: orthographic and phonological lexicons, DRC's interactive-activation network "up to and including
    the phonological lexicon" (p. 280).
  - *Sublexical route*: graphemic buffer (Houghton & Zorzi, 2003) and TLA network (Zorzi et al., 1998), with serial
    parsing (pp. 279–282).
  - *Where the routes meet*: the phonological output buffer, "the point of interaction between the two routes", where
    their activation is summed (pp. 279, 283).

  Tiers run top to bottom in processing order. The two routes stand side by side; each route's first stage
  (orthographic lexicon, graphemic buffer) starts on the same line and its last stage ends on the same line, and the
  output buffer sits below both. Boxes inside a group are close together (0.8 units); groups are separated by wider
  gaps. Speech sits beside the buffer it reads from. Semantics, not implemented, sits outside every group beside the
  lexical route, as in Figure 4. The overview is about 25% smaller than before (24 px per unit at 1440 × 900),
  so the text that matters (lexicon letters, network strengths, buffer values, chips) was enlarged.
- **D16. Colour follows the same grouping.** Cyan = shared input; amber = lexical route; rose = sublexical route;
  coral (#ff8774, the mix of amber and rose) = the output buffer, because the paper's claim about it is that the two
  routes' activation is added together there (p. 283); green = only the naming criterion and named output; violet =
  inhibition. Before this, the output buffer was green, which in this series means "criterion reached".
- **D17. Names shared across the series** (user decision, 2026-12-02). A component keeps its DRC name unless CDP+
  changed it. Unchanged, so renamed to DRC's names: *visual feature units* (was "feature detectors"), *letter units*
  (was "letter nodes"), *orthographic input lexicon*, *phonological output lexicon*, *semantic system*. Same role, so
  given the shared role name with a subtitle for the mechanism: *sublexical conversion system* (subtitle *TLA network*;
  in DRC, *grapheme–phoneme rules*). New or changed in CDP+, so keeping their own names: *graphemic buffer* (new) and
  *phonological output buffer* (DRC's phoneme system, changed to onset–vowel–coda slots with no null phoneme, pooling
  both routes).
- **D18. The semantic system is dashed, and visible text never relies on the paper's figures** (user decision,
  2026-12-02). The lab is for anyone, not only readers of the paper. Perry et al. draw the lexical–semantic route
  dashed because it belongs to the theory but they chose not to build it: the role of meaning in reading aloud is
  disputed, and leaving it out makes the rest of the model easier to test (pp. 278, 303). The lab draws the semantic
  system and its links with a dashed outline, labels it "reading via word meaning · part of the theory · not built",
  adds "Dashed: in the theory, not built" to the legend, and gives the reasons in its tooltip. No visible text says
  "Figure 4"; citations give pages instead.
- **D19. Semantic system placement** (user decision, 2026-12-02). The semantic system sits on the far (left) side of the lexical route,
  outside every group frame, level with the gap between the two lexicons; its dashed links meet the lexicons' outer
  edges. It used to sit between the lexical and sublexical routes, which made it look like part of the reading
  routes; it is a general system of word meaning, connected only to the lexicons. The lexical route moved 1.5 units
  inward into the space it left. General rule for the series: components sit close together when they share a
  system, rely directly on each other, or process at similar time points, and nothing sits between or inside
  components it is not part of.
- **D13. Two database entries.** `FALSE` and `TRUE` are upper-case in the release and are lower-cased here.
  The paper's remark that "a couple of errors in this database from CELEX … have been left in" (user guide)
  applies unchanged.

## 11. User decisions

- 2026-12-02: the project lives inside the user's Comps folder (`Comps/Comps/cdp-plus-visualizer`), not in
  `~/Projects` as the master prompt says. The user chose this when asked.
- 2026-12-02: the data is the authors' own release (CDP.zip, release 11/06), downloaded by the user.
- 2026-12-02: the diagram reads top to bottom (print at the top), matching the DRC lab, instead of Figure 4's
  bottom-up drawing (D14). This applies to every lab in the series.
- 2026-12-02: spacing, position and colour follow the paper's theoretical grouping of the components (D15, D16).
- 2026-12-02: component names are shared with the DRC lab and change only when the model changed the component (D17).
