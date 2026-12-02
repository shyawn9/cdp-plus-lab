// CDP+ Reading Lab — CDP+-specific glue: what a run means (key moments, captions), the inspector and the controls.
// Playback, stepping and the timeline are shared code (player.js); the 3D drawing is in stage.js.
// Every value shown is read from the engine's recorded frames (src/cdp.js); nothing is scripted.
import { PARAMS, VARIANTS, LESIONS, resolveOptions, NPOS, NLET, NFEAT, NSLOT, NPH, VSLOT, NONE, SLOT_NAMES } from './cdp.js';
import { model, ipa, ipaStr, letterSym, phonSym, graphSym, SLOT_LONG, num, argmax } from './common.js';
import { createStage, GROUPS } from './stage.js';
import { createPlayer, createTimeline } from './player.js';
import { refreshLabels } from './ui3d.js';

const PAPER = 'Perry, Ziegler & Zorzi (2007)';
// each checked against the engine (tests/sanity.js): what it demonstrates, and what the model does with it
const EXAMPLES = [
  ['mint', 'regular'], ['bead', 'inconsistent'], ['pint', 'exception'], ['match', 'revised'],
  ['zat', 'nonword'], ['sloiched', 'long nonword'], ['trane', 'sounds real'], ['prane', 'its control'],
];
const CRITERIA = [[0.67, 'Standard', 'p. 310'], [0.5, 'Lenient', 'p. 285'], [0.73, 'Pure list', 'p. 293'], [0.64, 'Mixed list', 'p. 293']];
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
const f3 = a => a.toFixed(3);

const state = {
  word: '', sim: null, frames: [], N: 0,
  cfg: { variant: 'normal', lesion: 'none', criterion: 0.67, parseInterval: 15 },
  opts: resolveOptions(), run: null, cls: null, events: [], sel: { component: null, unit: null },
};
const stage = createStage($('scene'));
const player = createPlayer();

// Component descriptions (hover + inspector), from the paper
const INFO = {
  feat: { title: 'Visual feature units', src: 'p. 279',
    role: 'Eight position-specific sets of visual feature units, taken from DRC. The printed string is switched on here at cycle 1. An empty position is filled with the null letter, coded with all its features on, so every string is eight letters long.' },
  let: { title: 'Letter units', src: 'pp. 279–282',
    role: 'Eight sets of 27 nodes (26 letters + the null letter), shared by both routes. The lexical route uses them as they are, on every cycle. The sublexical route waits until letter 1 passes .21 (the rose line), then moves a three-letter attention window over them, one position every 15 cycles.' },
  orth: { title: 'Orthographic input lexicon', src: 'pp. 279–281',
    role: 'One unit for each of the 7,383 known spellings, as in DRC. The cells of each candidate show which letter positions excite it (amber) or inhibit it (violet). Every unit inhibits every other, and each carries a frequency bias, so common words rise sooner. An active spelling excites its pronunciation strongly (1.40) and feeds its own letters back.' },
  phon: { title: 'Phonological output lexicon', src: 'pp. 280, 284',
    role: 'One unit for each of the 6,663 known pronunciations, with phonological (spoken) frequencies. Its cells are the eight onset, vowel and coda slots: amber where the phoneme now in the output buffer matches, violet where it does not. It sends its phonemes to the buffer and feeds back to its spelling (1.10). Feedback from the buffer is what lets a pseudohomophone find its base word.' },
  gbuf: { title: 'Graphemic buffer (with the graphemic parser)', src: 'pp. 279–283',
    role: 'New in CDP+. The letters selected so far are grouped into graphemes, the largest first (tch before t, ea before e), and each grapheme is placed in a slot: three onset slots, one vowel slot, four coda slots. A grapheme in the buffer is fully active and stays active. Because the window is only three letters wide and moves one letter at a time, an early grouping can be wrong and is then revised.' },
  tla: { title: 'Sublexical conversion system (TLA network)', src: 'pp. 280–282, Appendix C',
    role: 'The two-layer assembly network of CDP: 768 grapheme nodes connected directly to 344 phoneme nodes, with no hidden units, trained with the delta rule on 7,383 words. Lines show the learned connections in use now: rose excites, violet inhibits, thicker is stronger. Its output is graded: an inconsistent spelling activates several phonemes at once, each as strongly as the training words support it. Every input connects to every output, so a coda grapheme can change the vowel.' },
  phm: { title: 'Phonological output buffer', src: 'pp. 279–283',
    role: 'Where the two routes meet, drawn in the mix of their two colours. One bucket per onset, vowel and coda slot shows the strongest phoneme rising toward the criterion line. Lexical and sublexical input are added together in the same units; the bucket colour and the two small bars above it show which route is feeding it now (amber lexical, rose sublexical). Rival phonemes in a slot inhibit each other. There is no null phoneme, so the model stops by settling.' },
  speech: { title: 'Speech (naming)', src: 'p. 283',
    role: 'Processing stops when at least one phoneme is above the naming criterion and, in every slot where none is, nothing changed by .0023 or more since the last cycle. The pronunciation is the strongest phoneme of each slot; consonants must be above the criterion, the vowel is taken as it is. The latency is that cycle number.' },
  sem: { title: 'Semantic system', src: 'pp. 278, 303',
    role: 'Dual-route theory has a third way to read a word aloud: from its spelling to its meaning, and from its meaning to its pronunciation (the lexical–semantic route). Perry et al. keep it in their diagram of CDP+ but draw it dashed, because they chose not to build it: the part meaning plays in reading aloud is disputed, and leaving it out makes the rest of the model easier to test (pp. 278, 303). It is dashed here for the same reason: part of the theory, but nothing in this simulation ever activates it.' },
};
const EVENT_FOCUS = { visual: 'let', lex: 'orth', sub: 'gbuf', conflict: 'phm', crit: 'phm', named: null };

// ------------------------------------------------------------------------------------------
// Simulation + everything derived from it

function simulate(word) {
  state.word = word;
  state.opts = resolveOptions(state.cfg);
  state.sim = model.simulate(word, { ...state.opts });
  state.frames = state.sim.frames; state.N = state.frames.length;
  state.cls = model.classify(word);
  state.run = derive(state.sim);
  state.events = state.run.events;
  player.load(state.N, { keyMarks: state.events.filter(e => e.key).map(e => e.t), unitMarks: state.sim.steps.filter(s => s.got).map(s => s.t) });
  stage.setRun(state.run, word, state.opts);
  renderStatic(); drawTimelineBase(); renderInspector();
  $('stimLine').innerHTML = stimLine();
  const pr = state.cls.problems, hint = $('inputHint');
  if (pr.length) { hint.className = 'hint warn'; hint.innerHTML = `<b>CDP+ cannot fully represent this string.</b> ${pr.map(p => esc(p.text)).join(' ')} The model reads one-syllable strings only (p. 304).`; hint.hidden = false; }
  else if (hint.className.includes('warn')) hint.hidden = true;
}
function typeOf(c) { return c.lexical ? (c.agrees ? 'Word' : 'Exception word') : c.problems.length ? 'Outside CDP+’s range' : c.pseudohomophone ? 'Pseudohomophone' : 'Nonword'; }
function stimLine() {
  const c = state.cls, r = state.sim.result;
  const head = c.lexical
    ? `<b style="color:${c.agrees ? 'var(--ok)' : 'var(--lexical)'}">${typeOf(c)}</b> · stored as /${c.prons.map(ipaStr).join('/, /')}/`
    : `<b style="color:var(--sub)">${typeOf(c)}</b>${c.pseudohomophone && !c.problems.length ? ' · sounds like ' + esc(c.homophoneOf.join(', ').toUpperCase()) : ' (not in the lexicon)'}`;
  const wrong = r.named && c.lexical && !c.prons.includes(r.pronunciation);
  return `${head} · the network alone gives /${ipaStr(c.subPron)}/ · ${r.named ? `named /${ipaStr(r.pronunciation)}/ in <b>${r.cycle}</b> cycles${wrong ? ' <b style="color:var(--inhib)">(an error)</b>' : ''}` : `<b>no response</b> in ${r.cycle} cycles`}`;
}

