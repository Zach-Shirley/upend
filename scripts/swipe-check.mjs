// Real touch swipes on a phone-sized page. Usage: node scripts/swipe-check.mjs <url> <folder-with-playwright>
import { createRequire } from 'node:module'; import path from 'node:path';
const [url, pw] = process.argv.slice(2);
const req = createRequire(path.resolve(pw, 'package.json'));
const { chromium } = req('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto(url); await p.waitForTimeout(3000);
const LV = +(process.env.LV || 0);
await p.evaluate(i => window.__upend.start(i), LV); await p.waitForTimeout(3000);
const cdp = await ctx.newCDPSession(p);
async function swipe(dx, dy) {
  const x = 195, y = 420;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 5, y: y + dy * i / 5 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(150);
  await p.waitForFunction(() => !window.__upend.busy, null, { timeout: 15000 });
}
const before = await p.evaluate(() => JSON.stringify(window.__upend.state));
// Swipe toward the screen direction of grid East, as the game maps it.
const sol = await p.evaluate(() => window.__upend.solve());
const dirs = await p.evaluate(() => ({ s: window.__upend.screenDirs() }));
for (const m of sol.path) { const [sx, sy] = dirs.s[m.dir]; await swipe(sx * 90, sy * 90); }
await p.waitForTimeout(2500);
console.log('start', before);
console.log('moves', await p.evaluate(() => window.__upend.moves), 'win shown', await p.evaluate(() => !document.getElementById('win').hidden));
// a short tap must not move
await p.evaluate(() => window.__upend.start(1)); await p.waitForTimeout(2500);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 420 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await p.waitForTimeout(800);
console.log('moves after tap (expect 0):', await p.evaluate(() => window.__upend.moves));
console.log('errors', errs); await b.close();
