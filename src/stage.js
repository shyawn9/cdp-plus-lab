// CDP+-specific: the architecture of Figure 4 (p. 280) as enclosed components with explicit pathways, and
// everything inside them. All values drawn here are read from the engine's recorded frames (see app.js → view).
import * as THREE from 'three';
import { C, col, makeLabel, makeBox, makePlate, Tile, Pipe, damp } from './ui3d.js';
import { createViewport } from './nav.js';
import { NPOS, NLET, NFEAT, NSLOT, NPH, VSLOT, NONE, SLOT_NAMES } from './cdp.js';
import { model, ipa, ipaStr, letterSym, phonSym, graphSym, num, argmax, topK } from './common.js';

const PITCH = 1.3, slotX = p => (p - (NPOS - 1) / 2) * PITCH;        // letter / phoneme positions
const GP = 1.72, gX = s => (s - (NSLOT - 1) / 2) * GP;               // slots of the sublexical route
const LP = 1.02, lX = p => (p - (NPOS - 1) / 2) * LP;                // letters taken by the parser
const NROW = 5, NCAND = 3, MAXLINES = 220;
// Layout (docs/SPEC.md D14–D16). Tiers run top to bottom in processing order, as in every lab of the series:
//   1. shared input  – feature and letter levels (from DRC), which feed both routes (pp. 279, 282)
//   2. the two routes, side by side, each a framed group: the lexical route on the left, which is DRC's
//      interactive-activation network up to the phonological output lexicon (p. 280), and the sublexical route on the right,
//      CDP's two-layer network given a graphemic buffer and serial parsing (pp. 279–282). Each route's first stage
//      (orthographic input lexicon | graphemic buffer) starts on the same line; their last stages end on the same line.
//   3. where the routes meet – the phonological output buffer, where their activation is summed (pp. 279, 283).
// Components of one group sit close together; groups are separated by wider gaps and drawn as tinted frames.
const Y0 = 13.2;                      // world y of the top edge of the input group
export const LAYOUT = {
  feat: { x: 0, y: Y0 - 1.3, w: 11.6, h: 2.0, title: 'Visual feature units', color: 'visual' },
  let: { x: 0, y: Y0 - 4.4, w: 11.6, h: 3.0, title: 'Letter units', color: 'visual' },
  orth: { x: -11.9, y: Y0 - 11.05, w: 9.6, h: 5.5, title: 'Orthographic input lexicon', color: 'lexical' },
  phon: { x: -11.9, y: Y0 - 17.35, w: 9.6, h: 5.5, title: 'Phonological output lexicon', color: 'lexical' },
  gbuf: { x: 15.7, y: Y0 - 10.5, w: 15.4, h: 4.4, title: 'Graphemic buffer', color: 'sub' },
  tla: { x: 15.7, y: Y0 - 17.0, w: 15.4, h: 6.2, title: 'Sublexical conversion system', sub: 'TLA network · learned', color: 'sub' },
  phm: { x: 0, y: Y0 - 23.1, w: 11.6, h: 4.8, title: 'Phonological output buffer', color: 'pool' },
  speech: { x: 10.6, y: Y0 - 23.1, w: 6.6, h: 2.6, title: 'Speech', color: 'ok' },
  // the semantic system is a general system, not part of either reading route: it sits outside the routes, on the
  // far side of the lexical route it connects to (x = lexical frame's left edge − 0.9 gap − half its width)
  sem: { x: -22.4, y: Y0 - 14.2, w: 5.0, h: 3.0, title: 'Semantic system', color: 'faint', ghost: true },
};
// The paper's own grouping of the components. pad = space around the members; left = extra room on the left
// (the spelling ↔ sound links of the lexical route run there); the label sits in a band along the bottom edge.
export const GROUPS = {
  input: { members: ['feat', 'let'], color: 'visual', name: 'SHARED INPUT', detail: 'DRC’s feature and letter levels', page: 'pp. 279, 282',
    title: 'Shared input: feature and letter levels',
    role: 'CDP+ takes these two levels unchanged from DRC’s interactive-activation network, where they belong to the lexical route (p. 279). The letter level is also the input to the sublexical route (p. 282), so they are drawn above both routes, in the colour of visual input.' },
  lex: { members: ['orth', 'phon'], color: 'lexical', left: 2.0, name: 'LEXICAL ROUTE', detail: 'DRC’s interactive-activation network', page: 'p. 280',
    title: 'Lexical route: DRC’s interactive-activation network',
    role: 'The lexical route of CDP+ is DRC’s, unchanged up to and including the phonological output lexicon (p. 280): localist whole-word units for spellings and for pronunciations, interactive, with feedback between levels. Only its frequencies (now spoken) and its output format changed. Both lexicons are drawn together in amber.' },
  sub: { members: ['gbuf', 'tla'], color: 'sub', name: 'SUBLEXICAL ROUTE', detail: 'CDP’s network + graphemic buffer and serial parsing', page: 'pp. 279–282',
    title: 'Sublexical route: new in CDP+',
    role: 'CDP’s two-layer assembly network (Zorzi et al., 1998), given the graphemic buffer of Houghton & Zorzi (2003) as its input layer and fed by serial, attention-driven parsing of the letters (pp. 279–282). It learns spelling–sound mappings instead of using rules. Drawn together in rose.' },
  out: { members: ['phm'], color: 'pool', name: 'WHERE THE ROUTES MEET', detail: 'both routes summed here', page: 'pp. 279, 283',
    title: 'Where the routes meet: the phonological output buffer',
    role: 'Taken from CDP (Zorzi et al., 1998). The paper calls it the point of interaction between the two routes: lexical and sublexical phonology are added together in the same phoneme units, which then compete (pp. 279, 283). Its colour is the mix of the two route colours; each phoneme’s fill shows how much of its input is coming from each route.' },
};
const GPAD = 0.3, GBAND = 0.8;
const vis = a => (a > 1e-4 ? Math.min(1, 0.3 + 0.7 * Math.sqrt(a)) : 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const leftGeo = new THREE.PlaneGeometry(1, 1); leftGeo.translate(0.5, 0, 0);
const upGeo = new THREE.PlaneGeometry(1, 1); upGeo.translate(0, 0.5, 0);
const flat = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color: col(color), transparent: true, opacity, depthWrite: false });
const WHITE = new THREE.Color('#ffffff'), TMP = new THREE.Color(), V = new THREE.Vector3();

