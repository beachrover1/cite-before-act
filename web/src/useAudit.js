import { useEffect, useReducer } from 'react';

const initial = { entries: [], vendor: null, profile: null, mode: null, model: null, stages: {}, stage: null, findings: {}, geo: null,
  counts: { urls: 0, pages: 0, proposed: 0 }, gate: { accepted: 0, repaired: 0, discarded: 0 }, progress: null, done: false, reportId: null, error: null, verdict: null, lastT: 0 };

function reducer(s, e) {
  if (e.type === '__reset') return initial;
  if (e.type === '__lost') return s.done ? s : { ...s, error: 'Connection to the audit stream was lost.' };
  const n = { ...s, lastT: Math.max(s.lastT, e.t || 0) };
  const add = (entry) => { n.entries = [...s.entries, { key: s.entries.length, t: e.t, ...entry }]; };
  switch (e.type) {
    case 'audit.start': n.vendor = e.vendor; n.profile = e.profile; n.mode = e.mode; n.model = e.model; add({ kind: 'start', mode: e.mode, ruleset: e.ruleset, model: e.model }); break;
    case 'stage.start': n.stage = e.stage; n.stages = { ...s.stages, [e.stage]: { ...s.stages[e.stage], status: 'running', budget_ms: e.budget_ms, startedAt: e.t } }; add({ kind: 'stage', stage: e.stage, budget_ms: e.budget_ms }); break;
    case 'stage.end': n.stages = { ...s.stages, [e.stage]: { ...s.stages[e.stage], status: e.error ? 'error' : 'done', ms: e.ms, error: e.error } }; break;
    case 'tool.call': add({ kind: 'tool', tool: e.tool, label: e.label, pending: true, attempt: e.attempt }); break;
    case 'tool.result': {
      const i = s.entries.findLastIndex((x) => x.kind === 'tool' && x.pending && x.tool === e.tool && x.label === e.label);
      if (i !== -1) { n.entries = [...s.entries]; n.entries[i] = { ...n.entries[i], pending: false, ok: e.ok, ms: e.ms, error: e.error, will_retry: e.will_retry }; }
      break;
    }
    case 'urls.discovered': { const seen = new Set(s.seen || []); for (const u of e.urls) seen.add(u); n.seen = seen; n.counts = { ...s.counts, urls: seen.size }; } add({ kind: 'urls', source: e.source, urls: e.urls, count: e.count }); break; // eslint-disable-line no-fallthrough
    case 'page.stored': n.counts = { ...s.counts, pages: s.counts.pages + 1 }; add({ kind: 'page', ...e }); break;
    case 'page.unreadable': add({ kind: 'unreadable', url: e.url, reason: e.reason }); break;
    case 'geo': n.geo = { nodes: e.nodes, hq: e.hq }; break;
    case 'model.call': n.progress = 0; add({ kind: 'model', role: e.role, items: e.items, pages: e.pages, only: e.only }); break;
    case 'model.progress': n.progress = e.progress; break;
    case 'gate': {
      const g = { ...s.gate };
      if (e.action === 'accepted') g.accepted++; if (e.action === 'repaired') g.repaired++; if (e.action === 'discarded') g.discarded++;
      n.gate = g; add({ kind: 'gate', action: e.action, check_id: e.check_id, detail: e.detail, url: e.url });
      break;
    }
    case 'finding': n.findings = { ...s.findings, [e.finding.check_id]: e.finding }; break;
    case 'followup.start': add({ kind: 'note', text: `Follow-up round for critical checks with no evidence: ${e.checks.join(', ')}` }); break;
    case 'domain.redirect': add({ kind: 'note', text: `${e.from} redirects to ${e.to}. Added as a vendor domain; map and crawl run there.` }); break;
    case 'followup.empty': add({ kind: 'note', text: e.detail }); break;
    case 'model.retry': add({ kind: 'note', text: e.detail }); break;
    case 'invariant.violation': add({ kind: 'gate', action: 'invariant', detail: e.problems.join('; ') }); break;
    case 'report.ready': n.verdict = e.verdict; add({ kind: 'ready', verdict: e.verdict, score: e.score, duration_ms: e.duration_ms }); break;
    case 'report.saved': n.reportId = e.id; n.done = true; break;
    case 'audit.error': n.error = e.error; n.done = true; break;
    default: break;
  }
  return n;
}

export function useAuditStream(auditId) {
  const [state, dispatch] = useReducer(reducer, initial);
  useEffect(() => {
    if (!auditId) return undefined;
    dispatch({ type: '__reset' });
    const es = new EventSource(`/api/audits/${auditId}/events`);
    es.onmessage = (m) => dispatch(JSON.parse(m.data));
    es.addEventListener('end', () => es.close());
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) dispatch({ type: '__lost' }); };
    return () => es.close();
  }, [auditId]);
  return state;
}

/** For a report opened from the ledger there is no live stream: rebuild the trail from the stored record. */
export function trailFromReport(r) {
  const out = [];
  const add = (e) => out.push({ key: out.length, t: null, ...e });
  add({ kind: 'start', mode: r.mode, ruleset: r.ruleset_version, model: r.model });
  add({ kind: 'stage', stage: 'discovery', budget_ms: r.usage.stages.discovery?.budget_ms });
  for (const q of r.queries) add({ kind: 'tool', tool: q.kind.startsWith('map:') ? 'tavily-map' : q.kind.startsWith('crawl:') ? 'tavily-crawl' : 'tavily-search', label: /^(map|crawl):/.test(q.kind) ? q.kind.replace(/^(map|crawl):/, '') : q.query, ok: q.ok, error: q.error, count: q.result_count });
  add({ kind: 'stage', stage: 'extraction', budget_ms: r.usage.stages.extraction?.budget_ms });
  for (const e of r.evidence) add({ kind: 'page', url: e.url, title: e.title, tier: e.tier, source_type: e.source_type, chars: e.chars, hash: e.content_hash.slice(0, 12), entity_match: e.entity_match?.match });
  for (const u of r.unreadable) add({ kind: 'unreadable', url: u.url, reason: u.reason });
  add({ kind: 'stage', stage: 'gatekeeper', budget_ms: r.usage.stages.gatekeeper?.budget_ms });
  for (const g of r.gate.events) add({ kind: 'gate', ...g });
  add({ kind: 'ready', verdict: r.verdict.computed, score: r.score, duration_ms: r.usage.duration_ms });
  return out;
}
