import { parseLevel, initialState, step, stateKey, blockCells, tileAt, DIRS, type LevelDef, type State } from '../src/engine';

export type Spot = { x: number; y: number; extra: number; far: number };

/** For every plain floor cell the block can touch: how many moves longer the shortest win gets if it must touch that cell. */
export function gemSpots(def: LevelDef): { par: number; spots: Spot[] } {
  const cellsOf = (s: State) => (s.kind === 'block' ? blockCells(s.x, s.y, s.o) : [s.a, s.b]);
  const L = parseLevel(def), nodes: State[] = [initialState(L)], fwd = [0], back: number[][] = [[]], wins: number[] = [];
  const id = new Map([[stateKey(nodes[0]), 0]]);
  for (let i = 0; i < nodes.length; i++) {
    const cur = nodes[i];
    for (const base of cur.kind === 'split' ? [{ ...cur, active: 0 as const }, { ...cur, active: 1 as const }] : [cur]) for (const d of DIRS) {
      const r = step(L, base, d);
      if (r.outcome === 'win') { wins.push(i); continue; }
      if (r.outcome !== 'ok') continue;
      const k = stateKey(r.state);
      let j = id.get(k);
      if (j === undefined) { j = nodes.length; id.set(k, j); nodes.push(r.state); fwd.push(fwd[i] + 1); back.push([]); }
      back[j].push(i);
    }
  }
  const home = new Array<number>(nodes.length).fill(Infinity), q: number[] = [];
  for (const w of wins) if (home[w] === Infinity) { home[w] = 1; q.push(w); }
  for (let h = 0; h < q.length; h++) for (const p of back[q[h]]) if (home[p] === Infinity) { home[p] = home[q[h]] + 1; q.push(p); }
  const par = home[0], best = new Map<string, number>();
  nodes.forEach((s, i) => {
    for (const [x, y] of cellsOf(s)) {
      const t = fwd[i] + home[i], k = `${x},${y}`;
      if (tileAt(L, x, y) === 'floor' && t < (best.get(k) ?? Infinity)) best.set(k, t);
    }
  });
  return { par, spots: [...best].map(([k, t]) => { const [x, y] = k.split(',').map(Number); return { x, y, extra: t - par, far: Math.hypot(x - L.start[0], y - L.start[1]) + Math.hypot(x - L.goal[0], y - L.goal[1]) }; }) };
}
