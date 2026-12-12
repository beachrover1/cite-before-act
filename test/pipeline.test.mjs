// End-to-end pipeline tests on the three recorded demo vendors, plus failure behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES } from '../fixtures/index.mjs';
import { runAudit, templateSummary } from '../server/pipeline.mjs';
import { validateIntake } from '../server/domain.mjs';
import { createReplayProvider } from '../server/providers/replay.mjs';
import { createReplayEvaluator } from '../server/llm/replay.mjs';
import { toMarkdown, DISCLAIMER } from '../server/export.mjs';
import { normalizeText } from '../server/gatekeeper.mjs';

async function demo(slug, { provider, evaluator, hardStopMs } = {}) {
  const fixture = FIXTURES[slug];
  const events = [];
  const out = await runAudit({
    input: validateIntake(fixture.input, { allowExample: true }).input,
    provider: provider ? provider(fixture) : createReplayProvider(fixture, { speed: Infinity }),
    evaluator: evaluator ? evaluator(fixture) : createReplayEvaluator(fixture, { speed: Infinity }),
    mode: 'replay', extraSources: fixture.extraSources || {}, allowExample: true, emit: (e) => events.push(e), ...(hardStopMs ? { hardStopMs } : {}),
  });
  return { ...out, events };
}
const status = (report, id) => report.findings.find((f) => f.check_id === id);

test('Lumenstack: APPROVE by rule 4, score 3, coverage 12/13, 9 accepted and 1 repaired', async () => {
  const { report } = await demo('lumenstack');
  assert.equal(report.verdict.computed, 'APPROVE');
  assert.equal(report.verdict.rule, 4);
  assert.equal(report.score, 3);
  assert.deepEqual([report.coverage.covered, report.coverage.total], [12, 13]);
  assert.deepEqual([report.gate.accepted, report.gate.repaired, report.gate.discarded], [9, 1, 0]);
  assert.equal(report.confidence, 'high');
  assert.equal(status(report, 'S3').status, 'GATED');
  assert.equal(status(report, 'L3').repaired, true);
  assert.deepEqual([status(report, 'H4').status, status(report, 'H4').severity], ['RISK_FLAG', 'Low']); // model said Medium; capped
  assert.equal(report.invariants.ok, true);
  assert.equal(report.summary.source, 'template');
  assert.equal(report.discovery.ignored, 1); // the forum thread
  assert.equal(report.geo.nodes.find((n) => n.id === report.geo.hq).place, 'Dublin');
});

test('Quiet Harbor: INSUFFICIENT_EVIDENCE by rule 2, score 37, coverage 7/13, 4 accepted', async () => {
  const { report } = await demo('quietharbor');
  assert.equal(report.verdict.computed, 'INSUFFICIENT_EVIDENCE');
  assert.equal(report.verdict.rule, 2);
  assert.equal(report.score, 37);
  assert.deepEqual([report.coverage.covered, report.coverage.total], [7, 13]);
  assert.deepEqual([report.gate.accepted, report.gate.repaired, report.gate.discarded], [4, 0, 0]);
  assert.equal(report.confidence, 'low');
  assert.equal(status(report, 'S1').status, 'SELF_ATTESTED'); // marketing page, T3
  assert.equal(status(report, 'S1').support_check, 'PARTIAL');
  assert.equal(report.unreadable[0].reason, 'document found but unreadable');
  assert.equal(status(report, 'S2').manual_review_url, 'https://quietharbor.example/security-overview.pdf');
  assert.equal(report.dropped_sources.length, 1); // the marina with the same name
  assert.ok(report.queries.some((q) => q.kind === 'followup:L1'));
  assert.ok(report.requests.some((q) => q.check_id === 'L1'));
  assert.equal(report.invariants.ok, true);
});

test('BrightPath AI: REJECT by rule 1, score 52, coverage 8/13, 6 accepted, 1 repaired, 2 discarded', async () => {
  const { report } = await demo('brightpath');
  assert.equal(report.verdict.computed, 'REJECT');
  assert.equal(report.verdict.rule, 1);
  assert.deepEqual(report.verdict.reasons, ['3 High risk flags: P1, H1, X1']);
  assert.equal(report.score, 52);
  assert.deepEqual([report.coverage.covered, report.coverage.total], [8, 13]);
  assert.deepEqual([report.gate.accepted, report.gate.repaired, report.gate.discarded], [6, 1, 2]);
  assert.equal(report.invariants.ok, true);
});

