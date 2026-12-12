// HTTP API, SSE stream and static UI. Binds to 127.0.0.1; credentials never reach the browser.
// On Vercel the same handler runs as one function (api/index.mjs) and the UI is served as static files.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadEnv, credentialStatus } from './env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(path.join(ROOT, '.env'));
const ON_VERCEL = !!process.env.VERCEL;
// A Vercel function has no permanent disk: reports live in /tmp and last only as long as the instance.
if (ON_VERCEL && !process.env.CBA_DATA_DIR) process.env.CBA_DATA_DIR = '/tmp/cba-reports';

const { MODEL, publicRuleset, CHECK_BY_ID } = await import('./config.mjs');
const { validateIntake } = await import('./domain.mjs');
const { runAudit } = await import('./pipeline.mjs');
const { FIXTURES, demoList } = await import('../fixtures/index.mjs');
const { createReplayProvider } = await import('./providers/replay.mjs');
const { createReplayEvaluator } = await import('./llm/replay.mjs');
const { createLiveProvider, tavilyTransport } = await import('./providers/live.mjs');
const { saveReport, loadReport, loadContent, listReports, appendReview, validId } = await import('./reports.mjs');
const { toMarkdown, DISCLAIMER } = await import('./export.mjs');
const { locateQuote } = await import('./gatekeeper.mjs');

const PORT = Number(process.env.PORT || 8787);
const DIST = path.join(ROOT, 'web', 'dist');
const MAX_RUNNING = 3;
const VERDICTS = ['APPROVE', 'CONDITIONAL_REVIEW', 'INSUFFICIENT_EVIDENCE', 'REJECT'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon', '.mp4': 'video/mp4' };

const audits = new Map(); // id -> {events: [], listeners: Set, done: boolean}
const running = () => [...audits.values()].filter((a) => !a.done).length;

const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function readJson(req) {
  // Vercel may have parsed the body already.
  if (ON_VERCEL && req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return reject(Object.assign(new Error('Send application/json'), { status: 415 }));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 32 * 1024) { reject(Object.assign(new Error('Request body is too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('Body is not valid JSON'), { status: 400 })); } });
    req.on('error', reject);
    return undefined;
  });
}

function startAudit({ input, provider, evaluator, mode, extraSources, allowExample }) {
  const id = crypto.randomBytes(8).toString('hex');
  const audit = { events: [], listeners: new Set(), done: false };
  audits.set(id, audit);
  const push = (e) => { audit.events.push(e); for (const l of audit.listeners) l(e); };
  const finish = () => { audit.done = true; for (const l of audit.listeners) l(null); setTimeout(() => audits.delete(id), 10 * 60_000).unref(); };
  const work = (async () => {
    let last = { seq: -1, t: 0 };
    const emit = (e) => { last = e; push(e); };
    try {
      const { report, content } = await runAudit({ input, provider, evaluator, mode, extraSources, allowExample, emit });
      saveReport(report, content);
      push({ seq: last.seq + 1, t: last.t, type: 'report.saved', id: report.id });
    } catch (e) {
      console.error('audit failed:', e);
      push({ seq: last.seq + 1, t: last.t, type: 'audit.error', error: 'The audit stopped on an internal error. Nothing was saved.' });
    } finally {
      try { await provider.close?.(); } catch { /* nothing to close */ }
      finish();
    }
  })();
  // Keep a Vercel function alive until the audit, which outlives the request that started it, is done.
  try { globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(work); } catch { /* not on Vercel */ }
  return id;
}

/** Live audits spend API credits. If CBA_ACCESS_CODE is set, a live audit needs it; demos never do. */
function codeOk(given) {
  const want = process.env.CBA_ACCESS_CODE;
  if (!want) return true;
  const a = crypto.createHash('sha256').update(String(given ?? '')).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

async function postAudit(req, res) {
  const body = await readJson(req);
  if (running() >= MAX_RUNNING) return json(res, 429, { error: 'Three audits are already running. Wait for one to finish.' });
  if (body.demo !== undefined) {
    const fixture = Object.hasOwn(FIXTURES, body.demo) ? FIXTURES[body.demo] : null;
    if (!fixture) return json(res, 400, { error: 'Unknown demo vendor' });
    const speed = [1, 2, 4].includes(Number(body.speed)) ? Number(body.speed) : 1;
    const v = validateIntake(fixture.input, { allowExample: true });
    const id = startAudit({ input: v.input, provider: createReplayProvider(fixture, { speed }), evaluator: createReplayEvaluator(fixture, { speed }), mode: 'replay', extraSources: fixture.extraSources || {}, allowExample: true });
    return json(res, 202, { id });
  }
  const v = validateIntake(body);
  if (!v.ok) return json(res, 400, { error: 'Check the highlighted fields', errors: v.errors });
  const cred = credentialStatus();
  if (cred.live && !codeOk(body.code)) return json(res, 403, { error: 'Enter the access code to run a live audit. The recorded demo vendors run without it.', errors: { code: 'Access code is missing or wrong' } });
  if (!cred.live) return json(res, 409, { error: `Live audits need ${cred.missing.join(' and ')}. The recorded demo vendors still run.` });
  const { createClaudeEvaluator } = await import('./llm/claude.mjs');
  const id = startAudit({ input: v.input, provider: createLiveProvider(), evaluator: createClaudeEvaluator(), mode: 'live' });
  return json(res, 202, { id });
}

function streamEvents(req, res, id) {
  const audit = audits.get(id);
  if (!audit) return json(res, 404, { error: 'No such audit' });
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  const end = () => { res.write('event: end\ndata: {}\n\n'); res.end(); };
  for (const e of audit.events) send(e);
  if (audit.done) return end();
  const listener = (e) => { if (e === null) { cleanup(); end(); } else send(e); };
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  const cleanup = () => { clearInterval(ping); audit.listeners.delete(listener); };
  audit.listeners.add(listener);
  req.on('close', cleanup);
  return undefined;
}

async function postReview(req, res, id) {
  const report = loadReport(id);
  if (!report) return json(res, 404, { error: 'No such report' });
  const body = await readJson(req);
  const reviewer = clean(body.reviewer, 80);
  if (!reviewer) return json(res, 400, { error: 'Enter your name. Reviews are recorded with the reviewer.' });
  if (body.type === 'override') {
    const reason = clean(body.reason, 1000);
    if (!VERDICTS.includes(body.verdict) || body.verdict === report.verdict.computed) return json(res, 400, { error: 'Pick a verdict different from the computed one.' });
    if (reason.length < 10) return json(res, 400, { error: 'Give a reason of at least 10 characters.' });
    appendReview(id, { type: 'override', verdict: body.verdict, reason, reviewer });
  } else if (body.type === 'attest') {
    const note = clean(body.note, 1000);
    const finding = Object.hasOwn(CHECK_BY_ID, body.check_id) ? report.findings.find((f) => f.check_id === body.check_id) : null;
    if (!finding) return json(res, 400, { error: 'Unknown check.' });
    if (!['GATED', 'NOT_FOUND', 'SELF_ATTESTED'].includes(finding.status)) return json(res, 400, { error: 'Offline evidence can be recorded only for Gated, Not found or Self-attested checks.' });
    if (note.length < 10) return json(res, 400, { error: 'Describe the evidence in at least 10 characters.' });
    appendReview(id, { type: 'attest', check_id: body.check_id, note, reviewer });
  } else {
    return json(res, 400, { error: 'Unknown review type.' });
  }
  return json(res, 200, { report: loadReport(id) });
}

function getEvidence(res, id, q) {
  const report = loadReport(id);
  const content = loadContent(id);
  const url = q.get('url') || '';
  if (!report || !content || !Object.hasOwn(content, url)) return json(res, 404, { error: 'No captured text for that page' });
  const text = String(content[url]).slice(0, 200_000);
  const quote = q.get('quote') || '';
  return json(res, 200, { url, text, match: quote ? locateQuote(text, quote) : null });
}

function getExport(res, id, q) {
  const report = loadReport(id);
  if (!report) return json(res, 404, { error: 'No such report' });
  const { reviews, ...stored } = report;
  if (q.get('format') === 'json') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${id}.json"` });
    return res.end(JSON.stringify(stored, null, 1));
  }
  res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${id}.md"` });
  return res.end(toMarkdown(stored, reviews));
}

function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST)) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('The UI has not been built. Run "npm run build" (or "npm run dev" for the dev server on port 5183).\n');
  }
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  let file = path.join(DIST, rel);
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  return fs.createReadStream(file).pipe(res);
}

