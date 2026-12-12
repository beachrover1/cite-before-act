// Recorded web provider for the demo vendors: answers map, search, crawl and extract from a fixture.
import { hostOf, isOnDomain } from '../domain.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createReplayProvider(fixture, { speed = 1 } = {}) {
  const wait = (ms) => (Number.isFinite(speed) && speed > 0 ? sleep(ms / speed) : Promise.resolve());
  const jitter = (base, key) => base + ([...String(key)].reduce((a, c) => a + c.charCodeAt(0), 0) % 7) * 30;
  return {
    transport: 'replay',
    async redirect(domain) { await wait(90); return { domain: fixture.redirect?.[domain] || null, hops: [] }; },
    async probe(domain) { await wait(160); return { ok: true, urls: fixture.probe?.[domain] || [] }; },
    async map(domain) {
      await wait(jitter(180, domain));
      return [...(fixture.map?.[domain] || [])];
    },
    async search(query, { key } = {}) {
      await wait(jitter(140, key || query));
      return structuredClone(fixture.searches?.[key] || []);
    },
    async crawl(domain, { limit = 6, selectPaths = [] } = {}) {
      await wait(520);
      const res = selectPaths.map((p) => new RegExp(`^${p}$`));
      const out = [];
      for (const [url, page] of Object.entries(fixture.pages)) {
        if (out.length >= limit) break;
        if (!page.text || !isOnDomain(hostOf(url), domain)) continue;
        const path = new URL(url).pathname;
        if (res.length && !res.some((re) => re.test(path))) continue;
        out.push({ url, text: page.text, title: page.title });
      }
      return out;
    },
    async extract(url) {
      await wait(jitter(170, url));
      const page = fixture.pages[url];
      if (!page) throw new Error('no content returned');
      if (page.error) throw new Error(page.error);
      return { text: page.text, title: page.title, published_date: page.published_date || null };
    },
    async close() {},
  };
}