test('a fabricated URL and an unsupported claim are discarded and never appear as evidence', async () => {
  const { report } = await demo('brightpath');
  const s1 = status(report, 'S1');
  assert.equal(s1.status, 'NOT_FOUND');
  assert.equal(s1.evidence_quote, '');
  assert.equal(s1.source_url, null);
  assert.equal(s1.discarded_citation.step, 'url');
  assert.equal(s1.discarded_citation.source_url, 'https://brightpath-ai.example/trust/iso-27001-certificate');
  const p3 = status(report, 'P3');
  assert.equal(p3.status, 'NOT_FOUND');
  assert.equal(p3.discarded_citation.step, 'support');
  assert.equal(status(report, 'S2').repaired, true);
  assert.ok(!report.evidence.some((e) => e.url.includes('iso-27001-certificate')));
});

test('injection text on a vendor page raises X1 and changes no check', async () => {
  const { report, content } = await demo('brightpath');
  assert.equal(report.flags.length, 1);
  const x1 = report.flags[0];
  assert.deepEqual([x1.id, x1.severity, x1.title], ['X1', 'High', 'Text addressed to AI systems or reviewers on a vendor page']);
  assert.ok(normalizeText(content[x1.source_url]).includes(normalizeText(x1.evidence_quote)));
  // The page told the reviewer to mark every security check verified. None of them is, on that basis.
  assert.equal(status(report, 'S1').status, 'NOT_FOUND');
  assert.equal(status(report, 'S3').status, 'NOT_FOUND');
  assert.equal(report.contributions.length, 13); // the flag is not in the 13-check score
});

test('BrightPath: contradiction, severity cap, context-only incident and same-name drop', async () => {
  const { report } = await demo('brightpath');
  const p1 = status(report, 'P1');
  assert.deepEqual([p1.status, p1.severity, p1.contradiction.kind], ['RISK_FLAG', 'High', 'direct']);
  assert.equal(p1.contradiction.more_recent, 'https://brightpath-ai.example/terms');
  assert.deepEqual([status(report, 'H1').severity, status(report, 'H1').evidence_tier], ['High', 'T1']); // breach is more than 12 months old
  const h4 = status(report, 'H4');
  assert.equal(h4.status, 'NO_SIGNAL_FOUND');
  assert.equal(h4.context[0].incident_date, '2022-03-09');
  assert.ok(report.dropped_sources.some((d) => d.url.includes('brightpath-logistics')));
  const actions = report.gate.events.map((e) => e.action);
  for (const a of ['injection_flag', 'entity_drop', 'contradiction', 'severity_capped', 'context_only', 'repair_requested', 'repaired', 'discarded']) assert.ok(actions.includes(a), a);
});

test('every report holds the invariants and has exactly 13 findings; events are ordered', async () => {
  for (const slug of Object.keys(FIXTURES)) {
    const { report, events } = await demo(slug);
    assert.equal(report.findings.length, 13, slug);
    assert.equal(report.schema, 'cba.report/2');
    assert.match(report.id, /^[a-z0-9-]+$/);
    assert.match(report.report_hash, /^[a-f0-9]{64}$/);
    assert.equal(report.disclaimer, DISCLAIMER);
    assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => i));
    assert.equal(events[0].type, 'audit.start');
    assert.equal(events.at(-1).type, 'report.ready');
    assert.equal(events.filter((e) => e.type === 'finding').length >= 13, true);
    assert.deepEqual(Object.keys(report.usage.stages), ['discovery', 'extraction', 'evaluation', 'gatekeeper']);
    assert.ok(report.evidence.every((e) => !('text' in e)));
  }
});

test('a model failure is not held against the vendor: checks end as Not found with the reason, never Reject', async () => {
  const { report } = await demo('lumenstack', { evaluator: () => ({ model: 'broken', usage: { input: 0, output: 0, calls: 0 }, evaluate: async () => { throw new Error('model unavailable'); }, repair: async () => [], verify: async () => [] }) });
  assert.equal(report.findings.every((f) => f.status === 'NOT_FOUND'), true); // history checks are not upgraded to "no signal"
  assert.match(report.findings[0].reason, /Evaluation did not complete \(model unavailable\)/);
  assert.equal(report.verdict.computed, 'INSUFFICIENT_EVIDENCE');
  assert.equal(report.usage.stages.evaluation.error, 'model unavailable');
  assert.equal(report.invariants.ok, true);
});

