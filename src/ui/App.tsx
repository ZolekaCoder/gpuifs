import { useEffect, useReducer, useRef } from 'react';
import { caseById, cloneTerms, type Terms } from '../engine';
import { reducer, initialState, currentRevision } from './store';
import { useDisplay } from './display';
import { bridge } from './bridge';
import { TopBar, ChangeBar, ResultStrip, Footer } from './Shell';
import { Scene3D } from './Scene3D';
import { Schedule } from './Schedule';
import { Agreement } from './Agreement';
import { CashChart } from './CashChart';
import { PaymentSheet } from './PaymentSheet';
import { AnnotationLayer } from './Annotations';
import { AuditDrawer } from './AuditDrawer';

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialState('signed'));
  const d = useDisplay(state);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!bridge) { dispatch({ type: 'LIVE_AVAILABLE', value: { ok: false, reason: 'Run inside Electron (npm start) for Mozaik agents.' } }); return; }
    bridge.liveAvailable().then((v) => dispatch({ type: 'LIVE_AVAILABLE', value: v }));
    return bridge.onMessage((m) => dispatch({ type: 'MSG', msg: m }));
  }, []);

  useEffect(() => {
    if (!state.playing) return;
    const id = setInterval(() => dispatch({ type: 'STEP', delta: 1 }), 700);
    return () => clearInterval(id);
  }, [state.playing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
      if (e.key === 'ArrowRight') dispatch({ type: 'STEP', delta: 1 });
      if (e.key === 'ArrowLeft') dispatch({ type: 'STEP', delta: -1 });
      if (e.key === 'Escape') dispatch({ type: 'SELECT', selection: null });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Committing an edit creates a revision and starts the affected Mozaik work for it. */
  const commit = (terms: Terms, label: string, author?: 'Judge' | 'Agents') => {
    const s = stateRef.current;
    const prev = currentRevision(s);
    const rev = s.revisions[s.revisions.length - 1].rev + 1;
    dispatch({ type: 'COMMIT', terms, label, author, local: !bridge });
    bridge?.commit({ prevTerms: prev.terms, nextTerms: terms, rev, label, mode: s.runMode }).then((r) => {
      if ('error' in r) dispatch({ type: 'MSG', msg: { type: 'error', rev, runId: '', message: r.error, t: 0 } });
    });
  };

  // Scripted capture runs (acceptance evidence): --capture=commission | deposit
  useEffect(() => {
    if (!bridge?.captureMode()) return;
    const { script } = bridge.captureOptions();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      dispatch({ type: 'LOAD_CASE', caseId: 'deposit-before' });
      await wait(400);
      dispatch({ type: 'SELECT', selection: null });
      if (script === 'commission') dispatch({ type: 'CLOCK', clock: { day: 7, seq: 10 } });
      if (script === 'deposit') dispatch({ type: 'CLOCK', clock: { day: 0, seq: 40 } });
      if (script === 'still') { await wait(2500); await bridge!.captureFrame('still'); bridge!.captureDone(); return; }
      await wait(2600);
      await bridge!.captureFrame('00-before');
      const base = caseById('deposit-before').terms;
      if (script === 'commission') commit({ ...cloneTerms(base), commissioningLeadDays: 14 }, 'Commissioning lead → 14 days');
      else commit({ ...cloneTerms(base), depositPosition: 'after', depositDay: 0 }, 'Deposit settles after supplier payment');
      for (let i = 1; i <= 22; i++) {
        await wait(330);
        await bridge!.captureFrame(String(i).padStart(2, '0'));
      }
      await wait(1200);
      await bridge!.captureFrame('99-final');
      bridge!.captureDone();
    })();
  }, []);

  const applyProposal = () => {
    const p = state.run?.proposal;
    if (p) commit(p.terms, 'Lab proposal applied (unsigned)', 'Agents');
  };

  return (
    <div className="app">
      <TopBar state={state} dispatch={dispatch} d={d} />
      <ChangeBar state={state} onCommit={commit} />
      <ResultStrip state={state} d={d} />
      <main className="work">
        <div className="equip">
          <Scene3D state={state} dispatch={dispatch} d={d} onCommit={commit} />
          <Schedule state={state} dispatch={dispatch} d={d} onCommit={commit} />
        </div>
        <div className="ledger">
          <Agreement state={state} dispatch={dispatch} d={d} onCommit={commit} />
          <CashChart state={state} dispatch={dispatch} d={d} onCommit={commit} />
          <PaymentSheet state={state} dispatch={dispatch} d={d} onCommit={commit} />
        </div>
        <AuditDrawer state={state} dispatch={dispatch} d={d} />
      </main>
      <Footer state={state} dispatch={dispatch} d={d} />
      <AnnotationLayer state={state} dispatch={dispatch} onApply={applyProposal} />
    </div>
  );
}
