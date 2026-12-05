import './style.css';
import { parseLevel, initialState, step, swapShard, solve, stars, blockCells, type Dir, type Level, type State } from './engine';
import { LEVELS, CHAPTERS, PARS } from './levels';
import { DAILY } from './daily';
import { View } from './render';
import { getPrefs, setMusic, setSfx, sfx, unlock } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- progress ----------
type Progress = { best: Record<number, number> };
function loadProgress(): Progress {
  try { const p = JSON.parse(localStorage.getItem('upend.progress') || '{}'); return { best: p.best || {} }; } catch { return { best: {} }; }
}
let progress = loadProgress();
const saveProgress = () => localStorage.setItem('upend.progress', JSON.stringify(progress));
const starsFor = (i: number) => (progress.best[i] ? stars(progress.best[i], PARS[i]) : 0);
const totalStars = () => LEVELS.reduce((a, _, i) => a + starsFor(i), 0);
const unlockedUpTo = () => { let i = 0; while (i < LEVELS.length && progress.best[i]) i++; return Math.min(i, LEVELS.length - 1); };
const chapterOf = (i: number) => { let c = 0; CHAPTERS.forEach((ch, k) => { if (i >= ch.start) c = k; }); return c; };

// ---------- daily puzzle ----------
// One puzzle a day from a solver-proven pool, the same for everyone. Day 1 is 2026-12-04 (local time).
const DAY0 = new Date(2026, 11, 4).getTime();
const todayNum = () => { const n = new Date(); return Math.floor((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - DAY0) / 864e5) + 1; };
const dailyDef = (day: number) => DAILY[(((day - 1) % DAILY.length) + DAILY.length) % DAILY.length];
type DailySave = { best: Record<number, number>; hintFree: Record<number, boolean> };
function loadDaily(): DailySave { try { const d = JSON.parse(localStorage.getItem('upend.daily') || '{}'); return { best: d.best || {}, hintFree: d.hintFree || {} }; } catch { return { best: {}, hintFree: {} }; } }
let daily = loadDaily();
const saveDaily = () => localStorage.setItem('upend.daily', JSON.stringify(daily));
/** Days in a row solved, ending today (or yesterday, if today isn't solved yet). */
function streak() { let d = todayNum(); if (!daily.best[d]) d--; let n = 0; while (daily.best[d]) { n++; d--; } return n; }

