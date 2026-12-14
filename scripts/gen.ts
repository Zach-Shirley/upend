// Level design helper: simulated annealing over small grids, scored by the real BFS solver.
// Usage: npx vite-node scripts/gen.ts -- <mode> <w> <h> <targetPar> <maxTiles> <seed> [iters]
// mode: plain | fragile | soft | heavy | two | split | mix
// Prints the best LevelDef as JSON. Output is a starting point; levels are curated by hand in src/levels.ts.
import { parseLevel, solve, step, initialState, stateKey, blockCells, DIRS, type LevelDef, type State } from '../src/engine';

const [mode, W, H, TARGET, MAXT, SEED, ITERS] = [
  process.argv[2] ?? 'plain', +(process.argv[3] ?? 10), +(process.argv[4] ?? 6), +(process.argv[5] ?? 12),
  +(process.argv[6] ?? 30), +(process.argv[7] ?? 1), +(process.argv[8] ?? 4000),
];

let seed = SEED * 2654435761 >>> 0;
const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
const ri = (n: number) => Math.floor(rnd() * n);

type G = { g: string[][]; sw: { x: number; y: number; heavy: boolean; group: number }[]; sp?: { x: number; y: number; a: [number, number]; b: [number, number] }; pt?: { a: [number, number]; b: [number, number] } };

function toDef(G: G): LevelDef {
  const map = G.g.map(r => r.map(c => (c === 'c' ? 'b' : c)).join(''));
  const groups: [number, number][][] = [[], []];
  G.g.forEach((r, y) => r.forEach((c, x) => { if (c === 'b') groups[0].push([x, y]); if (c === 'c') groups[1].push([x, y]); }));
  const def: LevelDef = { name: 'gen', map };
  if (G.sw.length) {
    def.switches = G.sw.map(s => ({ at: [s.x, s.y], group: s.group }));
    def.bridges = groups.slice(0, Math.max(...G.sw.map(s => s.group)) + 1).map(cells => ({ cells }));
  }
  if (G.sp) def.splits = [{ at: [G.sp.x, G.sp.y], a: G.sp.a, b: G.sp.b }];
  if (G.pt) def.portals = [{ a: G.pt.a, b: G.pt.b }];
  return def;
}

const isFloorish = (c: string) => c === 'o' || c === 'F' || c === 'I';
const SLIDES = +(process.env.SLIDES ?? 4);

function score(G: G): { s: number; par: number } {
  let def: LevelDef;
  try { def = toDef(G); parseLevel(def); } catch { return { s: -1e9, par: 0 }; }
  const L = parseLevel(def);
  const sol = solve(L, 400000);
  if (!sol) return { s: -1e9, par: 0 };
  const par = sol.moves;
  const tiles = G.g.flat().filter(c => c !== '.').length;
  let s = TARGET >= 99 ? par : -Math.abs(par - TARGET) * 3;
  s -= Math.max(0, tiles - MAXT) * 2 + tiles * 0.05;
  const map = def.map;
  if (mode === 'fragile' || mode === 'mix' || mode === 'warpglass') {
    const nf = G.g.flat().filter(c => c === 'F').length;
    if (nf < 3) s -= 10;
    const easy = solve(parseLevel({ ...def, map: map.map(r => r.replace(/F/g, 'o')) }), 400000);
    if (easy) s += Math.min(8, (par - easy.moves) * 1.5);
  }
  if (mode === 'ice') {
    // ice must matter: as plain floor the level is unsolvable or a different length, and the best route slides
    const ni = G.g.flat().filter(c => c === 'I').length;
    if (ni < 3) s -= 10;
    const plain = solve(parseLevel({ ...def, map: map.map(r => r.replace(/I/g, 'o')) }), 400000);
    if (plain && Math.abs(plain.moves - par) < 2) s -= 30;
    let st = initialState(L), slides = 0;
    for (const m of sol.path) { const r = step(L, st, m.dir); if (r.slid) slides += r.slid.length; st = r.state; }
    s += Math.min(SLIDES, slides) * 2 - (slides < 1 ? 30 : 0);
  }
  if (G.sw.length) {
    // bridges must matter: with bridge cells removed the goal is unreachable
    const nob = G.g.map(r => r.map(c => (c === 'b' || c === 'c' ? '.' : c)));
    const L2 = { ...def, map: nob.map(r => r.join('')), switches: undefined, bridges: undefined };
    L2.map = L2.map.map((r, y) => r.split('').map((c, x) => (G.sw.some(q => q.x === x && q.y === y) ? 'o' : c)).join(''));
    try { if (solve(parseLevel(L2), 400000)) s -= 30; } catch { s -= 30; }
    const nb = G.g.flat().filter(c => c === 'b' || c === 'c').length;
    if (nb < 1 || nb > 4) s -= 20;
  }
  if (G.pt) {
    // portals must matter: as plain floor the level is unsolvable or clearly longer
    const plain = solve(parseLevel({ ...def, map: map.map(r => r.replace(/P/g, 'o')), portals: undefined }), 400000);
    if (plain && plain.moves <= par + 3) s -= 30;
    const da = Math.abs(G.pt.a[0] - G.pt.b[0]) + Math.abs(G.pt.a[1] - G.pt.b[1]);
    if (da < 4) s -= 10;
  }
  if (G.sp) {
    const L3 = { ...def, map: map.map(r => r.replace('T', 'o')), splits: undefined };
    try { if (solve(parseLevel(L3), 400000)) s -= 30; } catch { s -= 30; }
  }
  return { s, par };
}

