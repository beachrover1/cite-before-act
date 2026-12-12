// Shared vocabulary: statuses, verdicts, tiers, roles. Colours are roles from styles.css.
import React from 'react';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
const paths = {
  check: <path d="M4.5 12.5l5 5 10-11" {...P} />,
  search: <><circle cx="10.5" cy="10.5" r="6" {...P} /><path d="M15 15l5 5" {...P} /></>,
  half: <><path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.600-1-8-4-8-9V6l8-3z" {...P} /><path d="M12 3v18" {...P} /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" {...P} /><path d="M8 11V8a4 4 0 018 0v3" {...P} /></>,
  none: <circle cx="12" cy="12" r="8" {...P} strokeDasharray="3 3.4" />,
  alert: <><path d="M12 4l9 16H3l9-16z" {...P} /><path d="M12 10v4.5M12 17.5v.2" {...P} /></>,
  x: <path d="M6 6l12 12M18 6L6 18" {...P} />,
  ext: <><path d="M14 5h5v5M19 5l-8 8" {...P} /><path d="M18 14v4a1 1 0 01-1 1H6a1 1 0 01-1-1V7a1 1 0 011-1h4" {...P} /></>,
  down: <><path d="M12 4v11M7.5 11l4.5 4.5 4.500-4.5" {...P} /><path d="M5 19h14" {...P} /></>,
  copy: <><rect x="9" y="9" width="10" height="11" rx="2" {...P} /><path d="M15 9V6a2 2 0 00-2-2H7a2 2 0 00-2 2v8a2 2 0 002 2h2" {...P} /></>,
  back: <path d="M14 6l-6 6 6 6" {...P} />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" {...P} />,
  pen: <><path d="M4 20l1-4L16 5l3 3L8 19l-4 1z" {...P} /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...P} /><circle cx="12" cy="12" r="2.6" {...P} /></>,
  wrench: <path d="M14.5 6.5a4 4 0 00-5.2 5.2L4 17l3 3 5.300-5.3a4 4 0 005.200-5.2L15 12l-3-3 2.500-2.5z" {...P} />,
  trash: <><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" {...P} /></>,
  globe: <><circle cx="12" cy="12" r="8.5" {...P} /><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" {...P} /></>,
  bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z" {...P} />,
  doc: <><path d="M7 3h7l4 4v14H7V3z" {...P} /><path d="M10 12h5M10 16h5" {...P} /></>,
  layers: <><path d="M12 4l9 5-9 5-9-5 9-5z" {...P} /><path d="M3 14l9 5 9-5" {...P} /></>,
};
export function Icon({ name, size = 16, className = '', style }) {
  return <svg className={`icon ${className}`} style={style} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

export const STATUS = {
  VERIFIED: { label: 'Verified', icon: 'check', color: 'var(--good)', help: 'Quote matched the stored source text and the source meets the minimum tier.' },
  NO_SIGNAL_FOUND: { label: 'No signal found', icon: 'search', color: 'var(--info)', help: 'Searches ran and returned no matching public record. This is not proof of absence.' },
  SELF_ATTESTED: { label: 'Self-attested', icon: 'half', color: 'var(--warn)', help: 'Quote matched, but the source is below the minimum tier for this check.' },
  GATED: { label: 'Gated', icon: 'lock', color: 'var(--warn)', help: 'The vendor says the evidence exists but it is behind a login or a request.' },
  NOT_FOUND: { label: 'Not found', icon: 'none', color: 'var(--none)', help: 'No gate-passing public evidence. Missing evidence is not evidence of risk.' },
  RISK_FLAG: { label: 'Risk flag', icon: 'alert', color: 'var(--crit)', help: 'Gate-passing evidence of a risk.' },
  PENDING: { label: 'Pending', icon: 'none', color: 'var(--ink-4)', help: 'Not evaluated yet.' },
};
export const SEVERITY_COLOR = { Low: 'var(--serious)', Medium: 'var(--serious)', High: 'var(--crit)', Critical: 'var(--crit)' };
export const statusColor = (f) => (f?.status === 'RISK_FLAG' ? SEVERITY_COLOR[f.severity] : STATUS[f?.status || 'PENDING'].color);
export const statusLabel = (f) => (f.status === 'RISK_FLAG' ? `${f.severity} risk` : STATUS[f.status].label);

export const VERDICT = {
  APPROVE: { label: 'Approve', color: 'var(--good)', icon: 'check', blurb: 'Public evidence passed the rules. Reviewer sign-off still required.' },
  CONDITIONAL_REVIEW: { label: 'Conditional review', color: 'var(--warn)', icon: 'eye', blurb: 'Usable, with specific items a reviewer must resolve first.' },
  INSUFFICIENT_EVIDENCE: { label: 'Insufficient evidence', color: 'var(--none-hi)', icon: 'none', blurb: 'Not enough public evidence to decide. This is not a rejection.' },
  REJECT: { label: 'Reject', color: 'var(--crit)', icon: 'alert', blurb: 'Positive evidence of serious risk under the rules.' },
};
export const TIER = {
  T1: { label: 'Independent', color: 'var(--c4)' },
  T2: { label: 'Vendor formal', color: 'var(--c1)' },
  T3: { label: 'Vendor marketing', color: 'var(--c2)' },
  T4: { label: 'Reporting', color: 'var(--c3)' },
};
export const ROLE = {
  hq: { label: 'Headquarters', color: '#ece7db', shape: 'diamond' },
  subprocessor: { label: 'Subprocessor', color: '#338ced', shape: 'circle' },
  data: { label: 'Data location', color: '#00a888', shape: 'circle' },
  authority: { label: 'Regulator or court', color: '#9887ef', shape: 'square' },
  press: { label: 'Reporting source', color: '#e76624', shape: 'triangle' },
  vendor: { label: 'Audited vendor', color: '#ece7db', shape: 'diamond' },
};
export const PILLAR_SHORT = { security: 'Security', privacy: 'Privacy & AI', legal: 'Legal', history: 'History' };

export function StatusChip({ finding, compact }) {
  const s = STATUS[finding.status] || STATUS.PENDING;
  return (
    <span className={`chip ${compact ? 'chip-compact' : ''}`} title={s.help}>
      <Icon name={s.icon} size={13} style={{ color: statusColor(finding) }} />
      {finding.status === 'PENDING' ? s.label : statusLabel(finding)}
    </span>
  );
}
export const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
export const fmtMs = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
export const fmtTime = (iso) => { try { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return iso; } };