// ---------- view ----------
const canvas = $<HTMLCanvasElement>('scene');
let view: View;
try {
  view = new View(canvas);
} catch {
  document.body.innerHTML = '<p style="padding:30px;font:18px system-ui;color:#fff">Roll the Block needs WebGL, which this browser has turned off.</p>';
  throw new Error('no webgl');
}
function resize() { view.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', resize);
resize();

// ---------- game state ----------
let levelIndex = 0;
let L: Level = parseLevel(LEVELS[0]);
let state: State = initialState(L);
let history: State[] = [];
let moves = 0;
let playing = false;
let busy = false;
let queued: Dir | null = null;
let hintsUsed = 0;
/** Day number while playing the Daily Puzzle, otherwise null. */
let dailyDay: number | null = null;
let par = PARS[0];

function startDaily(day = todayNum()) {
  dailyDay = day;
  const d = dailyDef(day);
  par = d.par;
  begin(d);
  $('hud-chapter').textContent = `Daily puzzle · ${new Date(DAY0 + (day - 1) * 864e5).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  $('hud-name').textContent = `Daily #${day}`;
  $('hud-par').textContent = String(par);
  banner(daily.best[day] ? `Your best today: ${daily.best[day]} moves. Can you match par (${par})?` : 'Today\'s puzzle. Same one for everyone, new one tomorrow.', 4500);
}

function begin(def: (typeof LEVELS)[number]) {
  L = parseLevel(def);
  state = initialState(L);
  history = [];
  moves = 0;
  hintsUsed = 0;
  busy = false;
  queued = null;
  view.load(L, state);
  playing = true;
  showOnly(null);
  $('hud').hidden = false;
  updateHud();
}

function startLevel(i: number) {
  levelIndex = i;
  dailyDay = null;
  par = PARS[i];
  begin(LEVELS[i]);
  const ch = CHAPTERS[chapterOf(i)];
  $('hud-chapter').textContent = `${ch.name} · ${i + 1}/${LEVELS.length}`;
  $('hud-name').textContent = LEVELS[i].name;
  $('hud-par').textContent = String(PARS[i]);
  updateHud();
  const tip = LEVELS[i].tip;
  if (tip) banner(tip, 6500); else banner('', 0);
  localStorage.setItem('upend.last', String(i));
}

function updateHud() {
  $('hud-moves').textContent = String(moves);
  // Live star forecast: what this run would earn if it ended now at this count.
  const st = stars(Math.max(moves, 1), par);
  $('hud-stars').innerHTML = [1, 2, 3].map(k => `<span class="${k <= st ? 'on' : ''}">★</span>`).join('');
  $('hud-stars').title = st === 3 ? `Finish in ${par} moves or fewer for 3 stars` : st === 2 ? `Finish in ${Math.ceil(par * 1.5) + 2} or fewer for 2 stars` : 'Any finish earns 1 star';
  $('swap').hidden = state.kind !== 'split';
  ($('undo') as HTMLButtonElement).disabled = history.length === 0;
  $('undo').style.opacity = history.length ? '1' : '0.45';
}

let bannerTimer = 0;
function banner(text: string, ms = 2600) {
  const b = $('banner');
  clearTimeout(bannerTimer);
  if (!text) { b.classList.remove('show'); return; }
  b.innerHTML = text;
  b.classList.add('show');
  bannerTimer = window.setTimeout(() => b.classList.remove('show'), ms);
}

$('banner').addEventListener('click', () => banner('', 0));
function clearHint() {
  document.querySelectorAll('.dpad .hint').forEach(e => e.classList.remove('hint'));
  $('swap').classList.remove('glow');
  if ($('banner').textContent?.startsWith('Hint')) banner('', 0);
}

function move(d: Dir) {
  if (!playing) return;
  if (busy) { queued = d; return; }
  unlock();
  clearHint();
  const prev = state;
  const r = step(L, prev, d);
  if (r.outcome === 'blocked') { view.bump(d); sfx.bump(); return; }
  busy = true;
  moves++;
  history.push(prev);
  updateHud();
  const isShard = prev.kind === 'split';
  view.animateRoll(prev, d, r.state, isShard ? 0.13 : 0.17, () => {
    if (isShard) sfx.shard(); else sfx.roll(r.state.kind === 'block' && r.state.o === 'U');
    if (r.outcome === 'ok' && !r.split && !r.warpFrom) {
      const ns = r.state;
      if (ns.kind === 'block') view.landPulse(blockCells(ns.x, ns.y, ns.o));
      else { const c = ns.active === 0 ? ns.a : ns.b; view.landPulse([c]); }
    }
    for (const s of r.pressed) {
      view.pressSwitch(s.at[1] * L.w + s.at[0]);
      sfx.click(s.group);
      const open = ((r.state.mask >> s.group) & 1) === 1;
      const was = ((prev.mask >> s.group) & 1) === 1;
      if (open !== was) setTimeout(() => sfx.bridge(open), 90);
    }
    if (r.outcome === 'fall' || r.outcome === 'break') {
      if (r.outcome === 'break') sfx.crack();
      sfx.fall();
      view.syncBridges(r.state.mask, false);
      view.shake = r.outcome === 'break' ? 0.25 : 0.12;
      view.animateFall(r.state, d, r.outcome === 'break', () => {
        // Rewind to the last safe spot. The fall doesn't count as a move.
        state = prev;
        history.pop();
        moves = Math.max(0, moves - 1);
        view.load(L, state);
        view.introT = 99; view.camIntro = 0;
        busy = false;
        banner(r.outcome === 'break' ? 'The glass shattered! Try another way.' : 'Off the edge! Try another way.', 2200);
        updateHud();
      });
      return;
    }
    if (r.outcome === 'win') {
      state = r.state;
      sfx.win();
      view.animateWin(r.state, () => finish());
      return;
    }
    state = r.state;
    if (r.warpFrom && state.kind === 'block') {
      sfx.warp();
      const to: [number, number] = [state.x, state.y];
      view.animateWarp(r.warpFrom, to, () => { view.setState(state); busy = false; updateHud(); flush(); });
      updateHud();
      return;
    }
    if (r.split) {
      view.setState(state);
      view.animateSplit(state, () => { busy = false; flush(); });
      sfx.split();
      if (!localStorage.getItem('upend.seenSplit')) { banner('Split! Press <b>Space</b> or <b>⇄ Swap</b> to switch cubes. Push them side by side to rejoin.', 6000); localStorage.setItem('upend.seenSplit', '1'); }
      updateHud();
      return;
    }
    if (r.merged) { sfx.merge(); view.flash = 1.5; }
    view.setState(state);
    busy = false;
    updateHud();
    flush();
  });
}

function flush() { if (queued) { const q = queued; queued = null; move(q); } }

function undo() {
  if (!playing || busy || !history.length) return;
  state = history.pop()!;
  moves = Math.max(0, moves - 1);
  view.setState(state);
  sfx.ui();
  clearHint();
  banner('', 0);
  updateHud();
}

function restart() {
  if (!playing) return;
  sfx.ui();
  if (dailyDay !== null) startDaily(dailyDay); else startLevel(levelIndex);
}

function swap() {
  if (!playing || busy || state.kind !== 'split') return;
  state = swapShard(state);
  view.setState(state);
  sfx.ui();
  clearHint();
}

const ARROW: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Map a screen direction to the grid move whose on-screen direction matches best. */
function screenToDir(sx: number, sy: number): Dir {
  const sd = view.screenDirs();
  let best: Dir = 'N', bv = -2;
  for (const d of ['N', 'S', 'E', 'W'] as Dir[]) { const v = sd[d][0] * sx + sd[d][1] * sy; if (v > bv) { bv = v; best = d; } }
  return best;
}
function dirToArrow(d: Dir): string {
  const [x, y] = view.screenDirs()[d];
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

function hint() {
  if (!playing || busy) return;
  unlock();
  const sol = solve(L, 2_000_000, state);
  if (!sol) { banner('No way forward from here. Try <b>Undo</b> or <b>Restart</b>.'); return; }
  hintsUsed++;
  const m = sol.path[0];
  if (state.kind === 'split' && m.shard !== undefined && m.shard !== state.active) {
    $('swap').classList.add('glow');
    banner('Hint: <b>swap</b> to the other cube first.');
    return;
  }
  const arrow = dirToArrow(m.dir);
  document.querySelector(`.dpad [data-k="${arrow}"]`)?.classList.add('hint');
  const glyph = { up: '▲', down: '▼', left: '◀', right: '▶' }[arrow];
  banner(`Hint: roll <b>${glyph}</b> — the Well is ${sol.moves} move${sol.moves === 1 ? '' : 's'} away.`);
}

function finishDaily(day: number) {
  const prevBest = daily.best[day];
  if (!prevBest || moves < prevBest) daily.best[day] = moves;
  if (hintsUsed === 0) daily.hintFree[day] = true;
  saveDaily();
  const st = stars(moves, par);
  $('win-kicker').textContent = `Daily #${day} cleared`;
  $('win-stars').innerHTML = [1, 2, 3].map(k => `<span class="${k <= st ? 'on' : ''}">★</span>`).join('');
  const n = streak();
  let text = `${moves} moves · par ${par}.${hintsUsed ? '' : ' No hints!'}`;
  if (prevBest && moves >= prevBest) text += ` Your best: ${prevBest}.`;
  text += ` Streak: ${n} day${n === 1 ? '' : 's'} 🔥. New puzzle tomorrow.`;
  $('win-text').textContent = text;
  $('win-next').textContent = 'Share result';
  $('win-levels').textContent = 'Menu';
  setTimeout(() => { showOnly('win'); }, 250);
}

function shareText() {
  const day = dailyDay!;
  const best = daily.best[day];
  const st = stars(best, par);
  const n = streak();
  return `Roll the Block · Daily #${day}\n${'★'.repeat(st)}${'☆'.repeat(3 - st)} ${best} moves (par ${par})${daily.hintFree[day] ? ' · no hints' : ''}${n > 1 ? ` · 🔥${n}` : ''}\n${location.origin}${location.pathname}`;
}

async function share() {
  const text = shareText();
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text);
    $('win-next').textContent = 'Copied ✓ Paste it anywhere';
    setTimeout(() => { if (dailyDay !== null) $('win-next').textContent = 'Share result'; }, 2500);
  } catch {
    $('win-text').textContent = text;
  }
}

