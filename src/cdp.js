// CDP+ (Perry, Ziegler & Zorzi, 2007, Psychological Review 114, 273–315) — simulation engine.
// Plain ES module, no dependencies, no rendering. See docs/SPEC.md for page references and decisions (D1…).

export const NPOS = 8;            // eight letter positions (p. 279)
export const NFEAT = 14;          // feature detectors per position, as in DRC (p. 279)
export const BLANK_LETTER = 26;   // 26 letters + the null letter (p. 279)
export const NLET = 27;
export const NSLOT = 8;           // 3 onset + 1 vowel + 4 coda slots, for graphemes and for phonemes (p. 281)
export const VSLOT = 3;
export const NPH = 43;            // phoneme nodes per slot; no null phoneme (pp. 280–281)
export const NONE = 255;
export const SLOT_NAMES = ['O1', 'O2', 'O3', 'V', 'C1', 'C2', 'C3', 'C4'];

// Appendix B (p. 310). Inhibitory weights are stored as positive magnitudes.
export const PARAMS = Object.freeze({
  activationRate: 0.2, frequencyScale: 0.4, criterion: 0.67, settle: 0.0023, maxCycles: 250,
  featureLetterExc: 0.005, featureLetterInh: 0.150,
  letterLetterInh: 0, letterOrthExc: 0.075, letterOrthInh: 0.550,
  orthOrthInh: 0.06, orthPhonExc: 1.40, orthLetterExc: 0.30,
  phonPhonInh: 0.160, phonPhonemeExc: 0.128, phonPhonemeInh: 0.010, phonOrthExc: 1.100,
  phonemePhonemeInh: 0.040, phonemePhonExc: 0.098, phonemePhonInh: 0.060,
  tlaExc: 0.085, parseInterval: 15, letterThreshold: 0.21, temperature: 3, tlaFloor: 0.05, learningRate: 0.05,
});
const INHIBITORY = ['featureLetterInh', 'letterLetterInh', 'letterOrthInh', 'orthOrthInh', 'phonPhonInh', 'phonPhonemeInh', 'phonemePhonemeInh', 'phonemePhonInh'];

// The versions of the model the paper itself runs. Each is a set of switches and parameter changes.
export const VARIANTS = {
  normal: { label: 'CDP+', page: 'Appendix B, p. 310', note: 'The standard model: serial graphemic parsing, interactive lexical route.', flags: {}, params: {} },
  parallel: { label: 'Parallel CDP+', page: 'p. 296', note: 'All graphemes are given to the network at the same time instead of one letter every 15 cycles. The nonword length effect disappears.', flags: { parallel: true }, params: {} },
  feedforward: { label: 'Feedforward CDP+', page: 'pp. 297–298', note: 'All feedback set to zero; phonological lexicon → buffer excitation .128 → .135; letter → word inhibition .55 → 1.00, so no neighbours are activated.', flags: {},
    params: { phonemePhonExc: 0, phonemePhonInh: 0, phonOrthExc: 0, orthLetterExc: 0, phonPhonemeExc: 0.135, letterOrthInh: 1.0 } },
  lexical: { label: 'Lexical route only', page: 'p. 297', note: 'The sublexical network is switched off. Words are read; nonwords get no assembled phonology.', flags: { sublexicalRoute: false }, params: {} },
  nonlexical: { label: 'Sublexical route only', page: 'pp. 296–297', note: 'The lexical route is switched off. Everything is read by the two-layer network alone, so exception words are regularised.', flags: { lexicalRoute: false }, params: {} },
};
export const LESIONS = {
  none: { label: 'Intact', page: '', note: 'No damage.', params: {}, halveInhibition: false },
  surfaceMP: { label: 'Surface dyslexia · MP', page: 'p. 288', note: 'Lexical phonology reaches the buffer only weakly (excitation .128 → .055, inhibition → 0) and frequency scaling rises .4 → .8.', params: { phonPhonemeExc: 0.055, phonPhonemeInh: 0, frequencyScale: 0.8 }, halveInhibition: false },
  surfaceKT: { label: 'Surface dyslexia · KT', page: 'p. 289', note: 'As for MP, with frequency scaling raised further to 1.0.', params: { phonPhonemeExc: 0.055, phonPhonemeInh: 0, frequencyScale: 1.0 }, halveInhibition: false },
  phonLB: { label: 'Phonological dyslexia · LB', page: 'p. 295', note: 'Network → buffer activation .085 → .06, and every inhibitory connection in the model halved.', params: { tlaExc: 0.06 }, halveInhibition: true },
};
// Resolve a variant + lesion + individual overrides into the options simulate() takes.
export function resolveOptions({ variant = 'normal', lesion = 'none', criterion, parseInterval, params = {} } = {}) {
  const V = VARIANTS[variant] || VARIANTS.normal, L = LESIONS[lesion] || LESIONS.none;
  const p = { ...PARAMS, ...V.params, ...L.params };
  if (L.halveInhibition) for (const k of INHIBITORY) p[k] = p[k] / 2;
  if (criterion != null) p.criterion = criterion;
  if (parseInterval != null) p.parseInterval = parseInterval;
  Object.assign(p, params);
  return { params: p, lexicalRoute: V.flags.lexicalRoute !== false, sublexicalRoute: V.flags.sublexicalRoute !== false, parallel: !!V.flags.parallel, variant, lesion };
}

