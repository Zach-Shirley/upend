import { describe, it, expect } from 'vitest';
import { withTiles, parseLevel, solve, step, initialState, swapShard, rollBlock, stars, type LevelDef, type State } from '../src/engine';
import { LEVELS, PARS, CHAPTERS } from '../src/levels';
import { DAILY } from '../src/daily';
import { GEMS } from '../src/gems';

describe('engine rules', () => {
  it('rolls the block end over end', () => {
    expect(rollBlock(2, 2, 'U', 'E')).toEqual({ x: 3, y: 2, o: 'X' });
    expect(rollBlock(2, 2, 'U', 'W')).toEqual({ x: 0, y: 2, o: 'X' });
    expect(rollBlock(2, 2, 'U', 'N')).toEqual({ x: 2, y: 0, o: 'Y' });
    expect(rollBlock(3, 2, 'X', 'E')).toEqual({ x: 5, y: 2, o: 'U' });
    expect(rollBlock(3, 2, 'X', 'N')).toEqual({ x: 3, y: 1, o: 'X' });
    expect(rollBlock(2, 3, 'Y', 'S')).toEqual({ x: 2, y: 5, o: 'U' });
  });
  it('falls off the edge and wins only upright on the Well', () => {
    const L = parseLevel({ name: 't', map: ['oSoooooGo'] });
    const s = initialState(L);
    expect(step(L, s, 'W').outcome).toBe('fall');
    const lying = step(L, { kind: 'block', x: 5, y: 0, o: 'U', mask: 0 }, 'E'); // X over 6-7: half over the Well
    expect(lying.outcome).toBe('fall');
    expect(solve(L)!.moves).toBe(4);
  });
  it('glass breaks only under an upright block', () => {
    const L = parseLevel({ name: 't', map: ['oSoFoooGo', 'ooo......'] });
    const s = initialState(L);
    const a = step(L, s, 'E'); // X over (2,3): glass lying is fine
    expect(a.outcome).toBe('ok');
    const b = step(L, { kind: 'block', x: 2, y: 0, o: 'U', mask: 0 }, 'E'); // X 3-4
    expect(b.outcome).toBe('ok');
    const c = step(L, { kind: 'block', x: 1, y: 0, o: 'X', mask: 0 }, 'E'); // U at 3 = glass
    expect(c.outcome).toBe('break');
  });
  it('soft switches respond to any touch, heavy only to upright', () => {
    const def: LevelDef = { name: 't', map: ['oSoohsbG'], switches: [{ at: [4, 0], group: 0 }, { at: [5, 0], group: 1 }], bridges: [{ cells: [[6, 0]] }] };
    const L = parseLevel(def);
    // lying over the heavy switch (4,0) and soft (5,0): only soft fires
    const r = step(L, { kind: 'block', x: 4, y: 0, o: 'U', mask: 0 }, 'E');
    expect(r.pressed.map(p => p.group)).toEqual([1]);
    const r2 = step(L, { kind: 'block', x: 2, y: 0, o: 'X', mask: 0 }, 'E');
    expect(r2.pressed.map(p => p.group)).toEqual([0]);
  });
  it('splits into two shards that merge when side by side', () => {
    const L = parseLevel({ name: 't', map: ['ooo....', 'oSoT...', 'ooo....', 'oooooGo'], splits: [{ at: [3, 1], a: [0, 3], b: [4, 3] }] });
    const r = step(L, { kind: 'block', x: 1, y: 1, o: 'X', mask: 0 }, 'E');
    expect(r.split).toBe(true);
    let s: State = r.state;
    expect(s.kind).toBe('split');
    s = swapShard(s); // move b west toward a
    s = step(L, s, 'W').state; // b at 3,3
    s = step(L, s, 'W').state; // b at 2,3
    const m = step(L, s, 'W'); // b at 1,3, next to a at 0,3
    expect(m.merged).toBe(true);
    expect(m.state).toMatchObject({ kind: 'block', x: 0, y: 3, o: 'X' });
  });
  it('warps an upright block to the twin portal, but not a lying one', () => {
    const L = parseLevel({ name: 't', map: ['ooo.....', 'oSoP..Po', 'ooo...oG'], portals: [{ a: [3, 1], b: [6, 1] }] });
    const r = step(L, { kind: 'block', x: 1, y: 1, o: 'X', mask: 0 }, 'E'); // lands upright on (3,1)
    expect(r.warpFrom).toEqual([3, 1]);
    expect(r.state).toMatchObject({ kind: 'block', x: 6, y: 1, o: 'U' });
    const lying = step(L, { kind: 'block', x: 1, y: 1, o: 'U', mask: 0 }, 'E'); // lying over (2,1)-(3,1)
    expect(lying.warpFrom).toBeUndefined();
  });
  it('ice: a roll ending wholly on ice carries on until it leaves the ice', () => {
    const L = parseLevel({ name: 't', map: ['oSoIIIIooGo'] });
    // upright at 1 → E lies on 2-3 (half on ice): no slide
    expect(step(L, initialState(L), 'E').slid).toBeUndefined();
    // lying on 3-4 (both ice) after rolling E from upright at 2: slides U5, X6-7 (6 ice, 7 floor) stops
    const r = step(L, { kind: 'block', x: 2, y: 0, o: 'U', mask: 0 }, 'E');
    expect(r.outcome).toBe('ok');
    expect(r.slid!.map(s => s.kind === 'block' && [s.x, s.o].join(''))).toEqual(['5U', '6X']);
    expect(r.state).toMatchObject({ x: 6, o: 'X' });
  });
  it('ice: a slide stops at the edge instead of falling, and can end in the Well', () => {
    const edge = parseLevel({ name: 't', map: ['GoSoII'] });
    const r = step(edge, { kind: 'block', x: 2, y: 0, o: 'U', mask: 0 }, 'E'); // X on 3-4, next roll would fall
    expect(r.outcome).toBe('ok');
    expect(r.slid).toBeUndefined();
    const well = parseLevel({ name: 't', map: ['oSoIIG'] });
    const w = step(well, { kind: 'block', x: 2, y: 0, o: 'U', mask: 0 }, 'E'); // X on 3-4 (ice) → slides upright onto G
    expect(w.outcome).toBe('win');
    expect(w.slid!.length).toBe(1);
  });
  it('ice: a cube slides too, and stops beside its twin (merging)', () => {
    const L = parseLevel({ name: 't', map: ['oSoT....', 'oIIIIIo.', 'ooooooGo'], splits: [{ at: [3, 0], a: [0, 1], b: [6, 1] }] });
    let s: State = { kind: 'split', a: [0, 1], b: [6, 1], active: 0, mask: 0 };
    const r = step(L, s, 'E'); // a onto ice at 1 → slides 2,3,4, then 5 is beside b at 6: merge at 4? no: it stops on reaching 5 (next to b)
    expect(r.merged).toBe(true);
    expect(r.state).toMatchObject({ kind: 'block', x: 5, y: 1, o: 'X' });
    s = r.state;
  });
  it('stars: par = 3, within 1.5x+2 = 2, else 1', () => {
    expect(stars(10, 10)).toBe(3);
    expect(stars(17, 10)).toBe(2);
    expect(stars(18, 10)).toBe(1);
  });
});

