// Pure game rules for Roll the Block. No DOM, no three.js: the game, the solver and the tests all share this file.
//
// Grid: x grows right (east), y grows down (south, toward the camera).
// The block is 1x1x2. Orientation:
//   'U' upright, standing on (x, y)
//   'X' lying east-west, covering (x, y) and (x+1, y)
//   'Y' lying north-south, covering (x, y) and (x, y+1)
// After a split there are two 1x1x1 shards instead of a block.

export type Orient = 'U' | 'X' | 'Y';
export type Dir = 'N' | 'S' | 'E' | 'W';
export const DIRS: Dir[] = ['N', 'S', 'E', 'W'];
export const DELTA: Record<Dir, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

/** Map characters:
 *  '.' or ' ' void, 'o' floor, 'S' start (floor, block starts upright), 'G' goal well,
 *  'F' fragile glass (breaks under an upright block), 's' soft switch (any touch),
 *  'h' heavy switch (upright only), 'b' bridge cell (see bridges), 'T' split pad,
 *  'P' warp portal (paired; standing upright on one moves the block upright to its twin),
 *  'I' ice (a roll that ends with the block wholly on ice carries on the same way, see slide()). */
export interface SwitchDef { at: [number, number]; group: number; action?: 'toggle' | 'open' | 'close' }
export interface SplitDef { at: [number, number]; a: [number, number]; b: [number, number] }
export interface PortalDef { a: [number, number]; b: [number, number] }
export interface LevelDef {
  name: string;
  tip?: string;
  map: string[];
  switches?: SwitchDef[];
  /** bridge cells per group; group index = array index */
  bridges?: { cells: [number, number][]; open?: boolean }[];
  splits?: SplitDef[];
  portals?: PortalDef[];
}

export type Tile = 'void' | 'floor' | 'goal' | 'fragile' | 'soft' | 'heavy' | 'bridge' | 'split' | 'portal' | 'ice';

export interface Level {
  def: LevelDef;
  w: number;
  h: number;
  tiles: Tile[]; // y*w + x
  start: [number, number];
  goal: [number, number];
  bridgeAt: Map<number, number>; // cell -> group
  switchAt: Map<number, SwitchDef>;
  splitAt: Map<number, SplitDef>;
  portalTo: Map<number, [number, number]>;
  initMask: number;
}

export type State =
  | { kind: 'block'; x: number; y: number; o: Orient; mask: number }
  | { kind: 'split'; a: [number, number]; b: [number, number]; active: 0 | 1; mask: number };

export type Outcome = 'ok' | 'fall' | 'break' | 'win' | 'blocked';

export interface StepResult {
  state: State;
  outcome: Outcome;
  /** switches pressed this step (for effects) */
  pressed: SwitchDef[];
  /** true if the block split this step */
  split?: boolean;
  /** set if the block warped this step: where it stood before warping */
  warpFrom?: [number, number];
  /** true if the shards merged this step */
  merged?: boolean;
  /** set if the block slid on ice: where it came to rest after each extra roll (the last is `state`) */
  slid?: State[];
  /** with `slid`: where the first roll put the block, before it started sliding */
  first?: State;
  /** cells where the fall happened (for effects) */
  fallCells?: [number, number][];
}

const CH: Record<string, Tile> = {
  '.': 'void', ' ': 'void', o: 'floor', S: 'floor', G: 'goal', F: 'fragile', s: 'soft', h: 'heavy', b: 'bridge', T: 'split', P: 'portal', I: 'ice',
};

