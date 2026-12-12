import React, { useEffect, useRef } from 'react';
import { Icon, TIER, VERDICT, host, fmtMs } from '../meta.jsx';

const STAGES = [['discovery', 'Discover'], ['extraction', 'Extract'], ['evaluation', 'Evaluate'], ['gatekeeper', 'Gatekeep']];
const GATE = {
  accepted: { icon: 'check', color: 'var(--good)', label: 'accepted' },
  repaired: { icon: 'wrench', color: 'var(--warn)', label: 'repaired' },
  repair_requested: { icon: 'wrench', color: 'var(--warn)', label: 'sent back' },
  discarded: { icon: 'trash', color: 'var(--crit)', label: 'discarded' },
  injection_flag: { icon: 'alert', color: 'var(--crit)', label: 'injection' },
  entity_drop: { icon: 'x', color: 'var(--none-hi)', label: 'entity drop' },
  severity_capped: { icon: 'layers', color: 'var(--info)', label: 'severity capped' },
  contradiction: { icon: 'alert', color: 'var(--serious)', label: 'contradiction' },
  context_only: { icon: 'search', color: 'var(--info)', label: 'context only' },
  date_unverified: { icon: 'search', color: 'var(--none-hi)', label: 'date unverified' },
  inserted: { icon: 'doc', color: 'var(--none-hi)', label: 'inserted' },
  schema_drop: { icon: 'x', color: 'var(--none-hi)', label: 'schema' },
  verifier_unavailable: { icon: 'alert', color: 'var(--serious)', label: 'verifier' },
  repair_failed: { icon: 'alert', color: 'var(--serious)', label: 'repair failed' },
  invariant: { icon: 'alert', color: 'var(--crit)', label: 'invariant' },
};
const pathOf = (url) => { try { const u = new URL(url); return u.pathname === '/' ? u.hostname : `${u.hostname.replace(/^www\./, '')}${u.pathname}`; } catch { return url; } };
const T = ({ t }) => (t == null ? <span className="ev-t" /> : <span className="ev-t">{(t / 1000).toFixed(1)}</span>);

