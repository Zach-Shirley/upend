import './style.css';
import { GEMS } from './gems';
import { SKINS, nextSkin, openedBy } from './skins';
import { withTiles, touches, parseLevel, initialState, step, swapShard, solve, stars, blockCells, type Dir, type Level, type State } from './engine';
import { LEVELS, CHAPTERS, PARS } from './levels';
import { DAILY } from './daily';
import { View } from './render';
import { readStore, writeStore } from './store';
import { getPrefs, setMusic, setSfx, sfx, unlock, pauseAudio } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- progress ----------
// `cleared`: finished at all (the normal way to play). `best`: fewest moves in a ★ star run.
// Saves from before star runs existed only had `best`; those levels count as cleared too.
// `gems`: levels whose gem you carried into the Well.
type Progress = { best: Record<number, number>; cleared: Record<number, boolean>; gems: Record<number, boolean> };
function loadProgress(): Progress {
  try {
    const p = JSON.parse(readStore('upend.progress') || '{}');
    const best = p.best || {}, cleared = p.cleared || {};
    for (const k of Object.keys(best)) cleared[+k] = true;
    return { best, cleared, gems: p.gems || {} };
  } catch { return { best: {}, cleared: {}, gems: {} }; }
}
let progress = loadProgress();
const saveProgress = () => writeStore('upend.progress', JSON.stringify(progress));
const gemCount = () => LEVELS.reduce((n, _, i) => n + (GEMS[i] && progress.gems[i] ? 1 : 0), 0);
const GEM_TOTAL = GEMS.filter(g => g).length;
/** The level as played: its map, plus the spare tile some gems stand on. */
const levelDef = (i: number) => (GEMS[i]?.add ? withTiles(LEVELS[i], GEMS[i]!.add!) : LEVELS[i]);
const starsFor = (i: number) => (progress.best[i] ? stars(progress.best[i], PARS[i]) : 0);
const totalStars = () => LEVELS.reduce((a, _, i) => a + starsFor(i), 0);
const unlockedUpTo = () => { let i = 0; while (i < LEVELS.length && progress.cleared[i]) i++; return Math.min(i, LEVELS.length - 1); };
/** Two levels past your cleared count stay open, so one tricky level never blocks the rest. */
const isOpen = (i: number) => i < clearedCount() + 3;
/** Where Continue goes: the first uncleared level past the furthest one you've cleared, else the first uncleared. */
const nextUp = () => { let hi = -1; LEVELS.forEach((_, i) => { if (progress.cleared[i]) hi = i; }); return hi + 1 < LEVELS.length ? hi + 1 : unlockedUpTo(); };
const clearedCount = () => LEVELS.reduce((a, _, i) => a + (progress.cleared[i] ? 1 : 0), 0);
const chapterOf = (i: number) => { let c = 0; CHAPTERS.forEach((ch, k) => { if (i >= ch.start) c = k; }); return c; };

// ---------- daily puzzle ----------
// One puzzle a day from a solver-proven pool, the same for everyone. Day 1 is 2026-12-04 (local time).
const DAY0 = new Date(2026, 11, 4).getTime();
const todayNum = () => { const n = new Date(); return Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - DAY0) / 864e5) + 1; };
const dailyDef = (day: number) => DAILY[(((day - 1) % DAILY.length) + DAILY.length) % DAILY.length];
type DailySave = { best: Record<number, number>; hintFree: Record<number, boolean>; solved: Record<number, boolean> };
function loadDaily(): DailySave {
  try {
    const d = JSON.parse(readStore('upend.daily') || '{}');
    const solved = d.solved || {}; for (const k of Object.keys(d.best || {})) solved[+k] = true;
    return { best: d.best || {}, hintFree: d.hintFree || {}, solved };
  } catch { return { best: {}, hintFree: {}, solved: {} }; }
}
let daily = loadDaily();
const saveDaily = () => writeStore('upend.daily', JSON.stringify(daily));
/** Days in a row solved, ending today (or yesterday, if today isn't solved yet). */
function streak() { let d = todayNum(); if (!daily.solved[d]) d--; let n = 0; while (daily.solved[d]) { n++; d--; } return n; }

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