const VOWEL_LETTERS = new Set('aeiou');
const VOWEL_PHONEMES = new Set('123456789EIQUViu#{');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export class CDPModel {
  constructor(data) {
    this.data = data;
    this.letterChars = LETTERS;
    this.phonemes = [...data.phonemes];
    this.phIndex = new Map(this.phonemes.map((p, i) => [p, i]));
    this.isVowelPh = this.phonemes.map(p => VOWEL_PHONEMES.has(p));

    // ---- grapheme nodes: 10 onset + 41 vowel + 20 coda (the first is an unused placeholder) + 26 letters = 97 per slot
    this.graphemes = [...data.onsets, ...data.vowels, ...data.codas, ...LETTERS];
    this.NG = this.graphemes.length;
    const nO = data.onsets.length, nV = data.vowels.length;
    this.gOnset = new Map(data.onsets.map((g, i) => [g, i]));
    this.gVowel = new Map(data.vowels.map((g, i) => [g, nO + i]));
    this.gCoda = new Map(data.codas.map((g, i) => [g, nO + nV + i]).filter(([g]) => g !== 'qqq'));
    this.gLetter = c => this.NG - 26 + (c.charCodeAt(0) - 97);
    this.nComplex = this.gOnset.size + this.gVowel.size + this.gCoda.size;   // 70 (Appendix A)

    // ---- TLA weights (sparse): rows[input unit] = { o: output indices, w: weights }
    const { nIn, nOut, rows } = data.weights;
    this.nIn = nIn; this.nOut = nOut; this.wRows = new Array(nIn).fill(null);
    let nnz = 0;
    for (const r of rows) {
      const n = (r.length - 1) / 2, o = new Int16Array(n), w = new Float32Array(n);
      for (let k = 0; k < n; k++) { o[k] = r[1 + 2 * k]; w[k] = r[2 + 2 * k]; }
      this.wRows[r[0]] = { o, w }; nnz += n;
    }
    this.nWeights = nnz;

    // ---- letter features; the null letter has all of its features on (p. 279)
    this.letterFeat = [];
    for (let l = 0; l < 26; l++) this.letterFeat.push(data.letterFeatures[LETTERS[l]]);
    this.letterFeat.push(new Array(NFEAT).fill(1));

    // ---- lexicons: one unit per spelling, one per pronunciation (pp. 279–281)
    const orthMap = new Map(), phonMap = new Map();
    const orthWords = [], orthFreq = [], phonForms = [], phonFreq = [], o2p = [], p2o = [];
    for (const [spell, phon, of, pf] of data.vocabulary) {
      let o = orthMap.get(spell);
      if (o === undefined) { o = orthWords.length; orthMap.set(spell, o); orthWords.push(spell); orthFreq.push(of); o2p.push([]); }
      let p = phonMap.get(phon);
      if (p === undefined) { p = phonForms.length; phonMap.set(phon, p); phonForms.push(phon); phonFreq.push(0); p2o.push([]); }
      if (!o2p[o].includes(p)) o2p[o].push(p);
      if (!p2o[p].includes(o)) { p2o[p].push(o); phonFreq[p] += pf; }       // D4: homophones pool their spoken frequency
    }
    this.orthWords = orthWords; this.phonForms = phonForms; this.orthIndex = orthMap; this.phonIndex = phonMap;
    this.o2p = o2p; this.p2o = p2o; this.orthFreq = orthFreq; this.phonFreq = phonFreq;
    this.W = orthWords.length; this.U = phonForms.length;
    this.o2p1 = Int32Array.from(o2p, a => a[0]); this.p2o1 = Int32Array.from(p2o, a => a[0]);
    this.o2pX = []; o2p.forEach((a, w) => a.slice(1).forEach(u => this.o2pX.push(w, u)));
    this.p2oX = []; p2o.forEach((a, u) => a.slice(1).forEach(w => this.p2oX.push(u, w)));

    this.orthLet = new Uint8Array(this.W * NPOS);
    orthWords.forEach((w, i) => { for (let p = 0; p < NPOS; p++) this.orthLet[i * NPOS + p] = p < w.length ? w.charCodeAt(p) - 97 : BLANK_LETTER; });
    // pronunciations aligned to onset–vowel–coda slots (p. 280); NONE marks an empty slot (there is no null phoneme)
    this.phonSlot = new Uint8Array(this.U * NSLOT).fill(NONE);
    phonForms.forEach((f, i) => { const a = this.alignPhon(f); for (let s = 0; s < NSLOT; s++) if (a[s] >= 0) this.phonSlot[i * NSLOT + s] = a[s]; });

    // frequency constants (Coltheart et al., 2001, p. 216, with the +1 of p. 282): (log f / log fmax − 1), scaled at run time
    const maxO = Math.max(...orthFreq), maxP = Math.max(...phonFreq);
    this.orthLogF = Float64Array.from(orthFreq, f => Math.log10(f + 1) / Math.log10(maxO + 1) - 1);
    this.phonLogF = Float64Array.from(phonFreq, f => Math.log10(f + 1) / Math.log10(maxP + 1) - 1);
  }

  // Phoneme string → 8 slots (onset consonants, the vowel, coda consonants). −1 = empty.
  alignPhon(form) {
    const out = new Array(NSLOT).fill(-1); let i = 0, k = 0;
    while (i < form.length && !VOWEL_PHONEMES.has(form[i])) { if (k < 3) out[k++] = this.phIndex.get(form[i]); i++; }
    if (i < form.length) { out[VSLOT] = this.phIndex.get(form[i]); i++; }
    k = VSLOT + 1;
    while (i < form.length) { if (k < NSLOT) out[k++] = this.phIndex.get(form[i]); i++; }
    return out;
  }
  slotsToString(slots) { let s = ''; for (const x of slots) if (x != null && x >= 0 && x !== NONE) s += this.phonemes[x]; return s; }

  // -------------------------------------------------------------------------------------------
  // Graphemic parsing (pp. 281–282): the letters available so far are segmented into graphemes, the largest
  // grapheme first, and placed in the onset, vowel and coda slots of the graphemic buffer.
  parse(str) {
    const n = str.length, slots = new Array(NSLOT).fill(-1), graphemes = [], unplaced = [];
    const isVowelAt = i => VOWEL_LETTERS.has(str[i]) || (str[i] === 'y' && i > 0);
    const take = (i, map, sizes) => { for (const L of sizes) { const g = str.slice(i, i + L); if (g.length === L && map.has(g)) return g; } return str[i]; };
    const place = (g, map, slot, from) => {
      const node = g.length > 1 ? map.get(g) : this.gLetter(g);
      const item = { text: g, node, slot, from, to: from + g.length - 1, complex: g.length > 1, trained: slot >= 0 && !!this.wRows[slot * this.NG + node] };
      if (slot >= 0) slots[slot] = node; else unplaced.push(item);
      graphemes.push(item);
    };
    let i = 0, k = 0;
    while (i < n && !isVowelAt(i)) { const g = take(i, this.gOnset, [2]); place(g, this.gOnset, k < 3 ? k : -1, i); k++; i += g.length; }
    let hasVowel = false;
    if (i < n) { const g = take(i, this.gVowel, [3, 2]); place(g, this.gVowel, VSLOT, i); i += g.length; hasVowel = true; }
    k = VSLOT + 1;
    while (i < n) { const g = take(i, this.gCoda, [3, 2]); place(g, this.gCoda, k < NSLOT ? k : -1, i); k++; i += g.length; }
    return { letters: str, slots, graphemes, unplaced, hasVowel };
  }

  // Forward pass of the two-layer network (Appendix C, p. 310): net = Σ w·a, o = 1 / (1 + e^(−τ(net − 1))), below .05 → 0.
  tlaForward(slots, temperature = PARAMS.temperature, floor = PARAMS.tlaFloor) {
    const net = new Float32Array(this.nOut), out = new Float32Array(this.nOut);
    let any = false;
    for (let s = 0; s < NSLOT; s++) {
      if (slots[s] < 0) continue;
      const r = this.wRows[s * this.NG + slots[s]]; if (!r) continue;
      any = true;
      for (let k = 0; k < r.o.length; k++) net[r.o[k]] += r.w[k];
    }
    if (any) for (let i = 0; i < this.nOut; i++) { const a = 1 / (1 + Math.exp(-temperature * (net[i] - 1))); out[i] = a < floor ? 0 : a; }
    return { net, out };
  }
  // the learned connections leaving one grapheme node, strongest first
  connectionsFrom(slot, node, n = 6) {
    const r = this.wRows[slot * this.NG + node]; if (!r) return [];
    const list = []; for (let k = 0; k < r.o.length; k++) list.push({ slot: Math.floor(r.o[k] / NPH), ph: r.o[k] % NPH, w: r.w[k] });
    return list.sort((a, b) => Math.abs(b.w) - Math.abs(a.w)).slice(0, n);
  }

  defaultOptions() { return { ...resolveOptions(), record: true }; }

  // -------------------------------------------------------------------------------------------
  // Simulation
  simulate(input, options = {}) {
    const base = this.defaultOptions();
    const o = { ...base, ...options, params: { ...base.params, ...(options.params || {}) } };
    const P = o.params;
    const str = String(input).toLowerCase().replace(/[^a-z]/g, '').slice(0, NPOS);
    const W = this.W, U = this.U, L = NPOS * NLET, PH = NSLOT * NPH;
    const lexOn = o.lexicalRoute, subOn = o.sublexicalRoute;
    const rate = P.activationRate, crit = P.criterion;
    const cfsO = Float64Array.from(this.orthLogF, v => v * P.frequencyScale);
    const cfsP = Float64Array.from(this.phonLogF, v => v * P.frequencyScale);

    // feature input to each letter unit: matches excite, mismatches inhibit (DRC's feature level, p. 279)
    const featNet = new Float64Array(L), inputLetters = [];
    for (let p = 0; p < NPOS; p++) {
      const li = p < str.length ? str.charCodeAt(p) - 97 : BLANK_LETTER; inputLetters.push(li);
      const fin = this.letterFeat[li];
      for (let l = 0; l < NLET; l++) {
        let match = 0; const fl = this.letterFeat[l];
        for (let f = 0; f < NFEAT; f++) if (fin[f] === fl[f]) match++;
        featNet[p * NLET + l] = P.featureLetterExc * match - P.featureLetterInh * (NFEAT - match);
      }
    }

    // two buffers per layer, swapped every cycle (no allocation inside the loop)
    let let_ = new Float64Array(L), orth = new Float64Array(W), phl = new Float64Array(U), phm = new Float64Array(PH);
    let let2 = new Float64Array(L), orth2 = new Float64Array(W), phl2 = new Float64Array(U), phm2 = new Float64Array(PH);
    const nLet = new Float64Array(L), nPhm = new Float64Array(PH);
    const lexIn = new Float64Array(PH), tlaIn = new Float64Array(PH), lexE = new Float64Array(PH);
    const letSum = new Float64Array(NPOS), slotSum = new Float64Array(NSLOT);
    const orthLet = this.orthLet, phonSlot = this.phonSlot, o2p1 = this.o2p1, p2o1 = this.p2o1, o2pX = this.o2pX, p2oX = this.p2oX;
    const frames = [];
    let featuresOn = false, result = null;
    const LOk = P.letterOrthExc + P.letterOrthInh, PPk = P.phonemePhonExc + P.phonemePhonInh;

    // ---- the graphemic parser's state (pp. 282–283)
    const empty = { letters: '', slots: new Array(NSLOT).fill(-1), graphemes: [], unplaced: [], hasVowel: false };
    const noOut = new Float32Array(PH);
    let ps = { started: false, done: false, T0: 0, step: 0, stepAt: 0, letters: '', window: null, parse: empty, tla: noOut, tlaNet: noOut, changes: [], parallel: o.parallel, nextAt: null };
    const steps = [];                       // every parser step of the run, for the timeline
    const takeStep = t => {
      // examine the next letter position: the single most active letter there is selected (p. 282)
      const prev = ps, k = prev.step;
      const pick = pos => { let best = -1, bv = 0; for (let l = 0; l < NLET; l++) { const v = let_[pos * NLET + l]; if (v > bv) { bv = v; best = l; } } return best; };
      let letters = prev.letters, done = false, got = 0;
      const want = o.parallel ? NPOS : k + 1;              // parallel variant: every letter at once (p. 296)
      for (let pos = k; pos < want; pos++) {
        const b = pick(pos);
        if (b < 0 || b === BLANK_LETTER) { done = true; break; }
        letters += LETTERS[b]; got++;
      }
      if (letters.length >= NPOS) done = true;
      const parse = got ? this.parse(letters) : prev.parse;
      const fw = got ? this.tlaForward(parse.slots, P.temperature, P.tlaFloor) : { out: prev.tla, net: prev.tlaNet };
      const changes = [];
      if (got) for (let s = 0; s < NSLOT; s++) if (prev.parse.slots[s] !== parse.slots[s]) changes.push({ slot: s, from: prev.parse.slots[s], to: parse.slots[s] });
      const n = letters.length;
      ps = { started: true, done, T0: prev.started ? prev.T0 : t, step: n, stepAt: t, letters, window: got ? [Math.max(0, n - 3), n - 1] : prev.window, parse, tla: fw.out, tlaNet: fw.net, changes, parallel: o.parallel, nextAt: done ? null : t + P.parseInterval, newLetters: got };
      steps.push({ t, letters, got, done, changes, parse });
    };

    for (let t = 1; t <= P.maxCycles; t++) {
      // ---- serial graphemic parsing, driven by the letter level of the previous cycle
      if (subOn) {
        if (!ps.started) {
          let bv = 0; for (let l = 0; l < NLET; l++) if (let_[l] > bv) bv = let_[l];
          if (bv > P.letterThreshold) takeStep(t);          // the first letter is available (p. 282)
        } else if (!ps.done && t >= ps.nextAt) takeStep(t);
      }

      // ---- net inputs from the previous cycle's activations
      nLet.fill(0);
      if (featuresOn) for (let i = 0; i < L; i++) nLet[i] = featNet[i];
      let orthSum = 0, letTotal = 0, slotTotal = 0, phlSum = 0;
      if (lexOn) for (let w = 0; w < W; w++) {
        const a = orth[w]; if (a <= 0) continue; orthSum += a;
        if (P.orthLetterExc) { const b = w * NPOS; for (let p = 0; p < NPOS; p++) nLet[p * NLET + orthLet[b + p]] += P.orthLetterExc * a; }
      }
      for (let p = 0; p < NPOS; p++) { let s = 0; for (let l = 0; l < NLET; l++) s += let_[p * NLET + l]; letSum[p] = s; letTotal += s; }
      if (P.letterLetterInh) for (let p = 0; p < NPOS; p++) for (let l = 0; l < NLET; l++) nLet[p * NLET + l] -= P.letterLetterInh * (letSum[p] - let_[p * NLET + l]);
      for (let s = 0; s < NSLOT; s++) { let x = 0; for (let f = 0; f < NPH; f++) x += phm[s * NPH + f]; slotSum[s] = x; slotTotal += x; }

      lexIn.fill(0);
      if (lexOn) {
        lexE.fill(0);
        for (let u = 0; u < U; u++) phlSum += phl[u];
        // Orthographic lexicon. A letter excites the words that have it in that position and inhibits all the
        // others, so net = exc·(matching) − inh·(everything else) = (exc + inh)·matching − inh·(all letter activation).
        const oBase = -P.letterOrthInh * letTotal - P.orthOrthInh * orthSum;
        for (let w = 0; w < W; w++) {
          const b = w * NPOS;
          const m = let_[orthLet[b]] + let_[27 + orthLet[b + 1]] + let_[54 + orthLet[b + 2]] + let_[81 + orthLet[b + 3]] + let_[108 + orthLet[b + 4]] + let_[135 + orthLet[b + 5]] + let_[162 + orthLet[b + 6]] + let_[189 + orthLet[b + 7]];
          const a = orth[w];
          let x = LOk * m + oBase + P.orthOrthInh * a + P.phonOrthExc * phl[o2p1[w]] + cfsO[w];
          orth2[w] = x;
        }
        if (P.phonOrthExc) for (let i = 0; i < o2pX.length; i += 2) orth2[o2pX[i]] += P.phonOrthExc * phl[o2pX[i + 1]];
        // Phonological lexicon: fed by its spelling and by the phonemes in the buffer (feedback), same scheme.
        const pBase = -P.phonemePhonInh * slotTotal - P.phonPhonInh * phlSum;
        for (let u = 0; u < U; u++) {
          const b = u * NSLOT; let m = 0;
          for (let s = 0; s < NSLOT; s++) { const f = phonSlot[b + s]; if (f !== NONE) m += phm[s * NPH + f]; }
          phl2[u] = P.orthPhonExc * orth[p2o1[u]] + PPk * m + pBase + P.phonPhonInh * phl[u] + cfsP[u];
        }
        for (let i = 0; i < p2oX.length; i += 2) phl2[p2oX[i]] += P.orthPhonExc * orth[p2oX[i + 1]];
        // lexical phonology → buffer: a pronunciation excites its own phonemes and inhibits the others
        for (let u = 0; u < U; u++) {
          const a = phl[u]; if (a <= 0) continue; const b = u * NSLOT;
          for (let s = 0; s < NSLOT; s++) { const f = phonSlot[b + s]; if (f !== NONE) lexE[s * NPH + f] += a; }
        }
        for (let i = 0; i < PH; i++) lexIn[i] = P.phonPhonemeExc * lexE[i] - P.phonPhonemeInh * (phlSum - lexE[i]);
        // net inputs → new activations (Coltheart et al., 2001, p. 215; Appendix B lists no decay)
        for (let w = 0; w < W; w++) { const x = orth2[w], a = orth[w]; const v = a + (x >= 0 ? x * (1 - a) : x * a) * rate; orth2[w] = v < 1e-12 ? 0 : v > 1 ? 1 : v; }
        for (let u = 0; u < U; u++) { const x = phl2[u], a = phl[u]; const v = a + (x >= 0 ? x * (1 - a) : x * a) * rate; phl2[u] = v < 1e-12 ? 0 : v > 1 ? 1 : v; }
      }
      // sublexical phonology → buffer: the network's output, scaled, on every cycle (p. 283)
      const tla = ps.tla;
      if (subOn && ps.started) for (let i = 0; i < PH; i++) tlaIn[i] = P.tlaExc * tla[i]; else tlaIn.fill(0);
      // the two sources are summed, then passed through the interactive-activation equations (p. 283)
      for (let s = 0; s < NSLOT; s++) for (let f = 0; f < NPH; f++) {
        const i = s * NPH + f;
        nPhm[i] = lexIn[i] + tlaIn[i] - P.phonemePhonemeInh * (slotSum[s] - phm[i]);
      }
      for (let i = 0; i < L; i++) { const x = nLet[i], a = let_[i]; const v = a + (x >= 0 ? x * (1 - a) : x * a) * rate; let2[i] = v < 1e-12 ? 0 : v > 1 ? 1 : v; }
      for (let i = 0; i < PH; i++) { const x = nPhm[i], a = phm[i]; const v = a + (x >= 0 ? x * (1 - a) : x * a) * rate; phm2[i] = v < 1e-12 ? 0 : v > 1 ? 1 : v; }

      // ---- synchronous update: swap the buffers
      let tmp = let_; let_ = let2; let2 = tmp; tmp = phm; phm = phm2; phm2 = tmp;
      if (lexOn) { tmp = orth; orth = orth2; orth2 = tmp; tmp = phl; phl = phl2; phl2 = tmp; }
      const prevPhm = phm2;
      featuresOn = true;   // the features are switched on at cycle 1 and reach the letters on cycle 2

      // ---- settling criterion (p. 283)
      const naming = this.checkNaming(phm, prevPhm, crit, P.settle);
      if (o.record) frames.push({
        t, letters: new Float32Array(let_), orth: new Float32Array(orth), phon: new Float32Array(phl), phonemes: new Float32Array(phm),
        lexIn: new Float32Array(lexIn), tlaIn: new Float32Array(tlaIn), ps, naming,
      });
      if (naming.named) { result = { named: true, cycle: t, pronunciation: naming.pron, slots: naming.out }; break; }
    }
    if (!result) { const nm = this.checkNaming(phm, phm2, crit, P.settle); result = { named: false, cycle: P.maxCycles, pronunciation: null, best: nm.pron, slots: nm.out }; }
    return { input: str, inputLetters, options: o, result, frames, steps, parser: ps, fullParse: this.parse(str) };
  }

  // Processing stops when (a) at least one phoneme is above the naming criterion and (b) in every slot with no
  // phoneme above it, no phoneme changed by .0023 or more since the previous cycle. The pronunciation is the most
  // active phoneme in each slot, which must be above the criterion except in the vowel slot (p. 283).
  checkNaming(phm, prev, crit, eps) {
    const top = [], out = new Array(NSLOT).fill(-1); let any = false, settle = 0, moving = -1;
    for (let s = 0; s < NSLOT; s++) {
      let best = -1, bv = 0, d = 0;
      for (let f = 0; f < NPH; f++) { const i = s * NPH + f, v = phm[i]; if (v > bv) { bv = v; best = f; } const x = Math.abs(v - prev[i]); if (x > d) d = x; }
      const above = bv > crit; top.push({ idx: best, act: bv, above, delta: d });
      if (above) any = true; else if (d > settle) { settle = d; moving = s; }
      if (best >= 0 && (above || s === VSLOT)) out[s] = best;
    }
    const named = any && settle < eps;
    return { named, any, settle, moving, top, out, pron: this.slotsToString(out) };
  }

  // What kind of string is this, and what does each route say on its own?
  classify(str, options = {}) {
    const s = String(str).toLowerCase().replace(/[^a-z]/g, '').slice(0, NPOS);
    const parse = this.parse(s), fw = this.tlaForward(parse.slots);
    const sub = this.simulate(s, { ...options, lexicalRoute: false, sublexicalRoute: true, record: false, params: { ...PARAMS } }).result;
    const subPron = sub.named ? sub.pronunciation : sub.best || '';
    const problems = this.problems(parse);
    const o = this.orthIndex.get(s);
    const base = { input: s, parse, tla: fw.out, subPron, subNamed: sub.named, subCycle: sub.cycle, problems };
    if (o === undefined) {
      const hom = this.phonIndex.get(subPron);
      return { ...base, lexical: false, pseudohomophone: hom !== undefined, homophoneOf: hom !== undefined ? this.p2o[hom].map(w => this.orthWords[w]) : [] };
    }
    const prons = this.o2p[o].map(u => this.phonForms[u]);
    return { ...base, lexical: true, prons, agrees: prons.includes(subPron), freq: this.orthFreq[o], phonFreq: this.o2p[o].map(u => this.phonFreq[u]) };
  }

  // Plain-language reasons why a string does not fit what CDP+ can represent (pp. 281, 296, 304).
  problems(parse) {
    const out = [];
    if (!parse.letters) return out;
    if (!parse.hasVowel) out.push({ kind: 'novowel', text: 'There is no vowel letter, so the vowel slot of the graphemic buffer stays empty.' });
    const lost = parse.unplaced.filter(g => g.slot < 0);
    if (lost.length) out.push({ kind: 'overflow', text: `The buffer has 3 onset and 4 coda slots. “${lost.map(g => g.text).join('”, “')}” ${lost.length > 1 ? 'do' : 'does'} not fit and ${lost.length > 1 ? 'are' : 'is'} left out.` });
    const untrained = parse.graphemes.filter(g => g.slot >= 0 && !g.trained);
    if (untrained.length) out.push({ kind: 'untrained', text: `The network never met ${untrained.map(g => `“${g.text}” in slot ${SLOT_NAMES[g.slot]}`).join(' or ')} in its training words, so ${untrained.length > 1 ? 'those graphemes send' : 'that grapheme sends'} nothing.` });
    const laterVowel = parse.graphemes.filter(g => g.slot > VSLOT && !g.complex && VOWEL_LETTERS.has(g.text) && !(g.text === 'e'));
    if (laterVowel.length) out.push({ kind: 'syllables', text: 'A second vowel letter after the first suggests more than one syllable. CDP+ has one vowel slot and was trained on one-syllable words only.' });
    return out;
  }
}
