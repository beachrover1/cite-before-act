// Section-aware selection of page text sent to the model (PRD §5.6: 9,000 characters per page).
// Sections are kept verbatim and in page order, so any quote the model copies is still an exact
// substring of the stored page.
import { CHECKS } from './config.mjs';

const ALL_KEYWORDS = [...new Set(CHECKS.flatMap((c) => c.keywords))];
const SEP = '\n\n[…]\n\n';

function splitSections(text) {
  const blocks = text.split(/\n{2,}/);
  const sections = [];
  let cur = [];
  for (const b of blocks) {
    if (/^\s*#{1,6}\s/.test(b) && cur.length) { sections.push(cur.join('\n\n')); cur = []; }
    cur.push(b);
    if (cur.join('\n\n').length > 1500) { sections.push(cur.join('\n\n')); cur = []; }
  }
  if (cur.length) sections.push(cur.join('\n\n'));
  return sections;
}

export function sectionScore(section, keywords = ALL_KEYWORDS) {
  const hay = ` ${section.toLowerCase()} `;
  let score = 0;
  for (const k of keywords) {
    let at = hay.indexOf(k);
    let n = 0;
    while (at !== -1 && n < 5) { n++; at = hay.indexOf(k, at + k.length); }
    score += n;
  }
  return score;
}

/** Cut a page to `maxChars`, keeping the opening section and then the sections most relevant to the checks. */
export function selectText(text, maxChars, keywords = ALL_KEYWORDS) {
  const src = String(text ?? '');
  if (src.length <= maxChars) return src;
  const sections = splitSections(src).map((s, i) => ({ i, s: s.length > maxChars ? s.slice(0, maxChars) : s }));
  const ranked = sections.map((x) => ({ ...x, score: x.i === 0 ? Infinity : sectionScore(x.s, keywords) / Math.sqrt(Math.max(200, x.s.length)) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const keep = [];
  let used = 0;
  for (const x of ranked) {
    const cost = x.s.length + SEP.length;
    if (used + cost > maxChars) continue;
    keep.push(x); used += cost;
  }
  if (!keep.length) return src.slice(0, maxChars);
  keep.sort((a, b) => a.i - b.i);
  let out = '';
  keep.forEach((x, n) => { out += (n === 0 ? '' : keep[n - 1].i === x.i - 1 ? '\n\n' : SEP) + x.s; });
  return out;
}
