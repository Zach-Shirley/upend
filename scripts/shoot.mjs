// Headless smoke test + screenshots. Usage: node scripts/shoot.mjs <url> <folder-with-playwright> [w h]
import { createRequire } from 'node:module';
import path from 'node:path';
const [url, pw, W = 1280, H = 800] = process.argv.slice(2);
const req = createRequire(path.resolve(pw, 'package.json'));
const { chromium } = req('playwright');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +W, height: +H } });
const errs = [];
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', e => errs.push(String(e)));
await p.goto(url);
await p.waitForTimeout(2500);
await p.screenshot({ path: `test-shots/menu-${W}.png` });
const sw = await p.evaluate(() => document.documentElement.scrollWidth);
console.log('scrollWidth', sw, 'viewport', W);
for (const lv of (process.env.LEVELS || '0').split(',').map(Number)) {
  await p.evaluate(i => window.__upend.start(i), lv);
  await p.waitForTimeout(4000);
  await p.screenshot({ path: `test-shots/level${lv + 1}-${W}.png` });
}
// play level 1 via its solution
const PLAY = +(process.env.PLAY || 0);
if (process.env.NOPLAY) { console.log("errors", errs); await b.close(); process.exit(0); }
await p.evaluate(i => window.__upend.start(i), PLAY);
await p.waitForTimeout(1500);
const sol = await p.evaluate(() => window.__upend.solve());
const W8 = () => p.waitForFunction(() => !window.__upend.busy, null, { timeout: 10000 });
for (const m of sol.path) {
  if (m.shard !== undefined) await p.evaluate(sh => { const s = window.__upend.state; if (s.kind === 'split' && s.active !== sh) window.__upend.swap(); }, m.shard);
  await p.evaluate(d => window.__upend.move(d), m.dir); await p.waitForTimeout(60); await W8();
}
await p.waitForTimeout(1500);
await p.screenshot({ path: `test-shots/win-${W}.png` });
console.log('quality', await p.evaluate(() => document.documentElement.dataset.quality));
console.log('win visible', await p.evaluate(() => !document.getElementById('win').hidden));
console.log('errors', errs);
await b.close();
