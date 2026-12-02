// Engine checks against Perry, Ziegler & Zorzi (2007). Run with macOS's built-in JavaScript engine (no install):
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/sanity.js
// Each check names the page of the paper it comes from. The targets are ballpark, not exact (docs/SPEC.md §9).
import { CDP_DATA } from '../src/data.js';
import { CDPModel, resolveOptions, PARAMS, NPH, NLET, VSLOT } from '../src/cdp.js';

const log = typeof print === 'function' ? print : console.log;
const t0 = Date.now();
const m = new CDPModel(CDP_DATA);
log(`lexicon: ${m.W} spellings, ${m.U} pronunciations; network: ${m.nIn} × ${m.nOut} units, ${m.nWeights} non-zero weights (built in ${Date.now() - t0} ms)`);

let fails = 0;
const check = (ok, msg) => { if (!ok) fails++; log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); };
const quick = (w, cfg = {}) => m.simulate(w, { ...resolveOptions(cfg), record: false }).result;
const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const lat = (list, cfg) => mean(list.map(w => quick(w, cfg)).filter(r => r.named).map(r => r.cycle));

// T1 (p. 281, Appendix A): sizes
check(m.W === 7383 && m.U === 6663, `7,383 spellings and 6,663 pronunciations (p. 281): ${m.W}, ${m.U}`);
check(m.nComplex === 70 && m.gOnset.size === 10 && m.gVowel.size === 41 && m.gCoda.size === 19, `70 complex graphemes = 10 onset + 41 vowel + 19 coda (Appendix A): ${m.gOnset.size} + ${m.gVowel.size} + ${m.gCoda.size}`);

// T2 (p. 281): the paper's own parsing examples
const code = w => { const p = m.parse(w); return p.slots.map(g => (g < 0 ? '*' : m.graphemes[g])).join('-'); };
check(code('black') === 'b-l-*-a-ck-*-*-*', `black → ${code('black')} (p. 281)`);
check(code('sloiched') === 's-l-*-oi-ch-e-d-*', `sloiched → ${code('sloiched')} (p. 281)`);
check(code('check') === 'ch-*-*-e-ck-*-*-*', `check → ${code('check')} (p. 279)`);
check(code('matc') === 'm-*-*-a-t-c-*-*' && code('match') === 'm-*-*-a-tch-*-*-*', `match: “matc” → ${code('matc')}, then revised to ${code('match')} (p. 282 fn. 4)`);

// T3 (p. 282): parsing starts when the first letter passes .21, then one letter every 15 cycles
{
  const r = m.simulate('slint');
  const first = r.frames.find(f => { let b = 0; for (let l = 0; l < NLET; l++) b = Math.max(b, f.letters[l]); return b > PARAMS.letterThreshold; }).t;
  const ts = r.steps.filter(s => s.got).map(s => s.t);
  check(ts[0] === first + 1, `parsing starts on the cycle after letter 1 passes .21 (passes at ${first}, first grapheme at ${ts[0]})`);
  check(ts.every((t, i) => i === 0 || t - ts[i - 1] === 15) && ts.length === 5, `one letter every 15 cycles: ${ts.join(', ')}`);
  const r17 = m.simulate('slint', resolveOptions({ parseInterval: 17 })).steps.filter(s => s.got).map(s => s.t);
  check(r17.every((t, i) => i === 0 || t - r17[i - 1] === 17), `strategy setting: one letter every 17 cycles (p. 295): ${r17.join(', ')}`);
}

// T4 (p. 293): words are named faster than nonwords
const W4 = ['mint', 'hand', 'form', 'cut', 'home', 'paid', 'rush', 'nose'], N4 = ['bink', 'fosp', 'delk', 'mest', 'grib', 'plon', 'trum', 'sned'];
{ const a = lat(W4), b = lat(N4); check(b > a * 1.25, `words ${a.toFixed(1)} cycles vs nonwords ${b.toFixed(1)} cycles (lexicality effect, p. 293; paper's means ≈ 75–100 vs 120–190)`); }

