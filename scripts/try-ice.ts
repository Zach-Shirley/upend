// Quick look at hand-made ice maps: par, plain-floor par, how many rolls are slides, and the route.
// Usage: npx vite-node scripts/try-ice.ts -- "row/row/row" ...
import { parseLevel, solve, step, initialState, type State } from '../src/engine';
for (const arg of process.argv.slice(2).filter(a => a !== '--')) {
  const map = arg.split('/');
  const L = parseLevel({ name: 't', map });
  const sol = solve(L);
  if (!sol) { console.log('UNSOLVABLE', arg); continue; }
  const plain = solve(parseLevel({ name: 'p', map: map.map(r => r.replace(/I/g, 'o')) }));
  let s: State = initialState(L), slides = 0, extra = 0;
  for (const m of sol.path) { const r = step(L, s, m.dir); if (r.slid) { slides++; extra += r.slid.length; } s = r.state; }
  console.log(`par ${sol.moves}  plain ${plain ? plain.moves : 'none'}  slides ${slides} (+${extra} rolls)  ${sol.path.map(m => m.dir).join('')}`);
  map.forEach(r => console.log('   ' + r));
}
