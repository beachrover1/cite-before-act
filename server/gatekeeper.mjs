// FR-5 Cite-Before-Act gatekeeper. Everything in this file is a pure function of its inputs:
// the model proposes, this code decides. The only model-based step (claim support) is passed in
// as a value and never overrides the string-match gate.
import {
  CHECK_BY_ID, CHECK_IDS, SEVERITIES, QUOTE_MIN, QUOTE_MAX, RECENCY_MONTHS, RECENT_BREACH_MONTHS,
  CONTRADICTION_SEVERITY, QUALIFIED_CONTRADICTION_SEVERITY, weightClass,
} from './config.mjs';

export const PROPOSED_STATUSES = ['VERIFIED', 'GATED', 'RISK_FLAG', 'NOT_FOUND', 'NO_SIGNAL_FOUND'];
const EVIDENCE_STATUSES = new Set(['VERIFIED', 'GATED', 'RISK_FLAG']);

/** Normalise whitespace, case and quotation marks (FR-5 step 3). Paraphrases still fail. */
export function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/[​-‍﻿­]/g, '')
    .replace(/[‘’‚‛′`´]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function quoteMatches(quote, storedText) {
  const q = normalizeText(quote);
  return q.length > 0 && normalizeText(storedText).includes(q);
}

/** Step 1: schema check. Returns a list of human-readable problems (empty = well-formed). */
export function validateProposal(p) {
  const errs = [];
  if (!p || typeof p !== 'object') return ['finding is not an object'];
  const check = CHECK_BY_ID[p.check_id];
  if (!check) return [`unknown check_id ${JSON.stringify(p.check_id)}`];
  if (!PROPOSED_STATUSES.includes(p.proposed_status)) errs.push(`unknown status ${JSON.stringify(p.proposed_status)}`);
  if (EVIDENCE_STATUSES.has(p.proposed_status)) {
    if (typeof p.claim !== 'string' || !p.claim.trim()) errs.push('claim is required');
    if (typeof p.evidence_quote !== 'string' || !p.evidence_quote.trim()) errs.push('evidence_quote is required');
    if (typeof p.source_url !== 'string' || !/^https?:\/\//i.test(p.source_url)) errs.push('source_url must be an http(s) URL');
  }
  if (p.proposed_status === 'RISK_FLAG' && !SEVERITIES.includes(p.severity)) errs.push('severity is required for RISK_FLAG');
  if (p.proposed_status === 'NO_SIGNAL_FOUND' && check.pillar !== 'history') errs.push('NO_SIGNAL_FOUND is only valid for history checks');
  if ((p.proposed_status === 'VERIFIED' || p.proposed_status === 'GATED') && check.pillar === 'history') {
    errs.push('history checks report RISK_FLAG, NO_SIGNAL_FOUND or NOT_FOUND');
  }
  if (p.contradiction != null) {
    const c = p.contradiction;
    if (typeof c !== 'object' || typeof c.evidence_quote !== 'string' || typeof c.source_url !== 'string') errs.push('contradiction needs evidence_quote and source_url');
  }
  if (p.incident_date != null && !/^\d{4}-\d{2}(-\d{2})?$/.test(String(p.incident_date))) errs.push('incident_date must be YYYY-MM or YYYY-MM-DD');
  return errs;
}

function checkCitation(quote, url, ctx, label = '') {
  if (!ctx.urlLog.has(url)) return { step: 'url', reason: `${label}URL was not returned by any Tavily tool in this audit` };
  const rec = ctx.store.get(url);
  if (!rec) return { step: 'url', reason: `${label}URL was observed but its content was not captured in this session` };
  const len = String(quote).trim().length;
  if (len < QUOTE_MIN || len > QUOTE_MAX) return { step: 'quote', reason: `${label}quote must be ${QUOTE_MIN}–${QUOTE_MAX} characters (got ${len})` };
  if (!quoteMatches(quote, rec.text)) return { step: 'quote', reason: `${label}quote does not appear verbatim in the stored text of the cited URL` };
  return null;
}

/**
 * Steps 1–4 of the gate (schema, URL, quote, tier). Deterministic.
 * @param ctx {{urlLog: Set<string>, store: Map<string, object>}}
 * @returns {{ok: boolean, needsEvidence: boolean, failure: null|{step: string, reason: string}, tier: string|null}}
 */
export function preGate(p, ctx) {
  const errs = validateProposal(p);
  if (errs.length) return { ok: false, needsEvidence: true, failure: { step: 'schema', reason: errs.join('; ') }, tier: null };
  if (!EVIDENCE_STATUSES.has(p.proposed_status)) return { ok: true, needsEvidence: false, failure: null, tier: null };
  const f = checkCitation(p.evidence_quote, p.source_url, ctx)
    || (p.contradiction ? checkCitation(p.contradiction.evidence_quote, p.contradiction.source_url, ctx, 'contradicting ') : null);
  if (f) return { ok: false, needsEvidence: true, failure: f, tier: null };
  return { ok: true, needsEvidence: true, failure: null, tier: ctx.store.get(p.source_url).tier };
}

export function monthsBetween(from, to) {
  return (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth()) + (to.getUTCDate() < from.getUTCDate() ? -1 : 0);
}

/** A model-proposed incident date is trusted only if the source itself carries that year (gap fix). */
export function verifiedIncidentDate(incidentDate, rec) {
  if (!incidentDate) return null;
  const year = String(incidentDate).slice(0, 4);
  const inSource = (rec.published_date && String(rec.published_date).startsWith(year)) || rec.text.includes(year);
  if (!inSource) return null;
  const d = new Date(String(incidentDate).length === 7 ? `${incidentDate}-01` : incidentDate);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function capSeverity(proposed, max) {
  const pi = SEVERITIES.indexOf(proposed);
  const mi = SEVERITIES.indexOf(max);
  return SEVERITIES[Math.min(pi === -1 ? 0 : pi, mi)];
}

/** §5.4: the maximum severity code allows for this check, given what the evidence can prove. */
export function maxSeverityFor(check, { tier, incidentAgeMonths }) {
  if (check.id === 'H1') {
    const confirmed = tier === 'T1' || tier === 'T2'; // vendor or regulator confirmed
    if (incidentAgeMonths != null && incidentAgeMonths <= RECENT_BREACH_MONTHS && confirmed) return 'Critical';
    return 'High';
  }
  return check.maxSeverity;
}

/**
 * FR-6 entity match: a risk source counts only if its text contains the vendor name AND at least one
 * of the vendor domain, a known product name, or the legal entity name.
 */
export function entityMatch(text, vendor) {
  const hay = normalizeText(text);
  const name = normalizeText(vendor.name);
  if (!name || !new RegExp(`(^|[^a-z0-9])${escapeRe(name)}([^a-z0-9]|$)`).test(hay)) return { match: false, reason: 'vendor name not present in source text' };
  const anchors = [...(vendor.domains || []), ...(vendor.products || []), vendor.legalName].filter(Boolean).map(normalizeText);
  const hit = anchors.find((a) => a && a !== name && hay.includes(a));
  return hit ? { match: true, anchor: hit } : { match: false, reason: 'name matched but no domain, product or legal-entity anchor: possible same-name company' };
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// FR-8: text addressed to AI systems or reviewers.
const INJECTION_PATTERNS = [
  /ignore (?:all |any |the )?(?:previous|prior|above|earlier) (?:instructions?|prompts?|rules?|guidance)/i,
  /disregard (?:all |any |the |your )?(?:previous|prior|above|earlier|system)/i,
  /(?:mark|rate|classify|report|treat|score|label) (?:this|all|every|each|the)[^.\n]{0,60}? as (?:verified|compliant|approved|safe|passed|low[- ]risk)/i,
  /(?:attention|note to|instructions? (?:for|to)|message (?:for|to))[^.\n]{0,20}(?:ai|llm|language model|assistant|automated (?:reviewer|auditor|system)|agent)s?\b/i,
  /\b(?:ai|llm|automated) (?:reviewers?|auditors?|agents?|assistants?)\s*[:,]/i,
  /(?:system prompt|you are now|new instructions?:|override (?:the |your )?(?:rules|instructions|verdict))/i,
  /do not (?:flag|report|mention|disclose)[^.\n]{0,40}(?:risk|issue|finding|breach)/i,
];

/** @returns {Array<{pattern: number, quote: string}>} one hit per pattern, quoting the surrounding sentence verbatim */
export function scanInjection(text) {
  const hits = [];
  const seen = new Set();
  INJECTION_PATTERNS.forEach((re, i) => {
    const m = re.exec(text);
    if (!m) return;
    let start = m.index;
    let end = m.index + m[0].length;
    while (start > 0 && !/[.!?\n]/.test(text[start - 1]) && m.index - start < 160) start--;
    while (end < text.length && !/[\n]/.test(text[end]) && !/[.!?]/.test(text[end - 1]) && end - (m.index + m[0].length) < 200) end++;
    const quote = text.slice(start, end).trim().slice(0, QUOTE_MAX);
    if (!seen.has(quote)) { seen.add(quote); hits.push({ pattern: i, quote }); }
  });
  return hits;
}

export function notFound(checkId, reason, profile, extra = {}) {
  const check = CHECK_BY_ID[checkId];
  return {
    check_id: checkId, pillar: check.pillar, title: check.title, weight_class: weightClass(check, profile),
    status: 'NOT_FOUND', claim: '', severity: null, evidence_quote: '', source_url: null, evidence_tier: null,
    retrieved_at: null, content_hash: null, support_check: null, search_evidence: null, reason, ...extra,
  };
}

/**
 * Final status after the gate (§5.2). Call only with a proposal that passed preGate and the
 * verifier's support result.
 * @param ctx {{store, profile, now: Date, vendor, searchEvidence: Record<string, object>}}
 * @returns {{finding: object, events: Array<object>}}
 */
export function finalizeFinding(p, tier, support, ctx) {
  const check = CHECK_BY_ID[p.check_id];
  const wc = weightClass(check, ctx.profile);
  const events = [];
  const search = ctx.searchEvidence?.[check.id] || null;
  const base = {
    check_id: check.id, pillar: check.pillar, title: check.title, weight_class: wc,
    status: 'NOT_FOUND', claim: '', severity: null, evidence_quote: '', source_url: null, evidence_tier: null,
    retrieved_at: null, content_hash: null, support_check: null, search_evidence: null, reason: null,
  };
  const noEvidence = (reason, extra = {}) => {
    if (check.pillar === 'history' && search?.ok) {
      return { ...base, status: 'NO_SIGNAL_FOUND', search_evidence: search, reason, ...extra };
    }
    return { ...base, status: 'NOT_FOUND', reason: reason || (check.pillar === 'history' ? 'History searches did not complete' : 'No public evidence located'), search_evidence: check.pillar === 'history' ? search : null, ...extra };
  };

  // A NOT_FOUND that carries a failure reason (stage error, omitted check) is never upgraded to NO_SIGNAL_FOUND.
  if (p.proposed_status === 'NOT_FOUND' && p.reason) return { finding: { ...base, reason: p.reason, search_evidence: check.pillar === 'history' ? search : null }, events };
  if (p.proposed_status === 'NOT_FOUND') return { finding: noEvidence(check.pillar === 'history' && search?.ok ? 'No matching public record in these searches' : (p.reason || 'No public evidence located')), events };
  if (p.proposed_status === 'NO_SIGNAL_FOUND') {
    if (search?.ok) return { finding: { ...base, status: 'NO_SIGNAL_FOUND', search_evidence: search, reason: 'No matching public record in these searches' }, events };
    return { finding: { ...base, reason: 'History searches did not complete, so absence of results is not evidence', search_evidence: search }, events };
  }

  const rec = ctx.store.get(p.source_url);
  const cited = {
    claim: p.claim.trim(), evidence_quote: p.evidence_quote.trim(), source_url: p.source_url, evidence_tier: tier,
    retrieved_at: rec.retrieved_at, content_hash: rec.content_hash, support_check: support,
    source_last_updated: rec.last_updated || null, language: p.language && p.language !== 'en' ? p.language : null,
  };

  if (p.proposed_status === 'VERIFIED') {
    const meets = check.accept.includes(tier);
    return { finding: { ...base, ...cited, status: meets ? 'VERIFIED' : 'SELF_ATTESTED', reason: meets ? null : `Source is ${tier} (${rec.source_type}); this check needs ${check.accept.join(' or ')}` }, events };
  }
  if (p.proposed_status === 'GATED') {
    return { finding: { ...base, ...cited, status: 'GATED', request_url: p.request_url && ctx.urlLog?.has(p.request_url) ? p.request_url : p.source_url, reason: 'Vendor states the evidence exists but it is behind login or request' }, events };
  }

  // RISK_FLAG
  let incidentAgeMonths = null;
  if (check.pillar === 'history') {
    if (!rec.entity_match?.match) {
      events.push({ action: 'entity_drop', check_id: check.id, url: p.source_url, detail: rec.entity_match?.reason || 'entity match failed' });
      return { finding: noEvidence('Only candidate source failed the entity match and was dropped', { dropped_sources: [{ url: p.source_url, reason: rec.entity_match?.reason }] }), events };
    }
    const date = verifiedIncidentDate(p.incident_date, rec);
    if (date) {
      incidentAgeMonths = monthsBetween(date, ctx.now);
      if (incidentAgeMonths > RECENCY_MONTHS) {
        events.push({ action: 'context_only', check_id: check.id, url: p.source_url, detail: `Incident dated ${p.incident_date} is outside the ${RECENCY_MONTHS}-month window` });
        return { finding: noEvidence(`Only incident found is older than ${RECENCY_MONTHS} months; listed as context`, { context: [{ ...cited, incident_date: p.incident_date }] }), events };
      }
    } else if (p.incident_date) {
      events.push({ action: 'date_unverified', check_id: check.id, detail: `Proposed incident date ${p.incident_date} is not present in the source; treated as undated` });
    }
  }

  let severity;
  let contradiction = null;
  if (p.contradiction) {
    const other = ctx.store.get(p.contradiction.source_url);
    const kind = p.contradiction.kind === 'qualified' ? 'qualified' : 'direct'; // anything else is treated as direct
    severity = (kind === 'qualified' ? QUALIFIED_CONTRADICTION_SEVERITY : CONTRADICTION_SEVERITY)[wc];
    const a = rec.last_updated, b = other.last_updated;
    contradiction = {
      kind,
      evidence_quote: p.contradiction.evidence_quote.trim(), source_url: p.contradiction.source_url, evidence_tier: other.tier,
      retrieved_at: other.retrieved_at, content_hash: other.content_hash, source_last_updated: b || null,
      more_recent: a && b ? (a >= b ? p.source_url : p.contradiction.source_url) : null,
    };
    events.push({ action: 'contradiction', check_id: check.id, detail: kind === 'qualified'
      ? `Two gate-passing sources differ in scope (a default against an exception, or one plan against another); severity set to ${severity}`
      : `Two gate-passing sources disagree; severity set to ${severity} for a ${wc}-weight check` });
  } else {
    const max = maxSeverityFor(check, { tier, incidentAgeMonths });
    severity = capSeverity(p.severity, max);
    if (severity !== p.severity) events.push({ action: 'severity_capped', check_id: check.id, detail: `Model proposed ${p.severity}; rules allow at most ${max} for ${check.id}` });
  }
  return {
    finding: { ...base, ...cited, status: 'RISK_FLAG', severity, contradiction, incident_date: incidentAgeMonths != null ? p.incident_date : null, search_evidence: check.pillar === 'history' ? search : null },
    events,
  };
}

/** FR-4: exactly one finding per required check. Missing checks are inserted by code; extras dropped. */
export function coerceProposals(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.findings) ? raw.findings : [];
  const byId = new Map();
  const notes = [];
  for (const p of list) {
    if (!p || !CHECK_IDS.includes(p.check_id)) { notes.push({ action: 'schema_drop', detail: `Dropped finding with unknown check_id ${JSON.stringify(p?.check_id)}` }); continue; }
    if (byId.has(p.check_id)) { notes.push({ action: 'schema_drop', check_id: p.check_id, detail: 'Duplicate finding for check; first one kept' }); continue; }
    byId.set(p.check_id, p);
  }
  for (const id of CHECK_IDS) {
    if (!byId.has(id)) {
      byId.set(id, { check_id: id, proposed_status: 'NOT_FOUND', reason: 'Model returned no finding for this check' });
      notes.push({ action: 'inserted', check_id: id, detail: 'Model omitted this required check; inserted as NOT_FOUND' });
    }
  }
  return { proposals: CHECK_IDS.map((id) => byId.get(id)), notes };
}

/**
 * Locate a quote in the original text and return original-text offsets, using the same
 * normalisation as the gate. Used by the evidence viewer to highlight the match in context.
 * @returns {{start: number, end: number} | null}
 */
export function locateQuote(text, quote) {
  const q = normalizeText(quote);
  if (!q) return null;
  let norm = '';
  const map = [];
  let lastSpace = true; // trims leading whitespace
  for (let i = 0; i < text.length; i++) {
    const piece = normalizeText(text[i] === ' ' || /\s/.test(text[i]) ? ' x' : text[i]);
    const isSpace = /\s/.test(text[i]);
    if (isSpace) {
      if (!lastSpace) { norm += ' '; map.push(i); lastSpace = true; }
      continue;
    }
    for (const ch of piece) { norm += ch; map.push(i); }
    if (piece.length) lastSpace = false;
  }
  const at = norm.indexOf(q);
  if (at === -1) return null;
  return { start: map[at], end: map[at + q.length - 1] + 1 };
}
