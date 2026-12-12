// Ruleset: every threshold, weight and budget lives here and is versioned (PRD §10 Reproducibility).
// Changing any value below MUST bump RULESET_VERSION.
export const RULESET_VERSION = '2.0.0-provisional.1';

export const MODEL = process.env.CBA_MODEL || 'claude-opus-5-5';

export const WEIGHTS = { critical: 3, standard: 2, minor: 1 };

export const FACTORS = {
  VERIFIED: 0,
  NO_SIGNAL_FOUND: 0,
  SELF_ATTESTED: 0.4,
  GATED: 0.4,
  NOT_FOUND: 0.7,
  RISK_FLAG: { Low: 0.3, Medium: 0.6, High: 0.85, Critical: 1.0 },
};

export const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
export const COVERAGE_THRESHOLD = 0.6;
export const RECENCY_MONTHS = 36;
export const RECENT_BREACH_MONTHS = 12;
export const QUOTE_MIN = 20;
export const QUOTE_MAX = 400;

export const BUDGET = {
  mapsPerDomain: 1,
  maxDomains: 4, // primary + 3 extra (FR-1)
  searches: 7,
  followupSearches: 2, // gap fix: PRD allows "one follow-up round" but never sized it
  extractions: 8, // pages captured per round, whether by tavily-crawl or tavily-extract
  crawlPages: 6, // of those, at most this many may come from one tavily-crawl of the primary domain
  crawlTimeoutMs: 20_000,
  tokenCap: Number(process.env.CBA_TOKEN_CAP || 200_000),
  toolTimeoutMs: 12_000,
  hardStopMs: 120_000,
  perPageChars: 9_000, // section-aware cap of text sent to the model per page
};

// Stage budgets from PRD §8.3 (ms). Reported next to actuals in every report.
export const STAGE_BUDGETS = {
  discovery: 8_000,
  extraction: 10_000,
  evaluation: 25_000,
  gatekeeper: 7_000,
};

export const PILLARS = {
  security: 'Security & Certifications',
  privacy: 'Data Privacy & AI Training',
  legal: 'Legal & Subprocessors',
  history: 'Breach & Litigation History',
};

const personalOrRegulated = (p) => p.sensitivity === 'personal' || p.sensitivity === 'regulated';
const regulated = (p) => p.sensitivity === 'regulated';

