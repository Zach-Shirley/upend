// Serves dist/ under /play/upend/, loads it, goes offline, reloads. Usage: node scripts/offline-check.mjs <folder-with-playwright>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const req = createRequire(path.resolve(process.argv[2], 'package.json'));
const { chromium } = req('playwright');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]);
  if (!u.startsWith('/play/upend/')) { r.writeHead(404); return r.end(); }
  let f = path.join('dist', u.slice('/play/upend/'.length) || 'index.html');
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = 'dist/index.html';
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(5399);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext(); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto('http://127.0.0.1:5399/play/upend/');
await p.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready, null, { timeout: 20000 });
await p.waitForTimeout(3000);
await p.reload(); await p.waitForTimeout(2000);
await ctx.setOffline(true);
await p.reload(); await p.waitForTimeout(3000);
console.log('offline title:', await p.title(), 'hook:', await p.evaluate(() => !!window.__upend), 'levels:', await p.evaluate(() => window.__upend?.levels));
console.log('errors', errs);
await b.close(); srv.close();