// T5 (pp. 289–290, 296–297): nonword latency rises with length; the parallel version loses the effect
const NW = { 3: ['zat', 'bim', 'fod', 'lep', 'nug', 'pez', 'dap', 'gop'], 4: N4, 5: ['slint', 'starn', 'brump', 'clesp', 'grint', 'plusk', 'dreld', 'blenk'], 6: ['strint', 'sprelk', 'brimps', 'frelds', 'scrand', 'splent', 'drumpt', 'strund'] };
{
  const ser = [3, 4, 5, 6].map(n => lat(NW[n])), par = [3, 4, 5, 6].map(n => lat(NW[n], { variant: 'parallel' }));
  check(ser[0] < ser[1] && ser[1] <= ser[2] + 3 && ser[2] < ser[3] && ser[3] - ser[0] > 25, `nonword length effect, 3→6 letters: ${ser.map(x => x.toFixed(0)).join(', ')} cycles (Weekes: 120, 131, 151, 161; Appendix H)`);
  check(Math.abs(par[3] - par[0]) < 15, `parallel CDP+ has no length effect: ${par.map(x => x.toFixed(0)).join(', ')} cycles (p. 296)`);
  const wl = [['cat', 'pen', 'sun', 'top'], ['strand', 'spring', 'strong', 'street']].map(l => lat(l));
  check(wl[1] - wl[0] < ser[3] - ser[0], `Length × Lexicality: words grow by ${(wl[1] - wl[0]).toFixed(1)} cycles from 3 to 6 letters, nonwords by ${(ser[3] - ser[0]).toFixed(1)} (p. 290)`);
}

// T6 (pp. 285–287): for an inconsistent body the network's vowel output is graded, and shifts when the coda arrives
{
  const v = w => { const o = m.tlaForward(m.parse(w).slots).out, list = []; for (let f = 0; f < NPH; f++) if (o[VSLOT * NPH + f] > 0) list.push([m.phonemes[f], +o[VSLOT * NPH + f].toFixed(2)]); return list.sort((a, b) => b[1] - a[1]); };
  const bea = v('bea'), bead = v('bead'), mint = v('mint');
  check(bead.length >= 2 && bead[0][0] === 'i' && bead[1][0] === 'E' && bead[1][1] > 0.15, `bead: graded vowel output ${JSON.stringify(bead)} (consistent mint: ${JSON.stringify(mint)})`);
  check(bea[0][1] - bead[0][1] > 0.2, `the coda shifts the vowel: “bea” gives /i/ ${bea[0][1]}, “bead” gives /i/ ${bead[0][1]} + /E/ ${bead[1][1]}`);
  const ga = v('gav'), gave = v('gave');
  check(ga[0][0] === '{' && gave[0][0] === '1', `final e changes the vowel through the coda slots: “gav” → /${ga[0][0]}/, “gave” → /${gave[0][0]}/`);
  const p = quick('pint'), q = quick('mint');
  check(p.pronunciation === 'p2nt' && q.pronunciation === 'mInt' && p.cycle > q.cycle, `exception word slower than its regular neighbour: PINT ${p.cycle}, MINT ${q.cycle} cycles (p. 286)`);
}

// T7 (pp. 293, 302): pseudohomophone advantage, and it depends on feedback
{
  const a = quick('trane'), b = quick('prane'), af = quick('trane', { variant: 'feedforward' }), bf = quick('prane', { variant: 'feedforward' });
  check(a.pronunciation === 'tr1n' && b.pronunciation === 'pr1n' && a.cycle < b.cycle, `pseudohomophone TRANE ${a.cycle} < control PRANE ${b.cycle} cycles (p. 293; paper's means 137.4 vs 145.2)`);
  check(af.cycle > a.cycle && (b.cycle - a.cycle) > (bf.cycle - af.cycle), `without feedback the advantage shrinks: TRANE ${af.cycle}, PRANE ${bf.cycle} (p. 302)`);
}