function finish() {
  playing = false;
  busy = false;
  if (dailyDay !== null) { finishDaily(dailyDay); return; }
  $('win-levels').textContent = 'Levels';
  const prevBest = progress.best[levelIndex];
  if (!prevBest || moves < prevBest) progress.best[levelIndex] = moves;
  saveProgress();
  const st = stars(moves, PARS[levelIndex]);
  $('win-kicker').textContent = `Level ${levelIndex + 1} cleared`;
  $('win-stars').innerHTML = [1, 2, 3].map(k => `<span class="${k <= st ? 'on' : ''}">★</span>`).join('');
  let text = `${moves} moves · par ${PARS[levelIndex]}.`;
  if (st === 3) text += moves < PARS[levelIndex] ? ' Better than par?!' : ' Perfect route!';
  else text += ` Finish in ${st === 2 ? PARS[levelIndex] : Math.ceil(PARS[levelIndex] * 1.5) + 2} or fewer for ${st + 1} ★.`;
  if (prevBest && moves >= prevBest) text += ` Your best: ${prevBest}.`;
  else if (prevBest) text += ' New best!';
  $('win-text').textContent = text;
  const last = levelIndex === LEVELS.length - 1;
  $('win-next').textContent = last ? 'All levels done ★' : 'Next level →';
  setTimeout(() => { showOnly('win'); }, 250);
}

