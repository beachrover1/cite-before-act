// FR-7 / §7: deterministic score and verdict. Pure functions of the final findings.
import { CHECKS, CHECK_BY_ID, WEIGHTS, FACTORS, COVERAGE_THRESHOLD, weightClass } from './config.mjs';

export function factorOf(finding) {
  if (finding.status === 'RISK_FLAG') return FACTORS.RISK_FLAG[finding.severity];
  return FACTORS[finding.status];
}

/** Score = 100 × Σ(weight × factor) ÷ Σ(weight) over all 13 checks, rounded. */
export function computeScore(findings, profile) {
  let num = 0, den = 0;
  const contributions = [];
  for (const check of CHECKS) {
    const f = findings.find((x) => x.check_id === check.id);
    if (!f) throw new Error(`Report is missing required check ${check.id}`);
    const w = WEIGHTS[weightClass(check, profile)];
    const factor = factorOf(f);
    num += w * factor; den += w;
    contributions.push({ check_id: check.id, weight: w, factor, points: 0 });
  }
  for (const c of contributions) c.points = +(100 * c.weight * c.factor / den).toFixed(2);
  // toFixed first: 3 × 0.7 is 2.0999999999999996 in floating point, and a .5 boundary must not depend on that.
  return { score: Math.round(Number((100 * num / den).toFixed(6))), contributions, totalWeight: den };
}

const COVERED = new Set(['VERIFIED', 'RISK_FLAG', 'NO_SIGNAL_FOUND']);
export function computeCoverage(findings) {
  const covered = findings.filter((f) => COVERED.has(f.status)).length;
  return { covered, total: findings.length, ratio: covered / findings.length };
}

export function confidenceOf(coverageRatio) {
  return coverageRatio >= 0.8 ? 'high' : coverageRatio >= COVERAGE_THRESHOLD ? 'medium' : 'low';
}

/**
 * §7.2: first matching rule wins. `flags` are supplementary RISK_FLAGs (e.g. injection text) that
 * take part in the verdict but not in the 13-check score.
 * @returns {{verdict: string, rule: number, reasons: string[], trace: Array<{rule:number, verdict:string, matched:boolean, reasons:string[]}>}}
 */
export function computeVerdict(findings, flags, profile) {
  const wcOf = (f) => weightClass(CHECK_BY_ID[f.check_id], profile);
  const risks = [
    ...findings.filter((f) => f.status === 'RISK_FLAG').map((f) => ({ id: f.check_id, severity: f.severity })),
    ...flags.map((f) => ({ id: f.id, severity: f.severity })),
  ];
  const coverage = computeCoverage(findings);
  const r1 = [], r2 = [], r3 = [];

  const crit = risks.filter((r) => r.severity === 'Critical');
  const high = risks.filter((r) => r.severity === 'High');
  if (crit.length) r1.push(`Critical risk flag: ${crit.map((r) => r.id).join(', ')}`);
  if (high.length >= 2) r1.push(`${high.length} High risk flags: ${high.map((r) => r.id).join(', ')}`);

  const critMissing = findings.filter((f) => f.status === 'NOT_FOUND' && wcOf(f) === 'critical');
  if (critMissing.length) r2.push(`Critical-weight check without evidence: ${critMissing.map((f) => f.check_id).join(', ')}`);
  if (coverage.ratio < COVERAGE_THRESHOLD) r2.push(`Evidence coverage ${Math.round(coverage.ratio * 100)}% is below ${Math.round(COVERAGE_THRESHOLD * 100)}%`);

  const hm = risks.filter((r) => r.severity === 'High' || r.severity === 'Medium');
  if (hm.length) r3.push(`High or Medium risk flag: ${hm.map((r) => r.id).join(', ')}`);
  const critSoft = findings.filter((f) => (f.status === 'SELF_ATTESTED' || f.status === 'GATED') && wcOf(f) === 'critical');
  if (critSoft.length) r3.push(`Critical-weight check only self-attested or gated: ${critSoft.map((f) => f.check_id).join(', ')}`);
  const stdMissing = findings.filter((f) => f.status === 'NOT_FOUND' && wcOf(f) === 'standard');
  if (stdMissing.length) r3.push(`Standard check without evidence: ${stdMissing.map((f) => f.check_id).join(', ')}`);
  const partial = findings.filter((f) => f.support_check === 'PARTIAL' || f.support_check === 'UNCHECKED');
  if (partial.length) r3.push(`Claim support is partial or unchecked: ${partial.map((f) => f.check_id).join(', ')}`);

  const trace = [
    { rule: 1, verdict: 'REJECT', matched: r1.length > 0, reasons: r1 },
    { rule: 2, verdict: 'INSUFFICIENT_EVIDENCE', matched: r2.length > 0, reasons: r2 },
    { rule: 3, verdict: 'CONDITIONAL_REVIEW', matched: r3.length > 0, reasons: r3 },
    { rule: 4, verdict: 'APPROVE', matched: true, reasons: ['No rule above matched: public evidence passed these rules'] },
  ];
  const first = trace.find((t) => t.matched);
  return { verdict: first.verdict, rule: first.rule, reasons: first.reasons, trace };
}

/** What to ask the vendor for (INSUFFICIENT_EVIDENCE and CONDITIONAL_REVIEW both use it). */
export function requestList(findings) {
  return findings
    .filter((f) => ['NOT_FOUND', 'GATED', 'SELF_ATTESTED'].includes(f.status))
    .map((f) => ({ check_id: f.check_id, status: f.status, weight_class: f.weight_class, request: CHECK_BY_ID[f.check_id].request, link: f.request_url || f.manual_review_url || null }));
}

/** §8.1 invariants, asserted on every run before a report is saved. */
export function assertInvariants(report, store, urlLog, normalize) {
  const problems = [];
  const ids = report.findings.map((f) => f.check_id);
  for (const c of CHECKS) if (ids.filter((i) => i === c.id).length !== 1) problems.push(`check ${c.id} must appear exactly once`);
  const cites = [];
  for (const f of report.findings) {
    if (f.evidence_quote) cites.push([f.check_id, f.evidence_quote, f.source_url]);
    if (f.contradiction) cites.push([f.check_id, f.contradiction.evidence_quote, f.contradiction.source_url]);
    for (const c of f.context || []) cites.push([f.check_id, c.evidence_quote, c.source_url]);
  }
  for (const fl of report.flags) cites.push([fl.id, fl.evidence_quote, fl.source_url]);
  for (const [id, quote, url] of cites) {
    if (!urlLog.has(url)) problems.push(`${id}: cited URL not in session log`);
    const rec = store.get(url);
    if (!rec || !normalize(rec.text).includes(normalize(quote))) problems.push(`${id}: quote not found in stored text`);
  }
  const v = computeVerdict(report.findings, report.flags, report.profile);
  if (v.verdict !== report.verdict.computed) problems.push('verdict does not equal rule output');
  if (computeScore(report.findings, report.profile).score !== report.score) problems.push('score does not equal formula output');
  return problems;
}
