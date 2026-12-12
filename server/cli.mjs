#!/usr/bin/env node
// Command-line runner: npm run audit -- --demo lumenstack | --name X --domain x.com [--extra a,b] [--ai]
//   [--sensitivity none|internal|personal|regulated] [--json|--md] [--no-save]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, credentialStatus } from './env.mjs';

loadEnv(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'));
const { validateIntake } = await import('./domain.mjs');
const { runAudit } = await import('./pipeline.mjs');
const { FIXTURES } = await import('../fixtures/index.mjs');
const { saveReport } = await import('./reports.mjs');
const { toMarkdown } = await import('./export.mjs');

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const fail = (msg) => { console.error(msg); process.exit(2); };

let job;
if (opt('demo')) {
  const fixture = Object.hasOwn(FIXTURES, opt('demo')) ? FIXTURES[opt('demo')] : null;
  if (!fixture) fail(`Unknown demo. Choose one of: ${Object.keys(FIXTURES).join(', ')}`);
  const { createReplayProvider } = await import('./providers/replay.mjs');
  const { createReplayEvaluator } = await import('./llm/replay.mjs');
  job = { input: validateIntake(fixture.input, { allowExample: true }).input, provider: createReplayProvider(fixture, { speed: Infinity }), evaluator: createReplayEvaluator(fixture, { speed: Infinity }), mode: 'replay', extraSources: fixture.extraSources || {}, allowExample: true };
} else {
  if (!opt('name') || !opt('domain')) fail('Usage: npm run audit -- --demo lumenstack | --name "Acme" --domain acme.com [--extra a.com,b.com] [--ai] [--sensitivity personal] [--json|--md]');
  const v = validateIntake({ name: opt('name'), domain: opt('domain'), extraDomains: (opt('extra') || '').split(',').filter(Boolean), profile: { sensitivity: opt('sensitivity') || 'personal', aiVendor: flag('ai') } });
  if (!v.ok) fail(Object.entries(v.errors).map(([k, e]) => `${k}: ${e}`).join('\n'));
  const cred = credentialStatus();
  if (!cred.live) fail(`Live audits need ${cred.missing.join(' and ')}. Try: npm run audit -- --demo lumenstack`);
  const { createLiveProvider } = await import('./providers/live.mjs');
  const { createClaudeEvaluator } = await import('./llm/claude.mjs');
  job = { input: v.input, provider: createLiveProvider(), evaluator: createClaudeEvaluator(), mode: 'live' };
}

const quiet = flag('json') || flag('md');
const emit = quiet ? () => {} : (e) => {
  if (e.type === 'stage.start') process.stderr.write(`· ${e.stage}\n`);
  if (e.type === 'tool.result' && !e.ok) process.stderr.write(`  ${e.tool} ${e.label}: ${e.error}${e.will_retry ? ' (retrying)' : ''}\n`);
};
const { report, content } = await runAudit({ ...job, emit });
await job.provider.close?.();
if (!flag('no-save')) saveReport(report, content);

if (flag('json')) console.log(JSON.stringify(report, null, 1));
else if (flag('md')) console.log(toMarkdown(report));
else {
  const label = { APPROVE: 'APPROVE', CONDITIONAL_REVIEW: 'CONDITIONAL REVIEW', INSUFFICIENT_EVIDENCE: 'INSUFFICIENT EVIDENCE', REJECT: 'REJECT' }[report.verdict.computed];
  console.log(`\n${report.vendor.name} (${report.vendor.domain})`);
  console.log(`Verdict: ${label} (rule ${report.verdict.rule}) · risk score ${report.score}/100 · coverage ${report.coverage.covered}/${report.coverage.total} · ${report.confidence} confidence`);
  for (const r of report.verdict.reasons) console.log(`  - ${r}`);
  console.log('');
  for (const f of report.findings) {
    console.log(`  ${f.check_id.padEnd(3)} ${(f.status + (f.severity ? ` (${f.severity})` : '')).padEnd(22)} ${f.weight_class.padEnd(9)} ${f.title}${f.repaired ? ' [repaired]' : ''}`);
  }
  for (const f of report.flags) console.log(`  ${f.id.padEnd(3)} ${`FLAG (${f.severity})`.padEnd(22)} ${''.padEnd(9)} ${f.title}`);
  console.log(`\nGate: ${report.gate.accepted} accepted, ${report.gate.repaired} repaired, ${report.gate.discarded} discarded · ${(report.usage.duration_ms / 1000).toFixed(1)} s · report ${report.id}`);
  console.log(`Invariants: ${report.invariants.ok ? 'hold' : `VIOLATED: ${report.invariants.problems.join('; ')}`}`);
}
process.exit(report.invariants.ok ? 0 : 1);