const idlePs = { started: false, done: false, T0: 0, step: 0, stepAt: 0, letters: '', window: null, parse: { letters: '', slots: new Array(NSLOT).fill(-1), graphemes: [], unplaced: [], hasVowel: false }, tla: new Float32Array(NSLOT * NPH), tlaNet: new Float32Array(NSLOT * NPH), changes: [], parallel: false, nextAt: null };
const zero = { letters: new Float32Array(NPOS * NLET), orth: new Float32Array(model.W), phon: new Float32Array(model.U), phonemes: new Float32Array(NSLOT * NPH), lexIn: new Float32Array(NSLOT * NPH), tlaIn: new Float32Array(NSLOT * NPH), ps: idlePs, naming: null, t: 0 };
const frameAt = k => (k <= 0 || !state.N ? zero : state.frames[Math.min(k, state.N) - 1]);
const visScale = (s, ref) => (s > 1e-6 ? Math.min(1, 0.3 + 0.7 * Math.sqrt(s / ref)) : 0);
// the network's strongest phonemes in one slot, as text: /iː/ .61 · /e/ .31
function candText(out, s, n = 2) {
  const list = []; for (let f = 0; f < NPH; f++) if (out[s * NPH + f] > 0) list.push([out[s * NPH + f], f]);
  list.sort((a, b) => b[0] - a[0]);
  return list.slice(0, n).map(([a, f]) => `/${phonSym(f)}/ ${num(a)}`).join(' · ') || 'nothing';
}
function readout(out) { let s = ''; for (let k = 0; k < NSLOT; k++) { const [f, a] = argmax(out, k * NPH, NPH); if (a > 0.3) s += phonSym(f); } return s || '…'; }

function derive(sim) {
  const F = sim.frames, N = F.length, w = sim.input, o = sim.options, P = o.params, len = Math.max(1, w.length);
  const lexOn = o.lexicalRoute, subOn = o.sublexicalRoute;
  const mk = () => new Float32Array(N + 1);
  const sig = { FLe: mk(), FLi: mk(), LOe: mk(), LOi: mk(), OLe: mk(), LG: mk(), GT: mk(), PPe: mk(), PPi: mk(), PhPe: mk(), PhPi: mk(), TP: mk() };
  const sigOP = mk(), orthSum = mk(), phonSum = mk(), mLet = mk(), mOrth = mk(), mPhon = mk(), mPhm = mk(), mGbuf = mk(), mTla = mk();
  const peakO = new Float32Array(model.W), peakP = new Float32Array(model.U);
  const T0 = sim.steps.length ? sim.steps[0].t : 0;
  const onsets = { let: { input: 2, active: 0 }, orth: { input: lexOn ? 3 : 0, active: 0, off: !lexOn }, phon: { input: 0, active: 0, off: !lexOn }, phm: { input: 0, active: 0 }, tla: { input: T0, active: 0, off: !subOn } };
  for (let c = 1; c <= N; c++) {
    const f = F[c - 1], ps = f.ps;
    let ls = 0, lm = 0; for (let p = 0; p < NPOS; p++) { const [, v] = argmax(f.letters, p * NLET, NLET); ls += v; if (p < len) lm += v / len; }
    let os = 0, om = 0, pS = 0, pm = 0;
    if (lexOn) {
      for (let i = 0; i < model.W; i++) { const a = f.orth[i]; if (a <= 0) continue; os += a; if (a > om) om = a; if (a > peakO[i]) peakO[i] = a; }
      for (let i = 0; i < model.U; i++) { const a = f.phon[i]; if (a <= 0) continue; pS += a; if (a > pm) pm = a; if (a > peakP[i]) peakP[i] = a; }
    }
    let hs = 0, hm = 0, hn = 0, ts = 0, tn = 0;
    for (let s = 0; s < NSLOT; s++) { const [, v] = argmax(f.phonemes, s * NPH, NPH); hs += v; if (v > 0.004) { hm += v; hn++; } const [, tv] = argmax(ps.tla, s * NPH, NPH); if (tv > 0) { ts += tv; tn++; } }
    orthSum[c] = os; phonSum[c] = pS; mLet[c] = lm; mOrth[c] = om; mPhon[c] = pm; mPhm[c] = hn ? hm / hn : 0;
    sig.FLe[c] = sig.FLi[c] = 0.8;
    sig.LOe[c] = sig.LOi[c] = lexOn ? visScale(ls, len + 2) : 0;
    sig.OLe[c] = visScale(os, 1); sigOP[c] = visScale(os, 1);
    sig.PPe[c] = sig.PPi[c] = lexOn ? visScale(pS, 1) : 0;
    sig.PhPe[c] = sig.PhPi[c] = lexOn ? visScale(hs, len + 1) : 0;
    if (subOn && ps.started) {
      mGbuf[c] = Math.max(0.15, ps.letters.length / len); mTla[c] = tn ? ts / tn : 0;
      sig.LG[c] = ps.stepAt === c && ps.newLetters ? 1 : 0;         // the parser samples the letters only when the window moves
      sig.GT[c] = visScale(ps.parse.graphemes.filter(g => g.slot >= 0).length, 4);
      sig.TP[c] = visScale(ts, Math.max(2, tn));
      if (!onsets.tla.active && tn) onsets.tla.active = c;
    }
    if (!onsets.let.active && lm > 1e-3) onsets.let.active = c;
    if (!onsets.orth.active && om > 1e-4) onsets.orth.active = c;
    if (!onsets.phon.input && os > 0) onsets.phon.input = c + 1;
    if (!onsets.phon.active && pm > 1e-4) onsets.phon.active = c;
    if (!onsets.phm.input && ((pS > 0 && lexOn) || (subOn && ps.started))) onsets.phm.input = subOn && ps.started && !(pS > 0 && lexOn) ? c : c + 1;
    if (!onsets.phm.active && hs > 1e-4) onsets.phm.active = c;
  }
  // candidates: the units that become most active in this run, topped up with the closest neighbours
  const byPeak = (peak, n) => { const idx = []; for (let i = 0; i < n; i++) if (peak[i] > 0.002) idx.push(i); return idx.sort((a, b) => peak[b] - peak[a]); };
  let co = byPeak(peakO, model.W).slice(0, 5);
  const target = model.orthIndex.get(w);
  if (target !== undefined && !co.includes(target)) co = [target, ...co].slice(0, 5);
  if (co.length < 5) {
    const score = []; for (let i = 0; i < model.W; i++) { if (co.includes(i)) continue; let m = 0; for (let p = 0; p < NPOS; p++) if (model.orthLet[i * NPOS + p] === sim.inputLetters[p]) m++; score.push([m + model.orthLogF[i] * 0.5, i]); }
    score.sort((a, b) => b[0] - a[0]); for (const [, i] of score) { if (co.length >= 5) break; co.push(i); }
  }
  let cp = byPeak(peakP, model.U).slice(0, 5);
  for (const wd of co) for (const u of model.o2p[wd]) if (!cp.includes(u) && cp.length < 5) cp.push(u);
  const { events, notices } = deriveEvents(sim, onsets);
  return { sig, sigOP, orthSum, phonSum, metrics: { let: mLet, orth: mOrth, phon: mPhon, phm: mPhm, gbuf: mGbuf, tla: mTla }, onsets, cands: { orth: co, phon: cp }, events, notices, T0 };
}

