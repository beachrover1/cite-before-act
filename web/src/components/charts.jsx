// Scorecard charts. Hand-drawn SVG so every mark follows the same rules: thin marks, 2px surface gaps,
// text in ink (never in a series colour), a tooltip on every mark, and the checklist as the table view.
import React, { useEffect, useRef, useState } from 'react';
import { STATUS, statusColor, statusLabel, VERDICT, TIER, PILLAR_SHORT, Icon, fmtMs } from '../meta.jsx';

export function useTip() {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const show = (e, content) => {
    const r = ref.current.getBoundingClientRect();
    const t = e.currentTarget.getBoundingClientRect();
    setTip({ x: Math.max(8, Math.min(r.width - 248, t.left - r.left + t.width / 2 - 120)), y: t.bottom - r.top + 8, content });
  };
  const bind = (content) => ({ onPointerEnter: (e) => show(e, content), onPointerLeave: () => setTip(null), onFocus: (e) => show(e, content), onBlur: () => setTip(null), tabIndex: 0 });
  const el = tip && <div className="tooltip" style={{ left: tip.x, top: tip.y }} role="tooltip">{tip.content}</div>;
  return { ref, bind, el };
}

export function useCountUp(value, ms = 900) {
  const [v, setV] = useState(value ?? 0);
  const from = useRef(0);
  useEffect(() => {
    if (value == null) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(value); return undefined; }
    const start = performance.now(); const a = from.current; let raf;
    const tick = (t) => { const k = Math.min(1, (t - start) / ms); const e = 1 - (1 - k) ** 3; setV(a + (value - a) * e); if (k < 1) raf = requestAnimationFrame(tick); else from.current = value; };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

const arc = (cx, cy, r, a0, a1) => {
  const p = (a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** Risk score, 0 to 100, higher is riskier. Neutral ink: the PRD defines no score bands, so none are implied. */
export function ScoreGauge({ score, pending }) {
  const v = useCountUp(pending ? null : score);
  const A0 = Math.PI * 0.75, SPAN = Math.PI * 1.5;
  const cx = 110, cy = 108, r = 84;
  const shown = pending ? 0 : v;
  return (
    <div className="gauge">
      <svg viewBox="0 0 220 190" role="img" aria-label={pending ? 'Risk score pending' : `Risk score ${score} out of 100, higher is riskier`}>
        {Array.from({ length: 51 }, (_, i) => {
          const a = A0 + (SPAN * i) / 50; const major = i % 5 === 0;
          const r0 = r + 9, r1 = r + (major ? 17 : 13);
          return <line key={i} x1={cx + r0 * Math.cos(a)} y1={cy + r0 * Math.sin(a)} x2={cx + r1 * Math.cos(a)} y2={cy + r1 * Math.sin(a)} stroke={i * 2 <= shown ? 'var(--ink)' : 'var(--line-2)'} strokeWidth={major ? 1.4 : 1} />;
        })}
        <path d={arc(cx, cy, r, A0, A0 + SPAN)} stroke="var(--surface-3)" strokeWidth="10" fill="none" strokeLinecap="round" />
        {shown > 0.5 && <path d={arc(cx, cy, r, A0, A0 + (SPAN * shown) / 100)} stroke="var(--ink)" strokeWidth="10" fill="none" strokeLinecap="round" />}
        <text x={cx} y={cy + 6} textAnchor="middle" className="gauge-num">{pending ? '··' : Math.round(v)}</text>
        <text x={cx} y={cy + 30} textAnchor="middle" className="gauge-unit">of 100</text>
        <text x={cx - 62} y={cy + 78} textAnchor="middle" className="axis-label">0</text>
        <text x={cx + 62} y={cy + 78} textAnchor="middle" className="axis-label">100</text>
      </svg>
      <div className="gauge-cap">Risk score<span>higher is riskier</span></div>
    </div>
  );
}

/** Evidence coverage: one segment per check, solid when the status rests on gate-passing evidence or completed searches. */
export function CoverageRing({ findings, threshold = 0.6, pending }) {
  const { ref, bind, el } = useTip();
  const n = findings.length || 13;
  const covered = findings.filter((f) => ['VERIFIED', 'RISK_FLAG', 'NO_SIGNAL_FOUND'].includes(f.status)).length;
  const cx = 110, cy = 100, r = 74, gap = 0.035;
  const seg = (Math.PI * 2) / n;
  const ordered = [...findings].sort((a, b) => (['VERIFIED', 'RISK_FLAG', 'NO_SIGNAL_FOUND'].includes(b.status) ? 1 : 0) - (['VERIFIED', 'RISK_FLAG', 'NO_SIGNAL_FOUND'].includes(a.status) ? 1 : 0));
  const ta = -Math.PI / 2 + Math.PI * 2 * threshold;
  return (
    <div className="gauge" ref={ref}>
      <svg viewBox="0 0 220 190" role="img" aria-label={`Evidence coverage ${covered} of ${n} checks`}>
        {ordered.map((f, i) => {
          const a0 = -Math.PI / 2 + i * seg + gap, a1 = -Math.PI / 2 + (i + 1) * seg - gap;
          const on = ['VERIFIED', 'RISK_FLAG', 'NO_SIGNAL_FOUND'].includes(f.status);
          return (
            <path key={f.check_id} className="mark" d={arc(cx, cy, r, a0, a1)} stroke={on ? statusColor(f) : 'var(--surface-3)'} strokeWidth={on ? 10 : 6} fill="none" strokeLinecap="round"
              {...bind(<><div className="tip-value">{f.check_id} · {f.status === 'PENDING' ? 'Pending' : statusLabel(f)}</div><div className="tip-row">{f.title}</div><div className="tip-more">{on ? 'Counts toward coverage' : 'Does not count toward coverage'}</div></>)} />
          );
        })}
        <line x1={cx + (r - 13) * Math.cos(ta)} y1={cy + (r - 13) * Math.sin(ta)} x2={cx + (r + 13) * Math.cos(ta)} y2={cy + (r + 13) * Math.sin(ta)} stroke="var(--gold)" strokeWidth="1.5" />
        <text x={cx + (r + 22) * Math.cos(ta)} y={cy + (r + 22) * Math.sin(ta) + 4} textAnchor="middle" className="axis-label">{Math.round(threshold * 100)}%</text>
        <text x={cx} y={cy + 6} textAnchor="middle" className="gauge-num">{pending ? '··' : covered}</text>
        <text x={cx} y={cy + 30} textAnchor="middle" className="gauge-unit">of {n} checks</text>
      </svg>
      <div className="gauge-cap">Evidence coverage<span>{pending ? 'filling in' : `${Math.round((covered / n) * 100)}% · threshold ${Math.round(threshold * 100)}%`}</span></div>
      {el}
    </div>
  );
}

/** 13 cells grouped by pillar: the whole checklist at a glance, live while the audit runs. */
export function CheckMatrix({ findings, onPick }) {
  const { ref, bind, el } = useTip();
  const groups = Object.keys(PILLAR_SHORT).map((p) => [p, findings.filter((f) => f.pillar === p)]);
  return (
    <div className="matrix" ref={ref}>
      {groups.map(([p, list]) => (
        <div key={p} className="matrix-group">
          <div className="matrix-cells">
            {list.map((f) => (
              <button key={f.check_id} type="button" className={`cell ${f.status === 'PENDING' ? 'cell-pending' : ''}`} style={{ '--cell': statusColor(f) }} onClick={() => onPick?.(f.check_id)}
                aria-label={`${f.check_id} ${f.title}: ${f.status === 'PENDING' ? 'pending' : statusLabel(f)}`}
                {...bind(<><div className="tip-value">{f.check_id} · {f.status === 'PENDING' ? 'Pending' : statusLabel(f)}</div><div className="tip-row">{f.title}</div><div className="tip-more">{f.weight_class} weight</div></>)}>
                <Icon name={STATUS[f.status].icon} size={13} />
                <span>{f.check_id}</span>
              </button>
            ))}
          </div>
          <div className="matrix-label">{PILLAR_SHORT[p]}</div>
        </div>
      ))}
      {el}
    </div>
  );
}

/** What drives the score: points each check adds (100 × weight × factor ÷ total weight), against the most it could add. */
export function ContributionBars({ report, onPick }) {
  const { ref, bind, el } = useTip();
  const rows = report.contributions.map((c) => ({ ...c, f: report.findings.find((x) => x.check_id === c.check_id) }));
  const total = rows.reduce((s, r) => s + r.weight, 0);
  const maxPts = Math.max(...rows.map((r) => (100 * r.weight) / total));
  return (
    <div className="bars" ref={ref}>
      {rows.map((r) => {
        const cap = (100 * r.weight) / total;
        return (
          <button type="button" key={r.check_id} className="bar-row" onClick={() => onPick?.(r.check_id)}
            {...bind(<><div className="tip-value">{r.points.toFixed(1)} points</div><div className="tip-row"><span className="key-dot" style={{ background: statusColor(r.f) }} />{r.check_id} · {statusLabel(r.f)}</div><div className="tip-more">weight {r.weight} ({r.f.weight_class}) × factor {r.factor} ÷ {total} · most it could add: {cap.toFixed(1)}</div></>)}>
            <span className="bar-id">{r.check_id}</span>
            <span className="bar-track">
              <span className="bar-cap" style={{ width: `${(cap / maxPts) * 100}%` }} />
              {r.points > 0 && <span className="bar-fill" style={{ width: `${(r.points / maxPts) * 100}%`, background: statusColor(r.f) }} />}
            </span>
            <span className="bar-val">{r.points > 0 ? r.points.toFixed(1) : '0'}</span>
          </button>
        );
      })}
      <div className="bars-foot">Sum of points = risk score {report.score}. Outlined track = the most each check could add at its weight.</div>
      {el}
    </div>
  );
}

/** From URLs seen to citations that survived the gate. */
export function EvidenceFunnel({ stats }) {
  const { ref, bind, el } = useTip();
  const max = Math.max(1, stats.urls);
  const w = (n) => `${Math.max(n > 0 ? 3 : 0, (n / max) * 100)}%`;
  const rows = [
    { k: 'URLs observed', v: stats.urls, c: 'var(--ink-3)', note: 'Returned by map and search in this audit. Only these can be cited.' },
    { k: 'Pages captured', v: stats.pages, c: 'var(--c1)', note: 'Full text stored with a SHA-256 hash. Quotes are matched against this snapshot.' },
    { k: 'Citations proposed', v: stats.proposed, c: 'var(--c4)', note: 'Findings where the model offered a quote and URL.' },
  ];
  const out = [
    { k: 'accepted', v: stats.accepted, c: 'var(--good)' },
    { k: 'repaired', v: stats.repaired, c: 'var(--warn)' },
    { k: 'discarded', v: stats.discarded, c: 'var(--crit)' },
  ];
  return (
    <div className="funnel" ref={ref}>
      {rows.map((r) => (
        <div key={r.k} className="funnel-row" {...bind(<><div className="tip-value">{r.v}</div><div className="tip-row">{r.k}</div><div className="tip-more">{r.note}</div></>)}>
          <span className="funnel-k">{r.k}</span>
          <span className="funnel-track"><span className="funnel-fill" style={{ width: w(r.v), background: r.c }} /></span>
          <span className="funnel-v">{r.v}</span>
        </div>
      ))}
      <div className="funnel-row">
        <span className="funnel-k">Gate outcome</span>
        <span className="funnel-track funnel-split">
          {out.filter((o) => o.v > 0).map((o) => (
            <span key={o.k} className="funnel-fill" style={{ width: w(o.v), background: o.c }} {...bind(<><div className="tip-value">{o.v} {o.k}</div><div className="tip-more">{o.k === 'accepted' ? 'Passed URL, quote and claim-support checks first time.' : o.k === 'repaired' ? 'Failed once, corrected by the model, then passed.' : 'Failed twice. Logged as a model error; the check becomes Not found.'}</div></>)} />
          ))}
        </span>
        <span className="funnel-v">{stats.accepted + stats.repaired}</span>
      </div>
      <div className="legend">
        {out.map((o) => <span key={o.k}><i style={{ background: o.c }} />{o.v} {o.k}</span>)}
      </div>
      {el}
    </div>
  );
}

/** Actual stage time against the PRD budget. */
export function StageBudgets({ stages, replay }) {
  const { ref, bind, el } = useTip();
  const order = ['discovery', 'extraction', 'evaluation', 'gatekeeper'];
  const max = Math.max(...order.map((k) => Math.max(stages[k]?.ms || 0, stages[k]?.budget_ms || 0)), 1);
  return (
    <div className="bullets" ref={ref}>
      {order.map((k) => {
        const s = stages[k] || { ms: 0, budget_ms: null };
        const over = s.budget_ms && s.ms > s.budget_ms;
        return (
          <div key={k} className="bullet-row" {...bind(<><div className="tip-value">{fmtMs(s.ms)}</div><div className="tip-row">{k} · budget {s.budget_ms ? fmtMs(s.budget_ms) : 'none'}</div>{s.error && <div className="tip-more">Stage error: {s.error}</div>}</>)}>
            <span className="bullet-k">{k}</span>
            <span className="bullet-track">
              <span className="bullet-fill" style={{ width: `${(s.ms / max) * 100}%`, background: over ? 'var(--serious)' : 'var(--c1)' }} />
              {s.budget_ms && <span className="bullet-tick" style={{ left: `${(s.budget_ms / max) * 100}%` }} />}
            </span>
            <span className="bullet-v">{fmtMs(s.ms)}{over && <Icon name="alert" size={12} style={{ color: 'var(--serious)', marginLeft: 4 }} />}</span>
          </div>
        );
      })}
      <div className="legend"><span><i style={{ background: 'var(--c1)' }} />actual</span><span><i className="tick" />budget</span>{replay && <span className="muted">replay timing is simulated</span>}</div>
      {el}
    </div>
  );
}

/** Dated incidents against the 36-month scoring window. Anything left of the window is context only. */
export function IncidentTimeline({ report }) {
  const { ref, bind, el } = useTip();
  const to = new Date(report.created_at);
  const from = new Date(to); from.setUTCMonth(from.getUTCMonth() - 36);
  const items = [];
  for (const f of report.findings.filter((x) => x.pillar === 'history')) {
    if (f.status === 'RISK_FLAG' && f.incident_date) items.push({ date: f.incident_date, f, context: false, quote: f.evidence_quote });
    for (const c of f.context || []) items.push({ date: c.incident_date, f, context: true, quote: c.evidence_quote });
  }
  const dated = items.map((i) => ({ ...i, d: new Date(i.date.length === 7 ? `${i.date}-01` : i.date) })).sort((a, b) => a.d - b.d);
  const start = new Date(Math.min(from.getTime() - 86400000 * 365 * 0.7, ...dated.map((i) => i.d.getTime() - 86400000 * 120)));
  const W = 640, H = 132, L = 16, R = 16, Y = 72;
  const x = (d) => L + ((d - start) / (to - start)) * (W - L - R);
  const years = [];
  for (let y = start.getUTCFullYear() + 1; y <= to.getUTCFullYear(); y++) years.push(new Date(Date.UTC(y, 0, 1)));
  const recent = new Date(to); recent.setUTCMonth(recent.getUTCMonth() - 12);
  const undated = report.findings.filter((f) => f.pillar === 'history' && f.status === 'RISK_FLAG' && !f.incident_date);
  return (
    <div className="timeline" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Incident timeline: ${dated.length} dated incidents`}>
        <rect x={x(from)} y={Y - 30} width={x(to) - x(from)} height={60} fill="var(--surface-3)" rx="4" />
        <rect x={x(recent)} y={Y - 30} width={x(to) - x(recent)} height={60} fill="rgba(236,231,219,0.05)" rx="4" />
        <text x={x(from) + 8} y={Y - 37} className="axis-label">36-month scoring window</text>
        <text x={x(recent) + 8} y={Y + 24} className="axis-label">last 12 months</text>
        {x(from) - L > 70 && <text x={L} y={Y - 37} className="axis-label">context only</text>}
        <line x1={L} x2={W - R} y1={Y} y2={Y} stroke="var(--line-2)" />
        {years.map((d) => <g key={d.toISOString()}><line x1={x(d)} x2={x(d)} y1={Y - 4} y2={Y + 4} stroke="var(--ink-3)" /><text x={x(d)} y={Y + 50} textAnchor="middle" className="axis-label">{d.getUTCFullYear()}</text></g>)}
        <line x1={x(to)} x2={x(to)} y1={Y - 30} y2={Y + 30} stroke="var(--gold)" strokeWidth="1.5" />
        <text x={x(to) - 6} y={Y + 50} textAnchor="end" className="axis-label">audit date</text>
        {dated.map((i, k) => (
          <g key={k} className="mark" {...bind(<><div className="tip-value">{i.date}</div><div className="tip-row"><span className="key-dot" style={{ background: i.context ? 'var(--none)' : statusColor(i.f) }} />{i.f.check_id} · {i.context ? 'context only, outside window' : statusLabel(i.f)}</div><div className="tip-quote">“{i.quote}”</div></>)}>
            <circle cx={x(i.d)} cy={Y} r="14" fill="transparent" />
            <circle cx={x(i.d)} cy={Y} r="6.5" fill={i.context ? 'var(--surface-1)' : statusColor(i.f)} stroke={i.context ? 'var(--none-hi)' : 'var(--surface-1)'} strokeWidth="2" />
            <text x={x(i.d)} y={Y - 14} textAnchor="middle" className="mark-label">{i.f.check_id}</text>
          </g>
        ))}
      </svg>
      <div className="legend">
        <span><i style={{ background: 'var(--crit)' }} />incident in window</span><span><i className="hollow" />older than 36 months (no effect on score)</span>
        {undated.length > 0 && <span className="muted">{undated.map((f) => f.check_id).join(', ')}: flagged, source gives no date</span>}
        {dated.length === 0 && undated.length === 0 && <span className="muted">No dated incidents found in these searches</span>}
      </div>
      {el}
    </div>
  );
}

/** §7.2 as a ladder: first matching rule wins; rules below it show what they would have said. */
export function VerdictLadder({ trace, fired }) {
  return (
    <ol className="ladder">
      {trace.map((t) => {
        const v = VERDICT[t.verdict];
        const state = t.rule === fired ? 'fired' : t.rule < fired ? 'passed' : 'below';
        return (
          <li key={t.rule} className={`rung rung-${state}`}>
            <span className="rung-n">{t.rule}</span>
            <span className="rung-body">
              <span className="rung-title"><Icon name={v.icon} size={13} style={{ color: state === 'below' ? 'var(--ink-4)' : v.color }} />{v.label}</span>
              <span className="rung-note">{state === 'passed' ? 'No condition matched' : state === 'fired' ? t.reasons.join(' · ') : t.matched && t.rule !== 4 ? `Not reached (would also match: ${t.reasons.join(' · ')})` : 'Not reached'}</span>
            </span>
            {state === 'fired' && <span className="rung-flag">fired</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Evidence by tier, as one segmented bar with a legend that carries the counts. */
export function TierMix({ evidence }) {
  const { ref, bind, el } = useTip();
  const counts = Object.keys(TIER).map((t) => ({ t, n: evidence.filter((e) => e.tier === t).length }));
  const total = counts.reduce((s, c) => s + c.n, 0) || 1;
  return (
    <div className="tiermix" ref={ref}>
      <div className="tier-bar">
        {counts.filter((c) => c.n).map((c) => (
          <span key={c.t} style={{ width: `${(c.n / total) * 100}%`, background: TIER[c.t].color }} {...bind(<><div className="tip-value">{c.n} page{c.n > 1 ? 's' : ''}</div><div className="tip-row"><span className="key-dot" style={{ background: TIER[c.t].color }} />{c.t} {TIER[c.t].label}</div></>)} />
        ))}
      </div>
      <div className="legend">{counts.map((c) => <span key={c.t} className={c.n ? '' : 'muted'}><i style={{ background: TIER[c.t].color }} />{c.t} {TIER[c.t].label} · {c.n}</span>)}</div>
      {el}
    </div>
  );
}

/** Portfolio: every saved audit by coverage (x) and risk score (y). */
export function PortfolioScatter({ reports, onOpen }) {
  const { ref, bind, el } = useTip();
  const W = 560, H = 300, L = 44, R = 18, T = 16, B = 40;
  const x = (c) => L + c * (W - L - R);
  const y = (s) => T + (1 - s / 100) * (H - T - B);
  return (
    <div className="scatter" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Saved audits by evidence coverage and risk score">
        {[0, 25, 50, 75, 100].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={L - 8} y={y(v) + 4} textAnchor="end" className="axis-label">{v}</text></g>)}
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <text key={v} x={x(v)} y={H - B + 18} textAnchor="middle" className="axis-label">{v * 100}%</text>)}
        <line x1={x(0.6)} x2={x(0.6)} y1={T} y2={H - B} stroke="var(--gold)" strokeDasharray="3 4" />
        <text x={x(0.6) + 6} y={T + 10} className="axis-label">60% coverage threshold</text>
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" className="axis-title">Evidence coverage</text>
        <text transform={`translate(12 ${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" className="axis-title">Risk score</text>
        {reports.map((r, i) => {
          const v = VERDICT[r.override || r.verdict];
          return (
            <g key={r.id} className="mark dot" role="button" onClick={() => onOpen(r.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(r.id)}
              {...bind(<><div className="tip-value">{r.vendor}</div><div className="tip-row"><span className="key-dot" style={{ background: v.color }} />{v.label}{r.override ? ' (override)' : ''}</div><div className="tip-more">score {r.score} · coverage {Math.round(r.coverage * 100)}%</div></>)}>
              <circle cx={x(r.coverage)} cy={y(r.score)} r="14" fill="transparent" />
              <circle cx={x(r.coverage)} cy={y(r.score)} r="6" fill={v.color} stroke="var(--surface-1)" strokeWidth="2" />
              {i < 6 && <text x={x(r.coverage) + (r.coverage > 0.8 ? -11 : 11)} y={y(r.score) - 9} textAnchor={r.coverage > 0.8 ? 'end' : 'start'} className="mark-label">{r.vendor}</text>}
            </g>
          );
        })}
      </svg>
      <div className="legend">{Object.entries(VERDICT).map(([k, v]) => <span key={k}><i style={{ background: v.color }} />{v.label}</span>)}</div>
      {el}
    </div>
  );
}
