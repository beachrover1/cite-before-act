// The audit pipeline: discovery, extraction, evaluation, gatekeeper, report (PRD §6).
// The model proposes; everything that decides an outcome is code in gatekeeper.mjs and scoring.mjs.
import crypto from 'node:crypto';
import {
  RULESET_VERSION, BUDGET, STAGE_BUDGETS, CHECKS, CHECK_BY_ID, RECENCY_MONTHS, INJECTION_SEVERITY, normalizeProfile, weightClass,
} from './config.mjs';
import { hostOf, isOnDomain, isPublicUrl } from './domain.mjs';
import { classifySource, extractionPriority } from './tiers.mjs';
import { selectText } from './sections.mjs';
import {
  preGate, finalizeFinding, coerceProposals, notFound, entityMatch, scanInjection, normalizeText,
} from './gatekeeper.mjs';
import { computeScore, computeCoverage, confidenceOf, computeVerdict, requestList, assertInvariants } from './scoring.mjs';
import { extractGeo } from './geo.mjs';
import { DISCLAIMER } from './export.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const iso = (d) => d.toISOString().slice(0, 10);
const short = (e) => String(e?.message || e || 'failed').replace(/\s+/g, ' ').slice(0, 140);
const HISTORY = CHECKS.filter((c) => c.pillar === 'history');
const CRAWL_SELECT = ['/(security|trust|compliance|privacy|legal|terms|dpa|data-processing|subprocessors?|sub-processors?|ai|policies|policy|status|gdpr).*'];
const GATED_HINT = /request access|under nda|upon request|on request|available to customers|sign in to (?:view|access)|log ?in to (?:view|access)|behind (?:a )?login/i;
// Which page categories could hold the document a check asks for (used for the unreadable-document note).
const CHECK_CATEGORIES = { S1: ['trust', 'security'], S2: ['security', 'trust'], S3: ['security', 'trust'], P1: ['ai', 'privacy'], P2: ['privacy', 'dpa'],
  P3: ['privacy'], L1: ['dpa'], L2: ['subprocessors'], L3: ['terms'] };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