function deriveEvents(sim, onsets) {
  const ev = [], notices = [], F = sim.frames, w = sim.input, o = sim.options, P = o.params, crit = P.criterion;
  const push = (t, kind, text, key = false, focus) => ev.push({ t, kind, text, key, focus: focus === undefined ? EVENT_FOCUS[kind] : focus });
  push(1, 'visual', `“${w}” is switched on at the visual feature units.`, true, 'feat');
  push(2, 'visual', 'One cycle later the features reach the letter units. Each letter rises a little on every cycle, and nothing downstream waits for it to finish.', true, 'let');
  if (o.lexicalRoute) push(3, 'lex', 'The lexical route is cascaded: the letters already feed the orthographic input lexicon. Words are held down by their frequency bias until the letters are strong enough, so rare words start later.', true, 'orth');

  // the parser's steps: window moves, graphemes placed or revised, and what the network's output does in response
  if (o.sublexicalRoute) {
    let prevOut = new Float32Array(NSLOT * NPH), n = 0;
    sim.steps.forEach((st, i) => {
      if (!st.got) { push(st.t, 'sub', 'The window finds the null letter after the last letter, so parsing is complete. The graphemes stay fully active in the buffer.'); return; }
      const out = model.tlaForward(st.parse.slots, P.temperature, P.tlaFloor).out, got = st.letters.slice(st.letters.length - st.got), bits = [], revised = [];
      for (const ch of st.changes) {
        if (ch.from < 0) bits.push(`“${graphSym(ch.to)}” goes into the ${SLOT_LONG[ch.slot]} (${SLOT_NAMES[ch.slot]})`);
        else if (ch.to < 0) bits.push(`${SLOT_NAMES[ch.slot]} is emptied again`);
        else { bits.push(`${SLOT_NAMES[ch.slot]} is revised from “${graphSym(ch.from)}” to “${graphSym(ch.to)}”`); revised.push(ch); }
      }
      const lost = st.parse.unplaced.filter(g => g.to >= st.letters.length - st.got);
      if (lost.length) bits.push(`there is no slot left for “${lost.map(g => g.text).join('”, “')}”`);
      const says = `The network now gives /${readout(out)}/.`;
      if (o.parallel) push(st.t, 'sub', `Parallel version: letter 1 has passed ${num(P.letterThreshold)} and all ${st.got} letters are parsed in one step, with no attention window. ${says}`, true);
      else if (i === 0) push(st.t, 'sub', `Letter 1 has passed ${num(P.letterThreshold)}, so graphemic parsing starts. The attention window takes “${got}”: ${bits.join('; ')}. ${says} From now on one more letter every ${P.parseInterval} cycles.`, true);
      else push(st.t, 'sub', `The attention window moves one letter to the right and takes “${got}”: ${bits.join('; ') || 'no change in the buffer'}. ${says}`, true);
      n++;
      for (const ch of revised) {
        const a = argmax(prevOut, ch.slot * NPH, NPH), b = argmax(out, ch.slot * NPH, NPH);
        notices.push({ t: st.t, text: `REVISED  ${SLOT_NAMES[ch.slot]}: “${graphSym(ch.from)}” → “${graphSym(ch.to)}”` + (a[0] !== b[0] && a[1] > 0 ? `   /${phonSym(a[0])}/ → /${phonSym(b[0])}/` : '') });
        if (a[0] !== b[0] && a[1] > 0) push(st.t, 'sub', `Revision: with the new letter, “${graphSym(ch.from)}” turns out to be part of “${graphSym(ch.to)}”, so the network's output for ${SLOT_NAMES[ch.slot]} changes from /${phonSym(a[0])}/ to /${phonSym(b[0])}/. The old phoneme is already in the output buffer and has to be out-competed.`, true, 'tla');
      }
      // context: a slot whose own grapheme did not change, but whose output did
      const changed = new Set(st.changes.map(c => c.slot));
      for (let s = 0; s < NSLOT; s++) {
        if (changed.has(s) || st.parse.slots[s] < 0 || !st.changes.length) continue;
        const a = argmax(prevOut, s * NPH, NPH), b = argmax(out, s * NPH, NPH);
        let big = a[0] !== b[0] ? 1 : Math.abs(a[1] - b[1]);
        const second = (arr, top) => { let v = 0; for (let f = 0; f < NPH; f++) if (f !== top && arr[s * NPH + f] > v) v = arr[s * NPH + f]; return v; };
        big = Math.max(big, Math.abs(second(prevOut, a[0]) - second(out, b[0])));
        if (big < 0.15 || a[1] <= 0) continue;
        const strong = a[0] !== b[0] || a[1] - b[1] > 0.2;
        const cause = st.changes.map(c => `“${graphSym(c.to >= 0 ? c.to : c.from)}” in ${SLOT_NAMES[c.slot]}`).join(' and ');
        const what = s === VSLOT ? 'the vowel' : SLOT_NAMES[s];
        notices.push({ t: st.t, text: `CONTEXT  ${cause} changes ${what}:  ${candText(prevOut, s)}  →  ${candText(out, s)}` });
        push(st.t, 'sub', `Context effect: ${cause} changes the network's output for ${what}, from ${candText(prevOut, s)} to ${candText(out, s)}. Every grapheme node connects to every phoneme node, so the letters around a vowel help decide how it is said.`, strong, 'tla');
      }
      prevOut = out;
    });
    const pr = model.problems(sim.fullParse);
    if (pr.length && sim.steps.length) push(sim.steps.filter(s => s.got).slice(-1)[0]?.t ?? 1, 'sub', `Limit of CDP+ (p. 304): ${pr.map(p => p.text).join(' ')} What you see is what the model's mechanism does with it.`, true, 'gbuf');
  }

  let lastO = -1, lastP = -1, nO = 0, nP = 0, firstCrit = true, firstConflict = true;
  const conflictSeen = new Set(), critSeen = new Set();
  for (const f of F) {
    if (o.lexicalRoute) {
      const [oi, ov] = argmax(f.orth, 0, model.W);
      if (f.t === onsets.orth.active && ov > 0) { push(f.t, 'lex', `The orthographic input lexicon first responds: ${model.orthWords[oi].toUpperCase()} becomes active while the letters are still rising.`, true, 'orth'); lastO = oi; }
      else if (ov > 0.08 && oi !== lastO && nO < 4) { push(f.t, 'lex', `Orthographic input lexicon: ${model.orthWords[oi].toUpperCase()} takes the lead (${num(ov)}).`); lastO = oi; nO++; }
      const [u, uv] = argmax(f.phon, 0, model.U);
      if (f.t === onsets.phon.active && uv > 0) {
        const viaBuffer = f.t < (onsets.orth.active || 1e9) + 1 || model.p2o[u].every(x => f.orth[x] <= 0);
        push(f.t, 'lex', viaBuffer ? `The phonological output lexicon responds to the phonemes in the output buffer: /${ipaStr(model.phonForms[u])}/ (${model.p2o[u].map(x => model.orthWords[x].toUpperCase()).join(', ')}) starts to rise through feedback, not through its spelling.` : `One step further along the lexical route: the pronunciation /${ipaStr(model.phonForms[u])}/ starts to rise, and begins sending its phonemes to the output buffer.`, true, 'phon'); lastP = u;
      } else if (uv > 0.08 && u !== lastP && nP < 4) { push(f.t, 'lex', `Phonological output lexicon: /${ipaStr(model.phonForms[u])}/ takes the lead (${num(uv)}).`, false, 'phon'); lastP = u; nP++; }
    }
    for (let s = 0; s < NSLOT; s++) {
      if (conflictSeen.has(s)) continue;
      const [lb, lv] = argmax(f.lexIn, s * NPH, NPH), [gb, gv] = argmax(f.tlaIn, s * NPH, NPH);
      if (lv > 0.004 && gv > 0.004 && lb !== gb) { conflictSeen.add(s); push(f.t, 'conflict', `The routes disagree in ${s === VSLOT ? 'the vowel slot' : SLOT_NAMES[s]}: the lexical route sends /${phonSym(lb)}/, the network sends /${phonSym(gb)}/. Both are added to the same buffer, where the two phonemes inhibit each other.`, firstConflict); firstConflict = false; }
    }
    for (let s = 0; s < NSLOT; s++) {
      if (critSeen.has(s) || !f.naming.top[s].above) continue;
      critSeen.add(s); push(f.t, 'crit', `${s === VSLOT ? 'Vowel slot' : SLOT_NAMES[s]}: /${phonSym(f.naming.top[s].idx)}/ passes the naming criterion (${num(crit)}).${firstCrit ? ' The settling rule now applies: the model stops once nothing below the line is still moving.' : ''}`, firstCrit); firstCrit = false;
    }
  }
  const r = sim.result, lp = sim.parser, seen = lp.letters.length;
  if (r.named) {
    const short = o.sublexicalRoute && !lp.done && seen < w.length;
    push(r.cycle, 'named', `The buffer has settled: named /${ipaStr(r.pronunciation)}/ after ${r.cycle} cycles.`
      + (short ? ` Graphemic parsing stops here too: it had taken only ${seen} of ${w.length} letters and never reached “${w.slice(seen)}”. One letter every ${P.parseInterval} cycles is too slow to finish before the lexical route names a known word.` : ''), true, null);
  } else push(r.cycle, 'named', `No response within ${r.cycle} cycles: the buffer never settled with a phoneme above the criterion${r.best ? ` (it was leaning toward /${ipaStr(r.best)}/)` : ''}. The paper treats this as an outlier.`, true, null);
  const order = { visual: 0, lex: 1, sub: 2, conflict: 3, crit: 4, named: 5 };
  ev.sort((a, b) => a.t - b.t || order[a.kind] - order[b.kind]);
  return { events: ev, notices };
}

// ------------------------------------------------------------------------------------------
// Playback: the shared player drives time; this file only reacts

let lastCap = null;
player.onPlayChange = on => {
  if (on) $('capGo').hidden = true;
  if (player.mode === 'step') return;
  $('playIcon').innerHTML = on ? '<path d="M3 2h4v12H3zm6 0h4v12H9z"/>' : '<path d="M4 2l10 6-10 6z"/>';
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
};
player.onGuidedStop = t => {
  $('capGo').hidden = false;
  const e = state.events.find(x => x.key && x.t === t);
  if (e && e.focus !== undefined) select(e.focus ? { component: e.focus } : { component: null }, true);
};
player.onEnd = () => { if (player.guided) select({ component: null }, true); };
function setMode(mode) {
  player.mode = mode; const step = mode === 'step';
  $('modePlay').setAttribute('aria-pressed', String(!step)); $('modeStep').setAttribute('aria-pressed', String(step));
  $('durWrap').hidden = step; $('stepWrap').hidden = !step;
  if (step) { if (player.guided) $('guided').click(); player.setPlaying(false); }
  $('guided').disabled = step; $('slow').disabled = step; $('guided').style.opacity = $('slow').style.opacity = step ? 0.4 : 1;
  $('capGo').hidden = !step; $('capGo').textContent = step ? 'Next ▸' : 'Continue';
  $('playIcon').innerHTML = step ? '<path d="M3 2l8 6-8 6zM12 2h2v12h-2z"/>' : '<path d="M4 2l10 6-10 6z"/>';
  $('play').setAttribute('aria-label', step ? 'Next step' : 'Play'); lastCap = 0;
}
const stepNext = (dir, wrap = false) => { if (player.stepNext(dir, wrap)) lastCap = 0; };

