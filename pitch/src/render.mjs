// node render.mjs [audio|frames|encode|all]
import fs from 'node:fs'; import path from 'node:path';
import { serve, launch } from './shots.mjs';
const ROOT = path.dirname(new URL(import.meta.url).pathname);
const what = process.argv[2] || 'all';
const FRAMES = 900;
const s = await serve(); const base = `http://127.0.0.1:${s.address().port}`;
const b = await launch(['--enable-features=PlatformHEVCEncoderSupport']);
const errs = [];
const open = async (file) => { const p = await b.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 }); await p.goto(`${base}/${file}`); await p.waitForFunction('window.READY === true', { timeout: 20000 }); return p; };

if (what === 'frames' || what === 'all') {
  const p = await open('scene.html'); const t0 = Date.now();
  fs.mkdirSync(path.join(ROOT, 'frames'), { recursive: true });
  for (let i = 0; i < FRAMES; i++) {
    await p.evaluate((x) => window.seek(x), i / 30);
    await p.screenshot({ path: path.join(ROOT, 'frames', String(i).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 94 });
  }
  console.log('frames', FRAMES, 'in', ((Date.now() - t0) / 1000).toFixed(0), 's');
  await p.close();
}
if (what !== 'frames') {
  const p = await open('encode.html');
  await p.exposeFunction('saveChunk', (name, b64, first) => { const f = path.join(ROOT, 'out', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs[first ? 'writeFileSync' : 'appendFileSync'](f, Buffer.from(b64, 'base64')); return true; });
  console.log('support', JSON.stringify(await p.evaluate(() => window.support())));
  const a = await p.evaluate(() => window.audioOnly());
  console.log('audio', JSON.stringify(a));
  if (what === 'encode' || what === 'all') {
    const t0 = Date.now(); const r = await p.evaluate((n) => window.encode(n), FRAMES);
    console.log('mp4', JSON.stringify(r), 'in', ((Date.now() - t0) / 1000).toFixed(0), 's');
  }
}
console.log('errors', JSON.stringify(errs));
await b.close(); s.close();