export function parseLevel(def: LevelDef): Level {
  const h = def.map.length;
  const w = Math.max(...def.map.map(r => r.length));
  const tiles: Tile[] = new Array(w * h).fill('void');
  let start: [number, number] = [0, 0];
  let goal: [number, number] = [-1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = def.map[y][x] ?? '.';
      const t = CH[c];
      if (!t) throw new Error(`${def.name}: bad char ${c}`);
      tiles[y * w + x] = t;
      if (c === 'S') start = [x, y];
      if (c === 'G') goal = [x, y];
    }
  }
  const bridgeAt = new Map<number, number>();
  let initMask = 0;
  (def.bridges ?? []).forEach((g, gi) => {
    if (g.open) initMask |= 1 << gi;
    for (const [x, y] of g.cells) {
      if (tiles[y * w + x] !== 'bridge') throw new Error(`${def.name}: bridge cell ${x},${y} not marked b`);
      bridgeAt.set(y * w + x, gi);
    }
  });
  const switchAt = new Map<number, SwitchDef>();
  for (const s of def.switches ?? []) {
    const t = tiles[s.at[1] * w + s.at[0]];
    if (t !== 'soft' && t !== 'heavy') throw new Error(`${def.name}: switch at ${s.at} not marked s/h`);
    switchAt.set(s.at[1] * w + s.at[0], s);
  }
  const splitAt = new Map<number, SplitDef>();
  for (const s of def.splits ?? []) {
    if (tiles[s.at[1] * w + s.at[0]] !== 'split') throw new Error(`${def.name}: split at ${s.at} not marked T`);
    splitAt.set(s.at[1] * w + s.at[0], s);
  }
  const portalTo = new Map<number, [number, number]>();
  for (const p of def.portals ?? []) {
    for (const [q, r] of [[p.a, p.b], [p.b, p.a]] as const) {
      if (tiles[q[1] * w + q[0]] !== 'portal') throw new Error(`${def.name}: portal at ${q} not marked P`);
      portalTo.set(q[1] * w + q[0], [r[0], r[1]]);
    }
  }
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 'bridge' && !bridgeAt.has(i)) throw new Error(`${def.name}: bridge cell ${i % w},${Math.floor(i / w)} has no group`);
    if ((tiles[i] === 'soft' || tiles[i] === 'heavy') && !switchAt.has(i)) throw new Error(`${def.name}: switch ${i % w},${Math.floor(i / w)} has no def`);
    if (tiles[i] === 'portal' && !portalTo.has(i)) throw new Error(`${def.name}: portal ${i % w},${Math.floor(i / w)} has no twin`);
    if (tiles[i] === 'split' && !splitAt.has(i)) throw new Error(`${def.name}: split ${i % w},${Math.floor(i / w)} has no def`);
  }
  if (goal[0] < 0) throw new Error(`${def.name}: no goal`);
  return { def, w, h, tiles, start, goal, bridgeAt, switchAt, splitAt, portalTo, initMask };
}

/** The level with more floor tiles in empty cells (the map may grow right and down, never left or up). */
export function withTiles(def: LevelDef, add: [number, number][]): LevelDef {
  const map = [...def.map];
  for (const [x, y] of add) { while (map.length <= y) map.push(''); const r = map[y].padEnd(x + 1, '.'); map[y] = r.slice(0, x) + 'o' + r.slice(x + 1); }
  return { ...def, map };
}

export function initialState(L: Level): State {
  return { kind: 'block', x: L.start[0], y: L.start[1], o: 'U', mask: L.initMask };
}

export function tileAt(L: Level, x: number, y: number): Tile {
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return 'void';
  return L.tiles[y * L.w + x];
}

/** Can something stand on this cell right now? Goal counts as a hole. */
export function solid(L: Level, x: number, y: number, mask: number): boolean {
  const t = tileAt(L, x, y);
  if (t === 'void' || t === 'goal') return false;
  if (t === 'bridge') return ((mask >> L.bridgeAt.get(y * L.w + x)!) & 1) === 1;
  return true;
}

export function blockCells(x: number, y: number, o: Orient): [number, number][] {
  if (o === 'U') return [[x, y]];
  if (o === 'X') return [[x, y], [x + 1, y]];
  return [[x, y], [x, y + 1]];
}

export function rollBlock(x: number, y: number, o: Orient, d: Dir): { x: number; y: number; o: Orient } {
  if (o === 'U') {
    if (d === 'E') return { x: x + 1, y, o: 'X' };
    if (d === 'W') return { x: x - 2, y, o: 'X' };
    if (d === 'S') return { x, y: y + 1, o: 'Y' };
    return { x, y: y - 2, o: 'Y' };
  }
  if (o === 'X') {
    if (d === 'E') return { x: x + 2, y, o: 'U' };
    if (d === 'W') return { x: x - 1, y, o: 'U' };
    if (d === 'S') return { x, y: y + 1, o: 'X' };
    return { x, y: y - 1, o: 'X' };
  }
  if (d === 'S') return { x, y: y + 2, o: 'U' };
  if (d === 'N') return { x, y: y - 1, o: 'U' };
  if (d === 'E') return { x: x + 1, y, o: 'Y' };
  return { x: x - 1, y, o: 'Y' };
}