// ------------------------------------------------------------------------------------------
// Per-frame view handed to the stage

const buf = { letters: new Float32Array(NPOS * NLET), orth: new Float32Array(model.W), phon: new Float32Array(model.U), phonemes: new Float32Array(NSLOT * NPH), lexIn: new Float32Array(NSLOT * NPH), tlaIn: new Float32Array(NSLOT * NPH) };
const view = { buf, sums: { orth: 0, phon: 0 } };
function lerpInto(out, a, b, f) { if (a === b) { out.set(a); return; } for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * f; }
function renderAt(t, time, dt) {
  const k = Math.min(state.N, Math.floor(t)), f = Math.min(1, t - k);
  const A = frameAt(k), B = frameAt(Math.min(k + 1, state.N));
  for (const key in buf) lerpInto(buf[key], A[key], B[key], f);
  const r = state.run;
  view.t = t; view.cyc = k; view.frac = f; view.cur = A; view.sim = state.sim; view.opts = state.opts; view.time = time; view.N = state.N;
  view.cps = player.cyclesPerSecond(t);
  view.sums.orth = r.orthSum[k] + (r.orthSum[Math.min(k + 1, state.N)] - r.orthSum[k]) * f;
  view.sums.phon = r.phonSum[k] + (r.phonSum[Math.min(k + 1, state.N)] - r.phonSum[k]) * f;
  view.selUnit = state.sel.unit;
  stage.update(view, dt);
  updateDom(k, t);
}

// ------------------------------------------------------------------------------------------
// DOM: static parts for a run

function renderStatic() {
  $('cycleMax').textContent = state.N;
  const ol = $('moments'); ol.innerHTML = '';
  state.events.filter(e => e.key).forEach(e => {
    const li = document.createElement('li'); li.dataset.kind = e.kind; li.dataset.t = e.t;
    li.innerHTML = `<span class="c">${e.t}</span><span>${esc(e.text)}</span>`;
    li.addEventListener('click', () => player.stepTo(e.t));
    ol.appendChild(li);
  });
}

function stimulusHTML() {
  const c = state.cls, w = state.word, r = state.sim.result;
  let h = `<h2>Stimulus</h2><div class="big">${esc(w)}</div><dl class="kv">`;
  h += `<dt>Type</dt><dd><span class="badge" style="color:${c.lexical ? (c.agrees ? 'var(--ok)' : 'var(--lexical)') : 'var(--sub)'}">${typeOf(c).toLowerCase()}</span></dd>`;
  if (c.lexical) h += `<dt>Stored pronunciation</dt><dd>/${c.prons.map(ipaStr).join('/, /')}/</dd><dt>Frequency, written / spoken</dt><dd>${c.freq.toLocaleString()} / ${c.phonFreq.map(x => x.toLocaleString()).join(', ')}</dd>`;
  else if (c.pseudohomophone) h += `<dt>Sounds like</dt><dd>${esc(c.homophoneOf.join(', ').toUpperCase())}</dd>`;
  h += `<dt>Graphemic buffer</dt><dd style="white-space:nowrap">${c.parse.slots.map(g => (g < 0 ? '∗' : esc(graphSym(g)))).join(' ')}</dd>`;
  h += `<dt>Network alone gives</dt><dd>/${ipaStr(c.subPron)}/${c.subNamed ? '' : ' (no response)'}</dd>`;
  h += `</dl><h2 style="margin-top:6px">Response</h2><div class="pron" id="pron">—</div><dl class="kv"><dt>Naming latency</dt><dd>${r.named ? r.cycle + ' cycles' : 'no response'}</dd><dt>Criterion</dt><dd>${state.opts.params.criterion}</dd></dl>`;
  if (c.problems.length) h += `<p class="note" style="color:var(--lexical)">${c.problems.map(p => esc(p.text)).join(' ')} CDP+ is limited to one-syllable strings (p. 304).</p>`;
  else if (!c.lexical && c.subPron && r.named && r.pronunciation !== c.subPron) h += `<p class="note">The two routes together gave a different answer from the network alone: words that sound similar became active in the phonological output lexicon and added their phonemes. The paper calls this a lexicalisation error and tuned feedback to keep it rare (pp. 283–284).</p>`;
  return h;
}

// ------------------------------------------------------------------------------------------
// Inspector: whole model, a component, or a single unit

const UNIT_TYPES = ['orth', 'phon', 'letter', 'phoneme', 'tla'];
function select(sel, fly = false) {
  nudge(1400);
  const prev = state.sel;
  state.sel = { component: sel.component ?? (sel.unit ? componentOf(sel.unit) : null), unit: sel.unit || null };
  if (state.sel.component || state.sel.unit) openInspector(true, false);
  applyInsets();
  if (fly || prev.component !== state.sel.component) stage.focus(state.sel.component);
  renderInspector();
}
const componentOf = u => ({ letter: 'let', orth: 'orth', phon: 'phon', phoneme: 'phm', feat: 'feat', gslot: 'gbuf', gletter: 'gbuf', gin: 'tla', tla: 'tla' }[u.type] || null);

function unitTitle(u) {
  if (u.type === 'orth') return `Word unit ${model.orthWords[u.id].toUpperCase()}`;
  if (u.type === 'phon') return `Pronunciation unit /${ipaStr(model.phonForms[u.id])}/`;
  if (u.type === 'letter') return `Letter unit “${letterSym(u.id)}”, position ${u.p + 1}`;
  if (u.type === 'phoneme') return `Buffer phoneme /${phonSym(u.id)}/, slot ${SLOT_NAMES[u.p]}`;
  if (u.type === 'tla') return `Network output /${phonSym(u.id)}/, slot ${SLOT_NAMES[u.s]}`;
  return '';
}
function renderInspector() {
  const { component, unit } = state.sel, st = $('detailStatic');
  $('back').hidden = !component;
  $('momentsSec').hidden = !!component;
  if (unit && UNIT_TYPES.includes(unit.type)) {
    const what = unit.type === 'tla' ? 'Its activation over the run, and the learned connections that produce it. The output depends only on which graphemes are in the buffer, so it changes in steps, when the window moves.' : 'Activation over the whole run, and what is feeding this unit right now. Excitation pushes it up, inhibition pushes it down; the sum is its net input for the next cycle.';
    st.innerHTML = `<h2>${esc(INFO[component].title)}</h2><h3>${esc(unitTitle(unit))}</h3><p>${what}</p><canvas id="spark" width="568" height="172"></canvas>`;
    drawSpark();
  } else if (component) {
    const m = INFO[component];
    st.innerHTML = `<h2>Component</h2><h3>${esc(m.title)}</h3><p>${esc(m.role)}</p><div class="src">${PAPER}, ${m.src}</div>`;
  } else st.innerHTML = stimulusHTML();
  lastLive = -1;
}

function seriesOf(u) {
  if (u.type === 'tla') return state.frames.map(f => f.ps.tla[u.s * NPH + u.id]);
  const key = { orth: 'orth', phon: 'phon', letter: 'letters', phoneme: 'phonemes' }[u.type];
  const idx = u.type === 'letter' ? u.p * NLET + u.id : u.type === 'phoneme' ? u.p * NPH + u.id : u.id;
  return state.frames.map(f => f[key][idx]);
}
function drawSpark() {
  const cv = $('spark'); if (!cv || !cv.getContext || !state.sel.unit) return;
  const x = cv.getContext('2d'), W = cv.width, H = cv.height, s = seriesOf(state.sel.unit), N = Math.max(1, s.length), type = state.sel.unit.type;
  x.clearRect(0, 0, W, H);
  const X = c => 8 + (c / N) * (W - 16), Y = a => H - 22 - a * (H - 34);
  x.strokeStyle = 'rgba(140,160,220,0.18)'; x.lineWidth = 1; x.beginPath(); x.moveTo(8, Y(0)); x.lineTo(W - 8, Y(0)); x.moveTo(8, Y(1)); x.lineTo(W - 8, Y(1)); x.stroke();
  const line = type === 'phoneme' ? state.opts.params.criterion : type === 'letter' ? state.opts.params.letterThreshold : null;
  if (line !== null) { x.setLineDash([8, 6]); x.strokeStyle = type === 'phoneme' ? 'rgba(109,252,159,0.7)' : 'rgba(255,90,160,0.8)'; x.beginPath(); x.moveTo(8, Y(line)); x.lineTo(W - 8, Y(line)); x.stroke(); x.setLineDash([]); }
  x.strokeStyle = type === 'letter' ? '#6fe3ff' : type === 'tla' ? '#ff5aa0' : '#ffb547'; x.lineWidth = 3; x.beginPath(); x.moveTo(X(0), Y(0)); s.forEach((a, i) => x.lineTo(X(i + 1), Y(a))); x.stroke();
  x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(X(player.t), 6); x.lineTo(X(player.t), H - 18); x.stroke();
  x.fillStyle = '#8b95b3'; x.font = '20px "JetBrains Mono", monospace'; x.fillText('cycle 0', 8, H - 2); x.textAlign = 'right'; x.fillText(String(N), W - 8, H - 2); x.textAlign = 'left';
}

