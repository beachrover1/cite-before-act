// Tavily through its MCP server (hosted over HTTP by default, or a local stdio server).
// The server answers either with JSON or with a labelled text layout depending on its version, so
// every parser below accepts both.
import { resolveRedirect, probePaths } from '../redirect.mjs';

const TOOLS = { search: 'tavily-search', extract: 'tavily-extract', crawl: 'tavily-crawl', map: 'tavily-map' };
const canon = (name) => String(name).toLowerCase().replace(/_/g, '-');

/** Pull the payload out of an MCP tool result: structured content, JSON text, or raw text. */
export function payloadOf(result) {
  if (result?.isError) {
    const msg = (result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ').trim();
    throw new Error(msg.slice(0, 160) || 'tool returned an error');
  }
  if (result?.structuredContent && typeof result.structuredContent === 'object') return { json: result.structuredContent, text: '' };
  const text = (result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const t = text.trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    try { return { json: JSON.parse(t), text }; } catch { /* fall through to the text layout */ }
  }
  return { json: null, text };
}

const field = (block, label) => {
  const m = new RegExp(`^${label}:[ \\t]*(.*)$`, 'mi').exec(block);
  return m ? m[1].trim() : '';
};
const after = (block, label) => {
  const m = new RegExp(`^${label}:[ \\t]*`, 'mi').exec(block);
  return m ? block.slice(m.index + m[0].length).trim() : '';
};

export function parseSearch(result) {
  const { json, text } = payloadOf(result);
  if (json) {
    const list = Array.isArray(json) ? json : json.results || [];
    return list.filter((r) => r?.url).map((r) => ({ url: r.url, title: r.title || '', content: r.content || '', published_date: r.published_date || null }));
  }
  // Text layout: "Title: …\nURL: …\nContent: …" blocks.
  return text.split(/\n(?=Title:)/).map((b) => ({ url: field(b, 'URL'), title: field(b, 'Title'), content: after(b, 'Content').split(/\n(?:Raw Content|Published Date|Favicon):/i)[0].trim(), published_date: field(b, 'Published Date') || null }))
    .filter((r) => /^https?:\/\//.test(r.url));
}

export function parseMap(result) {
  const { json, text } = payloadOf(result);
  if (json) return (Array.isArray(json) ? json : json.results || []).map((r) => (typeof r === 'string' ? r : r?.url)).filter(Boolean);
  // Text layout: "Site Map Results:\nBase URL: …\n\nMapped Pages:\n[1] https://…"
  const body = text.split(/Mapped Pages:/i)[1] ?? text.replace(/^Base URL:.*$/mi, '');
  return [...new Set((body.match(/https?:\/\/[^\s<>"')\]]+/g) || []))];
}

function parsePages(result) {
  const { json, text } = payloadOf(result);
  if (json) {
    const list = Array.isArray(json) ? json : json.results || [];
    return {
      pages: list.filter((r) => r?.url).map((r) => ({ url: r.url, text: r.raw_content ?? r.content ?? '', title: r.title || null })),
      failed: (json.failed_results || []).map((f) => ({ url: f.url, error: f.error || 'failed' })),
    };
  }
  // Text layout: "[1] URL: …\nContent: …" (crawl) or "URL: …\nRaw Content: …" (extract).
  const pages = text.split(/\n(?=(?:\[\d+\] )?URL:)/).map((b) => {
    const url = (/^(?:\[\d+\] )?URL:[ \t]*(\S+)/m.exec(b) || [])[1] || '';
    const body = after(b, 'Raw Content') || after(b, 'Content');
    return { url, text: body, title: field(b, 'Title') || null };
  }).filter((p) => /^https?:\/\//.test(p.url));
  return { pages, failed: [] };
}
export const parseCrawl = (result) => parsePages(result).pages;
export function parseExtract(result) {
  const { pages, failed } = parsePages(result);
  if (!pages.length) throw new Error(String(failed[0]?.error || 'no content returned').slice(0, 120));
  return { text: pages[0].text, title: pages[0].title };
}

async function connect() {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const client = new Client({ name: 'cite-before-act', version: '2.0.0' });
  const command = process.env.TAVILY_MCP_COMMAND;
  if (command) {
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const [cmd, ...args] = command.split(/\s+/);
    await client.connect(new StdioClientTransport({ command: cmd, args, env: { ...process.env } }));
  } else {
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const url = new URL(process.env.TAVILY_MCP_URL || 'https://mcp.tavily.com/mcp/');
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${process.env.TAVILY_API_KEY}` } } }));
  }
  const { tools } = await client.listTools();
  const byName = new Map(tools.map((t) => [canon(t.name), t]));
  return { client, byName };
}

/**
 * @param {object} [o]
 * @param {() => Promise<{client: object, byName: Map<string, object>}>} [o.connectImpl] injected in tests
 * @param {object} [o.fallback] provider used when the MCP server cannot be reached
 */
export function createTavilyMcpProvider({ connectImpl = connect, fallback = null } = {}) {
  let session = null;
  let broken = false;
  const provider = { transport: 'mcp' };

  async function call(kind, args, signal) {
    if (!session && !broken) {
      session = connectImpl().catch((e) => { broken = true; session = null; throw e; });
    }
    const { client, byName } = await session;
    const tool = byName.get(TOOLS[kind]);
    if (!tool) throw new Error(`MCP server does not offer ${TOOLS[kind]}`);
    const allowed = tool.inputSchema?.properties ? Object.keys(tool.inputSchema.properties) : null;
    const clean = Object.fromEntries(Object.entries(args).filter(([k, v]) => v !== undefined && (!allowed || allowed.includes(k))));
    return client.callTool({ name: tool.name, arguments: clean }, undefined, { signal, timeout: 25_000 });
  }

  /** Run over MCP; if the server itself is unreachable, switch to the fallback provider for the rest of the audit. */
  async function via(kind, args, signal, parse, useFallback) {
    if (!broken) {
      try { return parse(await call(kind, args, signal)); } catch (e) { if (!broken || !fallback) throw e; }
    }
    if (!fallback) throw new Error('Tavily MCP server is not reachable');
    provider.transport = fallback.transport;
    return useFallback();
  }

  Object.assign(provider, {
    redirect: (domain, { signal } = {}) => resolveRedirect(domain, { signal }),
    probe: (domain, { signal } = {}) => probePaths(domain, { signal }),
    map: (domain, o = {}) => via('map', { url: `https://${domain}`, max_depth: o.maxDepth ?? 2, limit: o.limit ?? 60, allow_external: false, instructions: o.instructions }, o.signal, parseMap, () => fallback.map(domain, o)),
    search: (query, o = {}) => via('search', { query, max_results: o.maxResults ?? 6, search_depth: 'basic', include_domains: o.includeDomains?.length ? o.includeDomains : undefined, start_date: o.startDate }, o.signal, parseSearch, () => fallback.search(query, o)),
    extract: (url, o = {}) => via('extract', { urls: [url], extract_depth: 'basic', format: 'markdown' }, o.signal, parseExtract, () => fallback.extract(url, o)),
    // No `instructions` on purpose: with them Tavily returns short excerpts, not whole pages.
    crawl: (domain, o = {}) => via('crawl', { url: `https://${domain}`, max_depth: o.maxDepth ?? 2, max_breadth: o.maxBreadth ?? 20, limit: o.limit ?? 6, select_paths: o.selectPaths, allow_external: false, extract_depth: 'basic', format: 'markdown' }, o.signal, parseCrawl, () => fallback.crawl(domain, o)),
    async close() { try { if (session) (await session).client.close(); } catch { /* already closed */ } },
  });
  return provider;
}