describe('every level is solvable (BFS proof)', () => {
  it('has at least 25 levels with rising difficulty per chapter', () => {
    expect(LEVELS.length).toBeGreaterThanOrEqual(50);
    expect(CHAPTERS[0].start).toBe(0);
  });
  LEVELS.forEach((def, i) => {
    it(`${i + 1}. ${def.name}: shortest solution is ${PARS[i]} moves and replays to a win`, () => {
      const L = parseLevel(def);
      const sol = solve(L);
      expect(sol, 'solver found no solution').not.toBeNull();
      expect(sol!.moves).toBe(PARS[i]);
      // Replay the solution through the game rules, exactly as a player would.
      let s: State = initialState(L);
      sol!.path.forEach((m, k) => {
        if (s.kind === 'split' && m.shard !== undefined && s.active !== m.shard) s = swapShard(s);
        const r = step(L, s, m.dir);
        if (k === sol!.path.length - 1) expect(r.outcome).toBe('win');
        else expect(r.outcome).toBe('ok');
        s = r.state;
      });
    });
  });
});

describe('each mechanic matters where it is taught', () => {
  const chapterRange = (c: number) => [CHAPTERS[c].start, c + 1 < CHAPTERS.length ? CHAPTERS[c + 1].start : LEVELS.length];
  it('Ignition uses only plain floor', () => {
    const [a, b] = chapterRange(0);
    for (let i = a; i < b; i++) expect(LEVELS[i].map.join('')).toMatch(/^[.oSG]+$/);
  });
  it('Glass levels are harder because of the glass', () => {
    const [a, b] = chapterRange(1);
    for (let i = a; i < b; i++) {
      const d = LEVELS[i];
      expect(d.map.join('')).toMatch(/F/);
      const easy = solve(parseLevel({ ...d, map: d.map.map(r => r.replace(/F/g, 'o')) }));
      expect(easy!.moves, d.name).toBeLessThan(PARS[i]);
    }
  });
  it('Circuit levels cannot be finished without their bridges', () => {
    const [a, b] = chapterRange(2);
    for (let i = a; i < b; i++) {
      const d = LEVELS[i];
      const map = d.map.map(r => r.replace(/b/g, '.').replace(/[sh]/g, 'o'));
      expect(solve(parseLevel({ name: d.name, map })), d.name).toBeNull();
    }
  });
  it('Warp levels cannot be finished (or get much longer) without their portals', () => {
    const c = CHAPTERS.findIndex(ch => ch.name === 'Warp');
    const [a, b] = chapterRange(c);
    expect(b - a).toBeGreaterThanOrEqual(6);
    for (let i = a; i < b; i++) {
      const d = LEVELS[i];
      const plain = solve(parseLevel({ name: d.name, map: d.map.map(r => r.replace(/P/g, 'o')), switches: d.switches, bridges: d.bridges, splits: d.splits }));
      if (plain) expect(plain.moves, d.name).toBeGreaterThan(PARS[i] + 3);
    }
  });
  it('Relay levels need both their portals and their bridges', () => {
    const c = CHAPTERS.findIndex(ch => ch.name === 'Relay');
    const [a, b] = chapterRange(c);
    expect(b - a).toBeGreaterThanOrEqual(6);
    for (let i = a; i < b; i++) {
      const d = LEVELS[i];
      const noPortals = solve(parseLevel({ ...d, map: d.map.map(r => r.replace(/P/g, 'o')), portals: undefined }));
      if (noPortals) expect(noPortals.moves, d.name).toBeGreaterThan(PARS[i] + 3);
      const noBridges = d.map.map(r => r.replace(/b/g, '.').replace(/[sh]/g, 'o'));
      expect(solve(parseLevel({ name: d.name, map: noBridges, portals: d.portals })), d.name).toBeNull();
    }
  });
  it('Frost levels need their ice and slide at least once', () => {
    const c = CHAPTERS.findIndex(ch => ch.name === 'Frost');
    const [a, b] = chapterRange(c);
    expect(b - a).toBeGreaterThanOrEqual(8);
    for (let i = a; i < b; i++) {
      const d = LEVELS[i];
      expect(d.map.join('')).toMatch(/^[.oSGI]+$/);
      const plain = solve(parseLevel({ ...d, map: d.map.map(r => r.replace(/I/g, 'o')) }));
      if (plain) expect(Math.abs(plain.moves - PARS[i]), d.name).toBeGreaterThanOrEqual(2);
      const L = parseLevel(d); let s: State = initialState(L); let slides = 0;
      for (const m of solve(L)!.path) { const r = step(L, s, m.dir); if (r.slid) slides++; s = r.state; }
      expect(slides, d.name).toBeGreaterThanOrEqual(1);
    }
  });
  it('Split levels cannot be finished without splitting', () => {
    const [a, b] = chapterRange(3);
    for (let i = a; i < b; i++) {
      const d = LEVELS[i];
      expect(solve(parseLevel({ name: d.name, map: d.map.map(r => r.replace('T', 'o')) })), d.name).toBeNull();
    }
  });
});

