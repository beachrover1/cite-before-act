import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuditStream, trailFromReport } from '../useAudit.js';
import Globe from './Globe.jsx';
import { Brand } from './Home.jsx';
import Stream from './Stream.jsx';
import Checklist from './Checklist.jsx';
import Summary from './Summary.jsx';
import { EvidenceDrawer, ReviewDialog } from './Dialogs.jsx';
import { ScoreGauge, CoverageRing, CheckMatrix, ContributionBars, EvidenceFunnel, StageBudgets, IncidentTimeline, VerdictLadder, TierMix } from './charts.jsx';
import { Icon, VERDICT, ROLE, STATUS, host, fmtMs, fmtTime } from '../meta.jsx';

const trails = new Map(); // reportId -> live stream entries, so the trail survives the switch from live to saved

function Seal({ verdict, live }) {
  const v = verdict ? VERDICT[verdict] : null;
  return (
    <div className={`seal ${v ? 'seal-set' : ''} ${live ? 'seal-live' : ''}`} style={{ '--seal': v ? v.color : 'var(--ink-4)' }} aria-hidden="true">
      <svg viewBox="0 0 120 120">
        <defs><path id="seal-arc" d="M60 60m-45 0a45 45 0 1 1 90 0a45 45 0 1 1-90 0" /></defs>
        <circle cx="60" cy="60" r="57" fill="none" stroke="var(--seal)" strokeWidth="1.2" />
        <circle cx="60" cy="60" r="52" fill="none" stroke="var(--seal)" strokeWidth="0.6" strokeDasharray="1.6 2.6" className="seal-dash" />
        <text className="seal-text"><textPath href="#seal-arc" startOffset="0">COMPUTED BY RULE · NOT BY MODEL · CITE BEFORE ACT ·</textPath></text>
        <circle cx="60" cy="60" r="31" fill="var(--surface-2)" stroke="var(--seal)" strokeWidth="1.2" />
      </svg>
      <span className="seal-icon">{v ? <Icon name={v.icon} size={30} /> : <span className="spinner" />}</span>
    </div>
  );
}