function blank(): G {
  const g = Array.from({ length: H }, () => Array.from({ length: W }, () => '.'));
  const x0 = ri(2), y0 = ri(2);
  for (let y = y0; y < H - ri(2); y++) for (let x = x0; x < W - ri(2); x++) if (rnd() < 0.55) g[y][x] = 'o';
  g[1 + ri(H - 2)][1 + ri(2)] = 'S';
  g[1 + ri(H - 2)][W - 2 - ri(2)] = 'G';
  const G: G = { g, sw: [] };
  const free = () => { for (;;) { const x = ri(W), y = ri(H); if (g[y][x] === '.' || g[y][x] === 'o') return [x, y]; } };
  if (['soft', 'heavy', 'two', 'mix', 'warpsw'].includes(mode)) {
    const n = mode === 'two' ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const [x, y] = free();
      const heavy = mode === 'heavy' || (mode === 'two' && i === 1) || ((mode === 'mix' || mode === 'warpsw') && rnd() < 0.5);
      g[y][x] = heavy ? 'h' : 's';
      G.sw.push({ x, y, heavy, group: i });
    }
    for (let i = 0; i < 2; i++) { const [x, y] = free(); g[y][x] = 'b'; }
    if (mode === 'two') { const [x, y] = free(); g[y][x] = 'c'; }
  }
  if (mode === 'warp' || mode === 'warpglass' || mode === 'warpsw') {
    const [ax, ay] = free(); g[ay][ax] = 'P';
    const [bx, by] = free(); g[by][bx] = 'P';
    G.pt = { a: [ax, ay], b: [bx, by] };
  }
  if (mode === 'split' || (mode === 'mix' && rnd() < 0.3)) {
    const [x, y] = free(); g[y][x] = 'T';
    const [ax, ay] = free(); g[ay][ax] = 'o';
    const [bx, by] = free(); g[by][bx] = 'o';
    G.sp = { x, y, a: [ax, ay], b: [bx, by] };
  }
  return G;
}

function clone(G: G): G { return { g: G.g.map(r => [...r]), sw: G.sw.map(s => ({ ...s })), sp: G.sp && { ...G.sp, a: [...G.sp.a], b: [...G.sp.b] }, pt: G.pt && { a: [...G.pt.a], b: [...G.pt.b] } }; }