// ---------- block looks ----------
let skin = Math.max(0, SKINS.findIndex(s => s.name === readStore('upend.block')));
if (SKINS[skin].need > gemCount()) skin = 0;
view.setSkin(SKINS[skin]);
function useSkin(i: number) { skin = i; view.setSkin(SKINS[i]); writeStore('upend.block', SKINS[i].name); }

// ---------- game state ----------
let levelIndex = 0;
let L: Level = parseLevel(LEVELS[0]);
let state: State = initialState(L);
let history: State[] = [];
/** This level's gem, whether the block is carrying it, and what it was carrying before each move (for Undo). */
let gemAt: [number, number] | null = null;
let gemHeld = false;
let heldBefore: boolean[] = [];
let moves = 0;
let playing = false;
let busy = false;
/** Presses made while the block is still moving, played in order as soon as it settles. */
type Action = Dir | 'swap' | 'undo' | 'hint';
let queue: Action[] = [];
const QUEUE_MAX = 3;
function enqueue(a: Action) { if (queue.length < QUEUE_MAX) queue.push(a); }
let hintsUsed = 0;
let glassTold = false;
let wellTold = false;
let hintTaps = 0;
let skipOffered = false;
/** Day number while playing the Daily Puzzle, otherwise null. */
let dailyDay: number | null = null;
let par = PARS[0];
/** ★ Star run: count moves against par. Off by default; offered after you clear a level. */
let starRun = false;
const CHEERS = ['Nice!', 'Nailed it!', 'Smooth!', 'Got it!', 'Clean!', 'Boom!', 'Sweet!', 'Like a pro!'];

function startDaily(day = todayNum(), stars = false) {
  dailyDay = day;
  starRun = stars;
  const d = dailyDef(day);
  par = d.par;
  begin(d);
  $('hud-chapter').textContent = `Daily puzzle · ${new Date(2026, 11, 3 + day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  $('hud-name').textContent = `Daily #${day}`;
  $('hud-par').textContent = String(par);
  updateHud();
  if (starRun) banner(`★ Star run: solve it in ${par} moves for ★★★.${daily.best[day] ? ` Your best: ${daily.best[day]}.` : ''}`, 4500);
  else banner(daily.solved[day] ? 'You solved today\'s puzzle! Play it again any time.' : 'Today\'s puzzle!' + mechanicTip(d.map.join('')), 6500);
}

/** The Daily can use pieces the campaign hasn't taught this player yet, so explain the ones in today's map. */
function mechanicTip(map: string) {
  const met = (name: string) => progress.cleared[CHAPTERS.find(c => c.name === name)!.start];
  const tips: string[] = [];
  if (map.includes('T') && !met('Split')) tips.push('Stand on the purple <b>split pad</b> to become two cubes.');
  if (map.includes('P') && !met('Warp')) tips.push('Stand upright on a blue <b>portal</b> to pop out of its twin.');
  if (map.includes('s') && !met('Circuit')) tips.push('Round <b>switches</b> raise bridges.');
  if (map.includes('h') && !met('Circuit')) tips.push('<b>✚ Switches</b> need you standing up.');
  if (map.includes('F') && !met('Glass')) tips.push('Lie flat to cross orange <b>glass</b>.');
  if (map.includes('I') && !met('Frost')) tips.push('The block slides across pale <b>ice</b>.');
  return tips.slice(0, 2).map(t => ' ' + t).join('');
}

function begin(def: (typeof LEVELS)[number]) {
  L = parseLevel(def);
  state = initialState(L);
  history = [];
  heldBefore = [];
  gemHeld = false;
  gemAt = null;
  moves = 0;
  hintsUsed = 0;
  glassTold = wellTold = skipOffered = false;
  hintTaps = 0;
  busy = false;
  queue = [];
  view.load(L, state);
  view.setGem(null, false);
  playing = true;
  showOnly(null);
  $('hud').hidden = false;
  updateHud();
}

