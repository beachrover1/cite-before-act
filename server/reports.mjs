// Report storage: immutable JSON files plus an append-only reviews log (PRD §8.3).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const dataDir = () => path.resolve(process.env.CBA_DATA_DIR || path.join(ROOT, 'data', 'reports'));
const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
export const validId = (id) => typeof id === 'string' && ID.test(id);
const file = (id, ext) => path.join(dataDir(), `${id}.${ext}`);

export function saveReport(report, content) {
  if (!validId(report.id)) throw new Error('invalid report id');
  fs.mkdirSync(dataDir(), { recursive: true });
  // wx: never overwrite an existing report.
  fs.writeFileSync(file(report.id, 'json'), JSON.stringify(report, null, 1), { flag: 'wx' });
  fs.writeFileSync(file(report.id, 'content.json'), JSON.stringify(content), { flag: 'wx' });
  return report.id;
}

export function loadReviews(id) {
  if (!validId(id)) return [];
  try {
    return fs.readFileSync(file(id, 'reviews.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

/** @returns report with its reviews attached, or null */
export function loadReport(id) {
  if (!validId(id)) return null;
  try {
    const report = JSON.parse(fs.readFileSync(file(id, 'json'), 'utf8'));
    return { ...report, reviews: loadReviews(id) };
  } catch { return null; }
}

export function loadContent(id) {
  if (!validId(id)) return null;
  try { return JSON.parse(fs.readFileSync(file(id, 'content.json'), 'utf8')); } catch { return null; }
}

/** Append a review. The report file itself is never touched. */
export function appendReview(id, review) {
  if (!validId(id) || !fs.existsSync(file(id, 'json'))) throw new Error('report not found');
  const entry = { ...review, at: new Date().toISOString() };
  fs.appendFileSync(file(id, 'reviews.jsonl'), `${JSON.stringify(entry)}\n`);
  return entry;
}

/** Ledger rows, newest first. */
export function listReports() {
  let names = [];
  try { names = fs.readdirSync(dataDir()); } catch { return []; }
  const rows = [];
  for (const n of names) {
    if (!n.endsWith('.json') || n.endsWith('.content.json')) continue;
    const r = loadReport(n.slice(0, -5));
    if (!r?.verdict || !Array.isArray(r.findings)) continue;
    const override = [...r.reviews].reverse().find((x) => x.type === 'override');
    const hq = r.geo?.nodes?.find((x) => x.id === r.geo.hq);
    rows.push({
      id: r.id, vendor: r.vendor.name, domain: r.vendor.domain, verdict: r.verdict.computed, override: override ? override.verdict : null,
      score: r.score, coverage: r.coverage.ratio, statuses: r.findings.map((f) => ({ id: f.check_id, status: f.status, severity: f.severity || null })),
      created_at: r.created_at, mode: r.mode, duration_ms: r.usage?.duration_ms ?? 0, hq: hq ? { lat: hq.lat, lon: hq.lon, place: hq.place } : null,
    });
  }
  return rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}
