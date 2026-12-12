// Render still frames at chosen times for review. Usage: node shots.mjs out-prefix scale t1 t2 ...
import puppeteer from 'puppeteer-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.dirname(new URL(import.meta.url).pathname);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mjs': 'text/javascript' };
export const serve = () => new Promise((res) => { const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }); s.listen(0, '127.0.0.1', () => res(s)); });
export const launch = (args = []) => puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb', ...args] });
if (process.argv[1].endsWith('shots.mjs')) {
  const [prefix, scale, ...times] = process.argv.slice(2);
  const s = await serve(); const b = await launch(); const p = await b.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: Number(scale) });
  await p.goto(`http://127.0.0.1:${s.address().port}/scene.html`); await p.waitForFunction('window.READY === true', { timeout: 15000 }).catch(() => errs.push('READY timeout'));
  for (const t of times) { await p.evaluate((x) => window.seek(x), Number(t)); await p.screenshot({ path: `${prefix}-${String(t).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 }); }
  console.log('shots', times.length, 'errors', JSON.stringify(errs));
  await b.close(); s.close();
}