function startLevel(i: number, stars = false) {
  levelIndex = i;
  dailyDay = null;
  starRun = stars;
  par = PARS[i];
  begin(levelDef(i));
  gemAt = GEMS[i]?.at ?? null;
  view.setGem(gemAt, !!progress.gems[i]);
  const ch = CHAPTERS[chapterOf(i)];
  $('hud-chapter').textContent = `${ch.name} · ${i + 1}/${LEVELS.length}`;
  $('hud-name').textContent = LEVELS[i].name;
  $('hud-par').textContent = String(PARS[i]);
  updateHud();
  // A phone has no arrow keys, so its first tip only names what is there.
  const tip = i === 0 && matchMedia('(pointer: coarse)').matches ? '<b>Swipe</b>, or use the arrows below, to roll. Stand the block upright on the glowing <b>Well</b>.' : LEVELS[i].tip;
  if (starRun) banner(`★ Star run: reach the Well in ${PARS[i]} moves for ★★★.${progress.best[i] ? ` Your best: ${progress.best[i]}.` : ''}`, 4500);
  else if (gemAt && !gemCount() && i < 8) levelTip(`${tip ? tip + '<br>' : ''}Roll over the <b class="c-gem">gem</b> on the way. Gems open new blocks!`);
  else if (tip) levelTip(tip); else banner('', 0);
  writeStore('upend.last', String(i));
}

function updateHud() {
  // Moves, par and stars only show in a ★ star run; normal play is just you and the block.
  $('stat').hidden = !starRun;
  $('hud-moves').textContent = String(moves);
  // Live star forecast: what this run would earn if it ended now at this count.
  const st = stars(Math.max(moves, 1), par);
  $('hud-stars').innerHTML = [1, 2, 3].map(k => `<span class="${k <= st ? 'on' : ''}">★</span>`).join('');
  $('hud-stars').title = st === 3 ? `Finish in ${par} moves or fewer for 3 stars` : st === 2 ? `Finish in ${Math.ceil(par * 1.5) + 2} or fewer for 2 stars` : 'Any finish earns 1 star';
  $('swap').hidden = state.kind !== 'split';
  const gp = $('gem-pill');
  gp.hidden = !gemAt;
  gp.classList.toggle('on', gemHeld);
  gp.setAttribute('aria-label', gemHeld ? 'You have the gem' : 'Show the way to the gem');
  ($('undo') as HTMLButtonElement).disabled = history.length === 0;
  $('undo').style.opacity = history.length ? '1' : '0.45';
}