function mutate(G0: G): G {
  const G = clone(G0);
  const g = G.g;
  const k = rnd();
  const x = ri(W), y = ri(H), c = g[y][x];
  if (k < 0.7) {
    const glass = mode === 'fragile' || mode === 'mix' || mode === 'warpglass';
    if (mode === 'ice' && (c === '.' || c === 'o' || c === 'I')) g[y][x] = c === 'I' ? (rnd() < 0.5 ? 'o' : '.') : rnd() < 0.45 ? 'I' : c === '.' ? 'o' : '.';
    else if (c === '.') g[y][x] = glass && rnd() < 0.3 ? 'F' : 'o';
    else if (c === 'o') g[y][x] = glass && rnd() < 0.3 ? 'F' : '.';
    else if (c === 'F') g[y][x] = rnd() < 0.5 ? 'o' : '.';
  } else if (k < 0.8) {
    // move S or G
    const ch = rnd() < 0.5 ? 'S' : 'G';
    if (c === '.' || c === 'o') {
      for (const r of g) for (let i = 0; i < r.length; i++) if (r[i] === ch) r[i] = 'o';
      g[y][x] = ch;
    }
  } else if (k < 0.9 && G.sw.length) {
    const s = G.sw[ri(G.sw.length)];
    if (c === '.' || c === 'o') { g[s.y][s.x] = 'o'; s.x = x; s.y = y; g[y][x] = s.heavy ? 'h' : 's'; }
  } else if (k < 0.95 && G.sw.length) {
    // move one bridge cell
    const cells: [number, number][] = [];
    g.forEach((r, yy) => r.forEach((cc, xx) => { if (cc === 'b' || cc === 'c') cells.push([xx, yy]); }));
    if (cells.length && (c === '.' || c === 'o')) { const [bx, by] = cells[ri(cells.length)]; g[y][x] = g[by][bx]; g[by][bx] = '.'; }
  } else if (G.pt) {
    if (c === '.' || c === 'o') { const t = rnd() < 0.5 ? G.pt.a : G.pt.b; g[t[1]][t[0]] = 'o'; t[0] = x; t[1] = y; g[y][x] = 'P'; }
  } else if (G.sp) {
    const which = ri(3);
    if (c === '.' || c === 'o') {
      if (which === 0) { g[G.sp.y][G.sp.x] = 'o'; G.sp.x = x; G.sp.y = y; g[y][x] = 'T'; }
      else { const t = which === 1 ? G.sp.a : G.sp.b; g[y][x] = 'o'; t[0] = x; t[1] = y; }
    }
  }
  // split targets must stay floor
  if (G.sp) for (const t of [G.sp.a, G.sp.b]) if (!isFloorish(g[t[1]][t[0]])) g[t[1]][t[0]] = 'o';
  return G;
}

let best: { G: G; s: number; par: number } | null = null;
for (let restart = 0; restart < 4; restart++) {
  let cur = blank();
  let cs = score(cur);
  for (let tries = 0; cs.s < -1e8 && tries < 300; tries++) { cur = blank(); cs = score(cur); }
  for (let i = 0; i < ITERS; i++) {
    const T = 3 * (1 - i / ITERS) + 0.05;
    const n = mutate(cur);
    const ns = score(n);
    if (ns.s >= cs.s || rnd() < Math.exp((ns.s - cs.s) / T)) { cur = n; cs = ns; }
    if (!best || cs.s > best.s) best = { G: clone(cur), s: cs.s, par: cs.par };
  }
}
if (!best || best.s < -1e8) { console.log('FAILED'); process.exit(1); }
// Prune floor cells that no reachable position ever touches.
{
  const L = parseLevel(toDef(best.G));
  const used = new Set<string>();
  const st = initialState(L); const seen = new Set([stateKey(st)]); const q: State[] = [st];
  const mark = (s: State) => { if (s.kind === 'block') for (const [x, y] of blockCells(s.x, s.y, s.o)) used.add(x + ',' + y); else { used.add(s.a + ''); used.add(s.b + ''); } };
  mark(st);
  while (q.length) {
    const c = q.pop()!;
    for (const sh of c.kind === 'split' ? [0, 1] as const : [undefined]) {
      const base = sh === undefined ? c : { ...(c as Extract<State, { kind: 'split' }>), active: sh };
      for (const d of DIRS) { const r = step(L, base, d); if (r.outcome !== 'ok') continue; r.slid?.forEach(mark); const k = stateKey(r.state); if (!seen.has(k)) { seen.add(k); mark(r.state); q.push(r.state); } }
    }
  }
  best.G.g.forEach((r, y) => r.forEach((c, x) => { if ((c === 'o' || c === 'F' || c === 'I') && !used.has(x + ',' + y)) r[x] = '.'; }));
}
const def = toDef(best.G);
console.log(`// mode=${mode} par=${best.par} score=${best.s.toFixed(1)}`);
console.log(JSON.stringify({ ...def, par: best.par }));
for (const r of def.map) console.log('//  ' + r);
