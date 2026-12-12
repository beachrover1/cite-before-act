// Tavily over its HTTPS API. Used when TAVILY_TRANSPORT=rest, and as the fallback when MCP is unreachable.
import { resolveRedirect, probePaths } from '../redirect.mjs';

const BASE = 'https://api.tavily.com';

export function createTavilyRestProvider({ apiKey = process.env.TAVILY_API_KEY, fetchImpl = fetch } = {}) {
  async function post(path, body, signal) {
    const res = await fetchImpl(`${BASE}${path}`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Tavily ${path} ${res.status}: ${String(data?.detail?.error || data?.detail || data?.error || 'request failed').slice(0, 120)}`);
    return data;
  }
  return {
    transport: 'rest',
    redirect: (domain, { signal } = {}) => resolveRedirect(domain, { signal }),
    probe: (domain, { signal } = {}) => probePaths(domain, { signal }),
    async map(domain, { maxDepth = 2, limit = 60, instructions, signal } = {}) {
      const d = await post('/map', { url: `https://${domain}`, max_depth: maxDepth, limit, allow_external: false, ...(instructions ? { instructions } : {}) }, signal);
      return (d.results || []).map((r) => (typeof r === 'string' ? r : r?.url)).filter(Boolean);
    },
    async search(query, { maxResults = 6, includeDomains, startDate, signal } = {}) {
      const d = await post('/search', {
        query, max_results: maxResults, search_depth: 'basic',
        ...(includeDomains?.length ? { include_domains: includeDomains } : {}), ...(startDate ? { start_date: startDate } : {}),
      }, signal);
      return (d.results || []).map((r) => ({ url: r.url, title: r.title || '', content: r.content || '', published_date: r.published_date || null }));
    },
    async extract(url, { signal } = {}) {
      const d = await post('/extract', { urls: [url], extract_depth: 'basic', format: 'markdown' }, signal);
      const hit = (d.results || [])[0];
      if (!hit) throw new Error(String((d.failed_results || [])[0]?.error || 'no content returned').slice(0, 120));
      return { text: hit.raw_content || '', title: hit.title || null };
    },
    // No `instructions` on purpose: with them Tavily returns short excerpts, not whole pages.
    async crawl(domain, { limit = 6, maxDepth = 2, maxBreadth = 20, selectPaths, signal } = {}) {
      const d = await post('/crawl', {
        url: `https://${domain}`, max_depth: maxDepth, max_breadth: maxBreadth, limit, allow_external: false, extract_depth: 'basic', format: 'markdown',
        ...(selectPaths?.length ? { select_paths: selectPaths } : {}),
      }, signal);
      return (d.results || []).map((r) => ({ url: r.url, text: r.raw_content || '', title: r.title || null }));
    },
    async close() {},
  };
}