let bannerTimer = 0;
// A level's own tip stays until it has been up 6.5 s and the player has made 3 moves, so slow readers don't lose it.
let tipUntil = 0;
function levelTip(text: string) {
  banner(text);
  clearTimeout(bannerTimer);
  tipUntil = performance.now() + 6500;
}
function tipMoved() {
  if (!tipUntil || moves < 3) return;
  bannerTimer = window.setTimeout(() => banner('', 0), Math.max(0, tipUntil - performance.now()));
  tipUntil = 0;
}
function banner(text: string, ms = 2600) {
  const b = $('banner');
  clearTimeout(bannerTimer);
  tipUntil = 0;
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
  unlock();
  if (busy) { enqueue(d); return; }
  clearHint();
  const prev = state;
  const r = step(L, prev, d);
  if (r.outcome === 'blocked') { busy = true; sfx.bump(); view.bump(d, () => { busy = false; while (queue[0] === d) queue.shift(); flush(); }); return; }
  if (r.outcome === 'fall' || r.outcome === 'break') {
    // Not allowed: the block leans that way and rocks back. Nothing is lost, no move counted.
    busy = true;
    sfx.bump();
    const glass = r.outcome === 'break' && r.state.kind === 'block' ? r.state.y * L.w + r.state.x : undefined;
    if (glass !== undefined) {
      sfx.tink();
      if (!glassTold) { glassTold = true; banner('Glass can\'t hold the block <b>standing up</b>. Lie it down to cross.', 3200); }
    }
    const ns = r.state;
    const overWell = ns.kind === 'block' ? ns.o !== 'U' && blockCells(ns.x, ns.y, ns.o).some(([x, y]) => x === L.goal[0] && y === L.goal[1])
      : (ns.active === 0 ? ns.a : ns.b).join() === L.goal.join();
    if (overWell && !wellTold) {
      wellTold = true;
      banner(ns.kind === 'block' ? 'So close! The block has to land <b>standing up</b> to drop into the Well.' : 'One cube is too small for the Well. <b>Rejoin</b> them first.', 3600);
    }
    view.nope(d, () => { busy = false; while (queue[0] === d) queue.shift(); flush(); }, glass);
    return;
  }
  busy = true;
  moves++;
  history.push(prev);
  heldBefore.push(gemHeld);
  const rests = r.slid ? [r.first!, ...r.slid] : [r.state];
  // which of the rests on this move picks the gem up, if any
  const pickAt = gemAt && !gemHeld ? rests.findIndex(q => touches(q, gemAt!)) : -1;
  if (pickAt >= 0) gemHeld = true;
  updateHud();
  tipMoved();
  // Save a win now, so leaving or restarting while it animates can't lose it or file it under another level.
  if (r.outcome === 'win') finish();
  const isShard = prev.kind === 'split';
  // On ice the block rolls on by itself: play each extra roll, a little quicker, before the usual landing.
  const rollFrom = (k: number, from: State, done: () => void) => {
    if (k === rests.length) { done(); return; }
    if (k > 0) sfx.slide(k);
    view.animateRoll(from, d, rests[k], k === 0 ? (isShard ? 0.13 : 0.17) : 0.12, () => {
      if (k === 0) { if (isShard) sfx.shard(); else sfx.roll(rests[0].kind === 'block' && rests[0].o === 'U'); }
      if (k === pickAt) { view.takeGem(); sfx.gem(); if (!progress.gems[levelIndex] && !gemCount()) banner('Got the <b class="c-gem">gem</b>! Now reach the Well to keep it.', 3600); }
      rollFrom(k + 1, rests[k], done);
    });
  };
  // the first slide ever gets a word of explanation (the chapter's first tip may have scrolled away)
  if (r.slid && !readStore('upend.seenIce')) { writeStore('upend.seenIce', '1'); banner('Whee! On <b>ice</b> the block keeps rolling until it reaches solid ground.', 4000); }
  rollFrom(0, prev, () => {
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
    if (r.outcome === 'win') {
      state = r.state;
      if (tipUntil) banner('', 0);
      sfx.win();
      view.animateWin(r.state, () => { playing = false; busy = false; showWin(r.state); });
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
      if (!readStore('upend.seenSplit')) { banner('Split! Press <b>Space</b> or <b>⇄ Swap</b> to switch cubes. Push them side by side to rejoin.', 6000); writeStore('upend.seenSplit', '1'); }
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

function flush() {
  while (!busy && playing && queue.length) {
    const a = queue.shift()!;
    if (a === 'swap') swap(); else if (a === 'undo') undo(); else if (a === 'hint') hint(); else move(a);
  }
}

function undo() {
  if (!playing) return;
  if (busy) { enqueue('undo'); return; }
  if (!history.length) return;
  state = history.pop()!;
  gemHeld = heldBefore.pop() ?? false;
  if (gemAt) view.showGem(!gemHeld);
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
  if (dailyDay !== null) startDaily(dailyDay, starRun); else startLevel(levelIndex, starRun);
}

function swap() {
  if (!playing) return;
  if (busy) { enqueue('swap'); return; }
  if (state.kind !== 'split') return;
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

function hint(toGem = false) {
  if (!playing) return;
  if (busy) { enqueue('hint'); return; }
  unlock();
  clearHint();
  const sol = solve(L, 2_000_000, state, toGem ? gemAt! : undefined);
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
  if (toGem) { banner(`Hint to the <b class="c-gem">gem</b>: roll <b>${glyph}</b>`); return; }
  hintTaps++;
  const nx = levelIndex + 1;
  if (hintTaps >= 3 && !skipOffered && dailyDay === null && !starRun && !progress.cleared[levelIndex] && nx < LEVELS.length && isOpen(nx)) {
    skipOffered = true;
    banner(`Hint: roll <b>${glyph}</b><br>Tricky one! <button type="button" class="skip" id="skip">Skip it for now →</button>`, 9000);
    $('skip').addEventListener('click', e => { e.stopPropagation(); sfx.ui(); startLevel(nx); });
    return;
  }
  banner(`Hint${gemAt && !gemHeld && !starRun ? ' to the Well' : ''}: roll <b>${glyph}</b>${starRun ? ` (${sol.moves} to go)` : ''}`);
}

/** Show the win card, unless the player already left for the level list or started another level. */
function showWin(won: State) { setTimeout(() => { if (state === won && !$('hud').hidden) showOnly('win'); }, 250); }

function finishDaily(day: number) {
  $('win-gem').hidden = true;
  daily.solved[day] = true;
  const n = streak();
  const streakTxt = ` Streak: ${n} day${n === 1 ? '' : 's'} 🔥`;
  if (starRun) {
    const prevBest = daily.best[day];
    if (!prevBest || moves < prevBest) daily.best[day] = moves;
    if (hintsUsed === 0) daily.hintFree[day] = true;
    const st = stars(moves, par);
    $('win-stars').innerHTML = [1, 2, 3].map(k => `<span class="${k <= st ? 'on' : ''}">★</span>`).join('');
    $('win-kicker').textContent = st === 3 ? 'Perfect run!' : `Daily #${day} solved`;
    $('win-text').textContent = `${moves} moves · par ${par}.${st < 3 ? ` Try ${par} for ★★★.` : ''}${streakTxt}`;
    $('win-replay').textContent = '★ Try again';
  } else {
    $('win-stars').innerHTML = '<span class="cheer">✓</span>';
    $('win-kicker').textContent = `Daily #${day} solved!`;
    $('win-text').textContent = `${CHEERS[Math.floor(Math.random() * CHEERS.length)]}${streakTxt}. New puzzle tomorrow.`;
    $('win-replay').textContent = '★ Star run';
  }
  saveDaily();
  $('win-next').textContent = 'Share result';
  $('win-levels').textContent = 'Menu';
}

function shareText() {
  const day = dailyDay!;
  const best = daily.best[day];
  const n = streak();
  const line = best ? `${'★'.repeat(stars(best, par))}${'☆'.repeat(3 - stars(best, par))} ${best} moves (par ${par})${daily.hintFree[day] ? ' · no hints' : ''}` : '✅ Solved';
  return `Roll the Block · Daily #${day}\n${line}${n > 1 ? ` · 🔥${n}` : ''}\n${location.origin}${location.pathname}`;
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

/** Save the win and fill in the win card; the card itself shows after the animation. */
function finish() {
  if (dailyDay !== null) { finishDaily(dailyDay); return; }
  $('win-levels').textContent = 'Levels';
  progress.cleared[levelIndex] = true;
  const newGem = gemHeld && !progress.gems[levelIndex];
  if (newGem) progress.gems[levelIndex] = true;
  const p = PARS[levelIndex];
  if (starRun) {
    const prevBest = progress.best[levelIndex];
    if (!prevBest || moves < prevBest) progress.best[levelIndex] = moves;
    const st = stars(moves, p);
    $('win-kicker').textContent = st === 3 ? 'Perfect run!' : `Level ${levelIndex + 1} cleared`;
    $('win-stars').innerHTML = [1, 2, 3].map(k => `<span class="${k <= st ? 'on' : ''}">★</span>`).join('');
    let text = `${moves} moves · par ${p}.`;
    if (st === 3) text += moves < p ? ' Better than par?!' : ' Shortest route there is!';
    else text += ` Finish in ${st === 2 ? p : Math.ceil(p * 1.5) + 2} or fewer for ${st + 1} ★.`;
    if (prevBest && moves >= prevBest) text += ` Your best: ${prevBest}.`;
    else if (prevBest) text += ' New best!';
    $('win-text').textContent = text;
    $('win-replay').textContent = '★ Try again';
  } else {
    $('win-kicker').textContent = `Level ${levelIndex + 1} cleared!`;
    $('win-stars').innerHTML = '<span class="cheer">✓</span>';
    const s3 = starsFor(levelIndex);
    $('win-text').textContent = `${CHEERS[Math.floor(Math.random() * CHEERS.length)]}${s3 ? ` Your star run: ${'★'.repeat(s3)}.` : ' Up for a challenge? Replay it as a ★ star run.'}`;
    $('win-replay').textContent = '★ Star run';
  }
  winGem(newGem);
  saveProgress();
  const last = levelIndex === LEVELS.length - 1;
  $('win-next').textContent = last ? (clearedCount() === LEVELS.length ? 'All levels done ✓' : 'Back to levels') : 'Next level →';
}

/** The gem line on the win card: a new gem and what it brings, or a nudge that one is still out there. */
let offer: { skin?: number } | null = null;
function winGem(fresh: boolean) {
  const el = $('win-gem'), n = gemCount(), next = nextSkin(n), open = fresh ? openedBy(n) : -1;
  offer = null;
  el.hidden = !gemAt || (!fresh && !!progress.gems[levelIndex]);
  if (el.hidden) return;
  if (open >= 0) {
    el.innerHTML = `${skinIcon(open)}<span><b>New block: ${SKINS[open].name}!</b></span>`;
    offer = { skin: open };
    $('win-replay').textContent = 'Use it';
    if (!starRun) $('win-text').textContent = CHEERS[Math.floor(Math.random() * CHEERS.length)];
  } else if (fresh) {
    el.innerHTML = `<i class="gem"></i><span><b>Gem ${n}!</b>${next ? ` ${next.need - n} more for a new block.` : ''}</span>`;
  } else if (!starRun) {
    el.innerHTML = '<i class="gem off"></i><span>You left a gem behind.</span>';
    offer = {};
    $('win-replay').textContent = 'Get the gem';
    $('win-text').textContent = CHEERS[Math.floor(Math.random() * CHEERS.length)];
  } else el.hidden = true;
}
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const skinIcon = (i: number) => { const s = SKINS[i]; return `<i class="skin${s.rainbow ? ' rainbow' : ''}" style="--body:${hex(s.body)};--seam:${hex(s.seam)}"></i>`; };
function renderBlocks() {
  const n = gemCount(), next = nextSkin(n);
  $('blocks-gems').innerHTML = `<i class="gem"></i> ${n}/${GEM_TOTAL}`;
  $('blocks-text').textContent = next ? `${next.need - n} more gem${next.need - n === 1 ? '' : 's'} for ${next.name}.` : 'Every block is yours!';
  const box = $('skins');
  box.innerHTML = '';
  SKINS.forEach((s, i) => {
    const b = document.createElement('button'), open = s.need <= n;
    b.type = 'button';
    b.className = 'skin-card' + (i === skin ? ' on' : '') + (open ? '' : ' locked');
    b.innerHTML = `${skinIcon(i)}<b>${s.name}</b><small>${i === skin ? 'In use' : open ? 'Use' : `<i class="gem"></i> ${s.need}`}</small>`;
    b.setAttribute('aria-label', open ? `${s.name}${i === skin ? ', in use' : ''}` : `${s.name}, needs ${s.need} gems`);
    b.addEventListener('click', () => { if (!open) { sfx.bump(); return; } unlock(); sfx.ui(); useSkin(i); renderBlocks(); });
    box.appendChild(b);
  });
}

// ---------- screens ----------
const screens = ['menu', 'levels', 'blocks', 'how', 'win'];
function showOnly(id: string | null) {
  for (const s of screens) $(s).hidden = s !== id;
  if (id) clearHint();
}

function renderLevels() {
  const list = $('level-list');
  list.innerHTML = '';
  const open = nextUp();
  CHAPTERS.forEach((ch, ci) => {
    const end = ci + 1 < CHAPTERS.length ? CHAPTERS[ci + 1].start : LEVELS.length;
    const sec = document.createElement('div');
    sec.className = 'chapter';
    let got = 0, done = 0, gems = 0; for (let i = ch.start; i < end; i++) { got += starsFor(i); if (GEMS[i] && progress.gems[i]) gems++; if (progress.cleared[i]) done++; }
    sec.innerHTML = `<h3>${ch.name}<span>${ch.blurb}</span><em>✓ ${done}/${end - ch.start}${gems ? ` · <i class="gem"></i> ${gems}` : ''}${got ? ` · ★ ${got}` : ''}</em></h3>`;
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (let i = ch.start; i < end; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      const locked = !isOpen(i);
      const s = starsFor(i);
      const done = !!progress.cleared[i];
      b.className = 'lvl' + (locked ? ' locked' : '') + (i === open && !done ? ' next' : '') + (done ? ' done' : '');
      b.innerHTML = locked ? `🔒<small>${i + 1}</small>` : `${i + 1}<small>${s ? [1, 2, 3].map(k => `<span class="${k <= s ? '' : 'off'}">★</span>`).join('') : done ? '<span class="tick">✓</span>' : '&nbsp;'}</small>${!locked && GEMS[i] && (done || progress.gems[i]) ? `<i class="gem${progress.gems[i] ? '' : ' off'}"></i>` : ''}`;
      b.title = locked ? 'Clear more levels to unlock' : LEVELS[i].name;
      b.setAttribute('aria-label', locked ? `Level ${i + 1}, locked: clear more levels first` : `Level ${i + 1}: ${LEVELS[i].name}${done ? ', cleared' : ''}${progress.gems[i] ? ', gem found' : ''}${s ? `, ${s} stars` : ''}`);
      if (!locked) b.addEventListener('click', () => { unlock(); sfx.ui(); startLevel(i); });
      else b.addEventListener('click', () => { sfx.bump(); $('levels-stars').textContent = '🔒 Clear one to unlock more'; setTimeout(() => ($('levels-stars').textContent = levelsSummary()), 2200); });
      grid.appendChild(b);
    }
    sec.appendChild(grid);
    list.appendChild(sec);
  });
  $('levels-stars').textContent = levelsSummary();
}
const levelsSummary = () => `✓ ${clearedCount()}/${LEVELS.length}${totalStars() ? ` · ★ ${totalStars()}` : ''}`;

function openMenu() {
  playing = false;
  $('hud').hidden = true;
  $('stars-total').textContent = `✓ ${clearedCount()}/${LEVELS.length}`;
  $('play').textContent = clearedCount() ? `Continue · Level ${nextUp() + 1}` : 'Play';
  const t = todayNum(), n = streak();
  $('daily-btn').innerHTML = `Daily puzzle <span class="muted">${daily.solved[t] ? '✓ Done' : `#${t}`}${n ? ` · 🔥${n} day${n === 1 ? '' : 's'}` : ''}</span><small class="sub">${daily.solved[t] ? 'Come back tomorrow for a new one' : 'A new puzzle every day, the same for everyone'}</small>`;
  $('gems-total').innerHTML = `<i class="gem"></i> ${gemCount()}`;
  showOnly('menu');
}
function openLevels() {
  playing = false;
  dailyDay = null;
  renderLevels();
  showOnly('levels');
  // Jump to the next level to play, so later chapters aren't hidden below the fold.
  const next = document.querySelector('#level-list .lvl.next') || document.querySelector('#level-list .lvl');
  if (next && clearedCount() > 0) next.scrollIntoView({ block: 'center' });
}

$('play').addEventListener('click', () => { unlock(); sfx.ui(); startLevel(nextUp()); });
$('daily-btn').addEventListener('click', () => { unlock(); sfx.ui(); startDaily(); });
$('levels-btn').addEventListener('click', () => { unlock(); sfx.ui(); openLevels(); });
$('blocks-btn').addEventListener('click', () => { unlock(); sfx.ui(); renderBlocks(); showOnly('blocks'); });
$('blocks-back').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('how-btn').addEventListener('click', () => { unlock(); sfx.ui(); showOnly('how'); });
$('how-close').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('how-back').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('levels-back').addEventListener('click', () => { sfx.ui(); openMenu(); });
$('to-levels').addEventListener('click', () => { sfx.ui(); $('hud').hidden = true; openLevels(); });
$('win-next').addEventListener('click', () => { sfx.ui(); if (dailyDay !== null) { void share(); return; } if (levelIndex < LEVELS.length - 1) startLevel(levelIndex + 1); else openLevels(); });
// The win card's second button: fetch the gem you missed, use a block you just opened, or else a ★ star run.
$('win-replay').addEventListener('click', () => {
  sfx.ui();
  if (dailyDay === null && offer) {
    if (offer.skin === undefined) { startLevel(levelIndex); return; }
    useSkin(offer.skin); offer = null;
    $('win-replay').textContent = '★ Star run';
    $('win-gem').innerHTML = `${skinIcon(skin)}<span><b>${SKINS[skin].name}</b> it is!</span>`;
    return;
  }
  if (dailyDay !== null) startDaily(dailyDay, true); else startLevel(levelIndex, true);
});
$('win-levels').addEventListener('click', () => { sfx.ui(); $('hud').hidden = true; if (dailyDay !== null) { dailyDay = null; openMenu(); } else openLevels(); });
/** Act the moment a finger lands: browsers drop the later "click" when another touch follows quickly (two thumbs). */
function onPress(id: string, fn: () => void) {
  $(id).addEventListener('pointerdown', e => { if (e.button === 0) fn(); });
  $(id).addEventListener('click', e => { if (e.detail === 0) fn(); }); // keyboard and screen readers
}
onPress('undo', undo);
$('restart').addEventListener('click', restart);
onPress('hint', () => hint());
// the gem beside the level name: tap it to be shown the way there
$('gem-pill').addEventListener('click', () => {
  $('gem-pill').blur();
  if (gemHeld) banner('You have the <b class="c-gem">gem</b>. Reach the Well to keep it.'); else if (gemAt) hint(true);
});
onPress('swap', swap);

const mb = $('music-btn'), sb = $('sfx-btn');
const syncToggles = () => { const p = getPrefs(); mb.setAttribute('aria-pressed', String(p.musicOn)); sb.setAttribute('aria-pressed', String(p.sfxOn)); const any = p.musicOn || p.sfxOn; $('mute').textContent = any ? '🔊' : '🔇'; $('mute').setAttribute('aria-label', any ? 'Mute' : 'Unmute'); };
const mute = $('mute');
mute.addEventListener('click', () => { unlock(); const p = getPrefs(); const on = !(p.musicOn || p.sfxOn); setMusic(on); setSfx(on); syncToggles(); sfx.ui(); mute.blur(); });
document.addEventListener('visibilitychange', () => pauseAudio(document.hidden));
window.addEventListener('pagehide', () => pauseAudio(true));
window.addEventListener('pageshow', () => pauseAudio(document.hidden));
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
  if (!$('win').hidden && dailyDay !== null && (k === 'Enter' || k === ' ')) { if (!(e.target instanceof HTMLButtonElement)) e.preventDefault(); return; }
  if (!$('win').hidden && (k === 'r' || k === 'R')) { sfx.ui(); if (dailyDay !== null) startDaily(dailyDay, starRun); else startLevel(levelIndex, starRun); return; }
  if (!$('win').hidden && (k === 'Enter' || k === ' ')) { if (e.target instanceof HTMLButtonElement && $('win').contains(e.target)) return; e.preventDefault(); $('win-next').click(); return; }
  if (k === 'Escape') { if (playing) { $('hud').hidden = true; openLevels(); } else if (!$('levels').hidden || !$('how').hidden || !$('blocks').hidden) openMenu(); return; }
  if (!playing) return;
  const map: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
  if (map[k]) { e.preventDefault(); if (e.repeat && busy && queue.length) return; const [x, y] = ARROW[map[k]]; move(screenToDir(x, y)); return; }
  if (k === ' ' || k === 'Tab' || k === 'q' || k === 'Q') { e.preventDefault(); swap(); return; }
  if (k === 'z' || k === 'Z' || k === 'u' || k === 'U' || k === 'Backspace') { e.preventDefault(); undo(); return; }
  if (k === 'r' || k === 'R') { restart(); return; }
  if (k === 'h' || k === 'H') { hint(); return; }
});

// swipe on the canvas
let touchStart: { id: number; x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', e => { unlock(); touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
// Roll as soon as the finger has clearly travelled, rather than waiting for it to lift.
canvas.addEventListener('pointermove', e => {
  if (touchStart?.id !== e.pointerId) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y, l = Math.hypot(dx, dy);
  if (l < 28) return;
  touchStart = null;
  move(screenToDir(dx / l, dy / l));
});
const endTouch = (e: PointerEvent) => { if (touchStart?.id === e.pointerId) touchStart = null; };
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);

// ---------- loop ----------
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  view.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Menu backdrop: show the next level slowly behind the menu.
view.load(L = parseLevel(levelDef(nextUp())), (state = initialState(L)));
openMenu();

// service worker (relative so it works under any base path)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// test hook
(window as unknown as { __upend: unknown }).__upend = {
  get state() { return state; }, get gem() { return { at: gemAt, held: gemHeld, count: gemCount() }; }, get moves() { return moves; }, get level() { return levelIndex; }, get playing() { return playing; }, get busy() { return busy; },
  get cam() { const c = view.camera; return { pos: c.position.toArray(), aspect: c.aspect, fov: c.fov, w: view.w, h: view.h }; },
  start: startLevel, startDaily, gemPath: () => (gemAt && !gemHeld ? solve(L, 2_000_000, state, gemAt)?.path ?? [] : []), get daily() { return daily; }, get par() { return par; }, get starRun() { return starRun; }, get progress() { return progress; }, shareText: () => shareText(), move, swap, screenDirs: () => view.screenDirs(), solve: () => solve(L, 2_000_000, state), levels: LEVELS.length, pars: PARS,
};
void hintsUsed;