// ---------- screens ----------
const screens = ['menu', 'levels', 'how', 'win'];
function showOnly(id: string | null) {
  for (const s of screens) $(s).hidden = s !== id;
  if (id) clearHint();
}

function renderLevels() {
  const list = $('level-list');
  list.innerHTML = '';
  const open = unlockedUpTo();
  CHAPTERS.forEach((ch, ci) => {
    const end = ci + 1 < CHAPTERS.length ? CHAPTERS[ci + 1].start : LEVELS.length;
    const sec = document.createElement('div');
    sec.className = 'chapter';
    let got = 0; for (let i = ch.start; i < end; i++) got += starsFor(i);
    sec.innerHTML = `<h3>${ch.name}<span>${ch.blurb}</span><em>★ ${got}/${(end - ch.start) * 3}</em></h3>`;
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (let i = ch.start; i < end; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      const locked = i > open;
      const s = starsFor(i);
      b.className = 'lvl' + (locked ? ' locked' : '') + (i === open && !progress.best[i] ? ' next' : '');
      b.innerHTML = locked ? `🔒<small>${i + 1}</small>` : `${i + 1}<small>${[1, 2, 3].map(k => `<span class="${k <= s ? '' : 'off'}">★</span>`).join('')}</small>`;
      b.title = locked ? `Finish level ${i} to unlock` : LEVELS[i].name;
      b.setAttribute('aria-label', locked ? `Level ${i + 1}, locked: finish level ${i}` : `Level ${i + 1}: ${LEVELS[i].name}, ${s} stars`);
      if (!locked) b.addEventListener('click', () => { unlock(); sfx.ui(); startLevel(i); });
      else b.addEventListener('click', () => { sfx.bump(); $('levels-stars').textContent = `🔒 Finish level ${open + 1} to unlock`; setTimeout(() => ($('levels-stars').textContent = `★ ${totalStars()} / ${LEVELS.length * 3}`), 2200); });
      grid.appendChild(b);
    }
    sec.appendChild(grid);
    list.appendChild(sec);
  });
  $('levels-stars').textContent = `★ ${totalStars()} / ${LEVELS.length * 3}`;
}

function openMenu() {
  playing = false;
  $('hud').hidden = true;
  $('stars-total').textContent = `★ ${totalStars()}/${LEVELS.length * 3}`;
  $('play').textContent = progress.best[0] ? `Continue · Level ${unlockedUpTo() + 1}` : 'Play';
  const t = todayNum(), n = streak();
  $('daily-btn').innerHTML = `Daily puzzle <span class="muted">${daily.best[t] ? `✓ Done · ${daily.best[t]} moves` : `#${t}`}${n ? ` · 🔥${n} day${n === 1 ? '' : 's'}` : ''}</span><small class="sub">${daily.best[t] ? 'Come back tomorrow for a new one' : 'A new puzzle every day, the same for everyone'}</small>`;
  showOnly('menu');
}
function openLevels() {
  playing = false;
  dailyDay = null;
  renderLevels();
  showOnly('levels');
  // Jump to the next level to play, so later chapters aren't hidden below the fold.
  const next = document.querySelector('#level-list .lvl.next') || document.querySelectorAll('#level-list .lvl:not(.locked)')[unlockedUpTo()];
  if (next && unlockedUpTo() > 0) next.scrollIntoView({ block: 'center' });
}

