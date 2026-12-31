# Roll the Block

**Status: Finished (v1.0, December 2026).** Playable on desktop and phones, installable, and works offline.

Tip a sleek obsidian monolith end over end across floating platforms, then stand it upright in the glowing Well. There are 70 puzzles in ten chapters, and each chapter adds one new idea.

**Play:** https://zach-shirley.github.io/upend/ · also in the [Foundry Arcade](https://foundry-arcade.vercel.app)

![Roll the Block: Glass Garden](docs/screenshot.png)

## How to play

- **Roll** with the arrow keys or WASD, the on-screen pad, or a swipe. The monolith is 1×1×2, so it alternates between standing and lying as it tips.
- **Win** by standing it upright on the Well. You can't fall off: a roll that would go over the edge (or stand the block on glass) just makes it lean that way and rock back with a soft "uh-uh". Nothing is lost.
- **Just play.** Normal play has no move counter, par or stars; you clear the level and move on.
- **★ Star run (optional).** After clearing a level, the win card offers a star run: the move counter turns on, and matching par (the solver's shortest solution) earns ★★★, within 1.5× par + 2 earns ★★. The level list shows ✓ for cleared levels and stars for star runs.
- **✦ Hint** runs the solver from where you are and lights up the next best move. **Z** undoes, **R** restarts, **Space** swaps cubes, **Esc** opens Levels.

**Gems.** Every level but the first has one gem, placed by the solver off the shortest way home. Roll over it, then reach the Well to keep it. Gems open new block looks (Sunshine at 2, Rainbow at all 69), chosen under Blocks in the menu. They are optional, and they don't change par, stars or what is unlocked. Tap the gem beside the level name to be shown the way to it. `npm run gems` rebuilds the spots (`src/gems.ts`); 19 levels got one spare tile to put the gem on, with the par proven unchanged.

| Chapter | Levels | New idea |
|---|---|---|
| Ignition | 1–8 | Rolling, turning, lining up |
| Glass | 9–13 | Glass can't hold the block standing upright; lying across it is fine |
| Circuit | 14–20 | Round switches react to any touch, ✚ heavy switches only to an upright monolith, and both raise or lower bridges of their colour |
| Split | 21–25 | Split pads break it into two cubes, which rejoin when pushed side by side |
| Eclipse | 26–30 | Everything together |
| Gauntlet | 31–37 | The hardest puzzle of each kind, then mixed (par 34–49) |
| Warp | 38–44 | Warp portals: stand upright on one and you reappear upright on its twin, first alone and then with glass |
| Relay | 45–52 | Portals and switches together: warp onto a switch, or past a bridge that is still closed |
| Apex | 53–60 | The longest puzzles in the game: portals with glass and switches (par 30–63) |
| Frost | 61–70 | A new trick: ice. A roll that leaves the block wholly on ice keeps rolling until it reaches solid ground (par 3–32) |

Progress (cleared levels, and best moves from star runs) is saved in the browser. The next few levels stay open, so one hard level never blocks the rest, and after three hints the game offers to skip.

**Daily puzzle:** the menu also offers one extra puzzle a day, the same for everyone, picked by date from a pool of 88 solver-proven puzzles (about three months before it repeats) (`src/daily.ts`, built by `scripts/build-daily.ts` from generator output). Solving on consecutive days builds a streak, and the win card shares a spoiler-free result line (solved and streak, plus stars and moves if you did a star run).

## Run it locally

```
npm install
npm run dev        # http://127.0.0.1:5397
npm test           # rules + solver proof for every level
npm run build      # base "/"
BASE_PATH=/play/upend/ npm run build   # or: npx vite build --base=/play/upend/
npm run levels     # rebuild src/levels.ts from scripts/manifest.ts (re-solves every par)
```

On Git Bash for Windows, set `MSYS_NO_PATHCONV=1` before passing `BASE_PATH`.

## How it works

The project uses Vite, TypeScript and [three.js](https://threejs.org) (MIT).

- `src/engine.ts` holds the game rules with no rendering: rolling, glass, switches and bridges, splitting and merging. It also contains a breadth-first **solver**. The game, the hint button, the tests and the level tools all share this one file.
- `scripts/gen.ts` is a level design helper. It runs simulated annealing over small grids and scores each one with the solver. The score rewards a target solution length, and it penalises layouts where the chapter's mechanic doesn't matter. `scripts/manifest.ts` picks, orders and names the levels.
- `scripts/build-levels.ts` crops each level, solves it and records the par in `src/levels.ts`.
- `src/render.ts` draws the stage. Tiles are rounded slabs with glowing inset edges. The monolith is a clear-coated rounded block with emissive seams. The scene adds bloom, a light beam over the Well, drifting embers and a camera swoop at the start of each level. The camera (`src/framing.ts`) finds the closest view that keeps every tile inside the safe part of the screen, clear of the HUD and the phone controls, and turns a quarter when that fits the level better, and swipes and the pad always follow on-screen directions.
- All music and sound effects are synthesised in code with Web Audio (`src/audio.ts`): an original slow D-minor ambient loop.
- `build/pwa-plugin.ts` writes a service worker that precaches the build relative to its own scope, so the same build works at `/` or under `/play/upend/`.

## Verification

- `npm test` runs 77 tests. The rules are checked first: rolling, falling, glass, both switch types, and splitting and merging. Then, **for every level**, the solver finds the shortest solution and checks that it equals the stored par. The test replays that solution move by move through the game rules and confirms it ends in a win. Further tests confirm that Ignition uses only plain floor, that every Glass level gets harder because of its glass, that no Circuit level can be finished without its bridges, and that no Split level can be finished without splitting, and that every Warp level is unsolvable or more than 3 moves longer without its portals, and that every Relay level needs both its portals and its bridges. Every daily puzzle is re-solved at its stored par, and a framing test checks that every level and daily puzzle fits on phone and desktop screens.
- Real touch swipes (Chrome DevTools touch events, 390×844 phone emulation) solve level 1, and a short tap does not move the block (`scripts/swipe-check.mjs`).
- In headless Chromium (Playwright, software WebGL), solutions were played through the real game UI on levels 1, 21 and 27, at 1280×800, 390×844 and 375×740. There was no sideways scroll at 375 px and no console errors. The service worker was also tested under `/play/upend/`.
- A separate AI agent play-tested the live site in a browser.
- Adaptive quality: if the frame rate stays under about 40 fps for 3 seconds, the renderer drops to pixel ratio 1, then turns off shadows and bloom. Confirmed to step down in headless software WebGL. Not tested on a real low-end phone or Chromebook.

All rights reserved; source is public to read.
