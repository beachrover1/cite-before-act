// Tavily MCP provider: both response layouts (JSON and labelled text), argument filtering, fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSearch, parseMap, parseCrawl, parseExtract, payloadOf, createTavilyMcpProvider } from '../server/providers/tavily-mcp.mjs';

const text = (t) => ({ content: [{ type: 'text', text: t }] });

test('search: JSON layout', () => {
  const r = parseSearch(text(JSON.stringify({ query: 'q', results: [{ url: 'https://a.com/x', title: 'A', content: 'snippet', published_date: '2026-01-02' }, { title: 'no url' }] })));
  assert.deepEqual(r, [{ url: 'https://a.com/x', title: 'A', content: 'snippet', published_date: '2026-01-02' }]);
});

test('search: text layout', () => {
  const r = parseSearch(text('Detailed Results:\n\nTitle: Acme Trust Center\nURL: https://trust.acme.com/\nContent: Compliance reports\nand policies.\n\nTitle: Security\nURL: https://acme.com/security\nContent: How we protect data.'));
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { url: 'https://trust.acme.com/', title: 'Acme Trust Center', content: 'Compliance reports\nand policies.', published_date: null });
  assert.equal(r[1].url, 'https://acme.com/security');
});

test('search: structuredContent wins over text', () => {
  const r = parseSearch({ structuredContent: { results: [{ url: 'https://a.com/', title: 'T', content: 'C' }] }, content: [{ type: 'text', text: 'ignored' }] });
  assert.equal(r[0].url, 'https://a.com/');
});

test('map: JSON layout with strings or objects, and text layout', () => {
  assert.deepEqual(parseMap(text(JSON.stringify({ base_url: 'acme.com', results: ['https://acme.com/a', { url: 'https://acme.com/b' }] }))), ['https://acme.com/a', 'https://acme.com/b']);
  assert.deepEqual(parseMap(text('Site Map Results:\nBase URL: https://acme.com\n\nMapped Pages:\n\n[1] https://acme.com/security\n[2] https://acme.com/privacy\n[3] https://acme.com/security')), ['https://acme.com/security', 'https://acme.com/privacy']);
});

test('crawl: JSON layout and text layout', () => {
  assert.deepEqual(parseCrawl(text(JSON.stringify({ results: [{ url: 'https://acme.com/security', raw_content: '# Security\n\nBody' }] }))), [{ url: 'https://acme.com/security', text: '# Security\n\nBody', title: null }]);
  const r = parseCrawl(text('Crawl Results:\nBase URL: https://acme.com\n\nCrawled Pages:\n\n[1] URL: https://acme.com/security\nContent: # Security\n\nWe encrypt.\n\n[2] URL: https://acme.com/privacy\nContent: # Privacy\n\nWe do not sell.'));
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { url: 'https://acme.com/security', text: '# Security\n\nWe encrypt.', title: null });
  assert.equal(r[1].text, '# Privacy\n\nWe do not sell.');
});

test('extract: JSON layout, text layout, and failure', () => {
  assert.deepEqual(parseExtract(text(JSON.stringify({ results: [{ url: 'https://acme.com/dpa', raw_content: 'DPA text' }], failed_results: [] }))), { text: 'DPA text', title: null });
  assert.equal(parseExtract(text('Detailed Results:\n\nURL: https://acme.com/dpa\nRaw Content: DPA text\nmore')).text, 'DPA text\nmore');
  assert.throws(() => parseExtract(text(JSON.stringify({ results: [], failed_results: [{ url: 'https://acme.com/x.pdf', error: 'Unsupported content' }] }))), /Unsupported content/);
});

test('an MCP error result is thrown, not parsed', () => {
  assert.throws(() => payloadOf({ isError: true, content: [{ type: 'text', text: 'Invalid API key' }] }), /Invalid API key/);
});

test('provider finds tools under either naming and sends only arguments the tool accepts', async () => {
  const calls = [];
  const tools = [
    { name: 'tavily_search', inputSchema: { properties: { query: {}, max_results: {}, start_date: {} } } },
    { name: 'tavily-crawl', inputSchema: { properties: { url: {}, limit: {}, select_paths: {}, max_depth: {}, max_breadth: {}, allow_external: {}, extract_depth: {}, format: {} } } },
  ];
  const client = { callTool: async (req) => { calls.push(req); return text(JSON.stringify({ results: [] })); }, close() {} };
  const p = createTavilyMcpProvider({ connectImpl: async () => ({ client, byName: new Map(tools.map((t) => [t.name.replace(/_/g, '-'), t])) }) });
  await p.search('acme breach', { startDate: '2023-12-12', includeDomains: ['acme.com'] });
  assert.equal(calls[0].name, 'tavily_search');
  assert.deepEqual(calls[0].arguments, { query: 'acme breach', max_results: 6, start_date: '2023-12-12' }); // include_domains is not in this tool's schema
  await p.crawl('acme.com', { limit: 4, selectPaths: ['/security.*'] });
  assert.equal(calls[1].name, 'tavily-crawl');
  assert.equal('instructions' in calls[1].arguments, false); // instructions would turn whole pages into excerpts
  assert.deepEqual(calls[1].arguments.select_paths, ['/security.*']);
  await assert.rejects(p.map('acme.com'), /does not offer tavily-map/);
});

test('provider falls back to REST when the MCP server cannot be reached', async () => {
  const fallback = { transport: 'rest', search: async () => [{ url: 'https://acme.com/', title: 'via rest', content: '' }], map: async () => ['https://acme.com/a'] };
  let attempts = 0;
  const p = createTavilyMcpProvider({ connectImpl: async () => { attempts++; throw new Error('ECONNREFUSED'); }, fallback });
  assert.equal(p.transport, 'mcp');
  assert.equal((await p.search('q'))[0].title, 'via rest');
  assert.deepEqual(await p.map('acme.com'), ['https://acme.com/a']);
  assert.equal(attempts, 1); // it does not keep retrying a dead server
  assert.equal(p.transport, 'rest');
  await assert.rejects(createTavilyMcpProvider({ connectImpl: async () => { throw new Error('ECONNREFUSED'); } }).search('q'), /ECONNREFUSED/);
});