function applySwitch(mask: number, s: SwitchDef): number {
  const bit = 1 << s.group;
  const a = s.action ?? 'toggle';
  if (a === 'open') return mask | bit;
  if (a === 'close') return mask & ~bit;
  return mask ^ bit;
}

/** One move. For split state, moves the active shard. Ice: if the block (or a cube) ends the roll entirely on ice,
 *  it rolls again the same way, and keeps going until it leaves the ice or the next roll isn't allowed. */
export function step(L: Level, s: State, d: Dir): StepResult {
  const r = step1(L, s, d);
  const slid: State[] = [];
  let cur = r;
  // every roll moves the block onward in one direction, so a slide always ends
  while (cur.outcome === 'ok' && !cur.split && !cur.warpFrom && !cur.merged && onIce(L, cur.state)) {
    const n = step1(L, cur.state, d);
    if (n.outcome !== 'ok' && n.outcome !== 'win') break;
    slid.push(n.state);
    r.pressed.push(...n.pressed);
    cur = n;
  }
  if (!slid.length) return r;
  return { ...cur, pressed: r.pressed, slid, first: r.state, split: cur.split, warpFrom: cur.warpFrom, merged: cur.merged };
}

/** Is the block (or the active cube) resting entirely on ice? */
export function onIce(L: Level, s: State): boolean {
  const cells = s.kind === 'block' ? blockCells(s.x, s.y, s.o) : [s.active === 0 ? s.a : s.b];
  return cells.every(([x, y]) => tileAt(L, x, y) === 'ice');
}

function step1(L: Level, s: State, d: Dir): StepResult {
  const pressed: SwitchDef[] = [];
  if (s.kind === 'block') {
    const n = rollBlock(s.x, s.y, s.o, d);
    const cells = blockCells(n.x, n.y, n.o);
    let mask = s.mask;
    for (const [cx, cy] of cells) {
      if (cx < 0 || cy < 0 || cx >= L.w || cy >= L.h) continue;
      const sw = L.switchAt.get(cy * L.w + cx);
      if (!sw) continue;
      if (tileAt(L, cx, cy) === 'heavy' && n.o !== 'U') continue;
      pressed.push(sw);
      mask = applySwitch(mask, sw);
    }
    const next: State = { kind: 'block', x: n.x, y: n.y, o: n.o, mask };
    // Win: upright over the goal well.
    if (n.o === 'U' && n.x === L.goal[0] && n.y === L.goal[1]) return { state: next, outcome: 'win', pressed };
    const unsupported = cells.filter(([cx, cy]) => !solid(L, cx, cy, mask));
    if (unsupported.length) return { state: next, outcome: 'fall', pressed, fallCells: unsupported };
    if (n.o === 'U' && tileAt(L, n.x, n.y) === 'fragile') return { state: next, outcome: 'break', pressed, fallCells: cells };
    if (n.o === 'U') {
      const to = L.portalTo.get(n.y * L.w + n.x);
      if (to) {
        const st: State = { kind: 'block', x: to[0], y: to[1], o: 'U', mask };
        return { state: st, outcome: 'ok', pressed, warpFrom: [n.x, n.y] };
      }
      const sp = L.splitAt.get(n.y * L.w + n.x);
      if (sp) {
        const st: State = { kind: 'split', a: [...sp.a], b: [...sp.b], active: 0, mask };
        return { state: st, outcome: 'ok', pressed, split: true };
      }
    }
    return { state: next, outcome: 'ok', pressed };
  }
  // shards
  const me = s.active === 0 ? s.a : s.b;
  const other = s.active === 0 ? s.b : s.a;
  const [dx, dy] = DELTA[d];
  const nx = me[0] + dx, ny = me[1] + dy;
  if (nx === other[0] && ny === other[1]) return { state: s, outcome: 'blocked', pressed };
  let mask = s.mask;
  const sw = tileAt(L, nx, ny) === 'soft' ? L.switchAt.get(ny * L.w + nx) : undefined;
  if (sw) { pressed.push(sw); mask = applySwitch(mask, sw); }
  const moved: [number, number] = [nx, ny];
  const a = s.active === 0 ? moved : s.a;
  const b = s.active === 0 ? s.b : moved;
  const next: State = { kind: 'split', a, b, active: s.active, mask };
  if (!solid(L, nx, ny, mask)) return { state: next, outcome: 'fall', pressed, fallCells: [moved] };
  // The other shard might lose its bridge because of a switch.
  if (!solid(L, other[0], other[1], mask)) return { state: next, outcome: 'fall', pressed, fallCells: [[other[0], other[1]]] };
  // Merge when side by side.
  if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1) {
    const o: Orient = a[1] === b[1] ? 'X' : 'Y';
    const blk: State = { kind: 'block', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), o, mask };
    return { state: blk, outcome: 'ok', pressed, merged: true };
  }
  return { state: next, outcome: 'ok', pressed };
}

