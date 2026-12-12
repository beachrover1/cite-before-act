// Evidence atlas: places named in captured vendor documents (subprocessor locations, data regions,
// headquarters) and the jurisdictions of regulator sources. Every node carries the verbatim line
// it was read from, so the map is as quote-backed as the checklist.
import { hostOf } from './domain.mjs';

// [name, lat, lon, country, ...aliases]
const PLACES = [
  ['United States', 39.8, -98.6, 'US', 'USA', 'U.S.', 'United States of America'], ['Canada', 56.1, -106.3, 'CA'], ['Mexico', 23.6, -102.5, 'MX'], ['Brazil', -14.2, -51.9, 'BR'],
  ['Argentina', -38.4, -63.6, 'AR'], ['Chile', -35.7, -71.5, 'CL'], ['Colombia', 4.6, -74.1, 'CO'], ['United Kingdom', 54.0, -2.5, 'GB', 'UK', 'U.K.', 'Great Britain'],
  ['Ireland', 53.2, -8.0, 'IE'], ['France', 46.6, 2.3, 'FR'], ['Germany', 51.2, 10.4, 'DE'], ['Netherlands', 52.2, 5.3, 'NL', 'The Netherlands'], ['Belgium', 50.6, 4.6, 'BE'],
  ['Spain', 40.2, -3.6, 'ES'], ['Portugal', 39.6, -8.0, 'PT'], ['Italy', 42.8, 12.6, 'IT'], ['Switzerland', 46.8, 8.2, 'CH'], ['Austria', 47.6, 14.1, 'AT'],
  ['Sweden', 62.0, 15.0, 'SE'], ['Norway', 61.0, 9.0, 'NO'], ['Denmark', 56.0, 9.5, 'DK'], ['Finland', 64.0, 26.0, 'FI'], ['Poland', 52.1, 19.4, 'PL'],
  ['Czech Republic', 49.8, 15.5, 'CZ', 'Czechia'], ['Romania', 45.9, 25.0, 'RO'], ['Estonia', 58.7, 25.5, 'EE'], ['Ukraine', 49.0, 31.4, 'UA'], ['Israel', 31.4, 35.0, 'IL'],
  ['United Arab Emirates', 24.0, 54.0, 'AE', 'UAE'], ['Saudi Arabia', 24.0, 45.0, 'SA'], ['South Africa', -29.0, 24.0, 'ZA'], ['Nigeria', 9.1, 8.7, 'NG'], ['Kenya', 0.2, 37.9, 'KE'],
  ['India', 21.1, 78.9, 'IN'], ['Singapore', 1.35, 103.8, 'SG'], ['Japan', 36.2, 138.2, 'JP'], ['South Korea', 36.5, 127.9, 'KR', 'Republic of Korea'], ['China', 35.0, 104.0, 'CN'],
  ['Hong Kong', 22.3, 114.2, 'HK'], ['Taiwan', 23.7, 121.0, 'TW'], ['Philippines', 12.9, 121.8, 'PH'], ['Indonesia', -2.5, 118.0, 'ID'], ['Australia', -25.3, 133.8, 'AU'],
  ['New Zealand', -41.5, 172.8, 'NZ'], ['Dublin', 53.35, -6.26, 'IE'], ['London', 51.5, -0.12, 'GB'], ['Frankfurt', 50.11, 8.68, 'DE'], ['Berlin', 52.52, 13.4, 'DE'],
  ['Amsterdam', 52.37, 4.9, 'NL'], ['Paris', 48.86, 2.35, 'FR'], ['Stockholm', 59.33, 18.07, 'SE'], ['Zurich', 47.37, 8.54, 'CH'], ['Tallinn', 59.44, 24.75, 'EE'],
  ['San Francisco', 37.77, -122.42, 'US'], ['New York', 40.71, -74.0, 'US'], ['Seattle', 47.6, -122.33, 'US'], ['Austin', 30.27, -97.74, 'US'], ['Boston', 42.36, -71.06, 'US'],
  ['Virginia', 38.0, -78.5, 'US', 'N. Virginia', 'Northern Virginia'], ['Oregon', 44.0, -120.5, 'US'], ['Ohio', 40.3, -82.8, 'US'], ['California', 36.8, -119.4, 'US'], ['Iowa', 42.0, -93.5, 'US'],
  ['Delaware', 39.0, -75.5, 'US'], ['Toronto', 43.65, -79.38, 'CA'], ['Montreal', 45.5, -73.57, 'CA'], ['Sao Paulo', -23.55, -46.63, 'BR', 'São Paulo'], ['Mumbai', 19.08, 72.88, 'IN'],
  ['Bangalore', 12.97, 77.59, 'IN', 'Bengaluru'], ['Tokyo', 35.68, 139.69, 'JP'], ['Sydney', -33.87, 151.21, 'AU'], ['Tel Aviv', 32.08, 34.78, 'IL'], ['Manila', 14.6, 120.98, 'PH'],
  ['Lisbon', 38.72, -9.14, 'PT'], ['Warsaw', 52.23, 21.01, 'PL'], ['Bucharest', 44.43, 26.1, 'RO'], ['Kyiv', 50.45, 30.52, 'UA'], ['Seoul', 37.57, 126.98, 'KR'],
];
const REGULATOR_GEO = { 'ico.org.uk': 'United Kingdom', 'cnil.fr': 'France', 'dataprotection.ie': 'Ireland', 'ftc.gov': 'United States', 'sec.gov': 'United States',
  'justice.gov': 'United States', 'oag.ca.gov': 'California', 'edpb.europa.eu': 'Belgium', 'garanteprivacy.it': 'Italy', 'aepd.es': 'Spain', 'oaic.gov.au': 'Australia',
  'priv.gc.ca': 'Canada', 'pdpc.gov.sg': 'Singapore', 'courtlistener.com': 'United States', 'autoriteitpersoonsgegevens.nl': 'Netherlands' };

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FIRST_CITY = PLACES.findIndex((p) => p[0] === 'Dublin');
const MATCHERS = PLACES.map(([name, lat, lon, country, ...aliases], i) => ({
  name, lat, lon, country, isCountry: i < FIRST_CITY,
  re: new RegExp(`(?<![A-Za-z])(?:${[name, ...aliases].map(esc).join('|')})(?![A-Za-z])`),
}));
const byName = Object.fromEntries(MATCHERS.map((m) => [m.name, m]));

