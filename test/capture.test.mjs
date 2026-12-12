// Capture behaviour: crawl-failure fallback, crawl previews, page budget, redirects and the path probe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES } from '../fixtures/index.mjs';
import { runAudit, pageKey, parsePageDate } from '../server/pipeline.mjs';
import { validateIntake } from '../server/domain.mjs';
import { createReplayProvider } from '../server/providers/replay.mjs';
import { createReplayEvaluator } from '../server/llm/replay.mjs';
import { resolveRedirect, probePaths } from '../server/redirect.mjs';
import { BUDGET } from '../server/config.mjs';

const run = (fixture, provider) => runAudit({
  input: validateIntake(fixture.input, { allowExample: true }).input, provider, evaluator: createReplayEvaluator(fixture, { speed: Infinity }),
  mode: 'replay', extraSources: fixture.extraSources || {}, allowExample: true,
});
const res = (status, location) => ({ status, headers: { get: (h) => (h.toLowerCase() === 'location' ? location ?? null : null) } });

test('crawl failure falls back to extract and the result is unchanged', async () => {
  const fx = FIXTURES.lumenstack;
  const { report } = await run(fx, { ...createReplayProvider(fx, { speed: Infinity }), crawl: async () => { throw new Error('crawl timed out'); } });
  assert.equal(report.verdict.computed, 'APPROVE');
  assert.equal(report.score, 3);
  assert.equal(report.discovery.pages_stored, 8);
  assert.ok(report.evidence.every((e) => e.tool === 'tavily-extract'));
  assert.equal(report.queries.find((q) => q.kind === 'crawl:lumenstack.example').ok, false);
  assert.deepEqual([report.usage.tool_calls.crawl, report.usage.tool_calls.extract], [1, 8]);
});

test('a crawl preview (short text ending in "...") is not stored; the page is extracted instead', async () => {
  const fx = FIXTURES.lumenstack;
  const base = createReplayProvider(fx, { speed: Infinity });
  const { report } = await run(fx, { ...base, crawl: async (d, o) => (await base.crawl(d, o)).map((p) => (p.url.endsWith('/security') ? { ...p, text: 'Security at Lumenstack. All customer data is encrypted...' } : p)) });
  const sec = report.evidence.find((e) => e.url.endsWith('/security'));
  assert.equal(sec.tool, 'tavily-extract');
  assert.ok(sec.chars > 500);
  assert.equal(report.score, 3);
});

test('crawl and extract share the 8-page budget, with at most 6 pages from the crawl', async () => {
  const fx = FIXTURES.lumenstack;
  const { report } = await run(fx, createReplayProvider(fx, { speed: Infinity }));
  const byTool = (t) => report.evidence.filter((e) => e.tool === t).length;
  assert.equal(byTool('tavily-crawl'), BUDGET.crawlPages);
  assert.equal(byTool('tavily-crawl') + byTool('tavily-extract'), BUDGET.extractions);
  assert.equal(report.usage.tool_calls.map, 1);
  assert.equal(report.usage.tool_calls.search, 7);
});

test('a redirect to another registrable domain adds it as a vendor domain and maps it', async () => {
  const fx = FIXTURES.quietharbor;
  const mapped = [];
  const base = createReplayProvider(fx, { speed: Infinity });
  const events = [];
  const { report } = await runAudit({
    input: validateIntake(fx.input, { allowExample: true }).input, evaluator: createReplayEvaluator(fx, { speed: Infinity }), mode: 'replay', allowExample: true, emit: (e) => events.push(e),
    provider: { ...base, redirect: async () => ({ domain: 'harborhq.example', hops: [] }), map: async (d) => { mapped.push(d); return base.map(d); } },
  });
  assert.deepEqual(report.vendor.domains, ['quietharbor.example', 'harborhq.example']);
  assert.deepEqual(mapped.sort(), ['harborhq.example', 'quietharbor.example']);
  assert.ok(events.some((e) => e.type === 'domain.redirect' && e.to === 'harborhq.example'));
});

