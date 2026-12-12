import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import Globe from './Globe.jsx';
import { PortfolioScatter } from './charts.jsx';
import { Icon, VERDICT, STATUS, statusColor, fmtTime, fmtMs } from '../meta.jsx';

const SENS = [['none', 'None'], ['internal', 'Internal'], ['personal', 'Personal data'], ['regulated', 'Regulated']];
const VCOLOR = { APPROVE: '#0aac23', CONDITIONAL_REVIEW: '#fbb315', INSUFFICIENT_EVIDENCE: '#9aa3b2', REJECT: '#dc3c3d' };

export function Brand({ onClick }) {
  return (
    <button type="button" className="brand" onClick={onClick} aria-label="Cite-Before-Act home">
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="none" stroke="var(--gold)" strokeWidth="1.5" /><circle cx="16" cy="16" r="10.5" fill="none" stroke="var(--gold)" strokeWidth="0.6" strokeDasharray="1.5 2.2" /><path d="M10.5 16.5l3.800 3.800 7.400-8.600" fill="none" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span>Cite-Before-Act<small>Vendor Auditor</small></span>
    </button>
  );
}

export default function Home({ config, go }) {
  const [reports, setReports] = useState([]);
  const [prefill] = useState(() => {
    try { const p = JSON.parse(sessionStorage.getItem('cba:prefill')); sessionStorage.removeItem('cba:prefill'); return p && p.name ? p : null; } catch { return null; }
  });
  const [form, setForm] = useState(() => (prefill
    ? { name: prefill.name, domain: prefill.domain, extra: prefill.extra || '', sensitivity: prefill.sensitivity, aiVendor: prefill.aiVendor }
    : { name: '', domain: '', extra: '', sensitivity: 'personal', aiVendor: false }));
  const [errors, setErrors] = useState({});
  const [code, setCode] = useState(() => { try { return sessionStorage.getItem('cba:code') || ''; } catch { return ''; } });
  const [busy, setBusy] = useState(null);
  const [speed, setSpeed] = useState(1);
  const [active, setActive] = useState(null);

  useEffect(() => { api.reports().then(setReports).catch(() => {}); }, []);

  const start = async (body, key) => {
    setBusy(key); setErrors({});
    try { const { id } = await api.start(body); go(`#/audit/${id}`); }
    catch (e) { setErrors(e.errors || { mode: e.message }); setBusy(null); }
  };
  const submit = (ev) => {
    ev.preventDefault();
    const errs = {};
    if (form.name.trim().length < 2) errs.name = 'Enter the vendor name';
    if (!form.domain.trim()) errs.domain = 'Enter the vendor’s primary domain, for example vendor.com';
    if (Object.keys(errs).length) return setErrors(errs);
    if (config.accessCode && !code.trim()) return setErrors({ code: 'Enter the access code to run a live audit' });
    try { sessionStorage.setItem('cba:code', code.trim()); } catch { /* storage unavailable */ }
    return start({ name: form.name, domain: form.domain, extraDomains: form.extra.split(/[,\s]+/).filter(Boolean), profile: { sensitivity: form.sensitivity, aiVendor: form.aiVendor }, ...(config.accessCode ? { code: code.trim() } : {}) }, 'form');
  };

  const nodes = useMemo(() => {
    const seen = new Map();
    for (const r of reports) if (r.hq && !seen.has(r.domain)) seen.set(r.domain, { id: r.id, role: 'vendor', lat: r.hq.lat, lon: r.hq.lon, place: r.hq.place, label: r.vendor, sub: VERDICT[r.override || r.verdict].label, color: VCOLOR[r.override || r.verdict] });
    return [...seen.values()];
  }, [reports]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  return (
    <div className="home">
      <header className="topbar">
        <Brand onClick={() => go('#/')} />
        <div className="topbar-right">
          <span className={`mode ${config.live ? 'mode-live' : ''}`} title={config.live ? `Live audits use ${config.model} and Tavily over ${config.tavilyTransport === 'rest' ? 'REST' : 'MCP'}` : `Missing: ${config.missing.join(', ')}`}><i />{config.live ? 'Live mode' : 'Replay mode'}</span>
          <span className="mono muted">ruleset {config.ruleset.version}</span>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Evidence-gated vendor risk review</p>
          <h1>No quote,<br /><em>no claim.</em></h1>
          <p className="lede">Claude proposes findings about a vendor. Code decides the outcome: every URL and every quote is matched against the text captured in the audit, and the score and verdict come from published rules.</p>

          <form className="intake" onSubmit={submit} noValidate>
            {prefill && (
              <p className="prefill-note">
                Filled in from the last {prefill.name} audit ({SENS.find(([v]) => v === prefill.sensitivity)?.[1] || prefill.sensitivity}{prefill.aiVendor ? ', AI vendor' : ''}). Change the settings and run again; this starts a new audit and the earlier report stays in the ledger.
                {' '}<button type="button" className="link" onClick={() => go(`#/report/${prefill.from}`)}>Back to that report</button>
              </p>
            )}
            <div className="field-row">
              <label className="field">
                <span>Vendor name</span>
                <input value={form.name} onChange={set('name')} placeholder="Acme Analytics" autoComplete="off" aria-invalid={!!errors.name} />
                {errors.name && <em className="field-err">{errors.name}</em>}
              </label>
              <label className="field">
                <span>Primary domain</span>
                <input value={form.domain} onChange={set('domain')} placeholder="acme.com" autoComplete="off" spellCheck="false" aria-invalid={!!errors.domain} />
                {errors.domain && <em className="field-err">{errors.domain}</em>}
              </label>
            </div>
            <label className="field">
              <span>Additional domains <small>optional, up to three</small></span>
              <input value={form.extra} onChange={set('extra')} placeholder="docs.acme.com, trust.acme.com" autoComplete="off" spellCheck="false" aria-invalid={!!errors.extraDomains} />
              {errors.extraDomains && <em className="field-err">{errors.extraDomains}</em>}
            </label>
            <div className="field-row field-row-end">
              <fieldset className="field">
                <legend>Data the vendor will handle</legend>
                <div className="segmented">
                  {SENS.map(([v, l]) => <label key={v} className={form.sensitivity === v ? 'on' : ''}><input type="radio" name="sens" value={v} checked={form.sensitivity === v} onChange={set('sensitivity')} />{l}</label>)}
                </div>
              </fieldset>
              <label className="switch"><input type="checkbox" checked={form.aiVendor} onChange={set('aiVendor')} /><i /><span>AI vendor</span></label>
            </div>
            {config.live && config.accessCode && (
              <label className="field">
                <span>Access code <small>live audits use paid APIs; the recorded demos below run without it</small></span>
                <input type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" aria-invalid={!!errors.code} />
                {errors.code && <em className="field-err">{errors.code}</em>}
              </label>
            )}
            <div className="intake-foot">
              <button className="btn btn-primary" type="submit" disabled={!config.live || busy === 'form'}>{busy === 'form' ? 'Starting…' : 'Run audit'}<Icon name="arrow" size={16} /></button>
              {!config.live
                ? <p className="hint"><Icon name="lock" size={14} />Live audits need {config.missing.join(' and ')}. The recorded vendors below run the same gate, scoring and verdict code.</p>
                : <p className="hint">Up to 1 map per domain, 7 searches and 8 page captures. Hard stop at 120 s.</p>}
            </div>
            {errors.mode && <p className="form-err" role="alert">{errors.mode}</p>}
          </form>
        </div>

        <div className="hero-globe">
          <Globe nodes={nodes} activeId={active} onActive={setActive} onSelect={(n) => go(`#/report/${n.id}`)} label="Audited vendors by headquarters" />
          <p className="globe-cap">{nodes.length ? `${nodes.length} audited vendor${nodes.length > 1 ? 's' : ''} by headquarters named in their own documents. Drag to rotate, select a marker to open its report.` : 'Run an audit to plot where a vendor, its subprocessors and its regulators sit. Places come from quoted source text.'}</p>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div><p className="eyebrow">Demo script</p><h2>Three recorded vendors</h2></div>
          <div className="speed" role="group" aria-label="Replay speed">
            <span>Replay speed</span>
            {[1, 2, 4].map((s) => <button key={s} type="button" className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}×</button>)}
          </div>
        </div>
        <div className="demos">
          {config.demos.map((d, i) => (
            <article key={d.slug} className="demo">
              <span className="demo-n">0{i + 1}</span>
              <h3>{d.name}</h3>
              <p className="mono muted">{d.domain}</p>
              <p className="demo-tag">{d.tagline}</p>
              <dl>
                <div><dt>Profile</dt><dd>{d.profile.sensitivity} data{d.profile.aiVendor ? ' · AI vendor' : ''}</dd></div>
                <div><dt>Shows</dt><dd>{d.expects}</dd></div>
              </dl>
              <button className="btn" type="button" disabled={busy === d.slug} onClick={() => start({ demo: d.slug, speed }, d.slug)}>{busy === d.slug ? 'Starting…' : 'Run audit'}<Icon name="arrow" size={15} /></button>
            </article>
          ))}
        </div>
        <p className="fine">Recorded corpora of fictional companies. Pages and model proposals are replayed, including deliberate model errors; the gatekeeper, tiering, scoring and verdict rules run for real on every replay.</p>
      </section>

      <section className="section">
        <div className="section-head"><div><p className="eyebrow">How a claim earns its place</p><h2>The gate, in order</h2></div></div>
        <ol className="steps">
          {[['doc', 'Schema', 'One finding per required check. Missing checks are inserted by code as Not found.'],
            ['globe', 'URL', 'The source must have been returned by a Tavily MCP tool (map, search, crawl, extract) in this audit.'],
            ['search', 'Quote', '20 to 400 characters, found by string match in the stored page text. Paraphrases fail.'],
            ['layers', 'Tier', 'Code assigns T1 to T4 from the source type. The model never picks a tier.'],
            ['eye', 'Claim support', 'A second model call sees only the check, claim and quote. Labelled as model-based.'],
            ['wrench', 'Repair or discard', 'One repair attempt. A second failure is logged as a model error, never as vendor risk.']].map(([icon, t, d], i) => (
            <li key={t}><span className="step-n">{i + 1}</span><Icon name={icon} size={18} /><h4>{t}</h4><p>{d}</p></li>
          ))}
        </ol>
      </section>

      <section className="section">
        <div className="section-head"><div><p className="eyebrow">Audit ledger</p><h2>Saved reports</h2></div><span className="muted">{reports.length ? `${reports.length} immutable record${reports.length > 1 ? 's' : ''}` : ''}</span></div>
        {reports.length === 0 ? (
          <div className="empty"><Icon name="doc" size={22} /><p>No audits yet. Run one of the recorded vendors above and its report is saved here as immutable JSON.</p></div>
        ) : (
          <div className="ledger">
            <div className="card ledger-chart">
              <h3 className="card-title">Portfolio<span>risk score against evidence coverage</span></h3>
              <PortfolioScatter reports={reports} onOpen={(id) => go(`#/report/${id}`)} />
            </div>
            <div className="card ledger-table">
              <table>
                <thead><tr><th>Vendor</th><th>Verdict</th><th className="num">Score</th><th className="num">Coverage</th><th>Checks</th><th>Audited</th></tr></thead>
                <tbody>
                  {reports.map((r) => {
                    const v = VERDICT[r.override || r.verdict];
                    return (
                      <tr key={r.id} tabIndex={0} onClick={() => go(`#/report/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && go(`#/report/${r.id}`)}>
                        <td><strong>{r.vendor}</strong><span className="mono muted">{r.domain}</span></td>
                        <td><span className="chip"><Icon name={v.icon} size={13} style={{ color: v.color }} />{v.label}</span>{r.override && <span className="tag">override</span>}</td>
                        <td className="num mono">{r.score}</td>
                        <td className="num mono">{Math.round(r.coverage * 100)}%</td>
                        <td><span className="mini-cells" aria-label="Status of the 13 checks">{r.statuses.map((s) => <i key={s.id} title={`${s.id}: ${STATUS[s.status].label}${s.severity ? ` (${s.severity})` : ''}`} style={{ background: statusColor(s) }} />)}</span></td>
                        <td className="muted">{fmtTime(r.created_at)}<span className="mono muted">{r.mode} · {fmtMs(r.duration_ms)}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <footer className="disclaimer static">{config.disclaimer}</footer>
    </div>
  );
}
