import React from 'react';
import { Icon, STATUS, TIER, StatusChip, statusColor, PILLAR_SHORT, host, fmtTime } from '../meta.jsx';

const FILTERABLE = ['VERIFIED', 'NO_SIGNAL_FOUND', 'SELF_ATTESTED', 'GATED', 'NOT_FOUND', 'RISK_FLAG'];

function Source({ f, url, tier, retrieved, hash, updated, onView, quote, viewable }) {
  return (
    <div className="source">
      <a href={url} target="_blank" rel="noreferrer noopener" className="source-link" title={`Retrieved ${fmtTime(retrieved)} · tier ${tier} ${TIER[tier]?.label || ''} · sha256 ${hash}`}>
        <span className="tier" style={{ '--c': TIER[tier]?.color || 'var(--none)' }}>{tier}</span>
        <span className="mono">{host(url)}{(() => { try { const p = new URL(url).pathname; return p === '/' ? '' : p; } catch { return ''; } })()}</span>
        <Icon name="ext" size={12} />
      </a>
      <span className="source-meta">retrieved {fmtTime(retrieved)}{updated ? ` · page dated ${updated}` : ''}</span>
      {viewable && <button type="button" className="link" onClick={() => onView(url, quote, `${f.check_id} · ${f.title}`)}><Icon name="eye" size={14} />View match in captured page</button>}
    </div>
  );
}

function Finding({ f, report, focus, onView, onAttest }) {
  const attests = (report?.reviews || []).filter((r) => r.type === 'attest' && r.check_id === f.check_id);
  const canAttest = report && ['GATED', 'NOT_FOUND', 'SELF_ATTESTED'].includes(f.status);
  return (
    <article id={`check-${f.check_id}`} className={`finding ${focus === f.check_id ? 'focus' : ''} ${f.status === 'PENDING' ? 'pending' : ''}`} style={{ '--edge': statusColor(f) }}>
      <header>
        <span className="fid mono">{f.check_id}</span>
        <h4>{f.title}</h4>
        <div className="fchips">
          <StatusChip finding={f} />
          {f.repaired && <span className="chip chip-quiet" title="The first citation failed the gate; the corrected one passed."><Icon name="wrench" size={12} />repaired</span>}
          {attests.length > 0 && <span className="chip chip-quiet" title="Reviewer recorded evidence obtained offline. The computed score is unchanged."><Icon name="pen" size={12} />user attested</span>}
          <span className={`weight w-${f.weight_class}`}>{f.weight_class}</span>
        </div>
      </header>

      {f.status === 'PENDING' && <div className="skeleton-lines"><i /><i /></div>}
      {f.claim && <p className="claim">{f.claim}{f.language && <span className="tag" title="Quote kept in the original language; claim translated. Flagged for reviewer attention.">source language: {f.language}</span>}</p>}
      {f.evidence_quote && (
        <>
          <blockquote>{f.evidence_quote}</blockquote>
          <Source f={f} url={f.source_url} tier={f.evidence_tier} retrieved={f.retrieved_at} hash={f.content_hash} updated={f.source_last_updated} quote={f.evidence_quote} onView={onView} viewable={!!report} />
        </>
      )}
      {f.contradiction && (
        <div className="contra">
          <p className="sub-label"><Icon name="alert" size={13} style={{ color: 'var(--serious)' }} />{f.contradiction.kind === 'qualified' ? 'Differs in scope from another captured page (both can be true; ask the vendor)' : 'Contradicted by another captured page'}{f.contradiction.more_recent && <> · more recent: <span className="mono">{host(f.contradiction.more_recent)}{new URL(f.contradiction.more_recent).pathname}</span></>}</p>
          <blockquote>{f.contradiction.evidence_quote}</blockquote>
          <Source f={f} url={f.contradiction.source_url} tier={f.contradiction.evidence_tier} retrieved={f.contradiction.retrieved_at} hash={f.contradiction.content_hash} updated={f.contradiction.source_last_updated} quote={f.contradiction.evidence_quote} onView={onView} viewable={!!report} />
        </div>
      )}
      {f.support_check && <p className="support" title="A separate model call that saw only the check, the claim and the quote. It can err and never overrides the string-match gate."><span className="tag">model-based</span>Claim support: <b>{f.support_check.replaceAll('_', ' ').toLowerCase()}</b></p>}
      {f.reason && <p className="reason">{f.reason}{f.manual_review_url && <> · <a href={f.manual_review_url} target="_blank" rel="noreferrer noopener">open for manual review<Icon name="ext" size={11} /></a></>}{f.request_url && f.status === 'GATED' && <> · <a href={f.request_url} target="_blank" rel="noreferrer noopener">request link<Icon name="ext" size={11} /></a></>}</p>}
      {f.discarded_citation && (
        <div className="discarded">
          <p className="sub-label"><Icon name="trash" size={13} style={{ color: 'var(--crit)' }} />Discarded citation · failed the {f.discarded_citation.step} step · counted as a model error, not against the vendor</p>
          {f.discarded_citation.evidence_quote && <blockquote>{f.discarded_citation.evidence_quote}</blockquote>}
          {f.discarded_citation.source_url && <p className="mono muted">{f.discarded_citation.source_url}</p>}
        </div>
      )}
      {f.search_evidence && (
        <div className="searched">
          <p className="sub-label"><Icon name="search" size={13} style={{ color: 'var(--info)' }} />{f.status === 'NO_SIGNAL_FOUND' ? 'No public record found in these searches' : 'Searches run'} · {f.search_evidence.window.from} to {f.search_evidence.window.to} · {f.search_evidence.result_count} result{f.search_evidence.result_count === 1 ? '' : 's'}, {f.search_evidence.matched_count} matching this vendor</p>
          {f.search_evidence.queries.map((q) => <code key={q}>{q}</code>)}
        </div>
      )}
      {(f.context || []).map((c) => (
        <div key={c.source_url} className="context">
          <p className="sub-label">Context only · dated {c.incident_date}, outside the 36-month window · no effect on score or verdict</p>
          <blockquote>{c.evidence_quote}</blockquote>
          <Source f={f} url={c.source_url} tier={c.evidence_tier} retrieved={c.retrieved_at} hash={c.content_hash} quote={c.evidence_quote} onView={onView} viewable={!!report} />
        </div>
      ))}
      {(f.dropped_sources || []).map((d) => <p key={d.url} className="reason">Dropped: <span className="mono">{host(d.url)}</span> · {d.reason}</p>)}
      {attests.map((a) => <p key={a.at} className="attest"><Icon name="pen" size={13} /><span><b>User attested</b> by {a.reviewer} on {fmtTime(a.at)}: {a.note} <em>Does not change the computed score.</em></span></p>)}
      {canAttest && <button type="button" className="link" onClick={() => onAttest(f)}><Icon name="pen" size={14} />Record evidence obtained offline</button>}
    </article>
  );
}