test('resolveRedirect: same site, www and subdomains are not a new domain; another domain is', async () => {
  const chain = (map) => async (url) => (map[url] ? res(301, map[url]) : res(200));
  assert.equal((await resolveRedirect('acme.com', { fetchImpl: chain({ 'https://acme.com/': 'https://www.acme.com/' }) })).domain, null);
  assert.equal((await resolveRedirect('acme.com', { fetchImpl: chain({ 'https://acme.com/': 'https://app.acme.com/home' }) })).domain, null);
  assert.equal((await resolveRedirect('acme.com', { fetchImpl: chain({ 'https://acme.com/': '/en/' }) })).domain, null);
  const moved = await resolveRedirect('acme.io', { fetchImpl: chain({ 'https://acme.io/': 'https://www.acme.com/', 'https://www.acme.com/': 'https://www.acme.com/en/' }) });
  assert.equal(moved.domain, 'acme.com');
  assert.equal(moved.hops.length, 2);
});

test('resolveRedirect never follows a redirect to a non-public host and stops after 5 hops', async () => {
  const seen = [];
  const internal = async (url) => { seen.push(url); return url === 'https://acme.com/' ? res(302, 'http://169.254.169.254/latest/meta-data') : res(200); };
  assert.equal((await resolveRedirect('acme.com', { fetchImpl: internal })).domain, null);
  assert.deepEqual(seen, ['https://acme.com/']);
  let n = 0;
  const loop = async () => res(302, `https://hop${++n}.example.org/`);
  await resolveRedirect('acme.com', { fetchImpl: loop });
  assert.equal(n, 5);
});

test('path probe keeps 200 answers that are not the home page and stay on the domain', async () => {
  const site = {
    'https://acme.com/security': res(200),
    'https://acme.com/trust': res(301, 'https://trust.acme.com/center'),
    'https://trust.acme.com/center': res(200),
    'https://acme.com/compliance': res(302, 'https://acme.com/'),
    'https://acme.com/': res(200),
    'https://acme.com/privacy': res(302, 'https://other.com/privacy'),
    'https://acme.com/legal': res(403),
  };
  const out = await probePaths('acme.com', { fetchImpl: async (url) => site[url] || res(404) });
  assert.equal(out.ok, true);
  assert.deepEqual(out.urls.sort(), ['https://acme.com/security', 'https://trust.acme.com/center']);
});

test('path probe keeps nothing when a nonsense path answers 200, and reports failure when nothing answers', async () => {
  assert.deepEqual(await probePaths('acme.com', { fetchImpl: async () => res(200) }), { ok: true, urls: [] });
  const down = await probePaths('acme.com', { fetchImpl: async () => { throw new Error('ENOTFOUND'); } });
  assert.equal(down.ok, false);
  assert.match(down.error, /no probe request completed/);
});

test('page identity ignores a leading locale segment, except /ai/', () => {
  assert.equal(pageKey('https://www.acme.com/en-mx/privacy/'), pageKey('https://acme.com/privacy'));
  assert.equal(pageKey('https://acme.com/au/legal/terms'), pageKey('https://acme.com/legal/terms'));
  assert.notEqual(pageKey('https://acme.com/ai/policy'), pageKey('https://acme.com/policy'));
  assert.notEqual(pageKey('https://acme.com/privacy'), pageKey('https://acme.com/security'));
});

test('"last updated" dates are read from the top of a page', () => {
  assert.equal(parsePageDate('# Trust\n\nLast updated: November 4, 2026\n'), '2026-11-04');
  assert.equal(parsePageDate('Effective date: June 2, 2026'), '2026-06-02');
  assert.equal(parsePageDate('Last updated 18 September 2026'), '2026-09-18');
  assert.equal(parsePageDate('Last modified: 2026-03-01'), '2026-03-01');
  assert.equal(parsePageDate('No date on this page. Founded in 2019.'), null);
  assert.equal(parsePageDate(`${'x'.repeat(4100)} Last updated: May 1, 2026`), null);
});

