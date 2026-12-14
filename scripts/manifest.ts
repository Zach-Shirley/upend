// Level order, names and tips. `src` is either a hand-made LevelDef or the id of a generator result in gen-out/.
// Generator results were made by scripts/gen.ts (simulated annealing scored by the solver) and then picked by hand.
import type { LevelDef } from '../src/engine';

type Entry = { src: string | LevelDef; name: string; tip?: string; edit?: (d: LevelDef) => void };
const hand = (map: string[]): LevelDef => ({ name: '', map });

export const CHAPTERS = [
  { name: 'Ignition', blurb: 'Learn to roll', start: 0 },
  { name: 'Glass', blurb: 'Fragile floors', start: 8 },
  { name: 'Circuit', blurb: 'Switches and bridges', start: 13 },
  { name: 'Split', blurb: 'Two cubes, one goal', start: 20 },
  { name: 'Eclipse', blurb: 'Everything at once', start: 25 },
  { name: 'Gauntlet', blurb: 'For the brave', start: 30 },
  { name: 'Warp', blurb: 'A new trick: portals', start: 37 },
  { name: 'Relay', blurb: 'Portals meet switches', start: 44 },
  { name: 'Apex', blurb: 'The summit', start: 52 },
  { name: 'Frost', blurb: 'A new trick: ice', start: 60 },
];

export const MANIFEST: Entry[] = [
  // Ignition
  { src: hand(['ooo......', 'oSoooooGo', 'ooo......']), name: 'First Tip', tip: 'Roll with the <b>arrow keys</b>, <b>WASD</b>, the pad, or a <b>swipe</b>. Stand the block upright on the glowing <b>Well</b>.' },
  { src: hand(['ooo.......', 'oSoooo....', 'ooooooo...', '...ooooo..', '....ooooo.', '.....ooGo.', '......ooo.']), name: 'The Bend', tip: 'Lying down, it rolls sideways too. Line it up so it lands <b>upright</b> on the Well.' },
  { src: 'p1', name: 'Courtyard' },
  { src: 'p2', name: 'Sidestep', tip: "You can't fall off: the block just wobbles at the edge. Try <b>✦ Hint</b> if you get stuck." },
  { src: 'p3', name: 'Long Drop' },
  { src: 'p4', name: 'Switchback' },
  { src: 'p7', name: 'Crown' },
  { src: 'p5', name: 'Narrows' },
  // Glass
  { src: 'f1', name: 'Glasswork', tip: "Orange <b>glass</b> holds the block lying down, but it can't <b>stand upright</b> on it." },
  { src: 'f2', name: 'Hairline' },
  { src: 'f5', name: 'Fault Lines' },
  { src: 'f4', name: 'Shatterpoint' },
  { src: 'f6', name: 'Glass Garden' },
  // Circuit
  { src: 's1', name: 'First Spark', tip: 'Roll onto the <b>round switch</b> to raise the bridge of the <b>same colour</b>. Press again to lower it.' },
  { src: 's2', name: 'Drawbridge' },
  { src: 's4', name: 'Relay' },
  { src: 'h1', name: 'Heavy Hand', tip: 'A <b>✚ heavy switch</b> only works if the block <b>stands upright</b> on it.' },
  { src: 'h3', name: 'Pressure' },
  { src: 't3', name: 'Two Keys', tip: 'Two switches, two colours. Each one moves only its own bridge.' },
  { src: 't4', name: 'Interlock' },
  // Split
  { src: 'x1', name: 'Fracture', tip: 'Stand upright on the purple <b>split pad</b> to break into two cubes. <b>Space</b> or <b>⇄</b> swaps cubes. Push them side by side to rejoin.' },
  { src: 'x2', name: 'Twin Paths' },
  { src: 'x5', name: 'Rendezvous' },
  { src: 'x6', name: 'Far Apart' },
  { src: 'x7', name: 'Reunion' },
  // Eclipse
  { src: 'm4', name: 'Embers', tip: 'The final chapter mixes everything you have learned.' },
  { src: 'm5', name: 'Eclipse' },
  { src: 'p6', name: 'Labyrinth' },
  { src: 'm6', name: 'Undertow' },
  { src: 'm7', name: 'Event Horizon' },
  // Gauntlet: the hardest puzzle of each kind, then mixed
  { src: 'f3', name: 'Shard Field', tip: 'The Gauntlet: seven of the toughest puzzles. Hints still work!' },
  { src: 'h2', name: 'Iron Gate' },
  { src: 's3', name: 'Long Circuit' },
  { src: 'm8', name: 'Splinter' },
  { src: 'm9', name: 'Fault Bridge' },
  { src: 'm10', name: 'Last Light' },
  { src: 't1', name: 'Twin Locks' },
  // Warp: portals, introduced alone, then with glass
  { src: 'w7', name: 'First Warp', tip: 'Blue <b>warp portals</b> come in pairs. Stand the block <b>upright</b> on one and it pops out of the other.' },
  { src: 'w2', name: 'Wormhole' },
  { src: 'w3', name: 'Blink' },
  { src: 'w4', name: 'Glass Gate', tip: 'Portals and glass together: the twin portal is always safe to land on.' },
  { src: 'w8', name: 'Mirror Hall' },
  { src: 'w5', name: 'Starfall' },
  { src: 'w6', name: 'Far Side' },
  // Relay: portals and switches together
  { src: 'r1', name: 'Pass It On', tip: 'Portals and switches together. A warp can carry you to a switch, or past a closed bridge.' },
  { src: 'r8', name: 'Handoff' },
  { src: 'r3', name: 'Signal' },
  { src: 'r9', name: 'Crosswire' },
  { src: 'r4', name: 'Beacon' },
  { src: 'r10', name: 'Static' },
  { src: 'r6', name: 'Long Wave' },
  { src: 'r11', name: 'Final Relay' },
  // Apex: the longest puzzles in the game, portals with glass and switches
  { src: 'z5', name: 'Ascent', tip: 'The Apex: the longest puzzles in the game. Take your time, and use Undo freely.' },
  { src: 'z11', name: 'Thin Air' },
  { src: 'z8', name: 'Ridge' },
  { src: 'z4', name: 'Crevasse' },
  { src: 'z2', name: 'Ice Wall' },
  { src: 'z3', name: 'Zigzag' },
  { src: 'z10', name: 'Summit Gate' },
  { src: 'z1', name: 'Apex' },
  // Frost: ice. A roll that leaves the block wholly on ice carries on by itself. Starts gentle again after Apex.
  { src: hand(['ooo......ooo', 'oSoIIIIIIoGo', 'ooo......ooo']), name: 'First Frost', tip: 'Pale <b>ice</b> is slippery. When a roll leaves the block wholly on ice, it keeps rolling until it reaches solid ground.' },
  { src: hand(['oooo.......', 'oSooIIIIIG.', 'oooo.......']), name: 'Turnabout', tip: 'Slides keep the rhythm of the roll. Wrong way up at the end? Turn the block on solid floor <b>before</b> you slide.' },
  { src: 'i5', name: 'Black Ice' },
  { src: 'i7', name: 'Glide' },
  { src: 'i10', name: 'Drift' },
  { src: 'i12', name: 'Cold Snap' },
  { src: 'i14', name: 'Frostbite' },
  { src: 'i16', name: 'Snowblind' },
  { src: 'i18', name: 'Whiteout' },
  { src: 'i21', name: 'Polar Night' },
];