const HQ_RE = /headquarter|registered office|registered address|principal place of business|incorporated in|company registered in|offices? (?:is |are )?(?:located )?(?:in|at)/i;
const DATA_RE = /host|data cent|region|stored|storage|process|resid|server|infrastructure|located/i;

export function extractGeo(records, { extraSources = {} } = {}) {
  const nodes = new Map();
  const add = (place, role, rec, snippet, label) => {
    const key = `${place.name}|${role}`;
    const n = nodes.get(key) || { id: key, place: place.name, country: place.country, isCountry: place.isCountry, lat: place.lat, lon: place.lon, role, mentions: [] };
    if (n.mentions.length < 6 && !n.mentions.some((m) => m.snippet === snippet)) n.mentions.push({ url: rec.url, snippet, label: label || null, tier: rec.tier });
    nodes.set(key, n);
  };
  for (const rec of records) {
    if (!rec.vendor && !rec.entity_match?.match) continue;
    const host = hostOf(rec.url);
    const hint = extraSources[host]?.geo || REGULATOR_GEO[Object.keys(REGULATOR_GEO).find((d) => host === d || host.endsWith('.' + d))];
    if (hint && byName[hint] && (rec.category === 'regulator' || rec.category === 'court' || rec.category === 'news')) {
      add(byName[hint], rec.category === 'news' ? 'press' : 'authority', rec, rec.title || host, host);
      continue;
    }
    if (rec.vendor !== true) continue;
    for (const line of rec.text.split(/\r?\n/)) {
      const t = line.trim();
      if (t.length < 4 || t.length > 320) continue;
      for (const m of MATCHERS) {
        if (!m.re.test(t)) continue;
        const snippet = t.slice(0, 200);
        if (HQ_RE.test(t)) add(m, 'hq', rec, snippet);
        else if (rec.category === 'subprocessors') add(m, 'subprocessor', rec, snippet, t.split(/\s*[|—–:\t]\s*|\s+-\s+/)[0].replace(/^[-*•\d.\s]+/, '').slice(0, 40));
        else if (DATA_RE.test(t)) add(m, 'data', rec, snippet);
      }
    }
  }
  const list = [...nodes.values()];
  // Prefer the most specific HQ (a city beats its country).
  const hqs = list.filter((n) => n.role === 'hq');
  const hq = hqs.find((n) => !n.isCountry) || hqs[0] || null;
  const out = list.filter((n) => n.role !== 'hq' || n === hq);
  return { nodes: out, hq: hq ? hq.id : null };
}
