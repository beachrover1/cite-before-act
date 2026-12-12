// Markdown export and the disclaimer shown on every page and in every export (PRD §12).
import { PILLARS } from './config.mjs';
import { summaryPoints, headlineFor } from './points.mjs';

export const DISCLAIMER = 'Decision support based on public sources at a point in time. Not legal advice and not a compliance certification.';

const VERDICT_LABEL = { APPROVE: 'Approve', CONDITIONAL_REVIEW: 'Conditional review', INSUFFICIENT_EVIDENCE: 'Insufficient evidence', REJECT: 'Reject' };
const STATUS_LABEL = { VERIFIED: 'Verified', NO_SIGNAL_FOUND: 'No signal found', SELF_ATTESTED: 'Self-attested', GATED: 'Gated', NOT_FOUND: 'Not found', RISK_FLAG: 'Risk flag' };
const quote = (s) => String(s).split('\n').map((l) => `> ${l}`).join('\n');
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

export function toMarkdown(report, reviews = []) {
  const r = report;
  const out = [];
  const p = (...lines) => out.push(...lines);
  const override = [...reviews].reverse().find((x) => x.type === 'override');

  p(`# Vendor audit: ${r.vendor.name}`, '');
  p(`**Computed verdict:** ${VERDICT_LABEL[r.verdict.computed]} (rule ${r.verdict.rule} of 4, first match wins)`);
  if (override) p(`**Reviewer override:** ${VERDICT_LABEL[override.verdict]} by ${override.reviewer} on ${override.at}. Reason: ${override.reason.replace(/\.+$/, "")}. The computed verdict is unchanged.`);
  p(`**Risk score:** ${r.score}/100 (higher is riskier)`);
  p(`**Evidence coverage:** ${r.coverage.covered}/${r.coverage.total} checks (${Math.round(r.coverage.ratio * 100)}%), ${r.confidence} confidence`);
  p(`**Domains:** ${r.vendor.domains.join(', ')}`);
  p(`**Profile:** ${r.profile.sensitivity} data${r.profile.aiVendor ? ', AI vendor' : ''}`);
  p(`**Audited:** ${r.created_at} · ${r.mode} mode · ruleset ${r.ruleset_version} · model ${r.model} · report ${r.id}`, '');

  p('## Why this verdict', '');
  for (const t of r.verdict.trace) {
    const state = t.rule === r.verdict.rule ? 'FIRED' : t.rule < r.verdict.rule ? 'no condition matched' : t.matched && t.rule !== 4 ? `not reached (would also match: ${t.reasons.join('; ')})` : 'not reached';
    p(`${t.rule}. ${VERDICT_LABEL[t.verdict]}: ${state}${t.rule === r.verdict.rule ? `. ${t.reasons.join('; ')}` : ''}`);
  }
  p('');

  const pts = summaryPoints(r);
  p('## Executive summary', '', headlineFor(r, pts), '');
  p(`_Headline ${r.summary.source === 'model' ? 'written by the model after the verdict was fixed' : 'generated from a fixed template'}; the points below are derived from the findings by code._`, '');
  p('**Critical issues**', '');
  if (!pts.critical.length) p(pts.notAssessed ? '- None listed: no check was assessed in this run.' : '- None under the rules.');
  for (const i of pts.critical) p(`- **${i.id} · ${i.label}** · ${i.title}: ${i.text}`);
  p('');
  if (pts.other.length) { p('**Also flagged**', ''); for (const i of pts.other) p(`- **${i.id} · ${i.label}** · ${i.title}: ${i.text}`); p(''); }
  if (r.summary.notes?.length) { p('**Reviewer notes (model-written)**', ''); for (const n of r.summary.notes) p(`- ${n.check_id ? `${n.check_id}: ` : ''}${n.note}`); p(''); }
  p(`Verified: ${pts.verified.join(', ') || 'none'} · No signal found: ${pts.noSignal.join(', ') || 'none'} · Open: ${pts.open.join(', ') || 'none'}`, '');

  if (r.flags.length) {
    p('## Supplementary flags', '');
    for (const f of r.flags) p(`### ${f.id} · ${f.title} (${f.severity})`, '', f.claim, '', quote(f.evidence_quote), '', `Source: ${f.source_url} (${f.evidence_tier}) · sha256 ${f.content_hash}`, '');
  }

  for (const [pid, pname] of Object.entries(PILLARS)) {
    p(`## ${pname}`, '');
    for (const f of r.findings.filter((x) => x.pillar === pid)) {
      p(`### ${f.check_id} · ${f.title}`, '');
      const bits = [`**Status:** ${STATUS_LABEL[f.status]}${f.severity ? ` (${f.severity})` : ''}${f.repaired ? ', repaired citation' : ''}`, `**Weight:** ${f.weight_class}`];
      if (f.evidence_tier) bits.push(`**Tier:** ${f.evidence_tier}`);
      if (f.support_check) bits.push(`**Claim support (model-based):** ${f.support_check.replaceAll('_', ' ').toLowerCase()}`);
      p(bits.join(' · '), '');
      if (f.claim) p(f.claim, '');
      if (f.evidence_quote) p(quote(f.evidence_quote), '', `Source: ${f.source_url} · retrieved ${f.retrieved_at}${f.source_last_updated ? ` · page dated ${f.source_last_updated}` : ''} · sha256 ${f.content_hash}`, '');
      if (f.contradiction) {
        p(f.contradiction.kind === 'qualified' ? 'Differs in scope from another captured page (both can be true; ask the vendor):' : 'Contradicted by another captured page:', '', quote(f.contradiction.evidence_quote), '', `Source: ${f.contradiction.source_url} (${f.contradiction.evidence_tier}) · sha256 ${f.contradiction.content_hash}`, '');
      }
      if (f.reason) p(`Reason: ${f.reason}${f.manual_review_url ? ` · manual review: ${f.manual_review_url}` : ''}${f.request_url && f.status === 'GATED' ? ` · request link: ${f.request_url}` : ''}`, '');
      if (f.discarded_citation) p(`Discarded citation (failed the ${f.discarded_citation.step} step; a model error, not held against the vendor): ${JSON.stringify(f.discarded_citation.evidence_quote)}${f.discarded_citation.source_url ? ` · ${f.discarded_citation.source_url}` : ''}`, '');
      if (f.search_evidence) {
        p(`Searches (${f.search_evidence.window.from} to ${f.search_evidence.window.to}; ${f.search_evidence.result_count} results, ${f.search_evidence.matched_count} matching this vendor):`);
        for (const q of f.search_evidence.queries) p(`- \`${q}\``);
        p('');
      }
      for (const c of f.context || []) p(`Context only (dated ${c.incident_date}, outside the 36-month window; no effect on score or verdict):`, '', quote(c.evidence_quote), '', `Source: ${c.source_url}`, '');
      for (const d of f.dropped_sources || []) p(`Dropped source: ${d.url} · ${d.reason}`, '');
      for (const a of reviews.filter((x) => x.type === 'attest' && x.check_id === f.check_id)) p(`User attested by ${a.reviewer} on ${a.at}: ${a.note} (does not change the computed score)`, '');
    }
  }

  p('## Request from the vendor', '');
  if (!r.requests.length) p('Nothing outstanding.', '');
  else { for (const q of r.requests) p(`- **${q.check_id}** (${STATUS_LABEL[q.status]}, ${q.weight_class} weight): ${q.request}${q.link ? ` · ${q.link}` : ''}`); p(''); }

  p('## Gatekeeper log', '', `${r.gate.accepted} accepted · ${r.gate.repaired} repaired · ${r.gate.discarded} discarded`, '');
  for (const e of r.gate.events) p(`- ${e.check_id ? `${e.check_id} ` : ''}${e.action.replaceAll('_', ' ')}: ${e.detail}${e.url ? ` (${e.url})` : ''}`);
  p('');

  const u = r.usage;
  p('## Run record', '');
  p(`- Tool calls: ${u.tool_calls.map} map, ${u.tool_calls.search} search, ${u.tool_calls.crawl ?? 0} crawl, ${u.tool_calls.extract} extract`);
  p(`- Model calls: ${u.model_calls} · tokens: ${u.tokens.input + u.tokens.output} of ${u.tokens.cap}`);
  p(`- Duration: ${secs(u.duration_ms)}${u.hard_stop ? ' (hard stop reached)' : ''} · stages: ${Object.entries(u.stages).map(([k, s]) => `${k} ${secs(s.ms)} of ${secs(s.budget_ms)}`).join(', ')}`);
  p(`- URLs observed: ${r.discovery.urls_seen} · pages captured: ${r.discovery.pages_stored} · ignored sources: ${r.discovery.ignored}`);
  p(`- Invariants: ${r.invariants.ok ? 'hold' : `VIOLATED (${r.invariants.problems.join('; ')})`} · report sha256 ${r.report_hash}`);
  p('', 'Queries:');
  for (const q of r.queries) p(`- [${q.kind}] \`${q.query}\`: ${q.ok ? `${q.result_count} results` : `failed (${q.error})`}`);
  p('', '---', '', DISCLAIMER, '');
  return out.join('\n');
}