// what feeds a unit on the coming cycle, computed from the current state with the weights of this run
function inputsOf(u, k) {
  const f = frameAt(k), P = state.opts.params, o = state.opts, rows = [];
  const add = (label, v, kind) => rows.push({ label, v, kind });
  if (u.type === 'orth') {
    let exc = 0, inh = 0; for (let p = 0; p < NPOS; p++) { let s = 0; for (let l = 0; l < NLET; l++) s += f.letters[p * NLET + l]; const a = f.letters[p * NLET + model.orthLet[u.id * NPOS + p]]; exc += a; inh += s - a; }
    let fb = 0; for (const x of model.o2p[u.id]) fb += f.phon[x];
    const on = o.lexicalRoute ? 1 : 0;
    add('Letters in the right positions', on * P.letterOrthExc * exc, 'exc'); add('Letters that do not match', -on * P.letterOrthInh * inh, 'inh');
    add('Feedback from its pronunciation', on * P.phonOrthExc * fb, 'exc'); add('Competition from other words', -on * P.orthOrthInh * (state.run.orthSum[k] - f.orth[u.id]), 'inh');
    add('Frequency bias (constant)', on * model.orthLogF[u.id] * P.frequencyScale, 'inh');
  } else if (u.type === 'phon') {
    let exc = 0, tot = 0; for (let i = 0; i < NSLOT * NPH; i++) tot += f.phonemes[i];
    for (let s = 0; s < NSLOT; s++) { const ph = model.phonSlot[u.id * NSLOT + s]; if (ph !== NONE) exc += f.phonemes[s * NPH + ph]; }
    let fo = 0; for (const x of model.p2o[u.id]) fo += f.orth[x];
    const on = o.lexicalRoute ? 1 : 0;
    add('From its spelling (orthographic input lexicon)', on * P.orthPhonExc * fo, 'exc'); add('Buffer phonemes that match (feedback)', on * P.phonemePhonExc * exc, 'exc'); add('Buffer phonemes that do not match', -on * P.phonemePhonInh * (tot - exc), 'inh');
    add('Competition from other pronunciations', -on * P.phonPhonInh * (state.run.phonSum[k] - f.phon[u.id]), 'inh'); add('Spoken-frequency bias (constant)', on * model.phonLogF[u.id] * P.frequencyScale, 'inh');
  } else if (u.type === 'letter') {
    let match = 0; const fin = model.letterFeat[state.sim.inputLetters[u.p]], fl = model.letterFeat[u.id]; for (let i = 0; i < NFEAT; i++) if (fin[i] === fl[i]) match++;
    let fb = 0; if (o.lexicalRoute) for (let w = 0; w < model.W; w++) if (f.orth[w] > 0 && model.orthLet[w * NPOS + u.p] === u.id) fb += f.orth[w];
    add(`Features that fit (${match} of 14)`, k >= 1 ? P.featureLetterExc * match : 0, 'exc'); add(`Features that do not fit (${NFEAT - match})`, k >= 1 ? -P.featureLetterInh * (NFEAT - match) : 0, 'inh');
    add('Feedback from words containing it here', P.orthLetterExc * fb, 'exc');
  } else if (u.type === 'phoneme') {
    const nx = frameAt(Math.min(k + 1, state.N)), i = u.p * NPH + u.id; let s = 0; for (let l = 0; l < NPH; l++) s += f.phonemes[u.p * NPH + l];
    add('Lexical route (phonological output lexicon)', nx.lexIn[i], nx.lexIn[i] < 0 ? 'inh' : 'exc'); add(`TLA network (${num(P.tlaExc, 3)} × its output)`, nx.tlaIn[i], 'sub'); add('Other phonemes in this slot', -P.phonemePhonemeInh * (s - f.phonemes[i]), 'inh');
  } else if (u.type === 'tla') {
    const ps = f.ps, oi = u.s * NPH + u.id;
    for (let j = 0; j < NSLOT; j++) {
      const node = ps.parse.slots[j]; if (node < 0) continue;
      const row = model.wRows[j * model.NG + node]; let w = 0;
      if (row) for (let q = 0; q < row.o.length; q++) if (row.o[q] === oi) { w = row.w[q]; break; }
      add(`“${graphSym(node)}” in ${SLOT_NAMES[j]}${row ? '' : ' (never trained here)'}`, w, w < 0 ? 'inh' : 'sub');
    }
  }
  return rows;
}

let lastLive = -1;
function updateInspectorLive(k, now) {
  if (now - lastLive < 120) return; lastLive = now;
  const { component, unit } = state.sel, el = $('detailLive'), f = frameAt(k), P = state.opts.params;
  let h = '';
  const bar = (name, a, color) => `<div class="rowbar"><span class="nm">${esc(name)}</span><span class="tr"><i style="width:${Math.min(100, a * 100).toFixed(1)}%;background:${color}"></i></span><span class="v">${a.toFixed(2)}</span></div>`;
  const inrow = r => { const colr = r.kind === 'inh' ? 'var(--inhib)' : r.kind === 'sub' ? 'var(--sub)' : 'var(--lexical)'; return [colr, `<span>${esc(r.label)}</span><span class="v" style="color:${colr}">${r.v >= 0 ? '+' : '−'}${f3(Math.abs(r.v)).replace(/^0/, '')}</span>`]; };
  if (unit && UNIT_TYPES.includes(unit.type)) {
    const rows = inputsOf(unit, k), net = rows.reduce((x, r) => x + r.v, 0), max = Math.max(0.02, ...rows.map(r => Math.abs(r.v)));
    const a = seriesOf(unit)[k - 1] || 0, isT = unit.type === 'tla';
    h += `<h2>At cycle ${k}</h2>${bar(isT ? 'output' : 'activation', a, unit.type === 'letter' ? 'var(--visual)' : isT ? 'var(--sub)' : 'var(--lexical)')}<h2 style="margin-top:6px">${isT ? 'Learned weights from the graphemes in the buffer' : 'Input for the next cycle'}</h2>`;
    for (const r of rows) { const [colr, cells] = inrow(r), wdt = (Math.abs(r.v) / max * 50).toFixed(1); h += `<div class="inrow">${cells}<span class="tr"><i style="background:${colr};${r.v >= 0 ? 'left:50%' : 'right:50%'};width:${wdt}%"></i></span></div>`; }
    if (!rows.length) h += '<p class="note">No grapheme in the buffer yet.</p>';
    h += `<div class="inrow"><b>${isT ? 'Sum (net input)' : 'Net input'}</b><span class="v"><b>${net >= 0 ? '+' : '−'}${f3(Math.abs(net)).replace(/^0/, '')}</b></span></div>`;
    h += isT ? `<p class="note">Output = 1 / (1 + e<sup>−3(net − 1)</sup>) = ${f3(1 / (1 + Math.exp(-P.temperature * (net - 1))))}; anything below .05 counts as 0 (Appendix C). It is sent to the buffer × ${num(P.tlaExc, 3)} on every cycle.</p>`
      : `<p class="note">${net >= 0 ? `Positive: the unit moves up toward 1, by net × (1 − activation) × ${num(P.activationRate, 1)} per cycle.` : `Negative: the unit is pushed down toward 0, by net × activation × ${num(P.activationRate, 1)} per cycle. A unit at 0 stays at 0.`}</p>`;
    drawSpark();
  } else if (component === 'let') {
    h += `<h2>At cycle ${k}</h2>`; for (let p = 0; p < Math.min(NPOS, state.word.length + 1); p++) { const [b, v] = argmax(buf.letters, p * NLET, NLET); h += bar(`pos ${p + 1}: ${letterSym(b)}`, v, 'var(--visual)'); }
    h += `<p class="note">Rose line at ${num(P.letterThreshold)}: once letter 1 is above it, the sublexical route may start parsing.</p>`;
  } else if (component === 'orth' || component === 'phon') {
    const list = state.run.cands[component], act = component === 'orth' ? buf.orth : buf.phon;
    h += `<h2>Candidates at cycle ${k}</h2>`; [...list].sort((a, b) => act[b] - act[a]).forEach(u => { h += bar(component === 'orth' ? model.orthWords[u].toUpperCase() : '/' + ipaStr(model.phonForms[u]) + '/', act[u], 'var(--lexical)'); });
    h += `<p class="note">Click a candidate in the diagram to see exactly what is exciting and inhibiting it.</p>`;
  } else if (component === 'gbuf' || component === 'tla') {
    const ps = f.ps; h += `<h2>At cycle ${k}</h2>`;
    if (!state.opts.sublexicalRoute) h += `<p>The sublexical route is switched off.</p>`;
    else if (!ps.started) h += `<p>Idle. Parsing starts when letter 1 passes ${num(P.letterThreshold)}${state.run.T0 ? ` (cycle ${state.run.T0} in this run)` : ''}.</p>`;
    else {
      h += `<dl class="kv"><dt>Letters taken</dt><dd>${esc(ps.letters)} (${ps.letters.length} of ${state.word.length})</dd><dt>Buffer</dt><dd>${ps.parse.slots.map(g => (g < 0 ? '∗' : esc(graphSym(g)))).join(' ')}</dd><dt>Network gives</dt><dd>/${readout(ps.tla)}/</dd></dl>`;
      if (component === 'tla') for (let s = 0; s < NSLOT; s++) { if (ps.parse.slots[s] < 0 && !argmax(ps.tla, s * NPH, NPH)[1]) continue; h += `<div class="inrow"><span><b>${SLOT_NAMES[s]}</b> ${ps.parse.slots[s] >= 0 ? '“' + esc(graphSym(ps.parse.slots[s])) + '”' : '(empty)'}</span><span class="v"></span><span class="note" style="grid-column:1/-1">${esc(candText(ps.tla, s, 4))}</span></div>`; }
      else ps.parse.graphemes.forEach(g => { h += `<div class="inrow"><span><b style="color:${g.slot < 0 ? 'var(--inhib)' : 'var(--sub)'}">${esc(g.text)}</b> → ${g.slot < 0 ? 'no slot left' : SLOT_NAMES[g.slot] + ' (' + SLOT_LONG[g.slot] + ')'}<br><span class="note">${g.complex ? 'complex grapheme: one node replaces its letters' : 'single-letter grapheme'}${g.slot >= 0 && !g.trained ? ' · never trained in this slot, so it sends nothing' : ''}</span></span><span class="v"></span></div>`; });
    }
  } else if (component === 'phm') {
    h += `<h2>At cycle ${k}</h2>`;
    for (let s = 0; s < NSLOT; s++) { const [b, v] = argmax(buf.phonemes, s * NPH, NPH); if (v < 0.004) continue; const l = Math.max(0, buf.lexIn[s * NPH + b]), g = buf.tlaIn[s * NPH + b], sm = l + g; h += bar(`${SLOT_NAMES[s]}: ${phonSym(b)}`, v, sm > 0 ? `color-mix(in srgb, var(--sub) ${(g / sm * 100).toFixed(0)}%, var(--lexical))` : 'var(--muted)'); }
    const nm = f.naming;
    h += `<p class="note">Bar colour = share of the current input coming from each route.${nm ? ` Largest change below the criterion this cycle: ${num(nm.settle, 4)} (the run stops when this is under ${num(P.settle, 4)} and something is above ${num(P.criterion)}).` : ''}</p>`;
  }
  el.innerHTML = h;
}