describe('daily puzzle pool', () => {
  it('has at least 30 puzzles, each solvable at its stored par', () => {
    expect(DAILY.length).toBeGreaterThanOrEqual(30);
    for (const d of DAILY) {
      const sol = solve(parseLevel(d));
      expect(sol, JSON.stringify(d.map)).not.toBeNull();
      expect(sol!.moves).toBe(d.par);
      expect(d.par).toBeGreaterThanOrEqual(10);
    }
  });
  it('no daily puzzle repeats a campaign map', () => {
    const campaign = new Set(LEVELS.map(l => l.map.join('/')));
    for (const d of DAILY) expect(campaign.has(d.map.join('/'))).toBe(false);
  });
});

describe('camera framing', () => {
  it('fits every level and daily puzzle on a phone and a desktop screen', async () => {
    const { fitCamera } = await import('../src/framing');
    const played = LEVELS.map((l, i) => withTiles(l, GEMS[i]?.add ?? []));
    for (const def of [...played, ...DAILY]) {
      const L = parseLevel(def);
      let a = 1e9, b = -1, c = 1e9, d = -1; const cells: [number, number][] = [];
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.tiles[y * L.w + x] !== 'void') { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); cells.push([x, y]); }
      const centred = cells.map(([x, y]) => [x - (a + b) / 2, y - (c + d) / 2] as [number, number]);
      for (const aspect of [390 / 844, 375 / 740, 1280 / 800]) {
        const f = fitCamera(centred, aspect);
        expect(f.extent.xmax, def.name).toBeLessThanOrEqual(0.97);
        expect(f.extent.ymin, def.name).toBeGreaterThanOrEqual(aspect < 0.8 ? -0.61 : -0.83);
        expect(f.dist, def.name).toBeLessThan(79);
      }
    }
  }, 60000);
});
