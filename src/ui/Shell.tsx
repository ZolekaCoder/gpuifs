import { useState, type Dispatch } from 'react';
import {
  CASES, CHANGE_PRESETS, fmtDay, fmtRev, fmtUSD, parseChange,
  type CaseId, type EngineResult,
} from '../engine';
import { ROLE, type AgentRole } from '../agents/types';
import { currentRevision, type Action, type UIState } from './store';
import type { Display } from './display';

/* ---------------------------------------------------------------- icons */

export function Icon({ name, size = 12 }: { name: 'back' | 'fwd' | 'play' | 'pause' | 'reset' | 'audit' | 'close' | 'minus' | 'plus' | 'cam'; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'back': return <svg {...p}><path d="M4 3v10M12 3 6 8l6 5V3Z" fill="currentColor" /></svg>;
    case 'fwd': return <svg {...p}><path d="M12 3v10M4 3l6 5-6 5V3Z" fill="currentColor" /></svg>;
    case 'play': return <svg {...p}><path d="M5 3l8 5-8 5V3Z" fill="currentColor" /></svg>;
    case 'pause': return <svg {...p}><path d="M5 3v10M11 3v10" strokeWidth={2.4} /></svg>;
    case 'reset': return <svg {...p}><path d="M3 8a5 5 0 1 0 1.5-3.5M3 3v2.5h2.5" /></svg>;
    case 'audit': return <svg {...p}><path d="M4 2.5h6l2.5 2.5v8.5h-8.5zM6 7h4.5M6 9.5h4.5M6 12h3" /></svg>;
    case 'close': return <svg {...p}><path d="M4 4l8 8M12 4l-8 8" /></svg>;
    case 'minus': return <svg {...p}><path d="M4 8h8" /></svg>;
    case 'plus': return <svg {...p}><path d="M4 8h8M8 4v8" /></svg>;
    case 'cam': return <svg {...p}><path d="M2.5 5.5h3l1-1.5h3l1 1.5h3v7h-11zM8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" /></svg>;
  }
}

/* -------------------------------------------------------------- top bar */

