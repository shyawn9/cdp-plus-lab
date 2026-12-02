// Shared across the reading-model labs: the playback clock (with the time warp that slows the first cycles),
// non-blocking key-press stepping, and the cascade timeline that doubles as the scrubber.
// Nothing in this file knows which model is being shown.

export function createPlayer() {
  const p = {
    N: 0, t: 0, playing: false, duration: 10, slow: false, guided: false,
    mode: 'play', stepSize: 'key',          // 'play' = continuous playback; 'step' = advance only on a key press
    stepAnim: null, passed: -1, cum: new Float32Array(2),
    keyMarks: [], unitMarks: [],            // cycles of the key moments, and of the model's own serial steps
    onPlayChange: null, onGuidedStop: null, onEnd: null,
  };
  // A new run: N cycles. Early cycles are stretched so the cascade can be seen step by step.
  p.load = (N, { keyMarks = [], unitMarks = [] } = {}) => {
    p.N = N; p.keyMarks = keyMarks; p.unitMarks = unitMarks;
    const cum = new Float32Array(N + 1); let tot = 0;
    for (let c = 0; c < N; c++) { tot += 1 + 5 * Math.exp(-c / 4.5); cum[c + 1] = tot; }
    for (let c = 0; c <= N; c++) cum[c] /= tot || 1;
    p.cum = cum; p.t = 0; p.passed = -1; p.stepAnim = null;
  };
  p.secOf = t => { const c = Math.min(p.N - 1, Math.max(0, Math.floor(t))), cum = p.cum; return p.duration * (cum[c] + (cum[c + 1] - cum[c]) * (t - c)); };
  p.cycleOf = sec => {
    const cum = p.cum, x = Math.min(1, Math.max(0, sec / p.duration)); let lo = 0, hi = p.N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= x) lo = m; else hi = m; }
    const d = cum[lo + 1] - cum[lo]; return lo + (d > 0 ? (x - cum[lo]) / d : 0);
  };
  p.fracOf = c => { const cum = p.cum, k = Math.min(p.N, Math.max(0, Math.floor(c))), n = Math.min(p.N, k + 1); return cum[k] + (cum[n] - cum[k]) * (c - k); };
  p.cyclesPerSecond = t => {
    if (p.stepAnim) return Math.max(2, Math.abs(p.stepAnim.to - t) / p.stepAnim.tau);
    if (!p.playing) return 1;
    const c = Math.min(p.N - 1, Math.max(0, Math.floor(t))), d = p.cum[c + 1] - p.cum[c];
    return (d > 0 ? 1 / (p.duration * d) : 99) * (p.slow ? 0.25 : 1);
  };
  p.setPlaying = on => {
    if (p.mode === 'step') on = false;
    p.playing = on; if (on) p.stepAnim = null;
    if (p.onPlayChange) p.onPlayChange(on);
  };
  // Stepping never blocks: a press only moves the goal, and the display chases it. Pressing again mid-move
  // simply moves the goal further, so keys can be tapped or held as fast as you like.
  p.stepTo = target => {
    p.setPlaying(false); target = Math.min(p.N, Math.max(0, target));
    const span = Math.abs(target - p.t);
    p.stepAnim = { to: target, tau: span <= 2 ? 0.07 : Math.min(0.3, 0.07 + 0.011 * span) };
  };
  p.stepBase = () => (p.stepAnim ? p.stepAnim.to : p.t);     // where we are heading, not where we are
  // Key-press mode: where one press takes you (a key moment, a fixed number of cycles, or the model's next serial step)
  p.stepTarget = (dir, t = p.t) => {
    const N = p.N, s = p.stepSize, eps = 1e-6;
    if (s === 'key' || s === 'unit') {
      const marks = [...new Set([0, ...(s === 'key' ? p.keyMarks : p.unitMarks), N])].filter(m => m >= 0 && m <= N).sort((a, b) => a - b);
      const hit = dir > 0 ? marks.find(m => m > t + eps) : [...marks].reverse().find(m => m < t - eps);
      return hit === undefined ? (dir > 0 ? N : 0) : hit;
    }
    const n = +s; return dir > 0 ? Math.min(N, (Math.floor(t / n + eps) + 1) * n) : Math.max(0, (Math.ceil(t / n - eps) - 1) * n);
  };
  // returns true when a fresh press at the end wrapped back to the start
  p.stepNext = (dir, wrap = false) => {
    const base = p.stepBase();
    if (dir > 0 && base >= p.N) { if (wrap && !p.stepAnim) { p.t = 0; return true; } return false; }
    p.stepTo(p.stepTarget(dir, base)); return false;
  };
  p.seek = t => { p.setPlaying(false); p.stepAnim = null; p.t = Math.min(p.N, Math.max(0, t)); };
  p.restart = () => { p.stepAnim = null; p.t = 0; p.passed = -1; };
  p.advance = dt => {
    if (p.stepAnim) {
      const a = p.stepAnim, d = a.to - p.t;
      if (Math.abs(d) < 0.004) { p.t = a.to; p.stepAnim = null; } else p.t += d * (1 - Math.exp(-dt / a.tau));
      return;
    }
    if (!p.playing || !p.N) return;
    const before = p.t;
    let t = p.cycleOf(p.secOf(p.t) + dt * (p.slow ? 0.25 : 1));
    if (p.guided) {
      const m = p.keyMarks.find(k => k > before + 1e-6 && k <= t && k > p.passed);
      if (m !== undefined) { t = m; p.passed = m; p.setPlaying(false); p.t = t; if (p.onGuidedStop) p.onGuidedStop(m); return; }
    }
    if (t >= p.N) { t = p.N; p.setPlaying(false); p.t = t; if (p.onEnd) p.onEnd(); return; }
    p.t = t;
  };
  return p;
}

