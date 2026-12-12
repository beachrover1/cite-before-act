import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Icon, TIER, VERDICT, fmtTime } from '../meta.jsx';

/** Shows the captured page with the quote highlighted where the string match found it. */
export function EvidenceDrawer({ reportId, url, quote, title, evidence, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const mark = useRef(null);
  const meta = evidence.find((e) => e.url === url);
  useEffect(() => { api.evidence(reportId, url, quote).then(setData).catch(() => setError('The captured text for this page is not available.')); }, [reportId, url, quote]);
  useEffect(() => { mark.current?.scrollIntoView({ block: 'center' }); }, [data]);
  useEffect(() => { const on = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on); }, [onClose]);
  const m = data?.match;
  return (
    <div className="scrim" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Captured page" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><p className="eyebrow">Captured page snapshot</p><h3>{title}</h3></div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </header>
        <div className="drawer-meta">
          <a href={url} target="_blank" rel="noreferrer noopener" className="mono">{url}<Icon name="ext" size={12} /></a>
          {meta && <p><span className="tier" style={{ '--c': TIER[meta.tier]?.color }}>{meta.tier}</span>{meta.source_type} · retrieved {fmtTime(meta.retrieved_at)} via {meta.tool} · {meta.chars.toLocaleString()} chars</p>}
          {meta && <p className="mono muted">sha256 {meta.content_hash}</p>}
          {data && <p className={`match ${m ? 'ok' : 'no'}`}><Icon name={m ? 'check' : 'alert'} size={14} />{m ? `String match at characters ${m.start.toLocaleString()} to ${m.end.toLocaleString()} of the stored text` : 'This text is not in the stored page'}</p>}
        </div>
        <div className="drawer-text">
          {error && <p className="muted">{error}</p>}
          {!data && !error && <div className="spinner" />}
          {data && (m ? <pre>{data.text.slice(0, m.start)}<mark ref={mark}>{data.text.slice(m.start, m.end)}</mark>{data.text.slice(m.end)}</pre> : <pre>{data.text}</pre>)}
        </div>
        <footer>Quotes are matched against this snapshot, not a re-fetch, so the result does not change if the live page does.</footer>
      </aside>
    </div>
  );
}

export function ReviewDialog({ report, review, onClose, onSaved }) {
  const ref = useRef(null);
  const isOverride = review.type === 'override';
  const [verdict, setVerdict] = useState(report.verdict.computed === 'APPROVE' ? 'CONDITIONAL_REVIEW' : 'APPROVE');
  const [text, setText] = useState('');
  const [reviewer, setReviewer] = useState(() => localStorage.getItem('cba.reviewer') || '');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (!reviewer.trim()) return setError('Enter your name. Overrides are recorded with the reviewer.');
    if (text.trim().length < 10) return setError(isOverride ? 'Give a reason of at least 10 characters.' : 'Describe the evidence in at least 10 characters.');
    setBusy(true); setError(null);
    try {
      localStorage.setItem('cba.reviewer', reviewer.trim());
      onSaved(await api.review(report.id, isOverride ? { type: 'override', verdict, reason: text, reviewer } : { type: 'attest', check_id: review.finding.check_id, note: text, reviewer }));
    } catch (err) { setError(err.message); setBusy(false); }
    return undefined;
  };
  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <form onSubmit={submit}>
        <header><h3>{isOverride ? 'Override the verdict' : `Record offline evidence for ${review.finding.check_id}`}</h3><button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button></header>
        <p className="dialog-lede">{isOverride
          ? <>The computed verdict, <b>{VERDICT[report.verdict.computed].label}</b>, stays on the report. Your override is shown next to it with your name, reason and the time.</>
          : <>{review.finding.title}. The check is shown as <b>User attested</b>. The computed score and verdict do not change.</>}</p>
        {isOverride && (
          <fieldset className="field"><legend>Your verdict</legend>
            <div className="verdict-pick">
              {Object.entries(VERDICT).filter(([k]) => k !== report.verdict.computed).map(([k, v]) => (
                <label key={k} className={verdict === k ? 'on' : ''}><input type="radio" name="verdict" value={k} checked={verdict === k} onChange={() => setVerdict(k)} /><Icon name={v.icon} size={15} style={{ color: v.color }} />{v.label}</label>
              ))}
            </div>
          </fieldset>
        )}
        <label className="field"><span>{isOverride ? 'Reason' : 'What evidence did you obtain, and how?'}</span>
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder={isOverride ? 'Signed DPA and SOC 2 report received under NDA on 3 December; reviewed by security.' : 'SOC 2 Type II report received under NDA, period ending 30 September 2026.'} /></label>
        <label className="field"><span>Your name</span><input value={reviewer} onChange={(e) => setReviewer(e.target.value)} maxLength={80} autoComplete="name" /></label>
        {error && <p className="form-err" role="alert">{error}</p>}
        <footer><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : isOverride ? 'Record override' : 'Record attestation'}</button></footer>
      </form>
    </dialog>
  );
}
