import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
const blocked = () => vi.stubGlobal('localStorage', {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
});

describe('blocked browser storage', () => {
  it('still loads the sound settings and lets them change', async () => {
    blocked();
    const audio = await import('../src/audio');
    expect(audio.getPrefs()).toEqual({ musicOn: true, sfxOn: true });
    audio.setMusic(false); audio.setSfx(false);
    expect(audio.getPrefs()).toEqual({ musicOn: false, sfxOn: false });
  });
  it('remembers values until the page closes', async () => {
    blocked();
    const { readStore, writeStore } = await import('../src/store');
    expect(readStore('a')).toBeNull();
    writeStore('a', '1');
    expect(readStore('a')).toBe('1');
  });
  it('uses the real storage when it works', async () => {
    const saved: Record<string, string> = { old: 'kept' };
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => { saved[k] = v; } });
    const { readStore, writeStore } = await import('../src/store');
    expect(readStore('old')).toBe('kept');
    writeStore('new', '2');
    expect(saved.new).toBe('2');
  });
});