export function swapShard(s: State): State {
  if (s.kind !== 'split') return s;
  return { ...s, active: s.active === 0 ? 1 : 0 };
}

/** Does resting here touch this cell? */
export function touches(s: State, cell: [number, number]): boolean {
  return (s.kind === 'block' ? blockCells(s.x, s.y, s.o) : [s.a, s.b]).some(([x, y]) => x === cell[0] && y === cell[1]);
}

/** Key used by the solver. Active shard is not part of the key: swapping is free. */
export function stateKey(s: State): string {
  if (s.kind === 'block') return `B${s.x},${s.y},${s.o},${s.mask}`;
  // Order the shards so (a,b) and (b,a) are the same position.
  const [p, q] = (s.a[1] * 1000 + s.a[0]) <= (s.b[1] * 1000 + s.b[0]) ? [s.a, s.b] : [s.b, s.a];
  return `C${p[0]},${p[1]},${q[0]},${q[1]},${s.mask}`;
}

export interface Solution { moves: number; path: { shard?: 0 | 1; dir: Dir }[] }

/** Breadth-first search for the shortest win, or with `touch` for the shortest way to that cell. Swapping shards costs nothing. Returns null if unsolvable. */
export function solve(L: Level, limit = 2_000_000, from?: State, touch?: [number, number]): Solution | null {
  const start = from ?? initialState(L);
  type Node = { s: State; prev: number; move: { shard?: 0 | 1; dir: Dir } | null };
  const nodes: Node[] = [{ s: start, prev: -1, move: null }];
  const seen = new Set<string>([stateKey(start)]);
  for (let i = 0; i < nodes.length && nodes.length < limit; i++) {
    const cur = nodes[i].s;
    const shards: (0 | 1 | undefined)[] = cur.kind === 'split' ? [0, 1] : [undefined];
    for (const sh of shards) {
      const base = sh === undefined ? cur : { ...(cur as Extract<State, { kind: 'split' }>), active: sh };
      for (const d of DIRS) {
        const r = step(L, base, d);
        if (touch ? r.outcome === 'ok' && [...(r.slid ? [r.first!, ...r.slid] : [r.state])].some(q => touches(q, touch)) : r.outcome === 'win') {
          const path: { shard?: 0 | 1; dir: Dir }[] = [{ shard: sh, dir: d }];
          for (let j = i; nodes[j].move; j = nodes[j].prev) path.push(nodes[j].move!);
          path.reverse();
          return { moves: path.length, path };
        }
        if (r.outcome !== 'ok') continue;
        const k = stateKey(r.state);
        if (seen.has(k)) continue;
        seen.add(k);
        nodes.push({ s: r.state, prev: i, move: { shard: sh, dir: d } });
      }
    }
  }
  return null;
}

/** Number of reachable safe states; useful as a rough difficulty measure. */
export function reachable(L: Level): number {
  const start = initialState(L);
  const seen = new Set<string>([stateKey(start)]);
  const q: State[] = [start];
  while (q.length) {
    const cur = q.pop()!;
    const shards: (0 | 1 | undefined)[] = cur.kind === 'split' ? [0, 1] : [undefined];
    for (const sh of shards) {
      const base = sh === undefined ? cur : { ...(cur as Extract<State, { kind: 'split' }>), active: sh };
      for (const d of DIRS) {
        const r = step(L, base, d);
        if (r.outcome !== 'ok') continue;
        const k = stateKey(r.state);
        if (!seen.has(k)) { seen.add(k); q.push(r.state); }
      }
    }
  }
  return seen.size;
}

export function stars(moves: number, par: number): 1 | 2 | 3 {
  if (moves <= par) return 3;
  if (moves <= Math.ceil(par * 1.5) + 2) return 2;
  return 1;
}