// The cascade timeline. rows: [{ name, color, type: 'level', values, onset }] or
// [{ name, color, type: 'steps', values, marks: [{ c, label }] }]. X axis = playback time, so early cycles are visibly stretched.
export function createTimeline(canvas, player, onScrub) {
  const tx = canvas.getContext('2d'); let base = null, drag = false;
  const G = { l: 168, r: 12, t: 20, b: 4 };
  let narrow = false;
  const X = (c, W) => G.l + player.fracOf(c) * (W - G.l - G.r);
  function drawBase(rows, named, noteAtEnd) {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1), W = Math.max(300, Math.round((canvas.clientWidth || 800) * dpr)), H = Math.max(120, Math.round((canvas.clientHeight || 122) * dpr));
    canvas.width = W; canvas.height = H;
    narrow = (canvas.clientWidth || 800) < 520; G.l = narrow ? 92 : 168;      // phone: short row names, more room for time
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'); base = cv;
    const N = player.N, s = dpr, rowH = (H - (G.t + G.b) * s) / rows.length, px = c => X(c, W / s) * s;
    x.font = `${11 * s}px "JetBrains Mono", monospace`; x.textBaseline = 'middle';
    x.fillStyle = '#8b95b3'; x.textAlign = 'center';
    const ticks = [1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 250, 300, 400, 500].filter(c => c <= N);
    let last = -99; for (const c of ticks) { const q = px(c); if (q - last < 26 * s) continue; last = q; x.fillText(String(c), q, 9 * s); x.fillStyle = 'rgba(140,160,220,0.12)'; x.fillRect(q, G.t * s, 1, H); x.fillStyle = '#8b95b3'; }
    x.textAlign = 'left'; x.fillText('cycle', 8 * s, 9 * s);
    rows.forEach((row, i) => {
      const y = G.t * s + i * rowH, h = rowH - 4 * s, m = row.values;
      x.fillStyle = '#c5cce2'; x.font = `${(narrow ? 10 : 11.5) * s}px "Noto Sans", sans-serif`; x.textAlign = 'left'; x.fillText(narrow && row.short ? row.short : row.name, 8 * s, y + h / 2);
      x.fillStyle = 'rgba(255,255,255,0.04)'; x.fillRect(px(0), y, px(N) - px(0), h);
      if (row.type === 'steps') {
        for (let c = 1; c <= N; c++) if (m[c] > 0) { x.fillStyle = row.color; x.globalAlpha = 0.16 + 0.5 * Math.min(1, m[c]); x.fillRect(px(c - 1), y, px(c) - px(c - 1) + 1, h); }
        x.globalAlpha = 1; x.font = `${11 * s}px "JetBrains Mono", monospace`; x.textAlign = 'left';
        let lastLabel = -99;
        for (const mk of row.marks) { const q = px(mk.c); x.fillStyle = '#fff'; x.fillRect(q, y, 1.5 * s, h); if (q - lastLabel > 13 * s) { x.fillText(mk.label, q + 3 * s, y + h / 2); lastLabel = q + x.measureText(mk.label).width; } }
      } else {
        for (let c = 1; c <= N; c++) { const a = m[c]; if (a <= 0) continue; x.fillStyle = row.color; x.globalAlpha = Math.min(1, 0.1 + a * 0.95); x.fillRect(px(c - 1), y + h * (1 - Math.min(1, a)), px(c) - px(c - 1) + 1, h * Math.min(1, a)); }
        x.globalAlpha = 1;
        if (row.onset) { const q = px(row.onset); x.fillStyle = '#fff'; x.fillRect(q - s, y - 1 * s, 2 * s, h + 2 * s); x.font = `${9.5 * s}px "JetBrains Mono", monospace`; x.textAlign = 'left'; x.fillText(narrow ? `@${row.onset}` : `active @${row.onset}`, q + 5 * s, y + h / 2); }
      }
    });
    if (named) { const q = px(named); x.fillStyle = '#6dfc9f'; x.fillRect(q - s, G.t * s - 4 * s, 2 * s, H); x.font = `${10 * s}px "JetBrains Mono", monospace`; x.textAlign = 'right'; x.fillText(noteAtEnd || 'named', q - 5 * s, H - 8 * s); }
  }
  function draw(t) {
    if (!base) return; const W = canvas.width, H = canvas.height, s = W / (canvas.clientWidth || W);
    tx.clearRect(0, 0, W, H); tx.drawImage(base, 0, 0);
    const q = X(t, W / s) * s;
    tx.fillStyle = 'rgba(10,13,22,0.5)'; tx.fillRect(q, G.t * s, W - q, H);
    tx.fillStyle = '#fff'; tx.fillRect(q - s, 0, 2 * s, H); tx.beginPath(); tx.arc(q, 6 * s, 5 * s, 0, 7); tx.fill();
  }
  function scrub(e) {
    const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left - G.l) / (r.width - G.l - G.r);
    player.seek(player.cycleOf(Math.min(1, Math.max(0, x)) * player.duration)); if (onScrub) onScrub();
  }
  canvas.addEventListener('pointerdown', e => { drag = true; canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); scrub(e); });
  canvas.addEventListener('pointermove', e => { if (drag) scrub(e); });
  canvas.addEventListener('pointerup', () => { drag = false; });
  canvas.addEventListener('pointercancel', () => { drag = false; });
  return { drawBase, draw, isDragging: () => drag };
}