export function createStage(host) {
  const vp = createViewport(host), scene = vp.scene;
  const detail = [];                     // small captions, shown only when zoomed in far enough to read
  const fine = l => { detail.push(l); return l; };
  const hits = [];                       // meshes that answer hover / click
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const addHit = (parent, w, h, x, y, userData, z = 0.03) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), hitMat); m.position.set(x, y, z); m.userData = userData; parent.add(m); hits.push(m); return m; };

  // ---- components (enclosed, titled boxes) -----------------------------------------------------

  // Dashed = part of the theory but not built into the model: the reason the paper draws the semantic system
  // and its connections dashed in its diagram of the model (docs/SPEC.md). Dashes are thin meshes, so they stay visible.
  function dashes(parent, pts, color, t = 0.06, z = 0.012, dash = 0.28, gap = 0.18) {
    const mat = new THREE.MeshBasicMaterial({ color: col(color), transparent: true, depthWrite: false });
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], L = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1);
      for (let d = 0; d < L; d += dash + gap) {
        const len = Math.min(dash, L - d), c = d + len / 2, m = new THREE.Mesh(new THREE.PlaneGeometry(len, t), mat);
        m.position.set(x1 + Math.cos(ang) * c, y1 + Math.sin(ang) * c, z); m.rotation.z = ang; m.renderOrder = 0.6; parent.add(m);
      }
    }
  }
  const comps = {};
  for (const [id, L] of Object.entries(LAYOUT)) {
    const g = new THREE.Group(); g.position.set(L.x, L.y, 0); scene.add(g);
    const shadow = makePlate(L.w + 0.5, L.h + 0.5, { r: 0.45, color: '#04060b', opacity: 0.9 }); shadow.position.set(0.12, -0.14, -0.8); shadow.renderOrder = -1; g.add(shadow);
    const box = makeBox(L.w, L.h, { r: 0.32, border: 0.06, fill: L.ghost ? C.bg : C.panel, stroke: L.ghost ? C.faint : C.line, ro: 0.5 }); g.add(box);
    const title = makeLabel(L.title.toUpperCase(), { size: 0.4, weight: 700, align: 'left', color: L.ghost ? C.muted : C.text }); title.position.set(-L.w / 2 + 0.36, L.h / 2 - 0.5, 0.01); g.add(title);
    // a subtitle names the model-specific mechanism when the component's shared name is a role (docs/SPEC.md D17)
    if (L.sub) { const st = makeLabel(L.sub, { size: 0.3, weight: 500, align: 'left', color: C[L.color] }); st.position.set(-L.w / 2 + 0.36 + title.width() + 0.2, L.h / 2 - 0.5, 0.01); g.add(st); }
    const badge = makeLabel('', { size: 0.3, weight: 500, align: 'right', color: C.muted }); badge.position.set(L.w / 2 - 0.36, L.h / 2 - 0.5, 0.01); g.add(badge);
    const rule = new THREE.Mesh(new THREE.PlaneGeometry(L.w - 0.5, 0.025), flat('line')); rule.position.set(0, L.h / 2 - 0.94, 0.008); g.add(rule);
    addHit(g, L.w, L.h, 0, 0, { component: id }, 0.005);
    comps[id] = { id, ...L, g, box, titleL: title, badge, act: 0, colorC: col(L.color), top: L.y + L.h / 2, bottom: L.y - L.h / 2, left: L.x - L.w / 2, right: L.x + L.w / 2 };
  }
  const cap = (g, text, x, y, color = C.muted, size = 0.24, align = 'left', weight = 600) => { const l = makeLabel(text, { size, weight, color, align }); l.position.set(x, y, 0.01); g.add(l); return l; };

  // ---- groups: the paper's own units (shared input, lexical route, sublexical route, where the routes meet) ---------
  const groups = {};
  for (const [id, G] of Object.entries(GROUPS)) {
    const m = G.members.map(k => comps[k]);
    const x0 = Math.min(...m.map(c => c.left)) - GPAD - (G.left || 0), x1 = Math.max(...m.map(c => c.right)) + GPAD;
    const y1 = Math.max(...m.map(c => c.top)) + GPAD, y0 = Math.min(...m.map(c => c.bottom)) - GPAD - GBAND;
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, gc = col(G.color);
    const frame = makeBox(w, h, { r: 0.55, border: 0.05, fill: TMP.copy(col('bg')).lerp(gc, 0.06).getStyle(), stroke: TMP.copy(col('bg')).lerp(gc, 0.45).getStyle(), ro: -3 });
    frame.position.set(cx, cy, -1.2); frame.border.renderOrder = -3; frame.fill.renderOrder = -2.9; scene.add(frame);
    const ly = y0 + GBAND / 2 + 0.04;
    const name = makeLabel(G.name, { size: 0.44, weight: 700, color: G.color === 'pool' ? C.pool : C[G.color], align: 'left' }); name.position.set(x0 + 0.32, ly, 0.02); scene.add(name);
    const det = makeLabel(`· ${G.detail} · ${G.page}`, { size: 0.33, weight: 500, color: C.muted, align: 'left' }); det.position.set(x0 + 0.32 + name.width() + 0.14, ly, 0.02); scene.add(det);
    const room = w - 0.64 - name.width() - 0.14; if (det.width() > room) det.setScale(room / det.width());   // the label never runs past its frame
    addHit(scene, name.width() + det.width() + 0.5, GBAND, x0 + 0.32 + (name.width() + det.width() + 0.14) / 2, ly, { group: id }, 0.04);
    groups[id] = { ...G, x0, x1, y0, y1, frame };
  }

  // ---- 1. visual feature units ------------------------------------------------------------------------
  const feat = { print: [], key: null };
  {
    const g = comps.feat.g;
    feat.mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.058, 14), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), NPOS * NFEAT);
    feat.mesh.renderOrder = 3; g.add(feat.mesh);
    const m4 = new THREE.Matrix4();
    for (let p = 0; p < NPOS; p++) {
      const x = slotX(p);
      const l = makeLabel('', { size: 0.52, font: 'mono', weight: 600 }); l.position.set(x, -0.3, 0.01); g.add(l); feat.print.push(l);
      for (let f = 0; f < NFEAT; f++) { m4.makeTranslation(x + ((f % 7) - 3) * 0.15, -0.66 - Math.floor(f / 7) * 0.19, 0.01); feat.mesh.setMatrixAt(p * NFEAT + f, m4); feat.mesh.setColorAt(p * NFEAT + f, col('faint')); }
      addHit(g, PITCH - 0.1, 1.0, x, -0.5, { unit: { type: 'feat', p } });
    }
  }

  // ---- 2. letter units, the .21 threshold, and the attention window that moves over them -----------
  const letters = [], win = {};
  const LY = -0.2, LH = 1.24, tickY = LY - LH / 2 + 0.055 + 0.21 * (LH - 0.11);
  {
    const g = comps.let.g;
    for (let p = 0; p < NPOS; p++) {
      const x = slotX(p);
      const main = new Tile({ w: 1.04, h: LH, size: 0.72, font: 'mono', color: C.visual }); main.group.position.set(x, LY, 0.01); g.add(main.group);
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.035), flat('sub', 0.9)); tick.position.set(x, tickY, 0.03); tick.renderOrder = 6; g.add(tick);
      addHit(g, 1.04, LH, x, LY, { unit: { type: 'letter', p } });
      letters.push({ main, tick, top: 26 });
    }
    win.g = new THREE.Group(); win.g.position.set(0, LY, 0.02); g.add(win.g);
    win.sides = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flat('sub')); m.renderOrder = 6; win.g.add(m); return m; });
    win.cdBg = new THREE.Mesh(leftGeo, flat('line')); win.cd = new THREE.Mesh(leftGeo, flat('sub')); g.add(win.cdBg, win.cd);
    win.label = cap(g, '', 0, -1.22, C.sub, 0.25, 'left'); win.x = 0; win.w = 1.2; win.on = 0;
    win.thr = cap(g, '.21', slotX(0) - 0.64, tickY, C.sub, 0.24, 'right');
  }

  // ---- 3 & 4. lexicons: named candidates, why each is supported or opposed, how active it is -------
  function buildLexicon(comp, kind) {
    const g = comp.g, rows = [];
    const sub = fine(makeLabel('', { size: 0.25, weight: 500, color: C.muted, align: 'left' })); sub.position.set(-comp.w / 2 + 0.36, comp.h / 2 - 1.3, 0.01); g.add(sub);
    comp.badge.position.y = comp.h / 2 - 1.3;   // the onset note goes on the line below the title
    const rowY = i => comp.h / 2 - 1.9 - i * 0.7;
    const cx0 = -comp.w / 2 + 0.62, bx = cx0 + 7 * 0.62 + 0.48;
    for (let i = 0; i < NROW; i++) {
      const rg = new THREE.Group(); rg.position.set(0, rowY(i), 0.01); g.add(rg);
      const cells = [];
      for (let k = 0; k < NPOS; k++) { const t = new Tile({ w: 0.56, h: 0.6, size: 0.42, font: kind === 'orth' ? 'mono' : 'ipa', r: 0.08, color: C.lexical }); t.group.position.set(cx0 + k * 0.62, 0, 0); rg.add(t.group); cells.push(t); }
      const barBg = new THREE.Mesh(leftGeo, flat('bg')); barBg.scale.set(2.2, 0.32, 1); barBg.position.set(bx, 0, 0); rg.add(barBg);
      const bar = new THREE.Mesh(leftGeo, flat('lexical')); bar.scale.set(0.001, 0.32, 1); bar.position.set(bx, 0, 0.004); rg.add(bar);
      const val = makeLabel('', { size: 0.4, font: 'mono', weight: 500, align: 'left', color: C.muted }); val.position.set(bx + 2.3, 0, 0.01); rg.add(val);
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.6), flat('text', 0)); mark.position.set(-comp.w / 2 + 0.2, 0, 0); rg.add(mark);
      addHit(rg, comp.w - 0.3, 0.66, 0, 0, { unit: { type: kind, row: i } });
      rows.push({ g: rg, cells, bar, val, mark, y: rowY(i), unit: -1 });
    }
    const my = -comp.h / 2 + 0.36;
    const mLabel = fine(makeLabel('', { size: 0.23, weight: 500, color: C.inhib, align: 'left' })); mLabel.position.set(-comp.w / 2 + 0.36, my, 0.01); g.add(mLabel);
    const mBg = new THREE.Mesh(leftGeo, flat('bg')); mBg.scale.set(1.9, 0.16, 1); mBg.position.set(comp.w / 2 - 2.25, my, 0.01); g.add(mBg);
    const mBar = new THREE.Mesh(leftGeo, flat('inhib')); mBar.scale.set(0.001, 0.16, 1); mBar.position.set(comp.w / 2 - 2.25, my, 0.014); g.add(mBar);
    return { comp, kind, rows, rowY, sub, mBar, mLabel, cands: [], barX: bx };
  }
  const orthLex = buildLexicon(comps.orth, 'orth'), phonLex = buildLexicon(comps.phon, 'phon');

  // ---- 5. graphemic buffer: letters taken so far, grouped into graphemes, placed into O O O V C C C C ---
  const gb = { slots: [], names: [], lets: [], brackets: [], conn: [], key: null };
  {
    const c = comps.gbuf, g = c.g;
    gb.slotY = -0.95; gb.letY = 0.62; gb.brY = 0.06;
    for (let s = 0; s < NSLOT; s++) {
      const t = new Tile({ w: 1.42, h: 1.0, size: 0.56, font: 'mono', color: C.sub }); t.group.position.set(gX(s), gb.slotY, 0.01); g.add(t.group); gb.slots.push(t);
      gb.names.push(cap(g, SLOT_NAMES[s], gX(s), gb.slotY - 0.78, C.muted, 0.32, 'center'));
      addHit(g, 1.42, 1.5, gX(s), gb.slotY - 0.15, { unit: { type: 'gslot', s } });
    }
    for (let p = 0; p < NPOS; p++) {
      const t = new Tile({ w: 0.86, h: 0.84, size: 0.5, font: 'mono', color: C.visual, r: 0.08 }); t.group.position.set(lX(p), gb.letY, 0.01); g.add(t.group); gb.lets.push(t);
      addHit(g, 0.86, 0.84, lX(p), gb.letY, { unit: { type: 'gletter', p } });
      const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flat('sub')); b.position.set(0, gb.brY, 0.01); b.visible = false; g.add(b); gb.brackets.push(b);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
      const ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col('sub'), transparent: true, opacity: 0.9 })); ln.visible = false; ln.frustumCulled = false; g.add(ln); gb.conn.push(ln);
    }
    fine(cap(g, 'LETTERS SELECTED BY THE PARSER', -c.w / 2 + 0.36, gb.letY, C.muted, 0.22));
    gb.note = cap(g, '', 0, gb.brY, C.ok, 0.26, 'left');
    gb.lost = cap(g, '', lX(7) + 0.75, gb.letY, C.inhib, 0.26, 'left');
  }

  // ---- 6. the TLA network: active input nodes, their learned connections, graded output ----------------
  const tla = { ins: [], cands: [], vals: [], lines: [], key: null, list: [] };
  const candY = r => -0.75 - r * 0.66, IN_Y = 1.3, lineGeo = new THREE.PlaneGeometry(1, 1); lineGeo.translate(0.5, 0, 0);
  {
    const c = comps.tla, g = c.g;
    for (let s = 0; s < NSLOT; s++) {
      const t = new Tile({ w: 1.3, h: 0.74, size: 0.5, font: 'mono', color: C.sub, r: 0.09 }); t.group.position.set(gX(s), IN_Y, 0.01); g.add(t.group); tla.ins.push(t);
      addHit(g, 1.3, 0.74, gX(s), IN_Y, { unit: { type: 'gin', s } });
      const col3 = [], v3 = [];
      for (let r = 0; r < NCAND; r++) {
        const k = new Tile({ w: 0.74, h: 0.6, size: 0.42, font: 'ipa', color: C.sub, r: 0.08 }); k.group.position.set(gX(s) - 0.3, candY(r), 0.01); g.add(k.group); col3.push(k);
        const v = makeLabel('', { size: 0.38, font: 'mono', weight: 500, color: C.muted, align: 'left' }); v.position.set(gX(s) + 0.1, candY(r), 0.01); g.add(v); v3.push(v);
        addHit(g, 1.5, 0.64, gX(s), candY(r), { unit: { type: 'tla', s, rank: r } });
      }
      tla.cands.push(col3); tla.vals.push(v3);
      fine(cap(g, SLOT_NAMES[s], gX(s), IN_Y - 0.56, C.muted, 0.2, 'center'));
    }
    tla.mesh = new THREE.InstancedMesh(lineGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.95 }), MAXLINES);
    tla.mesh.renderOrder = 1.5; tla.mesh.frustumCulled = false; tla.mesh.count = 0; tla.mesh.position.z = 0.006; g.add(tla.mesh);
    tla.inCap = fine(cap(g, 'INPUT LAYER · 8 slots × 96 grapheme nodes · the active node of each slot is shown, clamped at 1', c.w / 2 - 0.36, 1.93, C.muted, 0.2, 'right'));
    tla.outCap = fine(cap(g, 'OUTPUT LAYER · 8 slots × 43 phoneme nodes · the strongest three of each slot, with their activation', -c.w / 2 + 0.36, -2.72, C.muted, 0.2, 'left'));
    tla.notice = cap(g, '', -c.w / 2 + 0.36, -2.72, C.sub, 0.3, 'left', 700);
    tla.idle = cap(g, '', 0, 0.25, C.muted, 0.34, 'center', 500);
  }

  // ---- 7. phonological output buffer: one bucket per slot, filling toward the criterion ----------------
  const phm = [];
  {
    const g = comps.phm.g, by = -0.4, bh = 1.9;
    for (let s = 0; s < NSLOT; s++) {
      const x = slotX(s);
      const main = new Tile({ w: 0.8, h: bh, size: 0.5, font: 'ipa', color: C.lexical }); main.group.position.set(x - 0.17, by, 0.01); g.add(main.group);
      const rival = new Tile({ w: 0.34, h: bh, size: 0.2, font: 'ipa', color: C.sub, r: 0.07 }); rival.group.position.set(x + 0.44, by, 0.01); g.add(rival.group);
      const crit = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 0.035), flat('ok', 0.8)); crit.position.set(x + 0.02, 0, 0.02); crit.renderOrder = 6; g.add(crit);
      const inLex = new THREE.Mesh(upGeo, flat('lexical')); inLex.position.set(x - 0.42, 0.75, 0.01); inLex.scale.set(0.22, 0.001, 1); g.add(inLex);
      const inSub = new THREE.Mesh(upGeo, flat('sub')); inSub.position.set(x - 0.12, 0.75, 0.01); inSub.scale.set(0.22, 0.001, 1); g.add(inSub);
      const val = makeLabel('', { size: 0.36, font: 'mono', weight: 500, color: C.muted }); val.position.set(x - 0.17, by - bh / 2 - 0.27, 0.01); g.add(val);
      const nm = cap(g, SLOT_NAMES[s], x + 0.42, 0.97, C.muted, 0.3, 'center');
      const vs = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.05), flat('inhib', 0)); vs.position.set(x + 0.2, by + bh / 2 - 0.3, 0.02); g.add(vs);
      addHit(g, 0.8, bh, x - 0.17, by, { unit: { type: 'phoneme', p: s, rank: 0 } });
      addHit(g, 0.34, bh, x + 0.44, by, { unit: { type: 'phoneme', p: s, rank: 1 } });
      phm.push({ main, rival, crit, inLex, inSub, val, nm, vs, top: [0, 0], by, bh });
    }
    phm.critLabel = cap(g, '', slotX(7) + 0.7, 0, C.ok, 0.28, 'left');
    phm.settle = cap(g, '', -comps.phm.w / 2 + 0.36, -comps.phm.h / 2 + 0.3, C.muted, 0.28, 'left', 500);
  }

  // ---- 8. speech + semantics placeholder -------------------------------------------------------------
  const speech = {};
  {
    const g = comps.speech.g;
    speech.text = makeLabel('', { size: 0.8, font: 'ipa', weight: 600 }); speech.text.position.set(0, -0.2, 0.01); g.add(speech.text);
    speech.sub = makeLabel('', { size: 0.3, weight: 500, color: C.muted }); speech.sub.position.set(0, -0.9, 0.01); g.add(speech.sub);
    const s = comps.sem.g, sw = comps.sem.w / 2, sh = comps.sem.h / 2;
    dashes(s, [[-sw, sh], [sw, sh], [sw, -sh], [-sw, -sh], [-sw, sh]], 'muted');
    for (const [t, y] of [['reading via word meaning', 0.05], ['part of the theory', -0.4], ['not built', -0.85]]) { const l = makeLabel(t, { size: 0.3, weight: 600, color: C.muted }); l.position.set(0, y, 0.01); s.add(l); }
    for (const [x1, y1, x2, y2] of [[comps.sem.right, comps.sem.y + 0.9, comps.orth.left, comps.orth.top - 0.62], [comps.sem.right, comps.sem.y - 0.9, comps.phon.left, comps.phon.bottom + 0.32]]) dashes(scene, [[x1, y1], [x2, y2]], 'muted', 0.045, 0.03);
  }

  // ---- pathways between components (Figure 4, Appendix B): arrowhead = excitation, round end = inhibition ----
  const pipes = {}, chips = {};
  const anchor = (id, side, off) => {
    const c = comps[id];
    if (side === 'top') return [new THREE.Vector3(c.x + off, c.top, 0.03), new THREE.Vector3(0, 1, 0)];
    if (side === 'bottom') return [new THREE.Vector3(c.x + off, c.bottom, 0.03), new THREE.Vector3(0, -1, 0)];
    if (side === 'left') return [new THREE.Vector3(c.left, c.y + off, 0.03), new THREE.Vector3(-1, 0, 0)];
    return [new THREE.Vector3(c.right, c.y + off, 0.03), new THREE.Vector3(1, 0, 0)];
  };
  const fmtW = (v, inh) => (inh ? '−' : '+') + num(Math.abs(v), 3).replace(/0+$/, '').replace(/\.$/, '.0');
  // id, from [component, side, offset], to [...], kind, colour, parameter (or text), group it belongs to, title, role
  const PATHS = [
    ['FLe', ['feat', 'bottom', -0.7], ['let', 'top', -0.7], 'exc', 'visual', 'featureLetterExc', 'vis', 'Features → letters (excitation)', 'Each feature excites every letter that has it. Features only send activation forward.'],
    ['FLi', ['feat', 'bottom', 0.7], ['let', 'top', 0.7], 'inh', 'inhib', 'featureLetterInh', 'vis', 'Features → letters (inhibition)', 'Each feature inhibits every letter that lacks it, so only the letter that fits all 14 features rises.'],
    ['LOe', ['let', 'left', 0.5], ['orth', 'top', 3.4], 'exc', 'lexical', 'letterOrthExc', 'lex', 'Letters → orthographic input lexicon (excitation)', 'A letter excites every word that has it in that position. Null letters count: every word is eight letters long.'],
    ['LOi', ['let', 'left', -0.3], ['orth', 'top', 4.0], 'inh', 'inhib', 'letterOrthInh', 'lex', 'Letters → orthographic input lexicon (inhibition)', 'The same letter inhibits every word that does not have it in that position. One wrong letter outweighs seven right ones, so spelling neighbours stay silent unless phonology feeds them.'],
    ['OLe', ['orth', 'top', 4.55], ['let', 'left', -1.1], 'exc', 'lexical', 'orthLetterExc', 'fbO', 'Orthographic input lexicon → letters (feedback)', 'Active words feed excitation back to their own letters. This is one of the feedback connections the feedforward version removes.'],
    ['LG', ['let', 'right', 0.4], ['gbuf', 'top', -1.2], 'exc', 'sub', '@parse', 'sub', 'Letters → graphemic parser', 'Once the first letter passes .21, an attention window moves left to right over the letter units, one position per step. The most active letter in each position is selected and grouped into graphemes.'],
    ['GT', ['gbuf', 'bottom', -1.0], ['tla', 'top', -1.0], 'exc', 'sub', '@full', 'sub', 'Graphemic buffer → sublexical conversion system', 'The buffer is the input layer of the network. A grapheme placed in a slot is fully active (1.0) and stays active, whatever the activation of its letters.'],
    ['PPe', ['phon', 'right', 0.85], ['phm', 'top', -2.2], 'exc', 'lexical', 'phonPhonemeExc', 'lex', 'Phonological output lexicon → output buffer (excitation)', 'An active pronunciation excites each of its phonemes in its onset, vowel and coda slots, all at once.'],
    ['PPi', ['phon', 'right', 0.15], ['phm', 'top', -3.0], 'inh', 'inhib', 'phonPhonemeInh', 'lex', 'Phonological output lexicon → output buffer (inhibition)', 'An active pronunciation weakly inhibits every phoneme it does not contain.'],
    ['PhPe', ['phm', 'top', -3.8], ['phon', 'right', -0.55], 'exc', 'lexical', 'phonemePhonExc', 'fbP', 'Output buffer → phonological output lexicon (feedback, excitation)', 'Phonemes in the buffer, whichever route put them there, excite every pronunciation that contains them in that slot. This is how a pseudohomophone finds its base word.'],
    ['PhPi', ['phm', 'top', -4.6], ['phon', 'right', -1.25], 'inh', 'inhib', 'phonemePhonInh', 'fbP', 'Output buffer → phonological output lexicon (feedback, inhibition)', 'Phonemes in the buffer inhibit every pronunciation that does not contain them in that slot.'],
    ['TP', ['tla', 'left', -1.6], ['phm', 'top', 3.0], 'exc', 'sub', 'tlaExc', 'sub', 'Sublexical conversion system → output buffer', 'Every output node of the network sends its activation × this weight to the same phoneme in the buffer, on every cycle. It adds to whatever the lexical route is sending.'],
  ];
  // weight chips: curved pathways get their chip beside the end where the pathway still runs level, outside every group frame
  const CHIP_AT = { LOe: 'a-left', LOi: 'a-left', OLe: 'b-left', LG: 'a-right', PPe: 'a-right', PPi: 'a-right', PhPe: 'b-right', PhPi: 'b-right', TP: 'a-left' };
  for (const [id, from, to, kind, color, param, group, title, role] of PATHS) {
    const [a, da] = anchor(...from), [b, db] = anchor(...to);
    const k = Math.max(0.9, 0.45 * Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
    const p = new Pipe(scene, { kind, color, radius: 0.055 });
    p.setEnds(a, b, da.clone().multiplyScalar(k).setZ(0.35), db.clone().multiplyScalar(k).setZ(0.35));
    p.group = group; p.param = param; p.inh = kind === 'inh'; p.info = { title, role }; pipes[id] = p;
    const at = CHIP_AT[id], chip = makeLabel('', { size: param[0] === '@' ? 0.32 : 0.36, font: 'mono', weight: 600, color: C[color], align: at && at.endsWith('left') ? 'right' : 'left' });
    p.point(0.5, V); const horiz = Math.abs(b.y - a.y) < 0.2;
    if (at) { const e = at[0] === 'a' ? a : b; chip.position.set(e.x + (at.endsWith('left') ? -0.48 : 0.48), e.y + 0.27, 0.45); }
    else chip.position.set(horiz ? Math.min(a.x, b.x) + 0.16 : V.x + 0.2, horiz ? V.y + 0.36 : V.y, 0.45); scene.add(chip); chips[id] = chip;
    addHit(scene, Math.abs(b.x - a.x) + 0.6, Math.abs(b.y - a.y) + 0.5, (a.x + b.x) / 2, (a.y + b.y) / 2, { pipe: id }, 0.2);
  }
  { // output buffer → speech
    const p = new Pipe(scene, { kind: 'exc', color: 'ok', radius: 0.055 });
    const [a] = anchor('phm', 'right', 0), [b] = anchor('speech', 'left', 0);
    p.setEnds(a, b, new THREE.Vector3(0.7, 0, 0.1), new THREE.Vector3(-0.7, 0, 0.1)); p.info = { title: 'Output buffer → speech', role: 'When the buffer has settled, the most active phoneme of each slot is read out, onset to coda.' }; pipes.PhS = p;
  }
  // one-to-one links between a spelling and its pronunciation, both ways, drawn on the outer side of the two lexicons
  const links = [];
  for (let i = 0; i < NROW + 2; i++) links.push({ up: new Pipe(scene, { kind: 'exc', color: 'lexical', radius: 0.036 }), down: new Pipe(scene, { kind: 'exc', color: 'lexical', radius: 0.036 }) });
  const lexHi = comps.orth.y > comps.phon.y ? comps.orth : comps.phon, lexLo = lexHi === comps.orth ? comps.phon : comps.orth, lexGap = (lexHi.bottom + lexLo.top) / 2;
  const linkChipU = makeLabel('', { size: 0.3, font: 'mono', weight: 600, color: C.lexical, align: 'left' }); linkChipU.position.set(comps.orth.left + 0.4, lexGap, 0.45); scene.add(linkChipU);
  const linkChipD = makeLabel('', { size: 0.3, font: 'mono', weight: 600, color: C.lexical, align: 'left' }); linkChipD.position.set(comps.orth.left + 4.6, lexGap, 0.45); scene.add(linkChipD);
  addHit(scene, 2.6, lexHi.top - lexLo.bottom, comps.orth.left - 1.2, (lexHi.top + lexLo.bottom) / 2, { pipe: 'OP' }, 0.2);
  pipes.OP = { info: { title: 'Orthographic ↔ phonological output lexicon', role: 'Each spelling is linked to its pronunciation by excitation in both directions, with no inhibition between the two levels. Homophones share one pronunciation unit. The downward link is feedback, and the feedforward version removes it.' } };

  scene.traverse(o => { if ((o.isMesh || o.isLine) && o.renderOrder === 0) o.renderOrder = 3; });

  // ---- per-run static setup ---------------------------------------------------------------------------
  let run = null, word = '', P = null;
  const cut = { lex: false, sub: false, fbO: false, fbP: false, vis: false };
  function setRun(r, w, opts) {
    run = r; word = w; P = opts.params;
    cut.lex = !opts.lexicalRoute; cut.sub = !opts.sublexicalRoute; cut.fbO = !opts.lexicalRoute || !P.orthLetterExc; cut.fbP = !opts.lexicalRoute;
    for (const id in chips) {
      const p = pipes[id];
      chips[id].setText(p.param === '@parse' ? (opts.parallel ? 'all letters at once' : `1 letter / ${P.parseInterval} cyc.`) : p.param === '@full' ? 'fully active · 1.0' : fmtW(P[p.param], p.inh));
      p.zero = p.param[0] !== '@' && !P[p.param];
    }
    linkChipU.setText('spelling → sound ' + fmtW(P.orthPhonExc, false)); linkChipD.setText('sound → spelling ' + fmtW(P.phonOrthExc, false));
    for (let p = 0; p < NPOS; p++) feat.print[p].setText(p < w.length ? w[p] : '');
    for (const [lex, list] of [[orthLex, r.cands.orth], [phonLex, r.cands.phon]]) {
      lex.cands = list;
      lex.sub.setText(lex.kind === 'orth' ? `${model.W.toLocaleString()} spellings · top ${list.length} shown` : `${model.U.toLocaleString()} pronunciations · top ${list.length} shown`);
      lex.mLabel.setText(`competition: every unit inhibits every other (−${num(lex.kind === 'orth' ? P.orthOrthInh : P.phonPhonInh)})`);
      lex.rows.forEach((row, j) => {
        const u = list[j]; row.unit = u === undefined ? -1 : u; row.g.visible = u !== undefined; if (u === undefined) return;
        row.y = lex.rowY(j);
        row.cells.forEach((cell, k) => {
          if (lex.kind === 'orth') { const len = Math.max(model.orthWords[u].length, w.length); cell.group.visible = k < len; if (k < len) cell.label.setText(k < model.orthWords[u].length ? model.orthWords[u][k] : '·'); }
          else { const f = model.phonSlot[u * NSLOT + k]; cell.group.visible = true; cell.label.setText(f === NONE ? '·' : ipa(model.phonemes[f])); }
        });
      });
    }
    gb.key = null; tla.key = null;
  }

  // ---- per-frame update ------------------------------------------------------------------------------
  let selected = null, hovered = null, lodOn = null;
  const mixCol = (a, b, t) => TMP.copy(a).lerp(b, Math.min(1, Math.max(0, t)));
  const cVisual = col('visual'), cLex = col('lexical'), cSub = col('sub'), cInh = col('inhib'), cOk = col('ok'), cLine = col('line'), cMuted = col('muted'), cFaint = col('faint'), cText = col('text'), cBg = col('bg'), cPanel = col('panel');
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S3 = new THREE.Vector3(), P3 = new THREE.Vector3(), ZAX = new THREE.Vector3(0, 0, 1);

  function update(view, dt) {
    if (!run) return;
    const { t, cyc, frac, buf, cur, opts, sim, time, cps } = view;
    const crit = P.criterion, clamped = t >= 1, ps = cur.ps, subOn = opts.sublexicalRoute;
    const beadMix = 1 - smooth(3.5, 7, cps), flowMix = smooth(2.5, 6, cps);
    const named = sim.result.named && t >= sim.result.cycle;

    // 1. features: cyan = feature on, violet = feature off
    const fkey = word + clamped;
    if (fkey !== feat.key) {
      feat.key = fkey;
      for (let p = 0; p < NPOS; p++) {
        const fv = model.letterFeat[sim.inputLetters[p]];
        feat.print[p].setOpacity(clamped ? 1 : 0.3);
        for (let f = 0; f < NFEAT; f++) feat.mesh.setColorAt(p * NFEAT + f, !clamped ? TMP.copy(cFaint).multiplyScalar(0.7) : fv[f] === 1 ? cVisual : TMP.copy(cInh).multiplyScalar(0.55));
      }
      feat.mesh.instanceColor.needsUpdate = true;
    }
    // 2. letters, the .21 threshold and the attention window
    let letMean = 0;
    const nShow = Math.max(1, word.length);
    for (let p = 0; p < NPOS; p++) {
      const L = letters[p], [b, a0] = argmax(buf.letters, p * NLET, NLET); L.top = b;
      if (p < nShow) letMean += a0 / nShow;
      L.main.label.setText(a0 > 0.003 ? letterSym(b) : ''); L.main.set(a0, cVisual);
      L.main.label.setColor(b === 26 ? cMuted : cText);
      L.main.box.setStroke(mixCol(cLine, cVisual, a0 * 1.5));
      L.tick.visible = subOn && p <= word.length && p < NPOS; L.tick.material.opacity = a0 > P.letterThreshold ? 1 : 0.45;
    }
    win.thr.setOpacity(subOn ? 1 : 0); win.thr.setText(num(P.letterThreshold));
    const wOn = subOn && ps.started && ps.window && !named;
    win.on = damp(win.on, wOn ? 1 : 0, dt, 0.12);
    if (ps.started && ps.window) {
      const [lo, hi] = ps.parallel ? [0, Math.max(0, ps.letters.length - 1)] : ps.window;
      const tx = (slotX(lo) + slotX(hi)) / 2, tw = slotX(hi) - slotX(lo) + 1.22;
      win.x = win.on < 0.05 ? tx : damp(win.x, tx, dt, 0.09); win.w = win.on < 0.05 ? tw : damp(win.w, tw, dt, 0.09);
    }
    const fh = 1.46, th = 0.05;
    win.g.position.x = win.x; win.g.visible = win.on > 0.02;
    win.sides[0].position.set(0, fh / 2, 0); win.sides[0].scale.set(win.w, th, 1); win.sides[1].position.set(0, -fh / 2, 0); win.sides[1].scale.set(win.w, th, 1);
    win.sides[2].position.set(-win.w / 2, 0, 0); win.sides[2].scale.set(th, fh, 1); win.sides[3].position.set(win.w / 2, 0, 0); win.sides[3].scale.set(th, fh, 1);
    for (const sd of win.sides) sd.material.opacity = win.on;
    const waiting = wOn && !ps.done && ps.nextAt != null;
    const prog = waiting ? Math.min(1, Math.max(0, (t - ps.stepAt) / Math.max(1, ps.nextAt - ps.stepAt))) : 0;
    win.cd.visible = win.cdBg.visible = waiting;
    win.cdBg.position.set(win.x - win.w / 2, LY - fh / 2 - 0.14, 0.02); win.cdBg.scale.set(win.w, 0.07, 1);
    win.cd.position.set(win.x - win.w / 2, LY - fh / 2 - 0.14, 0.024); win.cd.scale.set(Math.max(0.001, prog * win.w), 0.07, 1);
    win.label.setText(!subOn || !ps.started || named ? '' : ps.parallel ? 'no serial window: every letter taken at once' : ps.done ? 'attention window · end of the string' : 'attention window · 3 letters wide');
    win.label.position.x = win.x - win.w / 2; win.label.position.y = LY - fh / 2 - 0.42;

    // 3 & 4. lexicons and the one-to-one links between them
    const actOrth = updateLexicon(orthLex, buf.orth, buf, dt, view), actPhon = updateLexicon(phonLex, buf.phon, buf, dt, view);
    let li = 0;
    orthLex.rows.forEach(ro => {
      if (ro.unit < 0) return;
      for (const u of model.o2p[ro.unit]) {
        const j = phonLex.cands.indexOf(u); if (j < 0 || li >= links.length) continue;
        const rp = phonLex.rows[j], lk = links[li], x = comps.orth.left, ay = comps.orth.y + ro.y, by = comps.phon.y + rp.y, bulge = 0.9 + 0.18 * li;
        lk.up.setEnds(new THREE.Vector3(x, ay + 0.12, 0.03), new THREE.Vector3(x, by - 0.12, 0.03), new THREE.Vector3(-bulge, 0, 0.25), new THREE.Vector3(-bulge, 0, 0.25));
        lk.down.setEnds(new THREE.Vector3(x, by + 0.12, 0.03), new THREE.Vector3(x, ay - 0.12, 0.03), new THREE.Vector3(-bulge - 0.5, 0, 0.25), new THREE.Vector3(-bulge - 0.5, 0, 0.25));
        lk.up.setVisible(true); lk.down.setVisible(true);
        lk.up.update(cut.lex ? 0 : vis(buf.orth[ro.unit]), frac, beadMix, flowMix, time, { cut: cut.lex });
        lk.down.update(cut.lex || !P.phonOrthExc ? 0 : vis(buf.phon[u]), frac, beadMix, flowMix, time, { cut: cut.lex || !P.phonOrthExc });
        li++;
      }
    });
    for (; li < links.length; li++) { links[li].up.setVisible(false); links[li].down.setVisible(false); }
    linkChipD.setOpacity(P.phonOrthExc && !cut.lex ? 1 : 0.35); linkChipU.setOpacity(cut.lex ? 0.35 : 1);

    // 5 & 6. the sublexical route
    updateBuffer(view, dt, named); updateTLA(view, dt, named);

    // 7. output buffer
    let phmMean = 0, nSets = 0;
    for (let s = 0; s < NSLOT; s++) {
      const B = phm[s], top = topK(buf.phonemes, s * NPH, NPH, 2); B.top = top;
      const a0 = buf.phonemes[s * NPH + top[0]], a1 = buf.phonemes[s * NPH + top[1]];
      const lx = Math.max(0, buf.lexIn[s * NPH + top[0]]), gx = buf.tlaIn[s * NPH + top[0]], sum = lx + gx;
      const src = sum > 1e-5 ? TMP.copy(cLex).lerp(cSub, gx / sum) : TMP.copy(cMuted);
      B.main.set(a0, src); B.main.label.setText(a0 > 0.004 ? phonSym(top[0]) : ''); B.main.label.setColor(cText);
      B.main.box.setStroke(a0 > crit ? cOk : mixCol(cLine, cText, a0));
      const showR = a1 > 0.03;
      B.rival.group.visible = showR;
      if (showR) { const l1 = Math.max(0, buf.lexIn[s * NPH + top[1]]), g1 = buf.tlaIn[s * NPH + top[1]], s1 = l1 + g1; B.rival.set(a1, s1 > 1e-5 ? TMP.copy(cLex).lerp(cSub, g1 / s1) : TMP.copy(cInh)); B.rival.label.setText(phonSym(top[1])); B.rival.label.position.y = -B.bh / 2 + 0.22 + a1 * (B.bh - 0.1); }
      B.vs.material.opacity = showR ? Math.min(1, a1 * 3) : 0;
      B.crit.position.y = B.by - B.bh / 2 + 0.055 + crit * (B.bh - 0.11);
      B.crit.material.opacity = a0 > crit ? 1 : 0.55;
      B.inLex.scale.y = Math.max(0.001, Math.min(0.6, lx * 4.5)); B.inSub.scale.y = Math.max(0.001, Math.min(0.6, gx * 6.5));
      B.val.setText(a0 > 0.004 ? num(a0) : ''); B.val.setColor(a0 > crit ? cOk : cMuted);
      B.nm.setColor(a0 > 0.004 ? cText : cMuted);
      if (a0 > 0.004) { phmMean += a0; nSets++; }
    }
    phm.critLabel.position.y = phm[0].crit.position.y; phm.critLabel.setText(num(crit));
    const nm = cur.naming;
    if (!nm || cyc === 0) { phm.settle.setText('settling rule: waiting for a phoneme to pass the criterion'); phm.settle.setColor(cMuted); }
    else if (named) { phm.settle.setText(`settled at cycle ${sim.result.cycle}: nothing below the line is still moving`); phm.settle.setColor(cOk); }
    else if (!nm.any) { phm.settle.setText(`settling rule: no phoneme above ${num(crit)} yet`); phm.settle.setColor(cMuted); }
    else { phm.settle.setText(`not settled: ${SLOT_NAMES[Math.max(0, nm.moving)]} still changing by ${num(nm.settle, 4)} per cycle (stops below ${num(P.settle, 4)})`); phm.settle.setColor(cText); }
    // 8. speech
    if (named) { speech.text.setText('/' + ipaStr(sim.result.pronunciation) + '/'); speech.text.setColor(cOk); speech.sub.setText(`named at cycle ${sim.result.cycle}`); }
    else {
      let s = ''; if (nm) for (let k = 0; k < NSLOT; k++) if (nm.top[k].act > 0.05 && nm.top[k].idx >= 0) s += phonSym(nm.top[k].idx);
      speech.text.setText(s ? '/' + s + '…/' : '…'); speech.text.setColor(cMuted);
      speech.sub.setText(cyc === 0 ? 'waiting for input' : !sim.result.named && cyc >= view.N ? `no response in ${view.N} cycles` : s ? 'leading so far · not yet named' : 'not yet named');
    }

    // pathways: one pulse per cycle while slow, a stream when fast
    const c = Math.min(cyc, view.N), sig = run.sig;
    for (const id in sig) {
      const p = pipes[id]; if (!p || !p.update) continue;
      const isCut = cut[p.group] || p.zero;
      p.update(isCut ? 0 : sig[id][c], frac, beadMix, flowMix, time, { cut: isCut });
      if (chips[id]) chips[id].setOpacity(isCut ? 0.35 : 0.55 + 0.45 * Math.min(1, sig[id][c] * 2));
    }
    pipes.PhS.update(named ? 1 : 0, (time * 0.7) % 1, 1, 0, time);

    // component frames: glow with activity, blink when a pulse lands
    const tlaAct = ps.started && subOn ? 0.45 + 0.55 * Math.min(1, ps.letters.length / Math.max(1, word.length)) : 0;
    const acts = { feat: clamped ? 0.8 : 0, let: letMean, orth: actOrth, phon: actPhon, gbuf: tlaAct, tla: tlaAct, phm: nSets ? phmMean / nSets : 0, speech: named ? 1 : 0, sem: 0 };
    const land = Math.exp(-frac / 0.28) * beadMix, prev = Math.max(0, c - 1);
    const arriving = { let: Math.max(sig.FLe[prev], sig.OLe[prev]), orth: sig.LOe[prev], phon: Math.max(run.sigOP[prev], sig.PhPe[prev]), gbuf: sig.LG[prev], tla: sig.GT[prev], phm: Math.max(sig.PPe[prev], sig.TP[prev]), feat: c === 1 ? 1 : 0 };
    for (const id in comps) {
      const cm = comps[id]; if (cm.ghost) continue;
      cm.act = damp(cm.act, acts[id] || 0, dt, 0.15);
      const pulse = (arriving[id] || 0) * land * 0.6;
      cm.hov = damp(cm.hov || 0, hovered === id ? 1 : 0, dt, 0.08);
      TMP.copy(cLine).lerp(cm.colorC, Math.min(1, cm.act * 1.1 + 0.08 * (cm.act > 0.001 ? 1 : 0))).lerp(WHITE, Math.min(0.85, pulse + (selected === id ? 0.45 : 0) + cm.hov * 0.35));
      cm.box.setStroke(TMP);
      const on = run.onsets[id];
      if (on) { const pre = id === 'phm' ? 'input @' : 'input from cycle ', act = id === 'phm' ? ' · active @' : ' · active from '; cm.badge.setText(on.off ? 'switched off' : cyc >= on.active && on.active > 0 ? `${pre}${on.input}${act}${on.active}` : cyc >= on.input && on.input > 0 ? `${pre}${on.input} · not yet active` : ''); }
    }
    comps.feat.badge.setText(clamped ? 'switched on at cycle 1' : '');
    // the parser's clock
    const gbB = comps.gbuf.badge, T0 = run.T0;
    if (!subOn) { gbB.setText('route switched off'); gbB.setColor(cMuted); }
    else if (!ps.started) { gbB.setText(T0 ? `waiting for letter 1 to pass ${num(P.letterThreshold)}` : 'waiting for the first letter'); gbB.setColor(cSub); }
    else if (named && !ps.done) { gbB.setText(`stopped at cycle ${sim.result.cycle} · ${ps.letters.length} of ${word.length} letters parsed`); gbB.setColor(cOk); }
    else if (ps.done) { gbB.setText(ps.parallel ? `all ${ps.letters.length} letters parsed at cycle ${ps.T0}` : `whole string parsed · started at cycle ${ps.T0}`); gbB.setColor(cSub); }
    else { gbB.setText(`letter ${ps.letters.length} of ${word.length} · next in ${Math.max(1, ps.nextAt - cyc)} cycles`); gbB.setColor(cSub); }
    comps.tla.badge.setText(!subOn ? 'route switched off' : ps.started ? `× ${num(P.tlaExc, 3)} to the buffer` : 'two layers');

    const ppu = vp.pixelsPerUnit();
    const want = lodOn === null ? ppu > 38 : lodOn ? ppu > 34 : ppu > 38;
    if (want !== lodOn) { lodOn = want; for (const l of detail) l.visible = want; }
    vp.tick(dt);
  }

  function updateLexicon(lex, act, buf, dt, view) {
    const { rows, cands, kind } = lex; if (!cands.length) return 0;
    const order = cands.map((u, j) => j).sort((a, b) => (act[cands[b]] - act[cands[a]]) || a - b);
    let best = 0;
    const tops = [];
    for (let k = 0; k < NPOS; k++) tops.push(kind === 'orth' ? argmax(buf.letters, k * NLET, NLET) : argmax(buf.phonemes, k * NPH, NPH));
    order.forEach((j, rank) => {
      const row = rows[j], u = cands[j], a = act[u]; best = Math.max(best, a);
      row.y = damp(row.y, lex.rowY(rank), dt, 0.18); row.g.position.y = row.y;
      row.cells.forEach((cell, k) => {
        if (!cell.group.visible) return;
        const mine = kind === 'orth' ? model.orthLet[u * NPOS + k] : model.phonSlot[u * NSLOT + k];
        const [tl, tv] = tops[k], match = tl === mine && tv > 0;
        cell.set(Math.min(1, tv * 1.15), match ? cLex : cInh);
        cell.box.setStroke(tv > 0.02 ? mixCol(cLine, match ? cLex : cInh, 0.35 + tv) : cLine);
        cell.label.setColor(tv > 0.5 && match ? cBg : mine === NONE && kind === 'phon' ? cMuted : cText);
      });
      row.bar.scale.x = Math.max(0.001, a * 2.2); row.bar.material.color.copy(rank === 0 && a > 0.01 ? cLex : mixCol(cMuted, cLex, 0.55));
      row.val.setText(a > 0.0005 ? num(a) : '0'); row.val.setColor(rank === 0 && a > 0.01 ? cText : cMuted);
      row.mark.material.opacity = view.selUnit && view.selUnit.type === kind && view.selUnit.id === u ? 1 : 0;
    });
    lex.mBar.scale.x = Math.max(0.001, Math.min(1, view.sums[kind] * (kind === 'orth' ? P.orthOrthInh : P.phonPhonInh) * 6) * 1.9);
    return best;
  }

  function updateBuffer(view, dt, named) {
    const { buf, cur, opts } = view, ps = cur.ps, on = opts.sublexicalRoute, parse = ps.parse, n = ps.letters.length;
    const key = (on ? '1' : '0') + ps.letters + '|' + ps.done + '|' + word;
    if (key !== gb.key) {
      gb.key = key;
      for (let s = 0; s < NSLOT; s++) {
        const node = parse.slots[s], t = gb.slots[s], txt = graphSym(node);
        t.label.setText(txt); t.label.setScale(txt.length > 2 ? 0.78 : 1);
        t.set(node >= 0 && on ? 1 : 0, cSub); t.box.setStroke(node >= 0 && on ? cSub : cLine);
        gb.names[s].setColor(node >= 0 && on ? cText : cMuted);
      }
      for (let i = 0; i < NPOS; i++) {
        const gr = parse.graphemes[i], br = gb.brackets[i], cn = gb.conn[i];
        if (!gr || !on) { br.visible = false; cn.visible = false; continue; }
        const x0 = lX(gr.from), x1 = lX(gr.to), xc = (x0 + x1) / 2, placed = gr.slot >= 0;
        br.visible = true; br.position.x = xc; br.scale.set(x1 - x0 + 0.86, 0.08, 1); br.material.color.copy(placed ? cSub : cInh);
        cn.visible = placed;
        if (placed) { const a = cn.geometry.attributes.position; a.setXYZ(0, xc, gb.brY - 0.06, 0.01); a.setXYZ(1, gX(gr.slot), gb.slotY + 0.5, 0.01); a.needsUpdate = true; cn.material.color.copy(gr.trained ? cSub : cInh); }
      }
      const lost = on ? parse.unplaced.map(g => g.text) : [];
      gb.lost.setText(lost.length ? `no slot left for “${lost.join('”, “')}”` : '');
    }
    for (let p = 0; p < NPOS; p++) {
      const tile = gb.lets[p], has = on && p < n, ch = p < word.length ? word[p] : '';
      tile.group.visible = p < Math.max(1, word.length);
      tile.label.setText(has ? ps.letters[p] : ch); tile.label.setOpacity(!ch ? 0 : has ? 1 : 0.22);
      const [, tv] = argmax(buf.letters, p * NLET, NLET);
      tile.set(has ? 1 : 0, mixCol(cPanel, cVisual, 0.55)); tile.box.setStroke(has ? (ps.window && p >= ps.window[0] && p <= ps.window[1] && !ps.done ? cSub : cVisual) : cLine);
      tile.label.setColor(has ? cText : cMuted);
      const s = damp(tile.group.scale.x, has ? 1 : 0.9, dt, 0.1); tile.group.scale.setScalar(s);
      void tv;
    }
    const cutShort = named && on && !ps.done && n < word.length;
    gb.note.setText(cutShort ? `“${word.slice(n)}” never reached: the word was named first` : ''); gb.note.position.x = lX(n) - 0.43;     // under the letters it never reached
    gb.lost.position.x = lX(Math.max(1, word.length) - 1) + 0.7;
  }

  function updateTLA(view, dt, named) {
    const { t, cur, opts } = view, ps = cur.ps, on = opts.sublexicalRoute, out = ps.tla, parse = ps.parse;
    const key = (on ? '1' : '0') + ps.letters + '|' + word;
    if (key !== tla.key) {
      tla.key = key; tla.list = []; let n = 0;
      const cand = [];
      for (let s = 0; s < NSLOT; s++) {
        const node = parse.slots[s], tin = tla.ins[s], has = on && node >= 0, trained = has && !!model.wRows[s * model.NG + node];
        tin.label.setText(has ? graphSym(node) : ''); tin.label.setScale(has && graphSym(node).length > 2 ? 0.8 : 1);
        tin.set(has ? 1 : 0, trained ? cSub : cInh); tin.box.setStroke(has ? (trained ? cSub : cInh) : cLine); tin.trained = trained;
        const top = on && ps.started ? topK(out, s * NPH, NPH, NCAND).filter(f => out[s * NPH + f] > 0) : [];
        cand.push(top);
        for (let r = 0; r < NCAND; r++) {
          const tile = tla.cands[s][r], v = tla.vals[s][r], f = top[r];
          tile.group.visible = f !== undefined; if (f === undefined) { v.setText(''); continue; }
          const a = out[s * NPH + f];
          tile.label.setText(ipa(model.phonemes[f])); tile.set(a, cSub); tile.box.setStroke(r === 0 ? cSub : mixCol(cLine, cSub, 0.4));
          v.setText(num(a)); v.setColor(r === 0 ? cText : cMuted);
        }
      }
      // the learned connections that produce these outputs: from every active input node to every candidate shown
      for (let s = 0; s < NSLOT && on; s++) for (let r = 0; r < cand[s].length; r++) {
        const oi = s * NPH + cand[s][r];
        for (let j = 0; j < NSLOT; j++) {
          const node = parse.slots[j]; if (node < 0) continue;
          const row = model.wRows[j * model.NG + node]; if (!row) continue;
          let w = 0; for (let k = 0; k < row.o.length; k++) if (row.o[k] === oi) { w = row.w[k]; break; }
          if (Math.abs(w) < 0.25 || n >= MAXLINES) continue;
          const ax = gX(j), ay = IN_Y - 0.39, bx = gX(s) - 0.68, by = candY(r), len = Math.hypot(bx - ax, by - ay), mag = Math.min(1, Math.abs(w) / 3);
          P3.set(ax, ay, 0); Q.setFromAxisAngle(ZAX, Math.atan2(by - ay, bx - ax)); S3.set(len, 0.018 + 0.075 * mag, 1);
          tla.mesh.setMatrixAt(n, M4.compose(P3, Q, S3));
          tla.mesh.setColorAt(n, TMP.copy(cPanel).lerp(w > 0 ? cSub : cInh, 0.3 + 0.7 * mag));
          tla.list.push({ ax, ay, bx, by, w, from: j, node, to: s, ph: cand[s][r], rank: r }); n++;
        }
      }
      tla.mesh.count = n; tla.mesh.instanceMatrix.needsUpdate = true; if (tla.mesh.instanceColor) tla.mesh.instanceColor.needsUpdate = true;
      tla.cand = cand;
      tla.idle.setText(!on ? 'switched off: no assembled phonology' : !ps.started ? 'no grapheme in the buffer yet' : n === 0 && !cand.some(c => c.length) ? 'these graphemes were never trained in these slots: no output' : '');
    }
    // notice: a context-driven change, or a revised grapheme
    let nt = null; for (const x of run.notices) if (x.t <= view.cyc) nt = x;
    const age = nt ? t - nt.t : 99;
    const showN = nt && age < 15 && on;
    if (showN) { tla.notice.setText(nt.text); tla.notice.setOpacity(Math.min(1, (15 - age) / 4)); } else tla.notice.setOpacity(0);
    tla.outCap.setOpacity(showN ? 0 : 1);        // the notice takes the caption's place while it shows
    void dt; void named;
  }

  // ---- camera, picking --------------------------------------------------------------------------------
  function bounds(id) {
    if (id && comps[id]) { const c = comps[id]; return [c.left - 0.8, c.right + 0.8, c.bottom - 0.8, c.top + 0.8]; }
    let b = [1e9, -1e9, 1e9, -1e9];
    for (const c of Object.values(comps)) b = [Math.min(b[0], c.left), Math.max(b[1], c.right), Math.min(b[2], c.bottom), Math.max(b[3], c.top)];
    for (const G of Object.values(groups)) b = [Math.min(b[0], G.x0), Math.max(b[1], G.x1), Math.min(b[2], G.y0), Math.max(b[3], G.y1)];
    return [b[0] - 0.4, b[1] + 0.4, b[2] - 0.4, b[3] + 0.4];
  }
  function focus(id, instant = false) { selected = id || null; vp.frame(bounds(id), instant); }
  function pick(clientX, clientY) {
    const hs = vp.pick(clientX, clientY, hits);
    const u = hs.find(h => h.object.userData.unit), p = hs.find(h => h.object.userData.pipe), c = hs.find(h => h.object.userData.component), gh = hs.find(h => h.object.userData.group);
    const res = { unit: u ? u.object.userData.unit : null, pipe: p ? p.object.userData.pipe : null, component: c ? c.object.userData.component : null, group: gh ? gh.object.userData.group : null, conn: null };
    if (res.component === 'tla' && !res.unit && tla.list.length) {      // a learned connection under the pointer?
      const wp = vp.worldAt(clientX, clientY);
      if (wp) {
        const x = wp.x - comps.tla.x, y = wp.y - comps.tla.y; let best = null, bd = 0.13;
        for (const l of tla.list) {
          const dx = l.bx - l.ax, dy = l.by - l.ay, k = Math.min(1, Math.max(0, ((x - l.ax) * dx + (y - l.ay) * dy) / (dx * dx + dy * dy)));
          const d = Math.hypot(x - (l.ax + k * dx), y - (l.ay + k * dy)); if (d < bd) { bd = d; best = l; }
        }
        res.conn = best;
      }
    }
    return res;
  }
  // resolve a picked unit to the model unit it currently shows
  function resolve(u) {
    if (!u) return null;
    if (u.type === 'letter') return { type: 'letter', p: u.p, id: letters[u.p].top };
    if (u.type === 'phoneme') return { type: 'phoneme', p: u.p, id: phm[u.p].top[u.rank] };
    if (u.type === 'orth') return orthLex.rows[u.row].unit < 0 ? null : { type: 'orth', id: orthLex.rows[u.row].unit };
    if (u.type === 'phon') return phonLex.rows[u.row].unit < 0 ? null : { type: 'phon', id: phonLex.rows[u.row].unit };
    if (u.type === 'tla') { const f = tla.cand && tla.cand[u.s][u.rank]; return f === undefined ? null : { type: 'tla', s: u.s, id: f }; }
    return { ...u };
  }
  return { renderer: vp.renderer, scene, camera: vp.camera, controls: vp.controls, comps, pipes, setRun, update, render: vp.render, resize: vp.resize, focus, pick, resolve, isFlying: vp.isFlying, getSelected: () => selected, setHover: id => { hovered = id; } };
}
