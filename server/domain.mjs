// Domain normalisation and public-URL validation (PRD §4). Nothing here touches the network.
const RESERVED_TLDS = new Set(['local', 'localhost', 'internal', 'lan', 'home', 'corp', 'test', 'example', 'invalid', 'onion', 'intranet', 'private']);
const TWO_LEVEL = new Set(['co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'gov.au', 'co.nz', 'co.jp', 'co.kr', 'co.in', 'com.br', 'com.mx',
  'com.sg', 'com.cn', 'com.hk', 'com.tw', 'co.za', 'com.tr', 'com.ar', 'co.il', 'gouv.fr', 'gc.ca']);
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Host of a URL, lower-cased, without a leading "www.". Empty string when the URL does not parse. */
export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, ''); } catch { return ''; }
}

export function isOnDomain(host, domain) {
  return Boolean(host && domain) && (host === domain || host.endsWith(`.${domain}`));
}

/** Registrable domain, by a short list of two-level public suffixes. Good enough to tell a.com from b.com. */
export function registrable(host) {
  const parts = String(host).toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const last2 = parts.slice(-2).join('.');
  return TWO_LEVEL.has(last2) ? parts.slice(-3).join('.') : last2;
}

function hostProblem(host, { allowExample = false } = {}) {
  if (!host) return 'Enter a domain such as acme.com';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.includes('[')) return 'IP addresses are not accepted; enter a public domain';
  if (host === 'localhost') return 'localhost is not a public domain';
  const labels = host.split('.');
  if (labels.length < 2) return 'Enter a full domain such as acme.com';
  if (host.length > 253 || !labels.every((l) => LABEL.test(l))) return 'The domain contains invalid characters';
  const tld = labels[labels.length - 1];
  if (/^\d+$/.test(tld)) return 'The domain contains invalid characters';
  if (RESERVED_TLDS.has(tld) && !(allowExample && tld === 'example')) return `.${tld} is a reserved name, not a public domain`;
  return null;
}

/** @returns {{ok: true, domain: string} | {ok: false, error: string}} */
export function normalizeDomain(raw, opts = {}) {
  let s = String(raw ?? '').trim().toLowerCase();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0];
  if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1);
  s = s.replace(/:\d*$/, '').replace(/\.+$/, '').replace(/^www\./, '');
  const error = hostProblem(s, opts);
  return error ? { ok: false, error } : { ok: true, domain: s };
}

/** Only public http(s) URLs enter the session log. */
export function isPublicUrl(url, opts = {}) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  return hostProblem(u.hostname.toLowerCase().replace(/\.+$/, ''), opts) === null;
}

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Intake validation (PRD §4).
 * @returns {{ok: boolean, errors: Record<string, string>, input?: object}}
 */
export function validateIntake(body = {}, opts = {}) {
  const errors = {};
  const name = clean(body.name);
  if (name.length < 2 || name.length > 80) errors.name = 'Enter the vendor name (2 to 80 characters)';
  const primary = normalizeDomain(body.domain, opts);
  if (!primary.ok) errors.domain = primary.error;
  const rawExtra = Array.isArray(body.extraDomains) ? body.extraDomains : String(body.extraDomains ?? '').split(/[,\s]+/);
  const extra = [];
  for (const r of rawExtra.map(clean).filter(Boolean)) {
    const d = normalizeDomain(r, opts);
    if (!d.ok) { errors.extraDomains = `${r}: ${d.error}`; break; }
    if (d.domain !== primary.domain && !extra.includes(d.domain)) extra.push(d.domain);
  }
  if (!errors.extraDomains && extra.length > 3) errors.extraDomains = 'At most three additional domains';
  if (Object.keys(errors).length) return { ok: false, errors };
  const p = body.profile || {};
  const sensitivity = ['none', 'internal', 'personal', 'regulated'].includes(p.sensitivity) ? p.sensitivity : 'personal';
  const products = (Array.isArray(body.products) ? body.products : []).map(clean).filter(Boolean).map((x) => x.slice(0, 60)).slice(0, 5);
  const legalName = clean(body.legalName).slice(0, 120) || null;
  return {
    ok: true, errors,
    input: { name, domain: primary.domain, extraDomains: extra, profile: { sensitivity, aiVendor: Boolean(p.aiVendor) }, products, legalName },
  };
}
