// Redirect resolution and known-path probe (PRD §6.1). Plain HEAD requests; never follows a
// redirect to a non-public host.
import { hostOf, isOnDomain, isPublicUrl, registrable } from './domain.mjs';

const UA = 'cite-before-act/2.0 (redirect check)';
export const PROBE_PATHS = ['/security', '/trust', '/compliance', '/privacy', '/legal', '/subprocessors'];

async function head(url, { fetchImpl, timeoutMs, signal }) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('timed out')), timeoutMs);
  const onAbort = () => ac.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    return await fetchImpl(url, { method: 'HEAD', redirect: 'manual', headers: { 'user-agent': UA }, signal: ac.signal });
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}

const isRedirect = (res) => res.status >= 300 && res.status < 400 && res.headers.get('location');

/**
 * HEAD the domain with manual redirects, up to 5 hops.
 * @returns {Promise<{domain: string|null, hops: string[]}>} domain is set only when the site lands on a different registrable domain
 */
export async function resolveRedirect(domain, { fetchImpl = fetch, timeoutMs = 5000, signal, allowExample = false } = {}) {
  let url = `https://${domain}/`;
  const hops = [];
  for (let i = 0; i < 5; i++) {
    const res = await head(url, { fetchImpl, timeoutMs, signal });
    if (!isRedirect(res)) break;
    const next = new URL(res.headers.get('location'), url).toString();
    if (!isPublicUrl(next, { allowExample })) return { domain: null, hops };
    hops.push(next);
    url = next;
  }
  const finalHost = hostOf(url);
  if (!finalHost || registrable(finalHost) === registrable(domain)) return { domain: null, hops };
  return { domain: finalHost, hops };
}

/**
 * HEAD a fixed list of trust-document paths. Keeps URLs that answer 200 and are not the home page.
 * @returns {Promise<{ok: boolean, urls: string[], error?: string}>}
 */
export async function probePaths(domain, { fetchImpl = fetch, timeoutMs = 5000, signal, allowExample = false } = {}) {
  let failures = 0;
  const follow = async (start) => {
    let url = start;
    try {
      for (let i = 0; i <= 4; i++) {
        const res = await head(url, { fetchImpl, timeoutMs, signal });
        if (isRedirect(res)) {
          if (i === 4) return null;
          const next = new URL(res.headers.get('location'), url).toString();
          if (!isPublicUrl(next, { allowExample }) || !isOnDomain(hostOf(next), domain)) return null;
          url = next;
          continue;
        }
        return res.status === 200 ? url : null;
      }
    } catch { failures++; }
    return null;
  };
  const nonsense = `/cba-probe-${Math.random().toString(36).slice(2, 10)}`;
  const results = await Promise.all([nonsense, ...PROBE_PATHS].map((p) => follow(`https://${domain}${p}`)));
  if (failures === results.length) return { ok: false, urls: [], error: 'no probe request completed' };
  if (results[0]) return { ok: true, urls: [] }; // the site answers 200 to anything: its answers prove nothing
  const urls = [...new Set(results.slice(1).filter((u) => {
    if (!u) return false;
    try { return new URL(u).pathname.replace(/\/+$/, '') !== ''; } catch { return false; }
  }))];
  return { ok: true, urls };
}