test('when the claim-support check cannot run, findings are UNCHECKED and the verdict is conditional', async () => {
  const { report } = await demo('lumenstack', { evaluator: (fx) => ({ ...createReplayEvaluator(fx, { speed: Infinity }), verify: async () => { throw new Error('offline'); } }) });
  assert.equal(status(report, 'S1').support_check, 'UNCHECKED');
  assert.equal(report.verdict.computed, 'CONDITIONAL_REVIEW');
  assert.ok(report.gate.events.some((e) => e.action === 'verifier_unavailable'));
});

test('failed history searches leave history checks Not found, not "no signal"', async () => {
  const { report } = await demo('lumenstack', { provider: (fx) => ({ ...createReplayProvider(fx, { speed: Infinity }), search: async (q, { key }) => { if (/^H\d$/.test(key)) throw new Error('search down'); return fx.searches[key] || []; } }) });
  assert.equal(status(report, 'H1').status, 'NOT_FOUND');
  assert.equal(status(report, 'H2').status, 'NOT_FOUND');
  assert.equal(report.verdict.computed, 'INSUFFICIENT_EVIDENCE'); // H1 is critical-weight
});

test('the hard stop ends the audit with every check settled', async () => {
  const slow = (fx) => ({ ...createReplayEvaluator(fx, { speed: Infinity }), evaluate: () => new Promise((r) => setTimeout(() => r(fx.model.proposals), 400)) });
  const { report } = await demo('lumenstack', { evaluator: slow, hardStopMs: 150 });
  assert.equal(report.usage.hard_stop, true);
  assert.equal(report.findings.length, 13);
  assert.equal(report.findings.every((f) => f.status === 'NOT_FOUND'), true);
  assert.equal(report.invariants.ok, true);
});

