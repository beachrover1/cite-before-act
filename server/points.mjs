// The summary's ranked points, derived by code from the final findings (never from the model).
// No Node imports: the UI bundles this file too, so the page and the Markdown export always agree.
const SEV_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const LABEL = { NOT_FOUND: 'No evidence', SELF_ATTESTED: 'Self-attested only', GATED: 'Gated' };

/**
 * @returns {{critical: object[], other: object[], verified: string[], noSignal: string[], open: string[], notAssessed: boolean}}
 * critical: what decides or blocks the verdict (High/Critical risks, flags, critical-weight checks without verified evidence)
 * other:    Medium/Low risks and claims the support check only partly backed
 */
export function summaryPoints(report) {
  const critical = [];
  const other = [];
  const notAssessed = report.findings.every((f) => f.status === 'NOT_FOUND' && /did not (complete|finish)|not assessed/i.test(f.reason || ''));
  for (const f of report.flags || []) {
    critical.push({ id: f.id, kind: 'flag', tone: 'crit', severity: f.severity, label: `${f.severity} risk`, title: f.title, text: f.claim, url: f.source_url, quote: f.evidence_quote });
  }
  for (const f of report.findings) {
    if (f.status === 'RISK_FLAG') {
      const serious = f.severity === 'High' || f.severity === 'Critical';
      const text = f.contradiction ? `${f.claim} ${f.contradiction.kind === 'qualified' ? '(Two captured pages differ in scope.)' : '(Two captured pages contradict each other.)'}` : f.claim;
      (serious ? critical : other).push({ id: f.check_id, kind: 'risk', tone: serious ? 'crit' : 'serious', severity: f.severity, label: `${f.severity} risk`, title: f.title, text });
    } else if (f.weight_class === 'critical' && LABEL[f.status] && !notAssessed) {
      const text = f.status === 'NOT_FOUND'
        ? (f.discarded_citation ? 'The only proposed citation failed the gate and was discarded (a model error, not held against the vendor). No public evidence remains.' : f.reason || 'No public evidence located.')
        : f.claim || f.reason;
      critical.push({ id: f.check_id, kind: 'gap', tone: f.status === 'NOT_FOUND' ? 'none' : 'warn', severity: null, label: LABEL[f.status], title: f.title, text });
    }
    if (f.status !== 'RISK_FLAG' && (f.support_check === 'PARTIAL' || f.support_check === 'UNCHECKED') && !(f.weight_class === 'critical' && LABEL[f.status])) {
      other.push({ id: f.check_id, kind: 'support', tone: 'warn', severity: null, label: f.support_check === 'PARTIAL' ? 'Partly supported' : 'Support unchecked', title: f.title, text: f.claim });
    }
  }
  const rank = (p) => (p.severity ? SEV_ORDER[p.severity] : 4 + (p.tone === 'none' ? 0 : 1));
  critical.sort((a, b) => rank(a) - rank(b));
  other.sort((a, b) => rank(a) - rank(b));
  const ids = (s) => report.findings.filter((f) => f.status === s).map((f) => f.check_id);
  return {
    critical, other, notAssessed,
    verified: ids('VERIFIED'), noSignal: ids('NO_SIGNAL_FOUND'),
    open: report.findings.filter((f) => ['NOT_FOUND', 'GATED', 'SELF_ATTESTED'].includes(f.status)).map((f) => f.check_id),
  };
}

/** The headline to show for a report, including reports saved before summaries had one. */
export function headlineFor(report, pts = summaryPoints(report)) {
  if (!report.summary?.headline && pts.notAssessed) {
    return `No check was assessed for ${report.vendor.name}: the model call did not complete, so every check is recorded as Not found. This says nothing about the vendor. Run the audit again.`;
  }
  return headlineOf(report.summary);
}

/** Headline for a report saved before summaries were structured: its first sentence. */
export function headlineOf(summary) {
  if (summary?.headline) return summary.headline;
  const text = String(summary?.text || '');
  const m = /^(.{40,}?[.!?])\s+(?=[A-Z0-9])/.exec(text);
  return m ? m[1] : text;
}