export function TopBar({ state, dispatch, d }: { state: UIState; dispatch: Dispatch<Action>; d: Display }) {
  const rev = currentRevision(state);
  const run = state.run;
  const status = run?.status ?? 'local';
  const statusText = status === 'pending' || status === 'running' ? 'Agents evaluating' : status === 'settled' ? 'Settled' : status === 'rejected' ? 'Rejected' : status === 'error' ? 'Engine values' : rev.hypothetical ? 'Hypothetical' : 'Signed terms';
  return (
    <header className="top">
      <div className="brand">GPU Infrastructure Finance Simulator</div>
      <div className="scn">Scenario 01 · Site A power delay</div>
      <select aria-label="Case" value={state.caseId} onChange={(e) => e.target.value !== 'custom' && dispatch({ type: 'LOAD_CASE', caseId: e.target.value as CaseId })}>
        {state.caseId === 'custom' && <option value="custom">Edited revision</option>}
        {CASES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <div className="sp" />
      <div className={`revchip ${status}`} title={rev.changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join('\n') || 'Signed terms'}>
        <span className="dot" />
        <span>{fmtRev(rev.rev)} · {statusText}</span>
      </div>
      <div className="kv">Simulation date <b>{fmtDay(state.clock.day)}</b></div>
      <div className="kv">Currency <b>USD</b></div>
      <div className="seg" role="group" aria-label="Run mode">
        <button aria-pressed={state.runMode === 'live'} disabled={!state.liveAvailable.ok} title={state.liveAvailable.reason} onClick={() => dispatch({ type: 'SET_MODE', mode: 'live' })}>Live Mozaik</button>
        <button aria-pressed={state.runMode === 'replay'} title="Mozaik runtime with a deterministic scripted model. No credentials." onClick={() => dispatch({ type: 'SET_MODE', mode: 'replay' })}>Recorded replay</button>
      </div>
      <button className="gbtn" aria-pressed={state.auditOpen} onClick={() => dispatch({ type: 'AUDIT', open: !state.auditOpen })}>
        <Icon name="audit" /> Audit trail
      </button>
    </header>
  );
}

/* ----------------------------------------------------------- change bar */

export function ChangeBar({ state, onCommit }: { state: UIState; onCommit: (terms: any, label: string) => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const t = currentRevision(state).terms;
  const submit = (s: string) => {
    const p = parseChange(s, t);
    if (!p) {
      setErr('Not understood. Try a commissioning time, deposit timing, quote or rack count.');
      return;
    }
    setErr(null);
    setText('');
    onCommit(p.terms, p.label);
  };
  return (
    <div className="change">
      <label htmlFor="change-one">Change one thing</label>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) submit(text); }}>
        <input id="change-one" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. commissioning takes 14 days · deposit settles after the supplier payment" autoComplete="off" />
        <button type="submit">Commit</button>
      </form>
      {err ? <span className="err" role="alert">{err}</span> : (
        <div className="chips" aria-label="Suggested changes">
          {CHANGE_PRESETS.map((p) => <button key={p.text} className="chip" onClick={() => submit(p.text)}>{p.text}</button>)}
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- result */

export function ResultStrip({ state, d }: { state: UIState; d: Display }) {
  const run = state.run;
  const r: EngineResult = d.res('treasury');
  const status = r.ranking.status;
  const label = status === 'QUOTE_REQUIRED' ? 'WITHHELD' : status === 'NO_FEASIBLE_PLAN' ? 'NO PLAN' : status;
  const inc = r.ranking.incremental;
  const sub = status === 'QUOTE_REQUIRED' ? 'supplier quote required' : !r.relocate.feasible ? `relocate breaches minimum` : inc == null ? '' : `relocate ${fmtUSD(inc, { sign: true })} vs wait`;
  const running = run && (run.status === 'pending' || run.status === 'running');
  const names = (xs: AgentRole[]) => xs.map((x) => ROLE[x].name).join(', ');

  let h1: React.ReactNode;
  let p: React.ReactNode;
  if (run?.status === 'rejected') {
    h1 = <>Edit rejected by the engine</>;
    p = run.problems.join(' ');
  } else if (run && run.status !== 'local') {
    const s = run.settled;
    const [, ...rest] = (s?.headline ?? '').split(' · ');
    h1 = <><span className="edit">{run.label}</span>{s ? ` · ${rest.join(' · ')}` : running ? ' · agents evaluating affected objects' : ''}</>;
    p = s
      ? <><b>{s.acted.length} of 5 agents acted:</b> {names(s.acted)}{s.idle.length ? ` · unaffected: ${names(s.idle)}` : ''}{run.proposal ? ' · Lab proposal pending (unsigned)' : ''}</>
      : run.error ? run.error : <>Revision {run.rev} accepted by the engine · {run.woken.length ? `woken: ${names(run.woken)}` : 'routing to owners'}</>;
  } else {
    h1 = <>{r.ranking.reason.split('.')[0]}</>;
    p = <>Edit the commissioning schedule, the commercial agreement or the payment timeline. Agents trace the consequences.</>;
  }

  return (
    <section className="result" aria-live="polite">
      <div className={`decision ${status} ${run?.settled ? 'flip' : ''}`} data-anchor="DECISION:ranking" key={`${run?.rev}-${status}`}>
        <b>{label}</b>
        <span>{sub}</span>
      </div>
      <div className="headline">
        <h1>{h1}</h1>
        <p>{p}</p>
      </div>
      <div className="meta">
        Wait end cash <b>{fmtUSD(r.wait.endCash)}</b><br />
        Relocate end cash <b data-anchor="END:relocate">{fmtUSD(r.relocate.endCash)}</b>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- footer */

export function Footer({ state, dispatch, d }: { state: UIState; dispatch: Dispatch<Action>; d: Display }) {
  const r = d.target;
  const tl = r.timeline.map((t) => t.event);
  const idx = tl.findIndex((e) => e.day === state.clock.day && e.seq === state.clock.seq);
  const cur = tl[Math.max(0, idx)] ?? tl[0];
  return (
    <footer className="foot">
      <div className="tp" role="group" aria-label="Simulation clock">
        <button onClick={() => dispatch({ type: 'STEP', delta: -1 })} aria-label="Step back one ledger event"><Icon name="back" /></button>
        <button onClick={() => dispatch({ type: 'PLAY', playing: !state.playing })} aria-label={state.playing ? 'Pause' : 'Play'}><Icon name={state.playing ? 'pause' : 'play'} /></button>
        <button onClick={() => dispatch({ type: 'STEP', delta: 1 })} aria-label="Step forward one ledger event"><Icon name="fwd" /></button>
        <button onClick={() => dispatch({ type: 'RESET_CLOCK' })} aria-label="Reset clock"><Icon name="reset" /></button>
      </div>
      <span><b>{fmtDay(state.clock.day)}</b> · <span className="idm">{idx >= 0 ? cur.id : '—'}</span> {idx >= 0 ? cur.label : ''}</span>
      <input type="range" min={0} max={tl.length - 1} value={Math.max(0, idx)} aria-label="Ledger event"
        onChange={(e) => { const ev = tl[Number(e.target.value)]; dispatch({ type: 'CLOCK', clock: { day: ev.day, seq: ev.seq } }); }} />
      <span>{state.runMode === 'replay' ? 'Recorded replay · deterministic model' : `Live Mozaik · ${state.liveAvailable.reason}`}</span>
    </footer>
  );
}