// T8 (pp. 285, 293): the naming criterion moves latencies
{
  const c = [0.5, 0.64, 0.67, 0.73].map(k => lat(NW[5], { criterion: k }));
  check(c[0] < c[1] && c[1] < c[2] && c[2] < c[3], `criterion .50 / .64 / .67 / .73 → ${c.map(x => x.toFixed(0)).join(' / ')} cycles`);
}
// T9 (p. 295): slower parsing (15 → 17 cycles) costs nonwords more than words (paper: +7.94 vs +2.94)
{
  const dn = lat(NW[5], { parseInterval: 17 }) - lat(NW[5]), dw = lat(W4, { parseInterval: 17 }) - lat(W4);
  check(dn > dw && dn > 3 && dn < 14, `17 cycles per letter: nonwords +${dn.toFixed(1)}, words +${dw.toFixed(1)} cycles (paper: +7.94, +2.94)`);
}
// T10 (pp. 296–298): each route alone fails where the paper says it does
{
  const lexNW = N4.map(w => quick(w, { variant: 'lexical' })).filter(r => r.named && r.pronunciation).length;
  check(lexNW === 0, `lexical route alone names ${lexNW} of ${N4.length} nonwords correctly`);
  check(quick('mint', { variant: 'lexical' }).pronunciation === 'mInt' && quick('pint', { variant: 'lexical' }).pronunciation === 'p2nt', 'lexical route alone still reads words, including the exception word PINT (p. 297)');
  const s = quick('pint', { variant: 'nonlexical' }), s2 = quick('slint', { variant: 'nonlexical' });
  check(s.pronunciation === 'pInt' && s2.pronunciation === 'slInt', `sublexical route alone regularises PINT → /${s.pronunciation}/ and still reads SLINT (p. 297)`);
}
// T11 (pp. 285, 296): the paper's own example errors come out the same
{
  const a = quick('wulch'), b = quick('glect', { variant: 'nonlexical' });
  check(a.pronunciation === 'wVl', `wulch → /${a.pronunciation}/, the dropped-phoneme error reported on p. 285`);
  check(b.pronunciation === 'glEst', `network alone reads glect as /${b.pronunciation}/, the one whammy error reported on p. 296`);
  check(quick('jinje').pronunciation !== '_In_', `jinje cannot be named correctly: j was never trained in a coda slot (p. 281) → /${quick('jinje').pronunciation}/`);
}
// T12 (pp. 288–289, 295): lesions
{
  const mp = quick('pint', { lesion: 'surfaceMP' }), kt = quick('head', { lesion: 'surfaceKT' }), hf = quick('have', { lesion: 'surfaceKT' });
  check(mp.pronunciation === 'pInt', `surface dyslexia (MP): PINT regularised → /${mp.pronunciation}/ (p. 288)`);
  check(kt.pronunciation === 'hid' && hf.pronunciation === 'h{v', `surface dyslexia (KT): low-frequency-weighted exception HEAD → /${kt.pronunciation}/, very frequent HAVE survives → /${hf.pronunciation}/ (p. 289)`);
  const a = lat(NW[5]), b = lat(NW[5], { lesion: 'phonLB' }), wa = lat(W4), wb = lat(W4, { lesion: 'phonLB' });
  check(b - a > (wb - wa) + 5, `phonological dyslexia (LB): nonwords slowed by ${(b - a).toFixed(1)} cycles, words by ${(wb - wa).toFixed(1)} (p. 295)`);
}
// T13 (p. 285): word accuracy in the ballpark of 98.67%, and the sublexical route alone near 90% (p. 297)
{
  let ok = 0, n = 0, sub = 0;
  for (let i = 0; i < m.W; i += 61) {
    const prons = m.o2p[i].map(u => m.phonForms[u]), r = quick(m.orthWords[i]), s = quick(m.orthWords[i], { variant: 'nonlexical' });
    n++; if (r.named && prons.includes(r.pronunciation)) ok++; if (s.named && prons.includes(s.pronunciation)) sub++;
  }
  check(ok / n > 0.95, `words read correctly: ${ok}/${n} = ${(100 * ok / n).toFixed(1)}% (paper: 98.67% of 7,383, p. 285)`);
  check(sub / n > 0.8 && sub / n < 0.97, `sublexical route alone: ${sub}/${n} = ${(100 * sub / n).toFixed(1)}% (paper: 90.45% of 2,807 words, p. 297)`);
  const nw = [...NW[3], ...NW[4], ...NW[5], ...NW[6]], bad = nw.filter(w => { const r = quick(w); return !r.named || r.pronunciation !== m.classify(w).subPron; });
  check(bad.length / nw.length < 0.2, `nonword errors: ${bad.length}/${nw.length} = ${(100 * bad.length / nw.length).toFixed(1)}% (paper: 6.25% of 592, p. 285)${bad.length ? ' · ' + bad.join(', ') : ''}`);
}
// T14: odd strings never crash, and say why they do not fit (pp. 281, 296, 304)
{
  let threw = null;
  for (const w of ['', 'q', 'zzz', 'robot', 'banana', 'scklyb', 'ghroumn', 'aeiou', 'xqzjv', 'psst', 'waltzed', 'strengths']) { try { m.simulate(w); m.classify(w); } catch (e) { threw = w + ': ' + e; } }
  check(!threw, `odd strings run without error${threw ? ' — ' + threw : ''}`);
  check(m.classify('robot').problems.some(p => p.kind === 'syllables') && m.classify('scklyb').problems.some(p => p.kind === 'overflow') && m.classify('zzz').problems.some(p => p.kind === 'novowel'), 'robot, scklyb and zzz each get a stated reason');
}
log(`\n${fails === 0 ? 'ALL PASS' : fails + ' FAILED'}  (total ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