// accept: tiers that satisfy the check's minimum tier. PRD lists "T1 or T4" for history checks; tiers are
// not a linear scale, so each check carries an explicit accept-set (gap fix). Vendor-published incident
// disclosures count for history checks (FR-6 treats vendor incident posts as authoritative).
export const CHECKS = [
  {
    id: 'S1', pillar: 'security', title: 'Current SOC 2 Type II or ISO 27001',
    accept: ['T1', 'T2'], weight: 'critical', raise: null, maxSeverity: 'High',
    keywords: ['soc 2', 'soc2', 'type ii', 'iso 27001', 'iso/iec 27001', 'certif', 'audit report', 'attestation'],
    request: 'Current SOC 2 Type II report or ISO 27001 certificate (under NDA if required), with bridge letter if the period has lapsed.',
  },
  {
    id: 'S2', pillar: 'security', title: 'Encryption in transit and at rest',
    accept: ['T1', 'T2'], weight: 'standard', raise: regulated, raiseLabel: 'Regulated data', maxSeverity: 'Low',
    keywords: ['encrypt', 'aes', 'tls', 'at rest', 'in transit', 'kms', 'key management'],
    request: 'Written description of encryption in transit and at rest, including algorithms and key management.',
  },
  {
    id: 'S3', pillar: 'security', title: 'Vulnerability disclosure or penetration testing',
    accept: ['T1', 'T2'], weight: 'minor', raise: null, maxSeverity: 'Low',
    keywords: ['penetration', 'pen test', 'pentest', 'vulnerability', 'bug bounty', 'responsible disclosure', 'security.txt'],
    request: 'Most recent penetration-test summary and the vulnerability disclosure policy.',
  },
  {
    id: 'P1', pillar: 'privacy', title: 'Use of customer data to train AI models',
    accept: ['T1', 'T2'], weight: 'standard', raise: (p) => p.aiVendor, raiseLabel: 'AI vendor', maxSeverity: 'Critical',
    keywords: ['train', 'machine learning', 'model', 'artificial intelligence', ' ai ', 'opt out', 'opt-out', 'improve our'],
    request: 'Written statement on whether customer data is used to train or improve AI models, and the opt-out mechanism.',
  },
  {
    id: 'P2', pillar: 'privacy', title: 'Retention and deletion commitments',
    accept: ['T1', 'T2'], weight: 'standard', raise: personalOrRegulated, raiseLabel: 'Personal or regulated data', maxSeverity: 'Medium',
    keywords: ['retain', 'retention', 'delete', 'deletion', 'erasure', 'days after', 'termination'],
    request: 'Data retention schedule and deletion commitments on termination.',
  },
  {
    id: 'P3', pillar: 'privacy', title: 'Sale or sharing of data with third parties',
    accept: ['T1', 'T2'], weight: 'standard', raise: personalOrRegulated, raiseLabel: 'Personal or regulated data', maxSeverity: 'High',
    keywords: ['sell', 'sale of', 'share', 'third part', 'advertis', 'data broker'],
    request: 'Written statement on sale or sharing of customer data with third parties, including advertising use.',
  },
  {
    id: 'L1', pillar: 'legal', title: 'DPA publicly available',
    accept: ['T1', 'T2'], weight: 'standard', raise: personalOrRegulated, raiseLabel: 'Personal or regulated data', maxSeverity: 'Low',
    keywords: ['data processing a', 'dpa', 'processor', 'controller', 'standard contractual clauses', 'sccs'],
    request: 'Data Processing Agreement (DPA), including transfer mechanism (SCCs or equivalent).',
  },
  {
    id: 'L2', pillar: 'legal', title: 'Subprocessor list published',
    accept: ['T1', 'T2'], weight: 'standard', raise: regulated, raiseLabel: 'Regulated data', maxSeverity: 'Low',
    keywords: ['subprocessor', 'sub-processor', 'third-party service providers', 'hosting provider'],
    request: 'Current subprocessor list with processing locations and change-notification terms.',
  },
  {
    id: 'L3', pillar: 'legal', title: 'Liability cap and indemnity terms stated',
    accept: ['T1', 'T2'], weight: 'minor', raise: null, maxSeverity: 'Low',
    keywords: ['liabilit', 'indemnif', 'indemnity', 'aggregate', 'limitation of'],
    request: 'Limitation-of-liability and indemnification terms from the master agreement.',
  },
  {
    id: 'H1', pillar: 'history', title: 'Security breaches, last 36 months',
    accept: ['T1', 'T2', 'T4'], weight: 'critical', raise: null, maxSeverity: 'Critical',
    keywords: ['breach', 'unauthorized access', 'incident', 'compromis', 'exposed', 'leak', 'ransomware'],
    query: (v) => `"${v.name}" ${v.domain} data breach OR security incident OR hacked`,
    request: 'Written confirmation of any security incidents in the last 36 months and remediation taken.',
  },
  {
    id: 'H2', pillar: 'history', title: 'Regulatory actions or fines, last 36 months',
    accept: ['T1', 'T2', 'T4'], weight: 'standard', raise: regulated, raiseLabel: 'Regulated data', maxSeverity: 'Critical',
    keywords: ['fine', 'penalt', 'regulator', 'enforcement', 'consent order', 'settlement', 'gdpr', 'ftc', 'authority'],
    query: (v) => `"${v.name}" ${v.domain} regulator fine OR enforcement action OR penalty privacy`,
    request: 'Disclosure of regulatory inquiries, enforcement actions or fines in the last 36 months.',
  },
  {
    id: 'H3', pillar: 'history', title: 'Material litigation on security or privacy',
    accept: ['T1', 'T2', 'T4'], weight: 'standard', raise: null, maxSeverity: 'Medium',
    keywords: ['lawsuit', 'class action', 'litigation', 'complaint', 'plaintiff', 'court', 'sued'],
    query: (v) => `"${v.name}" ${v.domain} lawsuit OR class action privacy OR security`,
    request: 'Disclosure of pending or settled litigation relating to security or privacy.',
  },
  {
    id: 'H4', pillar: 'history', title: 'Severe or repeated outages',
    accept: ['T1', 'T2', 'T4'], weight: 'minor', raise: null, maxSeverity: 'Low',
    keywords: ['outage', 'downtime', 'degraded', 'incident', 'uptime', 'availability', 'postmortem'],
    query: (v) => `"${v.name}" ${v.domain} outage OR downtime OR service disruption`,
    request: 'Uptime history and post-incident reports for the last 12 months.',
  },
];

export const CHECK_IDS = CHECKS.map((c) => c.id);
export const CHECK_BY_ID = Object.fromEntries(CHECKS.map((c) => [c.id, c]));

export function normalizeProfile(p = {}) {
  const sensitivity = ['none', 'internal', 'personal', 'regulated'].includes(p.sensitivity) ? p.sensitivity : 'personal';
  return { sensitivity, aiVendor: Boolean(p.aiVendor) };
}

/** Effective weight class for a check under an audit profile (PRD §5.3). */
export function weightClass(check, profile) {
  if (check.raise && check.raise(profile)) return 'critical';
  return check.weight;
}

// Contradiction severity by weight class (PRD §5.4; Minor row added — gap fix).
export const CONTRADICTION_SEVERITY = { critical: 'High', standard: 'Medium', minor: 'Low' };
// A "qualified" difference is two statements that can both be true because one is narrower: a default
// against its opt-in exception, one plan tier against another. It still needs a vendor answer, but it
// is not a direct contradiction, so it never exceeds Medium (found in the first live run, on Notion).
export const QUALIFIED_CONTRADICTION_SEVERITY = { critical: 'Medium', standard: 'Medium', minor: 'Low' };

// Supplementary flags are not part of the 13 required checks. They take part in the verdict rules but
// not in the weighted score, so the published formula stays "over all 13 checks" (gap fix).
export const INJECTION_SEVERITY = 'High';

export function publicRuleset() {
  return {
    version: RULESET_VERSION,
    weights: WEIGHTS,
    factors: FACTORS,
    coverageThreshold: COVERAGE_THRESHOLD,
    recencyMonths: RECENCY_MONTHS,
    budget: BUDGET,
    stageBudgets: STAGE_BUDGETS,
    pillars: PILLARS,
    checks: CHECKS.map(({ id, pillar, title, accept, weight, raiseLabel, maxSeverity, request }) => ({
      id, pillar, title, accept, weight, raiseLabel: raiseLabel || null, maxSeverity, request,
    })),
  };
}
