import { useEffect, useRef, type Dispatch } from 'react';
import { EVIDENCE, PUBLIC_SOURCES, evidence, evidenceLabel, fmtDay, fmtRev } from '../engine';
import { ROLE, type RippleMessage } from '../agents/types';
import type { Action, UIState } from './store';
import type { Display } from './display';
import { Icon } from './Shell';

function describe(m: RippleMessage): { who: string; body: React.ReactNode } {
  const r = (a: keyof typeof ROLE) => ROLE[a].mono;
  switch (m.type) {
    case 'revision': return { who: 'YOU', body: <><b>{fmtRev(m.rev)} committed</b> · {m.label} · {m.mode === 'replay' ? 'replay model' : m.model} · woken: {m.woken.map((w) => ROLE[w].name).join(', ') || 'none'}</> };
    case 'rejected': return { who: 'ENG', body: <><b>Rejected</b> · {m.problems.join(' ')}</> };
    case 'evaluating': return { who: r(m.agent), body: <>Evaluating <span className="c">{m.anchor}</span></> };
    case 'finding': return { who: r(m.agent), body: <>Finding at <span className="c">{m.anchor}</span>: “{m.text}” · <span className="c">{m.evidenceId}</span></> };
    case 'checked': return { who: r(m.agent), body: <>Checked, no change · {m.text}</> };
    case 'accepted': return { who: r(m.agent), body: <>Accepted <span className="c">{m.objectId}.{m.field}</span>: {m.from} → {m.to} · <span className="c">{m.evidenceId}</span></> };
    case 'handoff': return { who: r(m.from.agent), body: <>Handoff to {ROLE[m.to.agent].name}: <span className="c">{m.from.anchor}</span> → <span className="c">{m.to.anchor}</span></> };
    case 'proposal': return { who: r(m.agent), body: <>Proposal (unsigned): {m.text} · {m.outcome}</> };
    case 'settled': return { who: 'ENG', body: <><b>Settled</b> · {m.headline}</> };
    case 'error': return { who: 'ENG', body: <>{m.message}</> };
  }
}

export function AuditDrawer({ state, dispatch, d }: { state: UIState; dispatch: Dispatch<Action>; d: Display }) {
  const focusRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (state.auditOpen) { const el = focusRef.current; const box = el?.closest('.scroll') as HTMLElement | null; if (el && box) box.scrollTop = el.offsetTop - 40; } }, [state.evidenceFocus, state.auditOpen]);
  const focus = state.evidenceFocus ? evidence(state.evidenceFocus) : undefined;
  const log = [...state.log].reverse();

  return (
    <aside className={`audit ${state.auditOpen ? 'open' : ''}`} aria-label="Audit trail" aria-hidden={!state.auditOpen}>
      <div className="ph" style={{ borderBottom: '1px solid var(--rule)' }}>
        <h2>Audit trail</h2>
        <span className="sub">Every revision, agent event and evidence row</span>
        <span className="sp" />
        <button className="lbtn" onClick={() => dispatch({ type: 'AUDIT', open: false })} aria-label="Close audit trail"><Icon name="close" /></button>
      </div>
      <div className="scroll">
        {focus && (
          <>
            <h3>Evidence</h3>
            <div ref={focusRef} className="ev-card focus">
              <div className="h"><b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>{evidenceLabel(focus.id)}</b><span className={`tg ${focus.status === 'signed' ? 'signed' : 'prop'}`}>{focus.status}</span></div>
              <div style={{ color: 'var(--muted)', fontSize: 11.5 }}>{focus.docTitle} · fictional deal pack</div>
              <p>{focus.text}</p>
            </div>
          </>
        )}
        <h3>Event trail</h3>
        {log.length === 0 && <p style={{ color: 'var(--muted)' }}>No edits yet. Commit an edit to start the agents.</p>}
        <ol className="trail">
          {log.map(({ msg, discarded }, i) => {
            const x = describe(msg);
            return (
              <li key={i} className={discarded ? 'discarded' : ''}>
                <span className="t">{fmtRev(msg.rev)} {(msg.t / 1000).toFixed(1)}s</span>
                <span className="a">{x.who}</span>
                <span>{x.body}{discarded && <> · <b>discarded (superseded revision)</b></>}</span>
              </li>
            );
          })}
        </ol>
        <h3>Excluded from the comparison window</h3>
        {d.target.excluded.map((x) => <div key={x.label} className="ev-card"><div className="h"><b>{x.label}</b> · {fmtDay(x.day)}</div><p>{x.reason}</p></div>)}
        <h3>Deal pack (fictional, source-labelled)</h3>
        {EVIDENCE.filter((e) => e.id !== focus?.id).map((e) => (
          <div key={e.id} className="ev-card" onClick={() => dispatch({ type: 'AUDIT', open: true, focus: e.id })} style={{ cursor: 'pointer' }}>
            <div className="h"><b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>{evidenceLabel(e.id)}</b><span className={`tg ${e.status === 'signed' ? 'signed' : 'prop'}`}>{e.status}</span></div>
            <p>{e.text}</p>
          </div>
        ))}
        <h3>Public industry sources (context only, not inputs)</h3>
        {PUBLIC_SOURCES.map((s) => <div key={s.id} className="ev-card"><div className="h"><b>{s.title}</b></div><p>{s.use}</p></div>)}
      </div>
    </aside>
  );
}