export default function Checklist({ findings, report, filters, setFilters, focus, pillars, onView, onAttest }) {
  const counts = Object.fromEntries(FILTERABLE.map((s) => [s, findings.filter((f) => f.status === s).length]));
  const shown = findings.filter((f) => (filters.pillar === 'all' || f.pillar === filters.pillar) && (filters.status.size === 0 || filters.status.has(f.status)));
  const toggle = (s) => setFilters((f) => { const n = new Set(f.status); if (n.has(s)) n.delete(s); else n.add(s); return { ...f, status: n }; });
  return (
    <section className="checklist">
      <div className="section-head"><div><p className="eyebrow">Required checklist</p><h2>Findings and evidence</h2></div><span className="muted">{shown.length} of {findings.length} shown</span></div>
      <div className="filters">
        <div className="segmented" role="group" aria-label="Filter by pillar">
          {[['all', 'All pillars'], ...Object.entries(PILLAR_SHORT)].map(([k, l]) => <button key={k} type="button" className={filters.pillar === k ? 'on' : ''} aria-pressed={filters.pillar === k} onClick={() => setFilters((f) => ({ ...f, pillar: k }))}>{l}</button>)}
        </div>
        <div className="status-filters" role="group" aria-label="Filter by status">
          {FILTERABLE.filter((s) => counts[s] > 0).map((s) => (
            <button key={s} type="button" className={`chip chip-btn ${filters.status.has(s) ? 'on' : ''}`} aria-pressed={filters.status.has(s)} onClick={() => toggle(s)}>
              <Icon name={STATUS[s].icon} size={13} style={{ color: STATUS[s].color }} />{STATUS[s].label}<b>{counts[s]}</b>
            </button>
          ))}
          {filters.status.size > 0 && <button type="button" className="link" onClick={() => setFilters((f) => ({ ...f, status: new Set() }))}>Clear</button>}
        </div>
      </div>
      {Object.entries(pillars).map(([pid, pname]) => {
        const list = shown.filter((f) => f.pillar === pid);
        if (!list.length) return null;
        return (
          <div key={pid} className="pillar">
            <h3>{pname}</h3>
            <div className="findings">{list.map((f) => <Finding key={f.check_id} f={f} report={report} focus={focus} onView={onView} onAttest={onAttest} />)}</div>
          </div>
        );
      })}
      {shown.length === 0 && <div className="empty"><p>No checks match these filters.</p></div>}
    </section>
  );
}