function Entry({ e, progress, runningModel }) {
  switch (e.kind) {
    case 'start': return <li className="ev ev-note"><T t={e.t} /><span>Audit started · {e.mode} mode · ruleset {e.ruleset}<small>{e.model}</small></span></li>;
    case 'stage': return <li className="ev ev-stage"><span>{e.stage}</span>{e.budget_ms && <small>budget {fmtMs(e.budget_ms)}</small>}</li>;
    case 'tool': return (
      <li className={`ev ev-tool ${e.pending ? 'pending' : e.ok === false ? 'failed' : ''}`}>
        <T t={e.t} />
        <span className="ev-body"><b className="mono">{e.tool}</b><span className="ev-label" title={e.label}>{e.label}</span></span>
        <span className="ev-end mono">{e.pending ? <i className="dots" /> : e.ok === false ? (e.will_retry ? 'retry' : e.error || 'failed') : e.ms != null ? fmtMs(e.ms) : e.count != null ? `${e.count} results` : 'ok'}</span>
      </li>
    );
    case 'urls': return (
      <li className="ev ev-urls"><T t={e.t} /><span className="ev-body"><b>+{e.count} URL{e.count > 1 ? 's' : ''}</b> <span className="muted">from {e.source}</span>
        <span className="url-list">{e.urls.slice(0, 4).map((u) => <span key={u} className="mono" title={u}>{pathOf(u)}</span>)}{e.count > 4 && <span className="muted">and {e.count - 4} more</span>}</span></span></li>
    );
    case 'page': return (
      <li className="ev ev-page"><T t={e.t} />
        <span className="ev-body"><span className="tier" style={{ '--c': e.tier ? TIER[e.tier].color : 'var(--none)' }} title={e.source_type}>{e.tier || '–'}</span><span className="ev-label mono" title={e.url}>{pathOf(e.url)}</span>
          <small>{e.chars.toLocaleString()} chars · sha256 {e.hash}{e.entity_match === false ? ' · not this vendor' : ''}</small></span></li>
    );
    case 'unreadable': return <li className="ev ev-warn"><T t={e.t} /><span className="ev-body"><Icon name="alert" size={13} style={{ color: 'var(--serious)' }} /><span className="ev-label mono" title={e.url}>{pathOf(e.url)}</span><small>{e.reason}</small></span></li>;
    case 'model': return (
      <li className="ev ev-model"><T t={e.t} /><span className="ev-body"><Icon name="bolt" size={13} style={{ color: 'var(--c4)' }} /><b>{e.role === 'evaluate' ? `Model proposes findings${e.only ? ` for ${e.only.join(', ')}` : ''}` : e.role === 'claim-support' ? 'Claim-support check' : 'Repair attempt'}</b>
        <small>{e.role === 'evaluate' ? `${e.pages} captured pages, no tools` : `${e.items} citation${e.items > 1 ? 's' : ''}${e.role === 'claim-support' ? ', sees claim and quote only (model-based)' : ''}`}</small>
        {runningModel && e.role === 'evaluate' && progress != null && progress < 1 && <span className="progress"><i style={{ width: `${Math.round(progress * 100)}%` }} /></span>}</span></li>
    );
    case 'gate': {
      const g = GATE[e.action] || GATE.inserted;
      return (
        <li className={`ev ev-gate gate-${e.action}`}><T t={e.t} />
          <span className="ev-body"><Icon name={g.icon} size={14} style={{ color: g.color }} /><b>{e.check_id ? `${e.check_id} ` : ''}{g.label}</b><small>{e.detail}{e.url ? ` (${host(e.url)})` : ''}</small></span></li>
      );
    }
    case 'note': return <li className="ev ev-note"><T t={e.t} /><span>{e.text}</span></li>;
    case 'ready': { const v = VERDICT[e.verdict]; return <li className="ev ev-ready"><T t={e.t} /><span className="ev-body"><Icon name={v.icon} size={15} style={{ color: v.color }} /><b>Verdict computed: {v.label}</b><small>score {e.score} · {fmtMs(e.duration_ms)}</small></span></li>; }
    default: return null;
  }
}

export default function Stream({ entries, stages, liveStages, running, progress, stage, replayed }) {
  const box = useRef(null);
  const stick = useRef(true);
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [entries.length]);
  const lastModel = entries.findLast?.((e) => e.kind === 'model');
  return (
    <>
      <div className="rail" role="list" aria-label="Pipeline stages">
        {STAGES.map(([k, label], i) => {
          const s = stages[k];
          const st = liveStages?.[k]?.status || (s ? (s.error ? 'error' : 'done') : 'idle');
          const pct = s?.budget_ms ? Math.min(100, (s.ms / s.budget_ms) * 100) : st === 'done' ? 100 : 0;
          return (
            <div key={k} role="listitem" className={`rail-step st-${st} ${running && stage === k ? 'current' : ''}`}>
              <span className="rail-n">{st === 'done' ? <Icon name="check" size={12} /> : st === 'error' ? <Icon name="alert" size={12} /> : i + 1}</span>
              <span className="rail-label">{label}<small>{s?.ms ? fmtMs(s.ms) : st === 'running' ? '…' : '–'}</small></span>
              <span className="rail-bar"><i style={{ width: `${pct}%` }} className={s?.budget_ms && s.ms > s.budget_ms ? 'over' : ''} /></span>
            </div>
          );
        })}
      </div>
      <div className="stream-head"><h2>Audit trail</h2><span className="muted">{replayed ? 'rebuilt from the stored record' : running ? 'streaming' : `${entries.length} events`}</span></div>
      <ol className="stream" ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} aria-live="off">
        {entries.map((e) => <Entry key={e.key} e={e} progress={progress} runningModel={running && e === lastModel} />)}
        {running && <li className="ev ev-cursor"><span className="ev-t" /><i className="dots" /></li>}
      </ol>
    </>
  );
}