$('play').addEventListener('click', () => { unlock(); sfx.ui(); startLevel(unlockedUpTo()); });
$('daily-btn').addEventListener('click', () => { unlock(); sfx.ui(); startDaily(); });
$('levels-btn').addEventListener('click', () => { unlock(); sfx.ui(); openLevels(); });
$('how-btn').addEventListener('click', () => { unlock(); sfx.ui(); showOnly('how'); });
$('how-close').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('how-back').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('levels-back').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('to-levels').addEventListener('click', () => { sfx.ui(); $('hud').hidden = true; openLevels(); });
$('win-next').addEventListener('click', () => { sfx.ui(); if (dailyDay !== null) { void share(); return; } if (levelIndex < LEVELS.length - 1) startLevel(levelIndex + 1); else openLevels(); });
$('win-replay').addEventListener('click', () => { sfx.ui(); if (dailyDay !== null) startDaily(dailyDay); else startLevel(levelIndex); });
$('win-levels').addEventListener('click', () => { sfx.ui(); $('hud').hidden = true; if (dailyDay !== null) { dailyDay = null; openMenu(); } else openLevels(); });
$('undo').addEventListener('click', undo);
$('restart').addEventListener('click', restart);
$('hint').addEventListener('click', hint);
$('swap').addEventListener('click', swap);

const mb = $('music-btn'), sb = $('sfx-btn');
const syncToggles = () => { const p = getPrefs(); mb.setAttribute('aria-pressed', String(p.musicOn)); sb.setAttribute('aria-pressed', String(p.sfxOn)); };
mb.addEventListener('click', () => { unlock(); setMusic(!getPrefs().musicOn); syncToggles(); });
sb.addEventListener('click', () => { unlock(); setSfx(!getPrefs().sfxOn); syncToggles(); sfx.ui(); });
syncToggles();

// d-pad: press fires immediately (pointerdown) for snappy touch play
document.querySelectorAll<HTMLButtonElement>('.dpad button').forEach(b => {
  b.addEventListener('pointerdown', e => { e.preventDefault(); const [x, y] = ARROW[b.dataset.k!]; move(screenToDir(x, y)); });
});

// keyboard
window.addEventListener('keydown', e => {
  const k = e.key;
  if (!$('win').hidden && dailyDay !== null && (k === 'Enter' || k === ' ')) { e.preventDefault(); return; }
  if (!$('win').hidden && (k === 'r' || k === 'R')) { $('win-replay').click(); return; }
  if (!$('win').hidden && (k === 'Enter' || k === ' ')) { e.preventDefault(); $('win-next').click(); return; }
  if (k === 'Escape') { if (playing) { $('hud').hidden = true; openLevels(); } else if (!$('levels').hidden || !$('how').hidden) openMenu(); return; }
  if (!playing) return;
  const map: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
  if (map[k]) { e.preventDefault(); const [x, y] = ARROW[map[k]]; move(screenToDir(x, y)); return; }
  if (k === ' ' || k === 'Tab' || k === 'q' || k === 'Q') { e.preventDefault(); swap(); return; }
  if (k === 'z' || k === 'Z' || k === 'u' || k === 'U' || k === 'Backspace') { e.preventDefault(); undo(); return; }
  if (k === 'r' || k === 'R') { restart(); return; }
  if (k === 'h' || k === 'H') { hint(); return; }
});

// swipe on the canvas
let touchStart: { x: number; y: number; t: number } | null = null;
canvas.addEventListener('pointerdown', e => { touchStart = { x: e.clientX, y: e.clientY, t: performance.now() }; unlock(); });
canvas.addEventListener('pointerup', e => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
  touchStart = null;
  if (Math.hypot(dx, dy) < 24) return;
  const l = Math.hypot(dx, dy);
  move(screenToDir(dx / l, dy / l));
});
canvas.addEventListener('pointercancel', () => (touchStart = null));

// ---------- loop ----------
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  view.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Menu backdrop: show the next level slowly behind the menu.
view.load(L = parseLevel(LEVELS[unlockedUpTo()]), (state = initialState(L)));
openMenu();

// service worker (relative so it works under any base path)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// test hook
(window as unknown as { __upend: unknown }).__upend = {
  get state() { return state; }, get moves() { return moves; }, get level() { return levelIndex; }, get playing() { return playing; }, get busy() { return busy; },
  get cam() { const c = view.camera; return { pos: c.position.toArray(), aspect: c.aspect, fov: c.fov, w: view.w, h: view.h }; },
  start: startLevel, startDaily, get daily() { return daily; }, get par() { return par; }, shareText: () => shareText(), move, swap, screenDirs: () => view.screenDirs(), solve: () => solve(L, 2_000_000, state), levels: LEVELS.length, pars: PARS,
};
void hintsUsed;
