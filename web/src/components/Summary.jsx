import React from 'react';
import { summaryPoints, headlineFor } from '../../../server/points.mjs';
import { Icon, STATUS, host } from '../meta.jsx';

const TONE = { crit: 'var(--crit)', serious: 'var(--serious)', warn: 'var(--warn)', none: 'var(--none-hi)' };
const ICON = { risk: 'alert', flag: 'alert', gap: 'none', support: 'half' };

function Issue({ i, onPick, onView }) {
  return (
    <li className="issue" style={{ '--tone': TONE[i.tone] }}>
      {i.kind === 'flag'
        ? <span className="req-id issue-id">{i.id}</span>
        : <button type="button" className="req-id issue-id" onClick={() => onPick(i.id)} title="Go to this finding">{i.id}</button>}
      <div>
        <p className="issue-head"><span className="issue-label"><Icon name={i.tone === 'warn' && i.kind === 'gap' ? 'lock' : ICON[i.kind]} size={12} />{i.label}</span><strong>{i.title}</strong></p>
        <p className="issue-text">{i.text}</p>
        {i.kind === 'flag' && <button type="button" className="link" onClick={() => onView(i.url, i.quote, i.title)}><Icon name="eye" size={14} />View in captured page · {host(i.url)}</button>}
      </div>
    </li>
  );
}

const Tally = ({ status, ids, label, onPick }) => (ids.length === 0 ? null : (
  <div className="tally">
    <span className="tally-label"><Icon name={STATUS[status].icon} size={12} style={{ color: STATUS[status].color }} />{label}<b>{ids.length}</b></span>
    <span className="tally-ids">{ids.map((id) => <button key={id} type="button" onClick={() => onPick(id)}>{id}</button>)}</span>
  </div>
));

/** Executive summary: a short headline, then what decides the verdict as a ranked list (derived by code from the findings). */
export default function Summary({ report, onPick, onView }) {
  const pts = summaryPoints(report);
  const s = report.summary;
  const headline = headlineFor(report, pts);
  const legacy = !s.headline && !pts.notAssessed && s.text && s.text.length > headline.length + 20;
  return (
    <>
      <h3 className="card-title">Executive summary<span>{s.source === 'model' ? 'headline written by the model after the verdict was fixed' : 'headline from a fixed template'}</span></h3>
      <p className="summary">{headline}</p>

      <h4 className="sum-h">Critical issues<b>{pts.critical.length}</b><span>what decides or blocks the verdict</span></h4>
      {pts.critical.length === 0
        ? <p className="sum-none"><Icon name={pts.notAssessed ? 'alert' : 'check'} size={14} style={{ color: pts.notAssessed ? 'var(--serious)' : 'var(--good)' }} />{pts.notAssessed ? 'Nothing to list: no check was assessed in this run.' : 'None under the rules.'}</p>
        : <ul className="issues">{pts.critical.map((i) => <Issue key={`${i.id}:${i.kind}`} i={i} onPick={onPick} onView={onView} />)}</ul>}

      {pts.other.length > 0 && (
        <>
          <h4 className="sum-h">Also flagged<b>{pts.other.length}</b><span>lower severity, or a claim only partly backed by its quote</span></h4>
          <ul className="issues issues-minor">{pts.other.map((i) => <Issue key={`${i.id}:${i.kind}`} i={i} onPick={onPick} onView={onView} />)}</ul>
        </>
      )}

      {s.notes?.length > 0 && (
        <>
          <h4 className="sum-h">Reviewer notes<span>written by the model; read the finding before relying on one</span></h4>
          <ul className="sum-notes">{s.notes.map((n) => <li key={n.note}>{n.check_id && <button type="button" className="req-id" onClick={() => /^X/.test(n.check_id) || onPick(n.check_id)}>{n.check_id}</button>}<span>{n.note}</span></li>)}</ul>
        </>
      )}

      {!pts.notAssessed && (
        <div className="tallies">
          <Tally status="VERIFIED" label="Verified" ids={pts.verified} onPick={onPick} />
          <Tally status="NO_SIGNAL_FOUND" label="No signal found" ids={pts.noSignal} onPick={onPick} />
          <Tally status="NOT_FOUND" label="Open" ids={pts.open} onPick={onPick} />
        </div>
      )}

      {legacy && <details className="sum-full"><summary>Full summary text</summary><p>{s.text}</p></details>}
    </>
  );
}