export default function AuditView({ config, auditId, reportId: initialReportId, go }) {
  const live = useAuditStream(auditId);
  const [report, setReport] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [activeNode, setActiveNode] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [review, setReview] = useState(null);
  const [filters, setFilters] = useState({ pillar: 'all', status: new Set() });
  const [focus, setFocus] = useState(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(0);
  const listRef = useRef(null);
  const reportId = initialReportId || live.reportId;

  useEffect(() => {
    if (!reportId) return;
    if (live.reportId) trails.set(live.reportId, live.entries);
    api.report(reportId).then(setReport).catch((e) => setLoadError(e.status === 404 ? 'That report does not exist.' : 'The report could not be loaded.'));
  }, [reportId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!auditId || live.done) return undefined;
    const t0 = performance.now();
    const id = setInterval(() => setNow(performance.now() - t0), 100);
    return () => clearInterval(id);
  }, [auditId, live.done]);

  const running = !!auditId && !report;
  const vendor = report?.vendor || live.vendor;
  const profile = report?.profile || live.profile;
  const mode = report?.mode || live.mode;
  const findings = useMemo(() => report?.findings || config.ruleset.checks.map((c) => live.findings[c.id] || { check_id: c.id, pillar: c.pillar, title: c.title, weight_class: c.weight, status: 'PENDING' }), [report, live.findings, config]);
  const geo = report?.geo || live.geo || { nodes: [], hq: null };
  const entries = report ? (trails.get(report.id) || (auditId ? live.entries : trailFromReport(report))) : live.entries;
  const override = report ? [...(report.reviews || [])].reverse().find((x) => x.type === 'override') : null;
  const verdictKey = report ? report.verdict.computed : null;
  const V = verdictKey ? VERDICT[verdictKey] : null;
  const funnel = report
    ? { urls: report.discovery.urls_seen, pages: report.discovery.pages_stored, proposed: report.gate.accepted + report.gate.repaired + report.gate.discarded, ...report.gate }
    : { urls: live.counts.urls, pages: live.counts.pages, proposed: live.gate.accepted + live.gate.repaired + live.gate.discarded, ...live.gate };
  const stages = report ? report.usage.stages : Object.fromEntries(Object.entries(live.stages).map(([k, s]) => [k, { ms: s.status === 'running' ? Math.max(0, now - s.startedAt) + (s.ms || 0) : s.ms || 0, budget_ms: s.budget_ms, error: s.error }]));
  const settled = findings.filter((f) => f.status !== 'PENDING').length;

  const pick = (id) => {
    setFilters({ pillar: 'all', status: new Set() });
    setFocus(id);
    requestAnimationFrame(() => document.getElementById(`check-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(await api.markdown(report.id)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard unavailable */ }
  };

  if (loadError || (live.error && !report)) {
    return (
      <div className="audit">
        <header className="topbar"><Brand onClick={() => go('#/')} /></header>
        <div className="fatal"><Icon name="alert" size={22} /><p>{loadError || live.error}</p><button className="btn" type="button" onClick={() => go('#/')}>Back to audits</button></div>
      </div>
    );
  }

  // Reports are immutable, so "going back" means a new audit: reopen the form with this vendor filled in.
  const rerun = () => {
    const v = report.vendor;
    try {
      sessionStorage.setItem('cba:prefill', JSON.stringify({
        name: v.name, domain: v.domain, extra: (v.domains || []).filter((d) => d !== v.domain).join(', '),
        sensitivity: report.profile?.sensitivity || 'personal', aiVendor: !!report.profile?.aiVendor, from: report.id,
      }));
    } catch { /* storage unavailable: the form simply opens empty */ }
    go('#/');
  };

  return (
    <div className="audit">
      <header className="topbar">
        <div className="topbar-left">
          <Brand onClick={() => go('#/')} />
          <button type="button" className="btn btn-ghost" onClick={() => go('#/')}><Icon name="back" size={15} />All audits</button>
        </div>
        <div className="topbar-right">
          {mode && <span className={`mode ${mode === 'live' ? 'mode-live' : ''}`}><i />{mode === 'live' ? 'Live' : 'Replay'}</span>}
          {running
            ? <span className="mono clock">{(now / 1000).toFixed(1)} s<small> / 120 s hard stop</small></span>
            : report && <span className="mono muted">{fmtTime(report.created_at)}</span>}
          {report && (
            <div className="actions">
              {report.mode === 'live' && <button type="button" className="btn btn-ghost" onClick={rerun} title="Open the form with this vendor filled in, so you can change the data level or AI setting and audit again"><Icon name="back" size={15} />Run again<span className="hide-sm">&nbsp;with other settings</span></button>}
              <button type="button" className="btn btn-ghost" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={15} />{copied ? 'Copied' : 'Copy'}</button>
              <a className="btn btn-ghost" href={api.exportUrl(report.id, 'md')} download><Icon name="down" size={15} />Markdown</a>
              <a className="btn btn-ghost" href={api.exportUrl(report.id, 'json')} download><Icon name="down" size={15} />JSON</a>
              <button type="button" className="btn" onClick={() => setReview({ type: 'override' })}><Icon name="pen" size={15} />Override<span className="hide-sm">&nbsp;verdict</span></button>
            </div>
          )}
        </div>
      </header>

      <div className="split">
        <aside className="pane pane-left" aria-label="Audit trail">
          <Stream entries={entries} stages={stages} liveStages={live.stages} running={running} progress={live.progress} stage={live.stage} replayed={!!report && !trails.get(report.id) && !auditId} />
        </aside>

        <main className="pane pane-right" ref={listRef}>
          <section className="vhead">
            <div className="vhead-id">
              <p className="eyebrow">{running ? 'Audit in progress' : 'Vendor audit report'}</p>
              <h1>{vendor?.name || '…'}</h1>
              <p className="vhead-meta">
                {vendor?.domains?.map((d) => <span key={d} className="mono">{d}</span>)}
                {profile && <span className="tag">{profile.sensitivity} data</span>}
                {profile?.aiVendor && <span className="tag">AI vendor</span>}
              </p>
            </div>
            <div className="vhead-verdict">
              <Seal verdict={verdictKey} live={running} />
              <div>
                <p className="eyebrow">{override ? 'Computed verdict' : 'Verdict'}</p>
                <p className="verdict-word" style={{ '--v': V ? V.color : 'var(--ink-3)' }}>{V ? V.label : `Checking ${settled}/13`}</p>
                <p className="verdict-blurb">{V ? V.blurb : 'The verdict is computed from the final statuses once every check is settled.'}</p>
              </div>
            </div>
          </section>

          {override && (
            <div className="override-banner" role="status">
              <Icon name="pen" size={16} />
              <div><strong>Reviewer override: {VERDICT[override.verdict].label}</strong> by {override.reviewer} on {fmtTime(override.at)}. The computed verdict above is unchanged.<p>“{override.reason}”</p></div>
            </div>
          )}

          <section className="grid g-top">
            <div className="card card-matrix">
              <h3 className="card-title">Required checklist<span>13 checks, every audit</span></h3>
              <CheckMatrix findings={findings} onPick={pick} />
              <div className="legend legend-status">
                {['VERIFIED', 'NO_SIGNAL_FOUND', 'SELF_ATTESTED', 'GATED', 'NOT_FOUND', 'RISK_FLAG'].map((k) => <span key={k}><Icon name={STATUS[k].icon} size={12} style={{ color: STATUS[k].color }} />{STATUS[k].label}</span>)}
              </div>
            </div>
            <div className="card card-gauges">
              <ScoreGauge score={report?.score} pending={!report} />
              <CoverageRing findings={findings} threshold={config.ruleset.coverageThreshold} pending={!report && settled === 0} />
              {report && <p className={`confidence conf-${report.confidence}`}><i />{report.confidence} confidence{report.confidence === 'low' ? ': a low score with low coverage means little is known, not that risk is low' : ''}</p>}
            </div>
            <div className="card card-ladder">
              <h3 className="card-title">Verdict rules<span>first match wins</span></h3>
              {report ? <VerdictLadder trace={report.verdict.trace} fired={report.verdict.rule} /> : <div className="skeleton-lines"><i /><i /><i /><i /></div>}
            </div>
          </section>

          <section className="grid g-atlas">
            <div className="card card-atlas">
              <h3 className="card-title">Evidence atlas<span>places named in captured documents</span></h3>
              <div className="atlas">
                <Globe nodes={geo.nodes} hqId={geo.hq} activeId={activeNode} onActive={setActiveNode} spin={!geo.nodes.length || running} label={`Evidence atlas for ${vendor?.name || 'vendor'}`} />
                <div className="atlas-side">
                  {geo.nodes.length === 0
                    ? <p className="muted atlas-empty">{running ? 'Places appear here once pages are captured.' : 'No places were named in the captured documents.'}</p>
                    : (
                      <ul className="places">
                        {[...geo.nodes].sort((a, b) => (b.id === geo.hq) - (a.id === geo.hq) || a.role.localeCompare(b.role)).map((n) => (
                          <li key={n.id}>
                            <button type="button" className={activeNode === n.id ? 'on' : ''} onPointerEnter={() => setActiveNode(n.id)} onPointerLeave={() => setActiveNode(null)} onFocus={() => setActiveNode(n.id)} onBlur={() => setActiveNode(null)}
                              onClick={() => report && n.mentions[0] && setDrawer({ url: n.mentions[0].url, quote: n.mentions[0].snippet, title: `${n.place} · ${ROLE[n.role].label}` })}>
                              <span className={`shape shape-${ROLE[n.role].shape}`} style={{ '--c': ROLE[n.role].color }} />
                              <span className="place-name">{n.place}<small>{ROLE[n.role].label}{n.mentions[0]?.label ? ` · ${n.mentions.map((m) => m.label).filter(Boolean).slice(0, 2).join(', ')}` : ''}</small></span>
                              <span className="mono muted">{n.mentions.length}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                </div>
              </div>
              <div className="legend">{['hq', 'subprocessor', 'data', 'authority', 'press'].filter((r) => geo.nodes.some((n) => n.role === r)).map((r) => <span key={r}><span className={`shape shape-${ROLE[r].shape}`} style={{ '--c': ROLE[r].color }} />{ROLE[r].label}</span>)}{geo.nodes.length > 0 && <span className="muted">Drag to rotate. Select a place to see the line it was read from.</span>}</div>
            </div>
            <div className="stack">
              <div className="card">
                <h3 className="card-title">Evidence funnel<span>what survived the gate</span></h3>
                <EvidenceFunnel stats={funnel} />
              </div>
              <div className="card">
                <h3 className="card-title">Stage time<span>against budget</span></h3>
                <StageBudgets stages={stages} replay={mode === 'replay'} />
              </div>
            </div>
          </section>

          {report && (
            <>
              <section className="grid g-summary">
                <div className="card card-summary">
                  <Summary report={report} onPick={pick} onView={(url, quote, title) => setDrawer({ url, quote, title })} />
                </div>
                <div className="card card-requests">
                  <h3 className="card-title">Request from the vendor<span>{report.requests.length ? `${report.requests.length} item${report.requests.length > 1 ? 's' : ''}` : 'nothing outstanding'}</span></h3>
                  {report.requests.length === 0 ? <p className="muted">Every check rests on verified public evidence or a completed search.</p> : (
                    <ul className="requests">
                      {report.requests.map((q) => (
                        <li key={q.check_id}>
                          <button type="button" className="req-id" onClick={() => pick(q.check_id)}>{q.check_id}</button>
                          <div><p>{q.request}</p><span className="muted">{STATUS[q.status].label} · {q.weight_class} weight{q.link && <> · <a href={q.link} target="_blank" rel="noreferrer noopener">{host(q.link)}<Icon name="ext" size={11} /></a></>}</span></div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              <section className="grid g-charts">
                <div className="card">
                  <h3 className="card-title">What drives the score<span>points per check</span></h3>
                  <ContributionBars report={report} onPick={pick} />
                </div>
                <div className="stack">
                  <div className="card">
                    <h3 className="card-title">Incident timeline<span>history pillar</span></h3>
                    <IncidentTimeline report={report} />
                  </div>
                  <div className="card">
                    <h3 className="card-title">Evidence by tier<span>{report.evidence.length} captured pages</span></h3>
                    <TierMix evidence={report.evidence} />
                  </div>
                </div>
              </section>
            </>
          )}

          <Checklist findings={findings} report={report} filters={filters} setFilters={setFilters} focus={focus} pillars={config.ruleset.pillars}
            onView={(url, quote, title) => setDrawer({ url, quote, title })} onAttest={(f) => setReview({ type: 'attest', finding: f })} />

          {report && (
            <section className="runrecord">
              <span><b>{report.usage.tool_calls.map}</b> map</span><span><b>{report.usage.tool_calls.search}</b> search</span><span><b>{report.usage.tool_calls.crawl ?? 0}</b> crawl</span><span><b>{report.usage.tool_calls.extract}</b> extract</span>
              <span><b>{report.usage.model_calls}</b> model calls</span><span><b>{(report.usage.tokens.input + report.usage.tokens.output).toLocaleString()}</b> tokens</span>
              <span><b>{fmtMs(report.usage.duration_ms)}</b>{report.usage.hard_stop ? ' · hard stop' : ''}</span>
              <span className="mono">{report.model}</span><span className="mono">ruleset {report.ruleset_version}</span>
              <span className="mono" title={report.report_hash}>sha256 {report.report_hash?.slice(0, 12)}</span>
              <span className={report.invariants.ok ? '' : 'bad'}><Icon name={report.invariants.ok ? 'check' : 'alert'} size={13} />invariants {report.invariants.ok ? 'hold' : 'violated'}</span>
            </section>
          )}
        </main>
      </div>

      <footer className="disclaimer">{config.disclaimer}</footer>

      {drawer && report && <EvidenceDrawer reportId={report.id} {...drawer} evidence={report.evidence} onClose={() => setDrawer(null)} />}
      {review && report && <ReviewDialog report={report} review={review} onClose={() => setReview(null)} onSaved={(r) => { setReport(r); setReview(null); }} />}
    </div>
  );
}
