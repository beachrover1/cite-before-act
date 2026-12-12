// §5.1: evidence tiers are assigned by code from the source type. The model never chooses a tier.
import { hostOf, isOnDomain } from './domain.mjs';

const T1_HOSTS = ['ftc.gov', 'sec.gov', 'justice.gov', 'hhs.gov', 'oag.ca.gov', 'ico.org.uk', 'cnil.fr', 'edpb.europa.eu', 'dataprotection.ie',
  'autoriteitpersoonsgegevens.nl', 'garanteprivacy.it', 'aepd.es', 'oaic.gov.au', 'priv.gc.ca', 'pdpc.gov.sg', 'courtlistener.com', 'pacer.uscourts.gov',
  'uscourts.gov', 'iafcertsearch.org', 'europa.eu', 'bfdi.bund.de', 'datatilsynet.no', 'imy.se'];
const T1_SUFFIX = ['.gov', '.gov.uk', '.gouv.fr', '.gov.au', '.gc.ca', '.europa.eu', '.uscourts.gov'];
const T4_HOSTS = ['reuters.com', 'bloomberg.com', 'wsj.com', 'nytimes.com', 'ft.com', 'apnews.com', 'bbc.com', 'bbc.co.uk', 'theguardian.com',
  'washingtonpost.com', 'cnbc.com', 'forbes.com', 'theverge.com', 'techcrunch.com', 'wired.com', 'arstechnica.com', 'zdnet.com', 'theregister.com',
  'bleepingcomputer.com', 'therecord.media', 'krebsonsecurity.com', 'securityweek.com', 'darkreading.com', 'thehackernews.com', 'cyberscoop.com',
  'techtarget.com', 'infosecurity-magazine.com', 'scmagazine.com', 'scworld.com', 'axios.com', 'politico.com', 'politico.eu', 'theinformation.com'];
const IGNORED_HOSTS = ['reddit.com', 'x.com', 'twitter.com', 'facebook.com', 'linkedin.com', 'medium.com', 'news.ycombinator.com', 'quora.com',
  'substack.com', 'youtube.com', 'tiktok.com', 'blogspot.com', 'wordpress.com', 'tumblr.com', 'threads.net', 'mastodon.social', 'discord.com',
  'stackexchange.com', 'stackoverflow.com', 'glassdoor.com', 'trustpilot.com', 'g2.com', 'capterra.com'];
const TRUST_PORTALS = ['trust.page', 'vanta.com', 'drata.com', 'safebase.io', 'safebase.us', 'trustcenter.io', 'conveyor.com', 'secureframe.com',
  'whistic.com', 'trustarc.com', 'onetrust.com', 'sprinto.com', 'scytale.ai'];

const FORMAL_CATEGORIES = [
  ['subprocessors', /sub-?processor/],
  ['dpa', /\bdpa\b|data-processing|data_processing|dataprocessing/],
  ['incident', /incident|postmortem|post-mortem|security-notice|security-update|breach/],
  ['status', /^status\.|\/status\b|uptime/],
  ['ai', /\bai\b|ai-|-ai|machine-learning|model-training|responsible-ai/],
  ['trust', /trust|compliance|certif/],
  ['security', /security|secure|vulnerab|bug-bounty/],
  ['privacy', /privacy|gdpr|ccpa|cookie|data-protection/],
  ['terms', /terms|tos\b|msa\b|agreement|legal|eula|sla\b|policy|policies/],
  ['docs', /^docs\.|\/docs\b|help|support/],
];
const MARKETING = /blog|press|news|customers|case-stud|pricing|product|features|solutions|about|careers|webinar|events|resources/;

const ARTICLE_SECTION = /\/(blog|resources|guides|press|news|newsroom|customers|case-studies|webinars?|events|learn)\//;

const onAny = (host, list) => list.some((d) => isOnDomain(host, d));

/**
 * @returns {{tier: 'T1'|'T2'|'T3'|'T4'|null, category: string, ignored: boolean, source_type: string}}
 */
export function classifySource(url, { vendorDomains = [], vendorName = '', extra = {} } = {}) {
  const host = hostOf(url);
  let path = '/';
  try { path = new URL(url).pathname.toLowerCase(); } catch { /* keep default */ }
  const hay = `${host}${path}`;
  if (extra[host]) return { ignored: false, ...extra[host] };

  if (vendorDomains.some((d) => isOnDomain(host, d))) {
    const sub = vendorDomains.reduce((acc, d) => (isOnDomain(host, d) ? host.slice(0, Math.max(0, host.length - d.length)) : acc), '');
    const probe = `${sub}${path}`;
    // Articles and guides are marketing even when their title mentions compliance or security.
    const article = ARTICLE_SECTION.test(path);
    for (const [category, re] of FORMAL_CATEGORIES) {
      if (article && category !== 'incident') continue;
      if (re.test(probe)) {
        // Vendor incident posts are authoritative for the fact that an incident happened (FR-6).
        if (category === 'incident') return { tier: 'T1', category, ignored: false, source_type: 'Vendor incident disclosure' };
        return { tier: 'T2', category, ignored: false, source_type: 'Vendor formal documentation' };
      }
    }
    if (path === '/' || MARKETING.test(probe)) return { tier: 'T3', category: 'marketing', ignored: false, source_type: 'Vendor marketing' };
    return { tier: 'T3', category: 'marketing', ignored: false, source_type: 'Vendor marketing' };
  }
  if (onAny(host, TRUST_PORTALS)) {
    const slug = vendorName.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const matches = slug && hay.replace(/[^a-z0-9]+/g, '').includes(slug);
    return matches
      ? { tier: 'T2', category: 'trust', ignored: false, source_type: 'Hosted trust portal' }
      : { tier: null, category: 'other', ignored: true, source_type: 'Trust portal for another company' };
  }
  if (onAny(host, T1_HOSTS) || T1_SUFFIX.some((s) => host.endsWith(s))) {
    return { tier: 'T1', category: /court|pacer/.test(host) ? 'court' : 'regulator', ignored: false, source_type: 'Regulator or court record' };
  }
  if (onAny(host, T4_HOSTS)) return { tier: 'T4', category: 'news', ignored: false, source_type: 'Established reporting' };
  if (onAny(host, IGNORED_HOSTS)) return { tier: null, category: 'social', ignored: true, source_type: 'Forum or social post (ignored)' };
  return { tier: null, category: 'other', ignored: true, source_type: 'Unrecognised third-party source (ignored)' };
}

/** Priority of a vendor URL for extraction (FR-3). Higher is better; 0 means skip. */
export function extractionPriority(cls) {
  const order = { trust: 100, security: 95, privacy: 90, dpa: 88, subprocessors: 86, ai: 84, terms: 80, incident: 78, status: 60, docs: 30, regulator: 75, court: 74, news: 70 };
  if (cls.ignored) return 0;
  if (cls.tier === 'T3') return 5;
  return order[cls.category] ?? 10;
}