let lastCyc = -1;
function updateDom(k, t) {
  $('cycleNum').textContent = k;
  const r = state.sim.result, named = r.named && t >= r.cycle, pron = $('pron');
  if (pron) { pron.className = 'pron' + (named ? ' named' : ''); pron.textContent = named ? `/${ipaStr(r.pronunciation)}/` : (k ? '…' : '—'); }
  let cur = null; for (const e of state.events) { if (e.t <= t + 1e-6) cur = e; else break; }
  if (cur !== lastCap) {
    lastCap = cur; const cap = $('caption');
    cap.dataset.kind = cur ? cur.kind : 'visual'; if (cur) $('capText').textContent = cur.text;
    else if (player.mode === 'step') $('capText').innerHTML = 'Press <kbd>Space</kbd> or <kbd>→</kbd> to take the first step, <kbd>←</kbd> to go back. Nothing moves until you press.';
    else $('capText').textContent = 'Press play. Hover anything to see what it does; click a component to zoom in, or a word, letter, phoneme or network output to see what feeds it.';
  }
  $('capCyc').textContent = `cycle ${k}`;
  if (k !== lastCyc) {
    lastCyc = k;
    let now = null; document.querySelectorAll('#moments li').forEach(li => { const past = +li.dataset.t <= k; li.classList.toggle('past', past); li.classList.remove('now'); if (past) now = li; });
    if (now) now.classList.add('now');
  }
  updateInspectorLive(k, performance.now());
  timeline.draw(t);
}

// ------------------------------------------------------------------------------------------
// Cascade timeline (shared drawing; the rows are CDP+'s components)

const timeline = createTimeline($('tl'), player);
function drawTimelineBase() {
  const m = state.run.metrics, on = state.run.onsets, w = state.word, r = state.sim.result;
  const marks = state.sim.steps.filter(s => s.got).map(s => ({ c: s.t, label: s.got > 1 ? s.letters : s.letters[s.letters.length - 1] }));
  timeline.drawBase([
    { name: 'Letters', short: 'Letters', color: '#6fe3ff', type: 'level', values: m.let, onset: on.let.active },
    { name: 'Orthographic input lexicon', short: 'Orth. lexicon', color: '#ffb547', type: 'level', values: m.orth, onset: on.orth.active },
    { name: 'Phonological output lexicon', short: 'Phon. lexicon', color: '#ffb547', type: 'level', values: m.phon, onset: on.phon.active },
    { name: 'Graphemic parser', short: 'Parser', color: '#ff5aa0', type: 'steps', values: m.gbuf, marks },
    { name: 'Sublexical conversion', short: 'Conversion', color: '#ff5aa0', type: 'level', values: m.tla, onset: on.tla.active },
    { name: 'Output buffer', short: 'Buffer', color: '#ff8774', type: 'level', values: m.phm, onset: on.phm.active },
  ], r.named ? r.cycle : 0);
  void w;
}

// ------------------------------------------------------------------------------------------
// Model controls: every one is a manipulation the paper itself runs

