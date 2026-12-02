#!/usr/bin/env python3
"""Headless smoke test of the page script: runs dist/artifact.html's module under macOS JavaScriptCore with
stand-in (no-op) Three.js and DOM objects, then plays every word through every frame and every variant, lesion,
criterion and parsing-speed setting. Catches runtime errors in the app logic (not rendering).   python3 tools/../tests/smoke_page.py"""
import json, pathlib, re, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
page = (ROOT / "dist" / "artifact.html").read_text()
code = re.search(r'<script type="module">\n(.*?)\n</script>', page, re.S).group(1)
names = []
for line in code.splitlines():
    if line.startswith("import "):
        m = re.match(r"import \* as (\w+)", line)
        if m: names.append(m.group(1))
        else: names += [n.strip() for n in re.search(r"\{(.*)\}", line).group(1).split(",")]
code = "\n".join(l for l in code.splitlines() if not l.startswith("import "))

stub = r"""
const __handlers = {};
function mk(name) {
  const f = function () {};
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === 'then') return undefined;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'addEventListener') return (ev, fn) => { (__handlers[name + ':' + ev] ||= []).push(fn); };
      if (k in t) return t[k];
      return mk(name + '.' + String(k));
    },
    set(t, k, v) { t[k] = v; return true; },
    apply() { return mk(name + '()'); },
    construct() { return mk('new ' + name); },
  });
}
const __els = {};
globalThis.document = { getElementById: id => (__els[id] ||= mk('#' + id)), createElement: t => mk('<' + t + '>'), querySelector: () => null, querySelectorAll: () => [], activeElement: null };
globalThis.addEventListener = (ev, fn) => { (__handlers['window:' + ev] ||= []).push(fn); };
globalThis.devicePixelRatio = 2; globalThis.innerWidth = 1400; globalThis.innerHeight = 900;
const __raf = []; globalThis.requestAnimationFrame = fn => __raf.push(fn);
globalThis.setTimeout = fn => __raf.push(fn);
globalThis.performance = { now: () => Date.now() };
""" + "\n".join(f"const {n} = mk('{n}');" for n in names)

test = r"""
const words = ['pint', 'bead', 'match', 'sloiched', 'trane', 'a', 'qqqq', 'robot', 'scklyb', 'thought'];
let frames = 0;
const settings = [ {}, { variant: 'parallel' }, { variant: 'feedforward' }, { variant: 'lexical' }, { variant: 'nonlexical' }, { criterion: 0.5 }, { parseInterval: 17 }, { lesion: 'surfaceMP' }, { lesion: 'phonLB', criterion: 0.73 } ];
const units = [{ type: 'orth', id: 100 }, { type: 'phon', id: 100 }, { type: 'letter', p: 0, id: 15 }, { type: 'phoneme', p: 3, id: 11 }, { type: 'tla', s: 3, id: 11 }];
const base = { variant: 'normal', lesion: 'none', criterion: 0.67, parseInterval: 15 };
for (const s of settings) {
  Object.assign(state.cfg, base, s); syncControls();
  for (const w of words) {
    simulate(w);
    let i = 0;
    for (let t = 0; t <= state.N; t += Math.max(1, state.N / 10) + 0.37) {
      state.sel = { component: ['let', 'orth', 'phon', 'gbuf', 'tla', 'phm', null][i % 7], unit: i % 3 === 0 ? units[i % 5] : null }; lastLive = -1e9; i++;
      player.t = t; renderAt(t, t, 0.016); frames++;
      const sec = player.secOf(t), back = player.cycleOf(sec); if (Math.abs(back - Math.min(t, state.N)) > 1e-3) throw new Error('time warp not invertible at ' + t + ' → ' + back);
      for (const u of units) inputsOf(u, Math.floor(t));
    }
    player.guided = true; player.restart(); player.setPlaying(true); for (let j = 0; j < 40; j++) { player.advance(0.3); if (!player.playing) player.setPlaying(true); } player.guided = false; player.setPlaying(false);
    player.t = state.N; renderAt(state.N, 1, 0.016);
  }
}
Object.assign(state.cfg, base); syncControls();
for (const w of ['pint', 'bead', 'match', 'sloiched', 'trane', 'robot']) {
  simulate(w); print('--- ' + w + ': ' + document.getElementById('stimLine').innerHTML.replace(/<[^>]+>/g, ''));
  print('    candidates ' + state.run.cands.orth.map(i => model.orthWords[i]).join(', ') + ' | ' + state.run.cands.phon.map(i => model.phonForms[i]).join(', ') + '   onsets ' + JSON.stringify(state.run.onsets));
  for (const e of state.events) if (e.key) print('  ' + e.t + ' [' + e.kind + '] ' + e.text);
  for (const n of state.run.notices) print('  notice@' + n.t + '  ' + n.text);
}
// key-press mode: every step size must walk forward to the end and back to the start
simulate('pint');
for (const size of ['key', '1', '5', '10', 'unit']) {
  player.mode = 'step'; player.stepSize = size; player.t = 0; player.stepAnim = null;
  const seen = [0]; let guard = 0;
  while (player.t < state.N && guard++ < 400) { const to = player.stepTarget(1); if (!(to > player.t)) throw new Error('step ' + size + ' does not advance from ' + player.t); player.t = to; seen.push(to); }
  if (player.t !== state.N) throw new Error('step ' + size + ' never reaches the end');
  guard = 0; while (player.t > 0 && guard++ < 400) { const to = player.stepTarget(-1); if (!(to < player.t)) throw new Error('step back ' + size + ' stuck at ' + player.t); player.t = to; }
  print('step by ' + size + ': ' + seen.join(' → '));
}
// rapid presses: ten quick taps must move the goal ten steps, without waiting for any animation
player.mode = 'step'; player.stepSize = '1'; player.t = 0; player.stepAnim = null;
for (let i = 0; i < 10; i++) stepNext(1);
if (!player.stepAnim || player.stepAnim.to !== 10) throw new Error('ten rapid presses reached ' + (player.stepAnim ? player.stepAnim.to : player.t) + ', not 10');
for (let i = 0; i < 4; i++) stepNext(-1);
if (player.stepAnim.to !== 6) throw new Error('rapid back presses reached ' + player.stepAnim.to + ', not 6');
for (let i = 0; i < 400 && player.stepAnim; i++) player.advance(1 / 60);
if (player.stepAnim || player.t !== 6) throw new Error('chase did not settle on 6: ' + player.t);
player.mode = 'play'; player.t = 0; player.stepAnim = null;
for (let i = 0; i < 7; i++) player.stepTo(Math.floor(player.stepBase() + 1e-6) + 1);
if (player.stepAnim.to !== 7) throw new Error('play-mode arrow presses reached ' + player.stepAnim.to + ', not 7');
player.stepAnim = null;
// reaching the end stops; only a fresh press wraps
player.mode = 'step'; player.t = state.N; if (player.stepNext(1, false) !== false || player.t !== state.N) throw new Error('held key wrapped at the end'); if (player.stepNext(1, true) !== true || player.t !== 0) throw new Error('fresh press did not wrap');
print('rapid key presses: OK');
player.mode = 'play';
print('SMOKE OK: ' + frames + ' frames across ' + settings.length + ' settings × ' + words.length + ' strings');
"""

with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
    f.write(stub + "\n" + code + "\n" + test)
jsc = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"
r = subprocess.run([jsc, f.name], capture_output=True, text=True, timeout=900)
print(r.stdout[-6000:]); print(r.stderr[-3000:], file=sys.stderr)
sys.exit(0 if "SMOKE OK" in r.stdout else 1)
