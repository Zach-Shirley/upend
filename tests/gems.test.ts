import { describe, it, expect } from 'vitest';
import { parseLevel, solve, withTiles, tileAt, touches, step, initialState } from '../src/engine';
import { LEVELS, PARS } from '../src/levels';
import { GEMS } from '../src/gems';
import { SKINS, openedBy, nextSkin } from '../src/skins';
import { gemSpots } from '../scripts/gem-spots';

describe('gems', () => {
  it('every level but the first has one, on plain floor', () => {
    expect(GEMS.length).toBe(LEVELS.length);
    expect(GEMS[0]).toBeNull();
    GEMS.slice(1).forEach((g, k) => {
      const L = parseLevel(withTiles(LEVELS[k + 1], g!.add ?? []));
      expect(tileAt(L, ...g!.at), LEVELS[k + 1].name).toBe('floor');
      expect(g!.at.join()).not.toBe(L.start.join());
    });
  });
  LEVELS.forEach((def, i) => { if (GEMS[i]) it(`${i + 1} ${def.name}: same par, and the gem is a small detour that can always be brought home`, () => {
    const g = GEMS[i]!, lv = withTiles(def, g.add ?? []);
    expect(solve(parseLevel(lv))!.moves).toBe(PARS[i]);
    const s = gemSpots(lv).spots.find(q => q.x === g.at[0] && q.y === g.at[1])!;
    expect(s.extra).toBeGreaterThanOrEqual(2);
    expect(s.extra).toBeLessThanOrEqual(Math.max(4, Math.round(PARS[i] * 0.35)));
  }); });
  it('spare tiles only fill empty cells', () => {
    GEMS.forEach((g, i) => {
      for (const [x, y] of g?.add ?? []) expect('. '.includes(LEVELS[i].map[y]?.[x] ?? '.')).toBe(true);
    });
  });
  it('is picked up by either end of a lying block', () => {
    const s = step(parseLevel(LEVELS[0]), initialState(parseLevel(LEVELS[0])), 'E').state;
    expect(touches(s, [2, 1]) && touches(s, [3, 1])).toBe(true);
    expect(touches(s, [1, 1])).toBe(false);
  });
  it('the way to a gem ends on it', () => {
    const L = parseLevel(withTiles(LEVELS[1], GEMS[1]!.add ?? [])), path = solve(L, 2e6, undefined, GEMS[1]!.at)!.path;
    let s = initialState(L); for (const m of path) s = step(L, s, m.dir).state;
    expect(touches(s, GEMS[1]!.at)).toBe(true);
  });
  it('opens every block by the last gem', () => {
    const total = GEMS.filter(Boolean).length;
    expect(SKINS.at(-1)!.need).toBe(total);
    expect(SKINS.every((s, i) => !i || s.need > SKINS[i - 1].need)).toBe(true);
    expect(openedBy(SKINS[1].need)).toBe(1); expect(openedBy(0)).toBe(-1);
    expect(nextSkin(0)!.name).toBe(SKINS[1].name); expect(nextSkin(total)).toBeNull();
  });
});