const setSwitch = (el, on) => el.setAttribute('aria-checked', String(on));
function rerun() { start(state.word); }
function optButton(box, key, o, onPick) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'opt'; b.setAttribute('role', 'radio'); b.dataset.key = key;
  b.innerHTML = `<span class="lamp"></span><span>${esc(o.label)}</span><span class="pg">${esc(o.page)}</span><small>${esc(o.note)}</small>`;
  b.addEventListener('click', () => onPick(key)); box.appendChild(b); return b;
}
function syncControls() {
  const c = state.cfg, P = resolveOptions(c).params;
  document.querySelectorAll('#variantList .opt').forEach(b => b.setAttribute('aria-checked', String(b.dataset.key === c.variant)));
  document.querySelectorAll('#lesionList .opt').forEach(b => b.setAttribute('aria-checked', String(b.dataset.key === c.lesion)));
  document.querySelectorAll('#critList button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === c.criterion)));
  document.querySelectorAll('#speedList button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === c.parseInterval)));
  setSwitch($('swLex'), c.variant !== 'nonlexical'); setSwitch($('swSub'), c.variant !== 'lexical');
  const diff = [];
  if (c.variant !== 'normal') diff.push(VARIANTS[c.variant].label);
  if (c.lesion !== 'none') diff.push(LESIONS[c.lesion].label);
  if (c.criterion !== PARAMS.criterion) diff.push(`criterion ${num(c.criterion)}`);
  if (c.parseInterval !== PARAMS.parseInterval) diff.push(`${c.parseInterval} cycles per letter`);
  $('cfgBox').classList.toggle('on', diff.length > 0);
  $('cfgStatus').textContent = diff.length ? 'Changed: ' + diff.join(' · ') : 'Standard CDP+ · the parameters of Appendix B';
  $('cfgReset').hidden = !diff.length;
  const names = [['Overall activation rate', 'activationRate'], ['Lexicon frequency scaling', 'frequencyScale'], ['Phoneme naming activation criterion', 'criterion'], ['Cycle-to-cycle stopping criterion', 'settle'], ['Maximum number of cycles', 'maxCycles'],
    ['Feature → letter excitation', 'featureLetterExc'], ['Feature → letter inhibition', 'featureLetterInh', 1], ['Letter → letter inhibition', 'letterLetterInh', 1],
    ['Letter → orthography excitation', 'letterOrthExc'], ['Letter → orthography inhibition', 'letterOrthInh', 1],
    ['Orthography → orthography inhibition', 'orthOrthInh', 1], ['Orthography → phonology excitation', 'orthPhonExc'], ['Orthography → letter excitation', 'orthLetterExc'],
    ['Phonology → phonology inhibition', 'phonPhonInh', 1], ['Phonology → phoneme excitation', 'phonPhonemeExc'], ['Phonology → phoneme inhibition', 'phonPhonemeInh', 1], ['Phonology → orthography excitation', 'phonOrthExc'],
    ['Phoneme → phoneme inhibition', 'phonemePhonemeInh', 1], ['Phoneme → phonology excitation', 'phonemePhonExc'], ['Phoneme → phonology inhibition', 'phonemePhonInh', 1],
    ['Network → output buffer activation', 'tlaExc'], ['Cycles for each letter', 'parseInterval'], ['Letter activation before parsing begins', 'letterThreshold'], ['Temperature (τ) of the network', 'temperature'], ['Learning rate (ε) of the network', 'learningRate']];
  const fmt = (v, neg) => (neg && v ? '−' : '') + String(+v.toFixed(4));
  $('t1').innerHTML = names.map(([label, key, neg]) => { const ch = P[key] !== PARAMS[key]; return `<tr${ch ? ' class="chg"' : ''}><td>${label}</td><td>${fmt(P[key], neg)}${ch ? ` <s>${fmt(PARAMS[key], neg)}</s>` : ''}</td></tr>`; }).join('');
}
function setCfg(patch) { Object.assign(state.cfg, patch); syncControls(); rerun(); }
{
  for (const [k, v] of Object.entries(VARIANTS)) optButton($('variantList'), k, v, key => setCfg({ variant: key }));
  for (const [k, v] of Object.entries(LESIONS)) optButton($('lesionList'), k, v, key => setCfg({ lesion: key }));
  for (const [v, label, page] of CRITERIA) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.innerHTML = `${label} · ${num(v)}<small>${page}</small>`; b.addEventListener('click', () => setCfg({ criterion: v })); $('critList').appendChild(b); }
  for (const [v, label] of [[15, 'Standard · 15 cycles'], [17, 'Slower · 17 cycles']]) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.textContent = label; b.addEventListener('click', () => setCfg({ parseInterval: v })); $('speedList').appendChild(b); }
  $('swLex').addEventListener('click', () => setCfg({ variant: state.cfg.variant === 'nonlexical' ? 'normal' : 'nonlexical' }));
  $('swSub').addEventListener('click', () => setCfg({ variant: state.cfg.variant === 'lexical' ? 'normal' : 'lexical' }));
  $('cfgReset').addEventListener('click', () => setCfg({ variant: 'normal', lesion: 'none', criterion: PARAMS.criterion, parseInterval: PARAMS.parseInterval }));
  $('dataNote').textContent = `Data: the authors' own CDP+ release (11/06). Lexicon: ${model.W.toLocaleString()} spellings and ${model.U.toLocaleString()} pronunciations from CELEX. Network: their trained weights, ${model.nWeights.toLocaleString()} non-zero connections; nothing was retrained. The letter features come from DRC's font, as the paper specifies. Latencies land near the paper's but are not guaranteed to be identical to the original program's.`;
  const ex = $('examples');
  for (const [w, t] of EXAMPLES) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.innerHTML = `${w}<small>${t}</small>`;
    b.addEventListener('click', () => { $('word').value = w; start(w); });
    ex.appendChild(b);
  }
  $('readForm').addEventListener('submit', e => {
    e.preventDefault();
    const raw = $('word').value.trim().toLowerCase(), clean = raw.replace(/[^a-z]/g, ''), hint = $('inputHint');
    if (!clean) { hint.textContent = 'Type letters a–z (up to 8: the model has 8 letter positions).'; hint.className = 'hint warn'; hint.hidden = false; return; }
    hint.className = 'hint';
    hint.textContent = clean !== raw ? `Only letters a–z are used, so the model reads “${clean.slice(0, 8)}”.` : clean.length > 8 ? 'The model has 8 letter positions, so only the first 8 letters are read.' : ''; hint.hidden = !hint.textContent;
    $('word').blur(); start(clean.slice(0, 8));
  });
  syncControls();
}
function start(w) {
  // answer the click at once, then run the model on the next frame so the page never appears to hang
  $('capText').textContent = `Running the model on “${w}”…`; lastCap = 0; player.setPlaying(false);
  requestAnimationFrame(() => { const keep = state.sel.component; simulate(w); if (state.sel.unit) select({ component: keep }); player.setPlaying(true); });
}

$('play').addEventListener('click', () => { if (player.mode === 'step') { stepNext(1, true); return; } if (!player.playing && player.t >= player.N) player.restart(); player.setPlaying(!player.playing); });
$('capGo').addEventListener('click', () => (player.mode === 'step' ? stepNext(1, true) : player.setPlaying(true)));
$('restart').addEventListener('click', () => { player.restart(); lastCap = 0; player.setPlaying(true); });
$('modePlay').addEventListener('click', () => setMode('play'));
$('modeStep').addEventListener('click', () => setMode('step'));
$('stepSize').addEventListener('change', e => { player.stepSize = e.target.value; e.target.blur(); });
$('stepBack').addEventListener('click', () => player.stepTo(Math.ceil(player.stepBase() - 1e-6) - 1));
$('stepFwd').addEventListener('click', () => player.stepTo(Math.floor(player.stepBase() + 1e-6) + 1));
$('dur').addEventListener('input', e => { player.duration = +e.target.value; $('durLbl').textContent = `${player.duration} s`; });
$('slow').addEventListener('click', e => { player.slow = !player.slow; e.currentTarget.setAttribute('aria-pressed', String(player.slow)); });
$('guided').addEventListener('click', e => {
  player.guided = !player.guided; e.currentTarget.setAttribute('aria-pressed', String(player.guided));
  if (player.guided) { player.restart(); player.setPlaying(true); } else { $('capGo').hidden = true; select({ component: null }, true); }
});
$('back').addEventListener('click', () => select({ component: null }, true));
function openInspector(open, refit = true) {
  const was = !$('insp').classList.contains('closed'); if (was === open) return;
  $('insp').classList.toggle('closed', !open); $('inspOpen').classList.toggle('hide', open);
  applyInsets(); if (refit) stage.focus(stage.getSelected());
}
$('inspToggle').addEventListener('click', () => openInspector($('insp').classList.contains('closed')));
$('inspOpen').addEventListener('click', () => openInspector(true));
$('inspClose').addEventListener('click', () => { openInspector(false, false); select({ component: null }, true); });
addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName, step = player.mode === 'step';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (e.code === 'Space' || (step && e.code === 'Enter')) { e.preventDefault(); if (tag === 'BUTTON') e.target.blur(); if (step) stepNext(1, !e.repeat); else if (!e.repeat) $('play').click(); }
  // arrows always work, in either mode, and may be tapped quickly or held down
  else if (e.code === 'ArrowRight') { e.preventDefault(); if (tag === 'BUTTON') e.target.blur(); if (step) stepNext(1); else $('stepFwd').click(); }
  else if (e.code === 'ArrowLeft') { e.preventDefault(); if (tag === 'BUTTON') e.target.blur(); if (step) stepNext(-1); else $('stepBack').click(); }
  else if (e.code === 'Escape') select({ component: null }, true);
});
addEventListener('keyup', e => { if (e.code === 'Space' && e.target && e.target.tagName === 'BUTTON') e.preventDefault(); });

// ------------------------------------------------------------------------------------------
// Hover and click on the diagram