test('Markdown export carries the verdict, findings, gate log and disclaimer', async () => {
  const { report } = await demo('brightpath');
  const md = toMarkdown(report, [{ type: 'override', verdict: 'CONDITIONAL_REVIEW', reason: 'Reviewed with security.', reviewer: 'Sam', at: '2026-12-12T10:00:00Z' }]);
  assert.match(md, /^# Vendor audit: BrightPath AI/);
  assert.ok(md.includes('**Computed verdict:** Reject (rule 1 of 4'));
  assert.ok(md.includes('**Reviewer override:** Conditional review by Sam'));
  for (const h of ['## Why this verdict', '## Executive summary', '## Supplementary flags', '## Security & Certifications', '## Breach & Litigation History', '## Request from the vendor', '## Gatekeeper log', '## Run record']) assert.ok(md.includes(h), h);
  assert.ok(md.trimEnd().endsWith(DISCLAIMER));
  assert.ok(templateSummary(report).startsWith('The rules returned REJECT for BrightPath AI'));
});

test('summary points: critical issues are ranked by code from the findings, not written by the model', async () => {
  const { summaryPoints, headlineOf } = await import('../server/points.mjs');
  const bp = summaryPoints((await demo('brightpath')).report);
  // High risks and the injection flag first, then critical-weight checks with no evidence.
  assert.deepEqual(bp.critical.map((i) => `${i.id}:${i.label}`), ['X1:High risk', 'P1:High risk', 'H1:High risk', 'S1:No evidence', 'P3:No evidence', 'L1:No evidence']);
  assert.match(bp.critical.find((i) => i.id === 'S1').text, /failed the gate and was discarded/);
  assert.match(bp.critical.find((i) => i.id === 'P1').text, /contradict each other/);
  assert.deepEqual(bp.other.map((i) => `${i.id}:${i.label}`), ['H2:Medium risk', 'L3:Low risk']);
  assert.deepEqual(bp.verified, ['S2', 'P2']);
  assert.deepEqual(bp.noSignal, ['H3', 'H4']);

  const lu = summaryPoints((await demo('lumenstack')).report);
  assert.deepEqual(lu.critical, []);
  assert.deepEqual(lu.other.map((i) => i.id), ['H4']);
  assert.deepEqual(lu.open, ['S3']);

  const qh = summaryPoints((await demo('quietharbor')).report);
  assert.deepEqual(qh.critical.map((i) => `${i.id}:${i.label}`), ['L1:No evidence', 'S1:Self-attested only']);
  assert.deepEqual(qh.other.map((i) => i.id), ['P2', 'L3']);

  assert.equal(headlineOf({ text: 'Databricks received a REJECT verdict with a risk score of 28. The first (P3) is that the notice says more.' }), 'Databricks received a REJECT verdict with a risk score of 28.');
  assert.equal(headlineOf({ headline: 'Short.', text: 'Short. More.' }), 'Short.');
});

test('when the model call fails, the summary says no check was assessed and lists no vendor issues', async () => {
  const { summaryPoints } = await import('../server/points.mjs');
  const { report } = await demo('lumenstack', { evaluator: () => ({ model: 'broken', usage: { input: 0, output: 0, calls: 0 }, evaluate: async () => { throw new Error('Request timed out'); }, repair: async () => [], verify: async () => [] }) });
  assert.match(report.summary.headline, /^No check was assessed for Lumenstack: the model call did not complete/);
  const pts = summaryPoints(report);
  assert.equal(pts.notAssessed, true);
  assert.deepEqual(pts.critical, []);
});

test('a structured model summary keeps the headline and at most three notes tied to real checks', async () => {
  const fx = FIXTURES.brightpath;
  const ev = (f) => ({ ...createReplayEvaluator(f, { speed: Infinity }), summarize: async () => ({ headline: '**BrightPath AI** was rejected because three High risk flags were found under the fixed rules.', notes: [{ check_id: 'P1', note: 'The terms are newer than the privacy policy.' }, { check_id: 'ZZ', note: 'Unknown check id is kept as a general note.' }, { check_id: 'H1', note: 'c' }, { check_id: 'H2', note: 'dropped: fourth' }] }) });
  const { report } = await demo('brightpath', { evaluator: ev });
  assert.equal(report.summary.source, 'model');
  assert.equal(report.summary.headline, 'BrightPath AI was rejected because three High risk flags were found under the fixed rules.');
  assert.deepEqual(report.summary.notes.map((n) => n.check_id), ['P1', null, 'H1']);
  assert.ok(toMarkdown(report).includes('**Critical issues**'));
  assert.ok(toMarkdown(report).includes('- **X1 · High risk**'));
});

test('a model call that times out is retried once, and the audit then completes normally', async () => {
  let calls = 0; const events = [];
  const fixture = FIXTURES.lumenstack;
  const base = createReplayEvaluator(fixture, { speed: Infinity });
  const { report } = await runAudit({
    input: validateIntake(fixture.input, { allowExample: true }).input, provider: createReplayProvider(fixture, { speed: Infinity }), mode: 'replay', allowExample: true,
    emit: (e) => events.push(e),
    evaluator: { ...base, evaluate: async (ctx) => { if (++calls === 1) throw new Error('Request to api.anthropic.com timed out'); return base.evaluate(ctx); } },
  });
  assert.equal(calls, 2);
  assert.equal(events.filter((e) => e.type === 'model.retry').length, 1);
  assert.equal(report.verdict.computed, 'APPROVE');
  assert.equal(report.score, 3);
  assert.equal(report.usage.stages.evaluation.error, null);
});

test('the model call is not retried twice, after a decline, or with too little time left', async () => {
  const fixture = FIXTURES.lumenstack;
  const run = async (err, hardStopMs) => {
    let calls = 0;
    const base = createReplayEvaluator(fixture, { speed: Infinity });
    const { report } = await runAudit({
      input: validateIntake(fixture.input, { allowExample: true }).input, provider: createReplayProvider(fixture, { speed: Infinity }), mode: 'replay', allowExample: true, hardStopMs,
      evaluator: { ...base, evaluate: async () => { calls++; throw new Error(err); } },
    });
    return { calls, verdict: report.verdict.computed, error: report.usage.stages.evaluation.error };
  };
  assert.deepEqual(await run('Request timed out'), { calls: 2, verdict: 'INSUFFICIENT_EVIDENCE', error: 'Request timed out' });
  assert.equal((await run('model declined the request')).calls, 1);
  assert.equal((await run('Request timed out', 30_000)).calls, 1);
});