export async function handler(req, res) {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    // Vercel rewrites /api/* to this one function and passes the original path along.
    if (u.searchParams.has('__path')) { u.pathname = '/api/' + u.searchParams.get('__path'); u.searchParams.delete('__path'); }
    const p = u.pathname;
    const m = (re) => re.exec(p);
    let r;
    if (p === '/api/config' && req.method === 'GET') {
      const cred = credentialStatus();
      return json(res, 200, { live: cred.live, missing: cred.missing, model: MODEL, tavilyTransport: tavilyTransport(), accessCode: !!process.env.CBA_ACCESS_CODE, ephemeral: ON_VERCEL, demos: demoList(), ruleset: publicRuleset(), disclaimer: DISCLAIMER });
    }
    if (p === '/api/audits' && req.method === 'POST') return await postAudit(req, res);
    if ((r = m(/^\/api\/audits\/([a-f0-9]{16})\/events$/)) && req.method === 'GET') return streamEvents(req, res, r[1]);
    if (p === '/api/reports' && req.method === 'GET') return json(res, 200, { reports: listReports() });
    if ((r = m(/^\/api\/reports\/([a-z0-9-]+)$/)) && req.method === 'GET') {
      const report = validId(r[1]) ? loadReport(r[1]) : null;
      return report ? json(res, 200, report) : json(res, 404, { error: 'No such report' });
    }
    if ((r = m(/^\/api\/reports\/([a-z0-9-]+)\/review$/)) && req.method === 'POST') return await postReview(req, res, r[1]);
    if ((r = m(/^\/api\/reports\/([a-z0-9-]+)\/evidence$/)) && req.method === 'GET') return getEvidence(res, r[1], u.searchParams);
    if ((r = m(/^\/api\/reports\/([a-z0-9-]+)\/export$/)) && req.method === 'GET') return getExport(res, r[1], u.searchParams);
    if (p.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
    return serveStatic(req, res, p);
  } catch (e) {
    if (!e.status) console.error(e);
    if (res.headersSent) return res.end();
    return json(res, e.status || 500, { error: e.status ? e.message : 'Internal error' });
  }
}

if (!ON_VERCEL) http.createServer(handler).listen(PORT, '127.0.0.1', () => {
  const cred = credentialStatus();
  console.log(`Cite-Before-Act API on http://127.0.0.1:${PORT} · ${cred.live ? `live mode (${MODEL}, Tavily over ${tavilyTransport()})` : `replay mode (missing ${cred.missing.join(', ')})`}`);
});
