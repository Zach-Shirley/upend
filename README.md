# Roll the Block

**Status: Finished (v1.0, December 2026).** Playable on desktop and phones, installable, and works offline.

Tip a sleek obsidian monolith end over end across floating platforms, then stand it upright in the glowing Well. There are 44 puzzles in seven chapters, and each chapter adds one new idea.

**Play:** https://zach-shirley.github.io/upend/ · also in the [Foundry Arcade](https://foundry-arcade.vercel.app)

![Roll the Block: Glass Garden](docs/screenshot.png)

## How to play

- **Roll** with the arrow keys or WASD, the on-screen pad, or a swipe. The monolith is 1×1×2, so it alternates between standing and lying as it tips.
- **Win** by standing it upright on the Well. If you roll off the edge, you go back a step and the move isn't counted.
- **Stars** come from the move counter. Match the par (the solver's shortest solution) for ★★★, or stay within 1.5× par + 2 for ★★. The HUD shows the stars you are on track for as you play.
- **✦ Hint** runs the solver from where you are and lights up the next best move. **Z** undoes, **R** restarts, **Space** swaps cubes, **Esc** opens Levels.

| Chapter | Levels | New idea |
|---|---|---|
| Ignition | 1–8 | Rolling, turning, lining up |
| Glass | 9–13 | Glass tiles crack if the monolith stands upright on them |
| Circuit | 14–20 | Round switches react to any touch, ✚ heavy switches only to an upright monolith, and both raise or lower bridges of their colour |
| Split | 21–25 | Split pads break it into two cubes, which rejoin when pushed side by side |
| Eclipse | 26–30 | Everything together |
| Gauntlet | 31–37 | The hardest puzzle of each kind, then mixed (par 34–49) |
| Warp | 38–44 | Warp portals: stand upright on one and you reappear upright on its twin, first alone and then with glass |

Progress (best moves per level) is saved in the browser. Levels unlock in order.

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
- `src/render.ts` draws the stage. Tiles are rounded slabs with glowing inset edges. The monolith is a clear-coated rounded block with emissive seams. The scene adds bloom, a light beam over the Well, drifting embers and a camera swoop at the start of each level. On tall screens the camera turns a quarter if that fits the level better, and swipes and the pad always follow on-screen directions.
- All music and sound effects are synthesised in code with Web Audio (`src/audio.ts`): an original slow D-minor ambient loop.
- `build/pwa-plugin.ts` writes a service worker that precaches the build relative to its own scope, so the same build works at `/` or under `/play/upend/`.

## Verification

- `npm test` runs 57 tests. The rules are checked first: rolling, falling, glass, both switch types, and splitting and merging. Then, **for every level**, the solver finds the shortest solution and checks that it equals the stored par. The test replays that solution move by move through the game rules and confirms it ends in a win. Further tests confirm that Ignition uses only plain floor, that every Glass level gets harder because of its glass, that no Circuit level can be finished without its bridges, and that no Split level can be finished without splitting, and that every Warp level is unsolvable or more than 3 moves longer without its portals.
- Real touch swipes (Chrome DevTools touch events, 390×844 phone emulation) solve level 1, and a short tap does not move the block (`scripts/swipe-check.mjs`).
- In headless Chromium (Playwright, software WebGL), solutions were played through the real game UI on levels 1, 21 and 27, at 1280×800, 390×844 and 375×740. There was no sideways scroll at 375 px and no console errors. The service worker was also tested under `/play/upend/`.
- A separate AI agent play-tested the live site in a browser.
- Not tested: frame rate on low-end phones and Chromebooks. Software WebGL in tests is slow, which says nothing about real GPUs.

All rights reserved; source is public to read.