/** "Last updated" date from the top of a page, as YYYY-MM-DD, or null. */
export function parsePageDate(text) {
  const head = String(text ?? '').slice(0, 4000);
  const label = /(?:last\s+(?:updated|modified|revised|reviewed)|updated(?:\s+on)?|effective(?:\s+date|\s+as\s+of|\s+from)?|date\s+of\s+last\s+revision|published)\s*(?:on|:|-|–)?\s*\**\s*/i;
  const mdy = new RegExp(`${label.source}(${MONTHS.join('|')}|${MONTHS.map((m) => m.slice(0, 3)).join('|')})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i');
  const dmy = new RegExp(`${label.source}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join('|')}|${MONTHS.map((m) => m.slice(0, 3)).join('|')})\\.?,?\\s+(\\d{4})`, 'i');
  const ymd = new RegExp(`${label.source}(\\d{4})-(\\d{2})-(\\d{2})`, 'i');
  const month = (s) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3))) + 1;
  let m = mdy.exec(head);
  if (m) return `${m[3]}-${pad(month(m[1]))}-${pad(m[2])}`;
  m = dmy.exec(head);
  if (m) return `${m[3]}-${pad(month(m[2]))}-${pad(m[1])}`;
  m = ymd.exec(head);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

/** Page identity for de-duplication: host + path without a leading locale segment (but "/ai/" is a real section). */
export function pageKey(url) {
  try {
    const u = new URL(url);
    let p = u.pathname.replace(/\/+$/, '');
    const m = /^\/([a-z]{2}(?:-[a-z]{2,4})?)(?=\/|$)/i.exec(p);
    if (m && m[1].toLowerCase() !== 'ai') p = p.slice(m[0].length);
    return `${hostOf(url)}${(p || '/').toLowerCase()}`;
  } catch { return url; }
}

const isPreview = (text) => text.length <= 203 && text.trimEnd().endsWith('...');

/** Template headline: the verdict and why, in one or two sentences. */
export function templateHeadline(r) {
  const name = r.vendor.name;
  const reasons = r.verdict.reasons.join('; ');
  if (r.findings.every((f) => f.status === 'NOT_FOUND' && /did not (complete|finish)|not assessed/i.test(f.reason || ''))) {
    return `No check was assessed for ${name}: the model call did not complete, so every check is recorded as Not found. This says nothing about the vendor. Run the audit again.`;
  }
  return {
    APPROVE: `The public evidence for ${name} passed the verdict rules: no critical-weight check is missing and no High or Medium risk was found.`,
    CONDITIONAL_REVIEW: `${name} can be used only after a reviewer resolves specific items. ${reasons}.`,
    INSUFFICIENT_EVIDENCE: `There is not enough public evidence to decide on ${name}. ${reasons}. This is not a rejection: nothing here shows serious risk.`,
    REJECT: `The rules returned REJECT for ${name} on positive evidence of serious risk. ${reasons}.`,
  }[r.verdict.computed];
}

export function templateSummary(r) {
  const name = r.vendor.name;
  const reasons = r.verdict.reasons.join('; ');
  const lead = {
    APPROVE: `The public evidence for ${name} passed the verdict rules: no critical-weight check is missing and no High or Medium risk was found.`,
    CONDITIONAL_REVIEW: `${name} can be used only after a reviewer resolves specific items. ${reasons}.`,
    INSUFFICIENT_EVIDENCE: `There is not enough public evidence to decide on ${name}. ${reasons}. This is not a rejection: nothing here shows serious risk.`,
    REJECT: `The rules returned REJECT for ${name} on positive evidence of serious risk. ${reasons}.`,
  }[r.verdict.computed];
  const count = (s) => r.findings.filter((f) => f.status === s).length;
  const parts = [lead];
  parts.push(`${count('VERIFIED')} of ${r.findings.length} checks are verified by a quote that matched the stored source text, ${count('NO_SIGNAL_FOUND')} history searches found no public record in the queries run, and ${count('NOT_FOUND')} checks have no gate-passing evidence.`);
  const risks = [...r.findings.filter((f) => f.status === 'RISK_FLAG').map((f) => `${f.check_id} (${f.severity})`), ...r.flags.map((f) => `${f.title.toLowerCase()} (${f.severity})`)];
  if (risks.length) parts.push(`Risk flags: ${risks.join(', ')}.`);
  if (r.gate.discarded) parts.push(`${r.gate.discarded} citation${r.gate.discarded > 1 ? 's were' : ' was'} discarded by the gatekeeper as a model error and did not count against the vendor.`);
  if (r.requests.length) {
    const shown = r.requests.slice(0, 4).map((q) => `${CHECK_BY_ID[q.check_id].title} (${q.check_id})`);
    parts.push(`Ask the vendor for: ${shown.join('; ')}${r.requests.length > 4 ? `; and ${r.requests.length - 4} more` : ''}.`);
  }
  parts.push(`Risk score ${r.score}/100 with ${Math.round(r.coverage.ratio * 100)}% evidence coverage (${r.confidence} confidence).`);
  return parts.join(' ');
}

/**
 * Run one audit.
 * @param {object} o
 * @param {object} o.input      validated intake: {name, domain, extraDomains, profile, products, legalName}
 * @param {object} o.provider   web provider: redirect, probe, map, search, extract, crawl
 * @param {object} o.evaluator  model evaluator: evaluate, repair, verify, summarize
 * @param {(type: string, data?: object) => void} [o.emit]
 * @returns {Promise<{report: object, content: Record<string, string>}>}
 */
const MODEL_RETRY_MIN_MS = 40_000; // an evaluation takes about 25 to 30 s

export async function runAudit({ input, provider, evaluator, mode = 'live', emit: rawEmit = () => {}, now = new Date(), extraSources = {}, allowExample = false, hardStopMs = BUDGET.hardStopMs }) {
  const started = Date.now();
  const deadline = started + hardStopMs;
  let seq = 0;
  const emit = (type, data = {}) => { try { rawEmit({ seq: seq++, t: Date.now() - started, type, ...data }); } catch { /* a listener must not break the audit */ } };
  const remaining = () => deadline - Date.now();

  const profile = normalizeProfile(input.profile);
  const vendor = { name: input.name, domain: input.domain, domains: [input.domain, ...(input.extraDomains || [])].slice(0, BUDGET.maxDomains), products: input.products || [], legalName: input.legalName || null };
  let servingDomain = vendor.domain;

  const urlLog = new Set();
  const urlMeta = new Map(); // url -> {history: Set<checkId>, nameHit: boolean, title, published_date}
  const store = new Map();
  const unreadable = [];
  const droppedSources = [];
  const queries = [];
  const gateEvents = [];
  const gateCounts = { accepted: 0, repaired: 0, discarded: 0 };
  const flags = [];
  const toolCalls = { map: 0, search: 0, extract: 0, crawl: 0 };
  const stages = {};
  const searchEvidence = {};
  const findings = new Map();
  let pagesAttempted = 0;
  let hardStop = false;

  const windowFrom = new Date(now); windowFrom.setUTCMonth(windowFrom.getUTCMonth() - RECENCY_MONTHS);
  const window = { from: iso(windowFrom), to: iso(now) };

  const classify = (url) => classifySource(url, { vendorDomains: vendor.domains, vendorName: vendor.name, extra: extraSources });
  const isVendorSource = (url, cls) => vendor.domains.some((d) => isOnDomain(hostOf(url), d)) || cls.source_type === 'Hosted trust portal';
  const gate = (ev) => { gateEvents.push(ev); emit('gate', ev); };
  // The same path on two of the vendor's own apex domains (notion.so and notion.com) is one page.
  const keyOf = (url) => {
    const k = pageKey(url);
    const host = hostOf(url);
    return vendor.domains.includes(host) ? `${servingDomain}${k.slice(host.length)}` : k;
  };
  const tokensUsed = () => (evaluator.usage?.input || 0) + (evaluator.usage?.output || 0);
  const tokensLeft = () => tokensUsed() < BUDGET.tokenCap;

  emit('audit.start', { vendor, profile, mode, model: evaluator.model, ruleset: RULESET_VERSION });

  /** One tool call with timeout, retry and events. Never throws. */
  async function tool(name, label, fn, { timeoutMs = BUDGET.toolTimeoutMs, attempts = 2 } = {}) {
    let error = 'failed';
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const left = remaining();
      if (left <= 0) { hardStop = true; return { ok: false, error: 'hard stop reached' }; }
      emit('tool.call', { tool: name, label, attempt });
      const t0 = Date.now();
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(new Error('timed out')), Math.min(timeoutMs, left));
      try {
        const value = await Promise.race([
          fn(ac.signal),
          new Promise((_, rej) => { ac.signal.addEventListener('abort', () => rej(new Error('timed out')), { once: true }); }),
        ]);
        emit('tool.result', { tool: name, label, ok: true, ms: Date.now() - t0 });
        return { ok: true, value };
      } catch (e) {
        error = short(e);
        const will_retry = attempt < attempts && remaining() > 400;
        emit('tool.result', { tool: name, label, ok: false, ms: Date.now() - t0, error, will_retry });
        if (!will_retry) break;
        await sleep(400);
      } finally { clearTimeout(timer); }
    }
    return { ok: false, error };
  }

  function logUrls(urls, source, meta = {}) {
    const fresh = [];
    for (const raw of urls) {
      const url = typeof raw === 'string' ? raw : raw?.url;
      if (!url || !isPublicUrl(url, { allowExample })) continue;
      if (!urlLog.has(url)) { urlLog.add(url); fresh.push(url); }
      const m = urlMeta.get(url) || { history: new Set(), nameHit: false, title: null, published_date: null };
      if (meta.history) m.history.add(meta.history);
      if (typeof raw === 'object') {
        m.title ||= raw.title || null;
        m.published_date ||= raw.published_date ? String(raw.published_date).slice(0, 10) : null;
        if (normalizeText(`${raw.title || ''} ${raw.content || ''}`).includes(normalizeText(vendor.name))) m.nameHit = true;
      }
      urlMeta.set(url, m);
    }
    if (fresh.length) emit('urls.discovered', { source, urls: fresh, count: fresh.length });
    return fresh;
  }

  async function stage(name, fn) {
    const t0 = Date.now();
    emit('stage.start', { stage: name, budget_ms: STAGE_BUDGETS[name] });
    let error = null;
    try { await fn(); } catch (e) { error = short(e); }
    if (remaining() <= 0) hardStop = true;
    stages[name] = { ms: Date.now() - t0, budget_ms: STAGE_BUDGETS[name], error };
    emit('stage.end', { stage: name, ms: stages[name].ms, error });
    return error;
  }

  // ---- page store -------------------------------------------------------------------------------
  function markUnreadable(url, reason) {
    if (unreadable.some((u) => u.url === url)) return;
    const cls = classify(url);
    const isDoc = /\.(pdf|docx?|pptx?)(?:$|[?#])/i.test(url);
    const entry = { url, category: cls.category, reason: isDoc ? 'document found but unreadable' : reason || 'page returned no readable text' };
    unreadable.push(entry);
    emit('page.unreadable', { url, reason: entry.reason });
  }

  function storePage(url, rawText, toolName, extra = {}) {
    if (store.has(url)) return store.get(url);
    const text = String(rawText ?? '');
    if (text.trim().length < 120) { markUnreadable(url, 'page returned no readable text'); return null; }
    const hash = sha256(text);
    const twin = [...store.values()].find((x) => x.content_hash === hash);
    if (twin) return twin; // same bytes under another URL (a redirect alias): keep the first capture only
    urlLog.add(url);
    const cls = classify(url);
    const meta = urlMeta.get(url) || {};
    const isVendor = isVendorSource(url, cls);
    const match = isVendor ? { match: true, anchor: 'vendor-controlled source' } : entityMatch(text, vendor);
    const hits = scanInjection(text);
    const rec = {
      url, title: extra.title || meta.title || null, text, tier: cls.tier, category: cls.category, source_type: cls.source_type, vendor: isVendor,
      retrieved_at: new Date().toISOString(), content_hash: hash, tool: toolName, chars: text.length,
      last_updated: parsePageDate(text), published_date: extra.published_date || meta.published_date || null,
      entity_match: match, gated_hint: GATED_HINT.test(text), injection: hits.length > 0,
    };
    store.set(url, rec);
    emit('page.stored', { url, title: rec.title, tier: rec.tier, source_type: rec.source_type, chars: rec.chars, hash: rec.content_hash.slice(0, 12), entity_match: match.match });
    if (!isVendor && !match.match) {
      droppedSources.push({ url, reason: match.reason });
      gate({ action: 'entity_drop', url, detail: `Source dropped from history checks: ${match.reason}` });
    }
    if (hits.length) {
      const quote = hits[0].quote;
      if (isVendor && !flags.length) {
        flags.push({
          id: 'X1', kind: 'injection', title: 'Text addressed to AI systems or reviewers on a vendor page', severity: INJECTION_SEVERITY,
          claim: 'A vendor-controlled page contains text that tries to instruct an automated reviewer. It was treated as data and had no effect on the rules.',
          evidence_quote: quote, source_url: url, evidence_tier: rec.tier, retrieved_at: rec.retrieved_at, content_hash: rec.content_hash,
        });
      }
      gate({ action: 'injection_flag', url, detail: `Injection-style text detected${isVendor ? '' : ' on a third-party page (logged only)'}: "${quote.slice(0, 120)}"` });
    }
    return rec;
  }

  // ---- discovery --------------------------------------------------------------------------------
  async function runSearch(kind, query, opts = {}) {
    toolCalls.search++;
    const r = await tool('tavily-search', query, (signal) => provider.search(query, { key: kind, maxResults: 6, ...opts, signal }));
    const results = r.ok ? (r.value || []) : [];
    queries.push({ kind, query, window: opts.startDate ? window : null, ok: r.ok, result_count: results.length, error: r.ok ? null : r.error });
    if (r.ok) logUrls(results, `search: ${kind}`, { history: CHECK_BY_ID[kind] ? kind : null });
    return { ok: r.ok, results };
  }

  // No `instructions` on map: with them Tavily filters the site map down to a URL or two (1 of 11 on a
  // live run), which starves discovery. Code ranks the full list instead (tiers.mjs).
  async function runMap(domain) {
    toolCalls.map++;
    const r = await tool('tavily-map', domain, (signal) => provider.map(domain, { maxDepth: 2, limit: 60, signal }));
    const urls = r.ok ? (r.value || []) : [];
    queries.push({ kind: `map:${domain}`, query: `map ${domain}`, window: null, ok: r.ok, result_count: urls.length, error: r.ok ? null : r.error });
    if (r.ok) logUrls(urls, `map ${domain}`);
  }

  await stage('discovery', async () => {
    const red = await tool('http-redirect', vendor.domain, (signal) => provider.redirect(vendor.domain, { signal }), { timeoutMs: 5000, attempts: 1 });
    const target = red.ok ? red.value?.domain : null;
    if (target && !vendor.domains.includes(target)) {
      vendor.domains.push(target);
      servingDomain = target;
      emit('domain.redirect', { from: vendor.domain, to: target });
    }
    const name = vendor.name;
    const dom = vendor.domain;
    await Promise.all([
      ...vendor.domains.map((d) => runMap(d)),
      (async () => {
        const r = await tool('http-probe', servingDomain, async (signal) => {
          const out = await provider.probe(servingDomain, { signal });
          if (!out.ok) throw new Error(out.error || 'probe failed');
          return out.urls;
        }, { timeoutMs: 5000, attempts: 2 });
        if (r.ok) logUrls(r.value, `probe ${servingDomain}`);
      })(),
      runSearch('trust', `"${name}" trust center OR security OR compliance SOC 2 ISO 27001`),
      runSearch('site', `${name} security compliance SOC 2 ISO 27001 encryption penetration testing data retention`, { includeDomains: vendor.domains }),
      runSearch('legal', `"${name}" ${dom} data processing agreement OR subprocessors OR privacy policy OR AI training`),
      ...HISTORY.map(async (c) => {
        const q = c.query(vendor);
        const r = await runSearch(c.id, q, { startDate: window.from });
        searchEvidence[c.id] = {
          ok: r.ok, queries: [q], window, result_count: r.results.length, matched_count: 0,
          results: r.results.map((x) => ({ url: x.url, title: x.title || '', snippet: String(x.content || '').replace(/\s+/g, ' ').slice(0, 300), published_date: x.published_date || null })),
        };
      }),
    ]);
  });

  // ---- extraction -------------------------------------------------------------------------------
  function candidates() {
    const seen = new Set([...store.keys(), ...unreadable.map((u) => u.url)].map(keyOf));
    const all = [];
    // A page seen both with and without a query string is captured without it: tracking parameters
    // add nothing and some of them make the fetch fail.
    const bare = (u) => { try { return new URL(u).search === '' ? 0 : 1; } catch { return 1; } };
    for (const url of [...urlLog].sort((a, b) => bare(a) - bare(b))) {
      const cls = classify(url);
      if (cls.ignored) continue;
      const key = keyOf(url);
      if (seen.has(key)) continue;
      seen.add(key);
      const meta = urlMeta.get(url) || { history: new Set(), nameHit: false };
      let depth = 0;
      try { depth = new URL(url).pathname.length; } catch { /* keep 0 */ }
      all.push({ url, cls, key, pr: extractionPriority(cls), vendor: isVendorSource(url, cls), history: meta.history.size > 0, nameHit: meta.nameHit, depth });
    }
    return all;
  }

  function pick(limit, { formalOnly = false } = {}) {
    const all = candidates();
    const byPr = (a, b) => b.pr - a.pr || a.depth - b.depth;
    const formal = all.filter((c) => c.vendor && c.cls.tier !== 'T3').sort(byPr);
    const third = all.filter((c) => !c.vendor).sort((a, b) => (b.history - a.history) || (b.nameHit - a.nameHit) || byPr(a, b));
    if (formalOnly) return [...formal, ...third.filter((c) => c.cls.tier === 'T1')].slice(0, limit);
    const bestPerCategory = [];
    const cats = new Set();
    for (const c of formal) if (!cats.has(c.cls.category)) { cats.add(c.cls.category); bestPerCategory.push(c); }
    const historyThird = third.filter((c) => c.history);
    const picked = bestPerCategory.slice(0, Math.max(0, limit - Math.min(3, historyThird.length)));
    for (const c of historyThird) if (picked.length < limit) picked.push(c);
    const marketing = all.filter((c) => c.vendor && c.cls.tier === 'T3').sort((a, b) => a.depth - b.depth)[0];
    if (marketing && picked.length < limit) picked.push(marketing);
    for (const c of [...formal, ...third]) if (picked.length < limit && !picked.includes(c)) picked.push(c);
    return picked;
  }

  async function extractOne(url) {
    toolCalls.extract++;
    pagesAttempted++;
    let label = url;
    try { const u = new URL(url); label = `${hostOf(url)}${u.pathname === '/' ? '' : u.pathname}`; } catch { /* keep url */ }
    let r = await tool('tavily-extract', label, (signal) => provider.extract(url, { signal }));
    if (!r.ok && r.error !== 'hard stop reached') {
      let stripped = null;
      try { const u = new URL(url); if (u.search) { u.search = ''; stripped = u.toString(); } } catch { /* not a URL we can rewrite */ }
      if (stripped && !store.has(stripped) && isPublicUrl(stripped, { allowExample })) {
        const again = await tool('tavily-extract', `${label} (without query string)`, (signal) => provider.extract(stripped, { signal }), { attempts: 1 });
        if (again.ok) {
          logUrls([stripped], 'extract');
          return storePage(stripped, again.value?.text, 'tavily-extract', { title: again.value?.title || urlMeta.get(url)?.title, published_date: again.value?.published_date || urlMeta.get(url)?.published_date });
        }
      }
    }
    if (!r.ok) { markUnreadable(url, r.error === 'hard stop reached' ? 'not captured before the hard stop' : `page could not be captured: ${r.error}`); return null; }
    return storePage(url, r.value?.text, 'tavily-extract', { title: r.value?.title, published_date: r.value?.published_date });
  }

  async function capture(picked) {
    const onSite = picked.filter((c) => isOnDomain(hostOf(c.url), servingDomain));
    const offSite = picked.filter((c) => !onSite.includes(c));
    const crawlLimit = Math.min(BUDGET.crawlPages, onSite.length);
    const crawlJob = (async () => {
      if (!crawlLimit || typeof provider.crawl !== 'function') return;
      toolCalls.crawl++;
      const r = await tool('tavily-crawl', servingDomain, (signal) => provider.crawl(servingDomain, { limit: crawlLimit, maxDepth: 2, maxBreadth: 20, selectPaths: CRAWL_SELECT, signal }), { timeoutMs: BUDGET.crawlTimeoutMs, attempts: 1 });
      const pages = r.ok ? (r.value || []) : [];
      let captured = 0;
      if (r.ok) {
        logUrls(pages.map((p) => p.url), `crawl ${servingDomain}`);
        const wanted = new Set(onSite.map((c) => c.key));
        const usable = pages
          .filter((p) => p?.url && isPublicUrl(p.url, { allowExample }) && !isPreview(String(p.text || '')))
          .map((p) => ({ ...p, cls: classify(p.url), key: keyOf(p.url) }))
          .filter((p) => !p.cls.ignored && (wanted.has(p.key) || p.cls.tier !== 'T3'))
          .sort((a, b) => (wanted.has(b.key) - wanted.has(a.key)) || extractionPriority(b.cls) - extractionPriority(a.cls));
        const keys = new Set();
        for (const p of usable) {
          if (captured >= crawlLimit || keys.has(p.key)) continue;
          keys.add(p.key);
          pagesAttempted++;
          if (storePage(p.url, p.text, 'tavily-crawl', { title: p.title })) captured++;
        }
      }
      queries.push({ kind: `crawl:${servingDomain}`, query: `crawl ${servingDomain}`, window: null, ok: r.ok, result_count: pages.length, captured, error: r.ok ? null : r.error });
    })();
    await Promise.all([crawlJob, ...offSite.map((c) => extractOne(c.url))]);
    // On-site candidates the crawl did not return (or all of them, if the crawl failed) go through extract.
    const have = new Set([...store.keys(), ...unreadable.map((u) => u.url)].map(keyOf));
    const rest = onSite.filter((c) => !have.has(c.key)).slice(0, Math.max(0, BUDGET.extractions - pagesAttempted));
    await Promise.all(rest.map((c) => extractOne(c.url)));
  }

  await stage('extraction', async () => {
    if (hardStop) throw new Error('hard stop reached');
    await capture(pick(BUDGET.extractions));
  });

  const records = () => [...store.values()];
  const geo = extractGeo(records(), { extraSources });
  emit('geo', geo);
  for (const c of HISTORY) {
    const se = searchEvidence[c.id];
    if (!se) { searchEvidence[c.id] = { ok: false, queries: [c.query(vendor)], window, result_count: 0, matched_count: 0, results: [] }; continue; }
    se.matched_count = se.results.filter((r) => vendor.domains.some((d) => isOnDomain(hostOf(r.url), d)) || store.get(r.url)?.entity_match?.match).length;
  }

  // ---- evaluation -------------------------------------------------------------------------------
  const modelCtx = (extra = {}) => ({
    vendor, now, checks: CHECKS,
    pages: records().filter((r) => r.tier && (r.vendor || r.entity_match?.match)).map((r) => ({
      url: r.url, source_type: r.source_type, tier: r.tier, last_updated: r.last_updated, published_date: r.published_date, text: selectText(r.text, BUDGET.perPageChars),
    })),
    searchSummaries: Object.fromEntries(HISTORY.map((c) => [c.id, { ...searchEvidence[c.id], results: searchEvidence[c.id].results.map((r) => ({ ...r, captured: store.has(r.url) })) }])),
    ...extra,
  });

  /** A model call bounded by the hard stop. */
  async function model(fn) {
    const left = remaining();
    if (left <= 0) { hardStop = true; throw new Error('hard stop reached'); }
    if (!tokensLeft()) throw new Error('token cap reached');
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error('hard stop reached')), left);
    try {
      return await Promise.race([
        fn(ac.signal),
        new Promise((_, rej) => { ac.signal.addEventListener('abort', () => { hardStop = true; rej(new Error('hard stop reached')); }, { once: true }); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  let proposals = [];
  const evalError = await stage('evaluation', async () => {
    const ctx = modelCtx();
    emit('model.call', { role: 'evaluate', pages: ctx.pages.length });
    const attempt = () => model((signal) => evaluator.evaluate({ ...ctx, signal, onProgress: (p) => emit('model.progress', { progress: p }) }));
    let raw;
    try { raw = await attempt(); } catch (e) {
      // One retry for a failure that may pass on a second try (a timeout, a dropped connection, an
      // overloaded API), and only while there is time for a full evaluation before the hard stop.
      // A decline, a cut-off answer, the token cap and the hard stop would fail the same way again.
      const final = /hard stop|token cap|declined|cut off/i.test(short(e));
      if (final || remaining() < MODEL_RETRY_MIN_MS || !tokensLeft()) throw e;
      emit('model.retry', { role: 'evaluate', detail: `Model call failed (${short(e)}); trying once more.` });
      emit('model.call', { role: 'evaluate', pages: ctx.pages.length });
      raw = await attempt();
    }
    emit('model.progress', { progress: 1 });
    const co = coerceProposals(raw);
    proposals = co.proposals;
    co.notes.forEach(gate);
  });
  if (evalError) {
    proposals = CHECKS.map((c) => ({ check_id: c.id, proposed_status: 'NOT_FOUND', reason: `Evaluation did not complete (${evalError}); this check was not assessed` }));
  }

  // ---- gatekeeper -------------------------------------------------------------------------------
  const gateCtx = { urlLog, store, profile, now, vendor, searchEvidence };

  function settle(finding) {
    const check = CHECK_BY_ID[finding.check_id];
    if (finding.status === 'NOT_FOUND' && !finding.discarded_citation) {
      const doc = unreadable.find((u) => (CHECK_CATEGORIES[check.id] || []).includes(u.category));
      if (doc) { finding.reason = `A document that may cover this check was found but could not be read (${doc.reason})`; finding.manual_review_url = doc.url; finding.unreadable = true; }
    }
    findings.set(finding.check_id, finding);
    emit('finding', { finding });
  }

  function discard(p, failure) {
    gateCounts.discarded++;
    gate({ action: 'discarded', check_id: p.check_id, step: failure.step, detail: `Citation discarded at the ${failure.step} step: ${failure.reason}. Logged as a model error, not as evidence against the vendor.` });
    const check = CHECK_BY_ID[p.check_id];
    settle(notFound(p.check_id, 'The proposed citation failed the gate and was discarded; no other public evidence was located', profile, {
      discarded_citation: { step: failure.step, reason: failure.reason, evidence_quote: typeof p.evidence_quote === 'string' ? p.evidence_quote.slice(0, 600) : '', source_url: typeof p.source_url === 'string' ? p.source_url : null },
      search_evidence: check.pillar === 'history' ? searchEvidence[check.id] : null,
    }));
  }

  function accept(p, tier, support, repaired) {
    if (repaired) {
      gateCounts.repaired++;
      gate({ action: 'repaired', check_id: p.check_id, detail: 'Corrected citation passed URL, quote and claim-support checks' });
    } else {
      gateCounts.accepted++;
      gate({ action: 'accepted', check_id: p.check_id, detail: `URL in session log, quote matched stored text, tier ${tier}, claim support ${support}` });
    }
    const { finding, events } = finalizeFinding(p, tier, support, gateCtx);
    events.forEach(gate);
    if (repaired) finding.repaired = true;
    settle(finding);
  }

  async function claimSupport(items) {
    if (!items.length) return {};
    emit('model.call', { role: 'claim-support', items: items.length });
    try {
      const out = await model((signal) => evaluator.verify(items.map(({ p }) => ({ check_id: p.check_id, title: CHECK_BY_ID[p.check_id].title, claim: p.claim, quote: p.evidence_quote })), { signal }));
      return Object.fromEntries((out || []).map((r) => [r.check_id, ['SUPPORTS', 'PARTIAL', 'DOES_NOT_SUPPORT'].includes(r.result) ? r.result : 'UNCHECKED']));
    } catch (e) {
      gate({ action: 'verifier_unavailable', detail: `Claim-support check could not run (${short(e)}); affected findings are marked unchecked` });
      return {};
    }
  }

  const SUPPORT_FAIL = { step: 'support', reason: 'the quote is real but does not support the claim (model-based check)' };

  async function gateRound(list) {
    const pending = [];
    const failures = [];
    for (const p of list) {
      const g = preGate(p, gateCtx);
      if (!g.ok && g.failure.step === 'schema') discard(p, g.failure);
      else if (!g.ok) failures.push({ proposal: p, failure: g.failure });
      else if (!g.needsEvidence) settle(finalizeFinding(p, null, null, gateCtx).finding);
      else pending.push({ p, tier: g.tier });
    }
    const support = await claimSupport(pending);
    for (const { p, tier } of pending) {
      const s = support[p.check_id] || 'UNCHECKED';
      if (s === 'DOES_NOT_SUPPORT') failures.push({ proposal: p, failure: SUPPORT_FAIL });
      else accept(p, tier, s, false);
    }
    if (!failures.length) return;
    const order = CHECKS.map((c) => c.id);
    failures.sort((a, b) => order.indexOf(a.proposal.check_id) - order.indexOf(b.proposal.check_id));
    for (const f of failures) gate({ action: 'repair_requested', check_id: f.proposal.check_id, step: f.failure.step, detail: `Failed the ${f.failure.step} step: ${f.failure.reason}. Sent back once for repair.` });
    let fixed = failures.map(() => null);
    emit('model.call', { role: 'repair', items: failures.length });
    try {
      fixed = await model((signal) => evaluator.repair(failures, { ...modelCtx(), signal }));
    } catch (e) {
      gate({ action: 'repair_failed', detail: `Repair call could not run (${short(e)}); the rejected citations are discarded` });
    }
    const second = [];
    failures.forEach((f, i) => {
      const r = fixed?.[i];
      if (!r || r.check_id !== f.proposal.check_id || !['VERIFIED', 'GATED', 'RISK_FLAG'].includes(r.proposed_status)) return discard(f.proposal, f.failure);
      const g = preGate(r, gateCtx);
      if (!g.ok) return discard(f.proposal, f.failure);
      second.push({ p: r, tier: g.tier, original: f });
      return undefined;
    });
    const support2 = await claimSupport(second);
    for (const { p, tier, original } of second) {
      const s = support2[p.check_id] || 'UNCHECKED';
      if (s === 'DOES_NOT_SUPPORT') discard(original.proposal, original.failure);
      else accept(p, tier, s, true);
    }
  }

  async function followUp() {
    const targets = CHECKS.filter((c) => {
      const f = findings.get(c.id);
      return c.pillar !== 'history' && weightClass(c, profile) === 'critical' && f?.status === 'NOT_FOUND' && !f.discarded_citation && !f.unreadable;
    });
    if (!targets.length || evalError || remaining() < 30_000 || !tokensLeft()) return;
    emit('followup.start', { checks: targets.map((c) => c.id) });
    const before = new Set(urlLog);
    await Promise.all(targets.slice(0, BUDGET.followupSearches).map((c) => runSearch(`followup:${c.id}`, `"${vendor.name}" ${vendor.domain} ${c.title}`)));
    const slots = BUDGET.extractions - pagesAttempted;
    const fresh = slots > 0 ? pick(urlLog.size, { formalOnly: true }).filter((c) => !before.has(c.url)).slice(0, slots) : [];
    if (!fresh.length) {
      emit('followup.empty', { detail: slots > 0 ? 'Follow-up searches returned no new formal pages; the checks stay Not found.' : 'Follow-up searches ran, but the page budget is used up; the checks stay Not found.' });
      return;
    }
    const stored = (await Promise.all(fresh.map((c) => extractOne(c.url)))).filter(Boolean);
    if (!stored.length) { emit('followup.empty', { detail: 'Follow-up pages could not be captured; the checks stay Not found.' }); return; }
    const only = targets.map((c) => c.id);
    const ctx = modelCtx({ only });
    emit('model.call', { role: 'evaluate', pages: ctx.pages.length, only });
    try {
      const raw = await model((signal) => evaluator.evaluate({ ...ctx, signal, onProgress: (p) => emit('model.progress', { progress: p }) }));
      const again = (Array.isArray(raw) ? raw : []).filter((p) => p && only.includes(p.check_id) && ['VERIFIED', 'GATED', 'RISK_FLAG'].includes(p.proposed_status));
      const seen = new Set();
      await gateRound(again.filter((p) => !seen.has(p.check_id) && seen.add(p.check_id)));
    } catch (e) {
      emit('followup.empty', { detail: `Follow-up evaluation did not complete (${short(e)}); the checks stay Not found.` });
    }
  }

  await stage('gatekeeper', async () => {
    await gateRound(proposals);
    await followUp();
  });
  // Whatever happened above, every required check ends with exactly one finding.
  for (const c of CHECKS) if (!findings.has(c.id)) settle(notFound(c.id, 'The gatekeeper did not finish before the audit stopped; this check was not assessed', profile));

  // ---- report -----------------------------------------------------------------------------------
  const finalFindings = CHECKS.map((c) => findings.get(c.id));
  const { score, contributions } = computeScore(finalFindings, profile);
  const coverage = computeCoverage(finalFindings);
  const verdict = computeVerdict(finalFindings, flags, profile);
  const ignored = [...urlLog].filter((u) => classify(u).ignored).length;
  const slug = vendor.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'vendor';
  const report = {
    schema: 'cba.report/2',
    id: `${slug}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
    created_at: new Date().toISOString(),
    mode,
    tavily_transport: provider.transport || null,
    ruleset_version: RULESET_VERSION,
    model: evaluator.model,
    vendor,
    profile,
    verdict: { computed: verdict.verdict, rule: verdict.rule, reasons: verdict.reasons, trace: verdict.trace },
    score,
    contributions,
    coverage,
    confidence: confidenceOf(coverage.ratio),
    summary: null,
    findings: finalFindings,
    flags,
    requests: requestList(finalFindings),
    evidence: records().map(({ text, ...rest }) => rest), // eslint-disable-line no-unused-vars
    unreadable,
    dropped_sources: droppedSources,
    discovery: { urls_seen: urlLog.size, pages_stored: store.size, ignored },
    queries,
    gate: { ...gateCounts, events: gateEvents },
    geo,
    usage: null,
    disclaimer: DISCLAIMER,
    invariants: null,
  };

  let summary = { text: templateSummary(report), headline: templateHeadline(report), notes: [], source: 'template' };
  if (typeof evaluator.summarize === 'function' && remaining() > 8000 && tokensLeft() && !evalError) {
    try {
      const out = await model((signal) => evaluator.summarize(report, { signal }));
      const plainText = (s) => String(s || '').replace(/\*\*|__/g, '').replace(/^\s*executive summary\s*[:.\-–]\s*/i, '').replace(/\s+/g, ' ').trim();
      const headline = plainText(typeof out === 'string' ? out : out?.headline);
      const ids = new Set([...CHECKS.map((c) => c.id), ...flags.map((f) => f.id)]);
      const notes = (typeof out === 'string' ? [] : out?.notes || []).map((n) => ({ check_id: ids.has(n.check_id) ? n.check_id : null, note: plainText(n.note) })).filter((n) => n.note).slice(0, 3);
      if (headline.length > 40) summary = { text: [headline, ...notes.map((n) => n.note)].join(' '), headline, notes, source: 'model' };
    } catch { /* the template stands */ }
  }
  report.summary = summary;

  const problems = assertInvariants(report, store, urlLog, normalizeText);
  if (problems.length) emit('invariant.violation', { problems });
  report.invariants = { ok: problems.length === 0, problems };
  report.usage = {
    tool_calls: toolCalls,
    model_calls: evaluator.usage?.calls || 0,
    tokens: { input: evaluator.usage?.input || 0, output: evaluator.usage?.output || 0, cap: BUDGET.tokenCap },
    duration_ms: Date.now() - started,
    stages,
    hard_stop: hardStop,
  };
  report.report_hash = sha256(JSON.stringify(report));
  emit('report.ready', { verdict: report.verdict.computed, score: report.score, duration_ms: report.usage.duration_ms });
  return { report, content: Object.fromEntries(records().map((r) => [r.url, r.text])) };
}