const tip = $('tooltip'), sceneEl = $('scene');
let pointer = null, hoverDirty = false, downAt = null;
sceneEl.addEventListener('pointermove', e => { pointer = e; hoverDirty = true; if (e.buttons) nudge(); });
sceneEl.addEventListener('pointerleave', () => { tip.hidden = true; pointer = null; stage.setHover(null); });
sceneEl.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; tip.hidden = true; nudge(); });
sceneEl.addEventListener('wheel', () => nudge(), { passive: true });
sceneEl.addEventListener('pointerup', e => {
  if (e.button !== 0 || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const p = stage.pick(e.clientX, e.clientY), u = stage.resolve(p.unit);
  if (u && UNIT_TYPES.includes(u.type)) select({ unit: u });
  else if (p.component) select({ component: p.component }, true);
});
function tipHTML(title, role, live, src, action) { return `<h3>${esc(title)}</h3><p>${esc(role)}</p>${live ? `<div class="live">${esc(live)}</div>` : ''}${src ? `<div class="src">${PAPER}, ${src}</div>` : ''}${action ? `<div class="act">${action}</div>` : ''}`; }
function connList(s, node) {
  const list = model.connectionsFrom(s, node, 6);
  return list.length ? list.map(c => `${c.w >= 0 ? '+' : '−'}${Math.abs(c.w).toFixed(2)}  →  /${phonSym(c.ph)}/ in ${SLOT_NAMES[c.slot]}`).join('\n') : 'no connections: this grapheme never occurred in this slot in the training words';
}
function doHover() {
  if (!hoverDirty || !pointer || downAt && pointer.buttons) return; hoverDirty = false;
  const p = stage.pick(pointer.clientX, pointer.clientY), u = stage.resolve(p.unit), k = Math.floor(player.t), P = state.opts.params, ps = frameAt(k).ps;
  let html = null;
  if (u && u.type === 'feat') { const li = state.sim.inputLetters[u.p], n = model.letterFeat[li].reduce((a, b) => a + b, 0); html = tipHTML(`Visual feature units, position ${u.p + 1}`, 'Fourteen strokes can make up a letter. The dots show which are on for the letter printed here.', player.t >= 1 ? `input “${letterSym(li)}”: ${n} of 14 features on${li === 26 ? ' (null letter)' : ''}` : 'not yet switched on (cycle 1)', 'p. 279'); }
  else if (u && u.type === 'letter') { const a = buf.letters[u.p * NLET + u.id]; html = tipHTML(`Letter unit “${letterSym(u.id)}”, position ${u.p + 1}`, 'Fill level = activation. Fed by its features, and fed back by active words that contain it here. The rose line is the level letter 1 must pass before graphemic parsing starts.', `activation ${f3(a)} at cycle ${k} · ${a > P.letterThreshold ? 'above' : 'below'} ${num(P.letterThreshold)}`, 'pp. 279, 282', 'Click to see its inputs'); }
  else if (u && u.type === 'phoneme') { const i = u.p * NPH + u.id; html = tipHTML(`Buffer phoneme /${phonSym(u.id)}/, slot ${SLOT_NAMES[u.p]}`, 'Fill level = activation; colour = which route is feeding it now. The two routes add up in this one unit.', `activation ${f3(buf.phonemes[i])} at cycle ${k}\nfrom the lexical route  ${buf.lexIn[i].toFixed(4)}\nfrom the TLA network    ${buf.tlaIn[i].toFixed(4)}`, 'p. 283', 'Click to see its inputs'); }
  else if (u && u.type === 'orth') html = tipHTML(`Word unit ${model.orthWords[u.id].toUpperCase()}`, 'Cells: amber where the letter in that position excites this word, violet where it inhibits it. Bar: activation.', `activation ${f3(buf.orth[u.id])} · written frequency ${model.orthFreq[u.id].toLocaleString()}`, 'pp. 279–280', 'Click to see its inputs');
  else if (u && u.type === 'phon') html = tipHTML(`Pronunciation unit /${ipaStr(model.phonForms[u.id])}/`, `Linked with ${model.p2o[u.id].map(w => model.orthWords[w].toUpperCase()).join(', ')}. Cells are the eight slots (O1 O2 O3 V C1–C4): amber where the buffer's phoneme matches, violet where it does not.`, `activation ${f3(buf.phon[u.id])} · spoken frequency ${model.phonFreq[u.id].toLocaleString()}`, 'pp. 280, 284', 'Click to see its inputs');
  else if (u && (u.type === 'gslot' || u.type === 'gin')) { const node = ps.parse.slots[u.s]; html = tipHTML(node >= 0 ? `Grapheme node “${graphSym(node)}” in ${SLOT_NAMES[u.s]}` : `${SLOT_NAMES[u.s]}: the ${SLOT_LONG[u.s]}`, node >= 0 ? 'An input node of the network. It is fully active (1.0) from the moment the parser places it. Its strongest learned connections:' : 'Empty. Each slot has 96 grapheme nodes (26 letters + 70 complex graphemes); at most one is active.', node >= 0 ? connList(u.s, node) : null, 'pp. 280–281'); }
  else if (u && u.type === 'gletter') { const at = state.run.T0 ? state.run.T0 + u.p * P.parseInterval : 0, r = state.sim.result; html = tipHTML(`Letter position ${u.p + 1}, as seen by the parser`, state.opts.parallel ? 'In the parallel version every letter is taken at the same moment.' : `The attention window reaches this position ${at ? `at cycle ${at}` : 'only after parsing starts'}. Until then the sublexical route cannot use it, whatever the letter units are doing.`, r.named && at > r.cycle && !state.opts.parallel ? `never reached in this run: named at cycle ${r.cycle}, before cycle ${at}` : null, 'p. 282'); }
  else if (u && u.type === 'tla') { const a = ps.tla[u.s * NPH + u.id]; html = tipHTML(`Network output /${phonSym(u.id)}/, slot ${SLOT_NAMES[u.s]}`, 'One of the 43 phoneme nodes of this slot. Its strength reflects how consistently the graphemes now in the buffer went with this phoneme in the training words.', `output ${f3(a)} → sends ${(P.tlaExc * a).toFixed(4)} to the buffer on every cycle\nall candidates here: ${candText(ps.tla, u.s, 4)}`, 'pp. 281–283, Appendix C', 'Click to see the weights behind it'); }
  else if (p.conn) { const c = p.conn; html = tipHTML(`Learned connection: “${graphSym(c.node)}” in ${SLOT_NAMES[c.from]} → /${phonSym(c.ph)}/ in ${SLOT_NAMES[c.to]}`, c.from === c.to ? 'A grapheme feeding a phoneme in its own slot.' : 'A connection across slots: this is how the surrounding letters change a phoneme (context).', `weight ${c.w >= 0 ? '+' : '−'}${Math.abs(c.w).toFixed(3)} · ${c.w >= 0 ? 'excites' : 'inhibits'}`, 'p. 281, Appendix C'); }
  else if (p.pipe && stage.pipes[p.pipe]) { const inf = stage.pipes[p.pipe].info; html = tipHTML(inf.title, inf.role, null, 'p. 280, Appendix B'); }
  else if (p.group && GROUPS[p.group]) { const G = GROUPS[p.group]; html = tipHTML(G.title, G.role, `members: ${G.members.map(k => INFO[k].title.replace(/ \(.*\)$/, '')).join(', ')}`, G.page); }
  else if (p.component) { const m = INFO[p.component]; html = tipHTML(m.title, m.role, null, m.src, 'Click to zoom in'); }
  sceneEl.classList.toggle('hot', !!(u && UNIT_TYPES.includes(u.type) || p.component));
  stage.setHover(p.component);
  if (!html) { tip.hidden = true; return; }
  tip.innerHTML = html; tip.hidden = false;
  tip.style.left = Math.min(pointer.clientX + 16, innerWidth - tip.offsetWidth - 12) + 'px'; tip.style.top = Math.min(pointer.clientY + 16, innerHeight - tip.offsetHeight - 12) + 'px';
}

// ------------------------------------------------------------------------------------------
// Layout + main loop

function applyInsets() {
  nudge(1400);
  const w = sceneEl.clientWidth || innerWidth, h = sceneEl.clientHeight || innerHeight, narrow = w < 900;
  const open = !$('insp').classList.contains('closed');
  // in the overview the input card sits over an empty corner of the diagram; when zoomed in, stay clear of it
  const bar = document.querySelector('.topbar'), barH = bar && bar.offsetHeight ? bar.offsetHeight + 20 : 150;
  stage.resize(w, h, { left: 10, right: open && !narrow ? 342 : 10, top: narrow || state.sel.component ? barH : 10, bottom: narrow ? 300 : 208 });
}
function layout() {
  applyInsets(); stage.focus(stage.getSelected(), true);
  if (state.run) drawTimelineBase();
}
addEventListener('resize', layout);
$('dur').addEventListener('change', () => { if (state.run) drawTimelineBase(); });
if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') document.fonts.ready.then(() => { refreshLabels(); if (state.run) { stage.setRun(state.run, state.word, state.opts); drawTimelineBase(); } });

let lastNow = performance.now(), lastDraw = 0, lastT = -1, busyUntil = 0;
const nudge = (ms = 900) => { busyUntil = performance.now() + ms; };
function loop(now) {
  const dt = Math.min(0.1, Math.max(0.001, (now - lastNow) / 1000)); lastNow = now;
  player.advance(dt);
  // redraw only while something is moving; when idle, tick slowly (keeps hover alive)
  if (player.t !== lastT) busyUntil = Math.max(busyUntil, now + 800);     // let everything that eases settle after a jump
  const moving = player.playing || player.stepAnim || stage.isFlying() || hoverDirty || timeline.isDragging() || now < busyUntil;
  if (moving || now - lastDraw > 250) {
    lastDraw = now; lastT = player.t;
    if (state.sim) renderAt(player.t, now / 1000, dt);
    doHover();
    stage.render();
  }
  requestAnimationFrame(loop);
}

$('word').value = 'pint';
simulate('pint');
layout();
setTimeout(() => player.setPlaying(true), 700);
requestAnimationFrame(loop);

// handle for the console and for automated checks
globalThis.__cdp = { state, stage, player, model, simulate, select, start, setCfg,
  bench: (n = 120) => { let u = 0, r = 0; for (let i = 0; i < n; i++) { const a = performance.now(); renderAt((i / n) * state.N, i / 60, 1 / 60); const b = performance.now(); stage.render(); u += b - a; r += performance.now() - b; } return { update: +(u / n).toFixed(2), draw: +(r / n).toFixed(2), calls: stage.renderer.info.render.calls }; },
  seek: t => player.seek(t) };