test('the same path on a redirect-source domain and the serving domain is captured once', async () => {
  const fx = FIXTURES.quietharbor;
  const base = createReplayProvider(fx, { speed: Infinity });
  const extracted = [];
  const { report } = await runAudit({
    input: validateIntake(fx.input, { allowExample: true }).input, evaluator: createReplayEvaluator(fx, { speed: Infinity }), mode: 'replay', allowExample: true,
    provider: {
      ...base,
      redirect: async () => ({ domain: 'harborhq.example', hops: [] }),
      map: async (d) => (d === 'harborhq.example' ? ['https://www.harborhq.example/privacy?ref=nav', 'https://harborhq.example/terms/'] : base.map(d)),
      crawl: async () => [],
      extract: async (url) => { extracted.push(url); return base.extract(url); },
    },
  });
  const distinct = [...new Set(extracted)]; // a failed extract is retried once, so count URLs, not calls
  assert.equal(distinct.filter((u) => /\/privacy/.test(u)).length, 1);
  assert.equal(distinct.filter((u) => /\/terms/.test(u)).length, 1);
  assert.equal(report.invariants.ok, true);
});

test('a model-written summary is stored as plain prose', async () => {
  const fx = FIXTURES.lumenstack;
  const ev = { ...createReplayEvaluator(fx, { speed: Infinity }), summarize: async () => '**Executive summary:** Lumenstack received a verdict of **APPROVE** under the published rules.' };
  const { report } = await runAudit({ input: validateIntake(fx.input, { allowExample: true }).input, provider: createReplayProvider(fx, { speed: Infinity }), evaluator: ev, mode: 'replay', extraSources: fx.extraSources, allowExample: true });
  assert.deepEqual(report.summary, { text: 'Lumenstack received a verdict of APPROVE under the published rules.', headline: 'Lumenstack received a verdict of APPROVE under the published rules.', notes: [], source: 'model' });
});

test('map is called without instructions, which would filter the site map down to a URL or two', async () => {
  const fx = FIXTURES.lumenstack;
  const base = createReplayProvider(fx, { speed: Infinity });
  const seen = [];
  await run(fx, { ...base, map: async (d, o) => { seen.push(o); return base.map(d, o); } });
  assert.equal(seen.length, 1);
  assert.equal('instructions' in seen[0], false);
  assert.deepEqual([seen[0].maxDepth, seen[0].limit], [2, 60]);
});

test('a page seen with and without a query string is captured without it', async () => {
  const fx = FIXTURES.lumenstack;
  const base = createReplayProvider(fx, { speed: Infinity });
  const extracted = [];
  const { report } = await run(fx, {
    ...base,
    map: async (d) => ['https://trust.lumenstack.example/?_locale=en', ...(await base.map(d))],
    extract: async (url) => { extracted.push(url); return base.extract(url); },
  });
  assert.ok(extracted.includes('https://trust.lumenstack.example/'));
  assert.ok(!extracted.some((u) => u.includes('_locale')));
  assert.equal(report.score, 3);
});

test('a failed extract is retried without its query string and stored under the URL that worked', async () => {
  const fx = FIXTURES.lumenstack;
  const base = createReplayProvider(fx, { speed: Infinity });
  const withQuery = 'https://trust.lumenstack.example/?_locale=en';
  const { report } = await run(fx, {
    ...base,
    map: async (d) => (await base.map(d)).map((u) => (u === 'https://trust.lumenstack.example/' ? withQuery : u)),
    search: async (q, o) => (await base.search(q, o)).filter((r) => r.url !== 'https://trust.lumenstack.example/'),
    extract: async (url) => { if (url.includes('?')) throw new Error('Failed to fetch url'); return base.extract(url); },
  });
  assert.ok(report.evidence.some((e) => e.url === 'https://trust.lumenstack.example/'));
  assert.equal(report.unreadable.length, 0);
  assert.equal(report.findings.find((f) => f.check_id === 'S1').status, 'VERIFIED');
  assert.equal(report.invariants.ok, true);
});

test('identical content under a second URL (a redirect alias) is stored once', async () => {
  const fx = FIXTURES.lumenstack;
  const base = createReplayProvider(fx, { speed: Infinity });
  const alias = 'https://trustcenter.lumenstack.example/';
  const { report } = await run(fx, {
    ...base,
    map: async (d) => [alias, ...(await base.map(d))],
    extract: async (url) => base.extract(url === alias ? 'https://trust.lumenstack.example/' : url),
  });
  const hashes = report.evidence.map((e) => e.content_hash);
  assert.equal(new Set(hashes).size, hashes.length);
  assert.equal(report.evidence.filter((e) => /trust(center)?\.lumenstack/.test(e.url)).length, 1);
  assert.equal(report.invariants.ok, true);
});
