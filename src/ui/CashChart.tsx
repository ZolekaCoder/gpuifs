import { useMemo, useRef, useState, type Dispatch } from 'react';
import {
  MIN_CASH, OPENING_CASH, WINDOW_DAYS, LAST_DAY, fmtUSD, fmtUSDk, fmtDayShort, fmtDay, cloneTerms, clampDay, weekStartDay, compareEvents,
  type EngineResult, type LedgerEvent, type Terms,
} from '../engine';
import { currentRevision, type Action, type UIState } from './store';
import type { Display } from './display';
import { useSize } from './Schedule';

const Y_MAX = 13_000_000;

export function CashChart({ state, dispatch, d, onCommit }: { state: UIState; dispatch: Dispatch<Action>; d: Display; onCommit: (t: Terms, label: string) => void }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; moved: boolean } | null>(null);
  const t = currentRevision(state).terms;
  const tre = d.res('treasury');
  const com = d.res('commercial');
  const showGhost = d.isCurrentChange && d.open('treasury') && d.base.relocate.endCash !== d.target.relocate.endCash || (d.isCurrentChange && d.open('treasury') && d.base.relocate.minHeadroom !== d.target.relocate.minHeadroom);

  const ml = 50, mr = 96, laneTop = 6, laneH = 30;
  const chartTop = laneTop + laneH + 14, chartBot = h - 20;
  const dayW = (w - ml - mr) / WINDOW_DAYS;
  const xDay = (day: number) => ml + day * dayW;
  const y = (c: number) => chartTop + (1 - c / Y_MAX) * (chartBot - chartTop);

  // Stable intraday layout across both revisions so the ghost and new path align.
  const xOf = useMemo(() => {
    const all = new Map<string, LedgerEvent>();
    for (const e of [...d.base.events, ...d.target.events]) all.set(e.id, e);
    const evs = [...all.values()].sort(compareEvents);
    const byDay = new Map<number, LedgerEvent[]>();
    for (const e of evs) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    const m = new Map<string, number>();
    for (const [day, list] of byDay) list.forEach((e, i) => m.set(e.id, xDay(day) + dayW * (0.14 + 0.72 * (i + 0.5) / list.length)));
    // Live drafts may place events at days not in either revision.
    return m;
  }, [d.base, d.target, w]);
  const X = (e: LedgerEvent) => xOf.get(e.id) ?? xDay(e.day) + dayW / 2;

  const path = (r: EngineResult, plan: 'wait' | 'relocate') => {
    let s = `M${xDay(0)},${y(OPENING_CASH)}`;
    let last = OPENING_CASH;
    for (const row of r[plan].rows) {
      if (row.cashDelta === 0) continue;
      const x = X(row.event);
      s += ` L${x},${y(last)} L${x},${y(row.closing)}`;
      last = row.closing;
    }
    return s + ` L${xDay(WINDOW_DAYS)},${y(last)}`;
  };

  const breachRects = useMemo(() => {
    const out: { x0: number; x1: number; v: number }[] = [];
    let bal = OPENING_CASH, x0 = xDay(0);
    for (const row of tre.relocate.rows) {
      if (row.cashDelta === 0) continue;
      const x = X(row.event);
      if (bal < MIN_CASH) out.push({ x0, x1: x, v: bal });
      bal = row.closing;
      x0 = x;
    }
    if (bal < MIN_CASH) out.push({ x0, x1: xDay(WINDOW_DAYS), v: bal });
    return out;
  }, [tre, xOf]);

  /* lane markers: existence from Lab (commercial); timing from the user edit */
  const laneEvents = useMemo(() => {
    const ids = new Set<string>();
    const list: { e: LedgerEvent; removed: boolean; added: boolean }[] = [];
    const inTarget = new Map(com.events.map((e) => [e.id, e]));
    for (const e of com.events) if (e.kind === 'cash' || e.kind === 'invoice') { ids.add(e.id); list.push({ e, removed: false, added: d.isCurrentChange && d.open('commercial') && !d.base.events.some((b) => b.id === e.id) }); }
    if (d.isCurrentChange && d.open('commercial')) for (const e of d.base.events) if ((e.kind === 'cash' || e.kind === 'invoice') && !inTarget.has(e.id)) list.push({ e, removed: true, added: false });
    // The dragged/edited deposit follows the user edit immediately.
    return list.map((x) => (x.e.id === 'RCV-DEP-001' ? { ...x, e: d.target.events.find((e) => e.id === 'RCV-DEP-001') ?? x.e } : x));
  }, [com, d]);

  const withDay = (id: string, day: number): Terms => {
    const n = cloneTerms(t);
    if (id === 'RCV-DEP-001') n.depositDay = clampDay(day);
    else n.receiptDays[id] = clampDay(day, weekStartDay(Number(id.slice(-1))), LAST_DAY);
    return n;
  };
  const dayAt = (cx: number) => Math.floor((cx - svgRef.current!.getBoundingClientRect().left - ml) / dayW);
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const next = withDay(drag.id, dayAt(e.clientX));
    const cur = state.draft ?? t;
    const a = drag.id === 'RCV-DEP-001' ? cur.depositDay : cur.receiptDays[drag.id];
    const b = drag.id === 'RCV-DEP-001' ? next.depositDay : next.receiptDays[drag.id];
    if (a !== b || !state.draft) { dispatch({ type: 'SET_DRAFT', terms: next }); setDrag({ ...drag, moved: true }); }
  };
  const onUp = () => {
    if (!drag) return;
    const draft = state.draft;
    dispatch({ type: 'SET_DRAFT', terms: null });
    if (drag.moved && draft) {
      const dd = drag.id === 'RCV-DEP-001' ? draft.depositDay : draft.receiptDays[drag.id];
      onCommit(draft, `${drag.id} settlement → ${fmtDayShort(dd)}`);
    } else dispatch({ type: 'SELECT', selection: { kind: 'event', id: drag.id, plan: 'relocate' } });
    setDrag(null);
  };

  const sel = state.selection?.kind === 'event' ? state.selection : null;
  const fb = tre.relocate.breaches[0];
  const clockX = (() => {
    const e = tre.timeline.map((x) => x.event).filter((e) => e.day < state.clock.day || (e.day === state.clock.day && e.seq <= state.clock.seq)).pop();
    return e ? X(e) : xDay(0);
  })();
  const endW = tre.wait.endCash, endR = tre.relocate.endCash;
  let yW = y(endW), yR = y(endR);
  if (Math.abs(yW - yR) < 14) { const m = (yW + yR) / 2; if (endR >= endW) { yR = m - 7; yW = m + 7; } else { yR = m + 7; yW = m - 7; } }
  const endChanged = d.changed.has('END:relocate') && d.open('treasury');

  return (
    <section className="cash" aria-label="Operator cash">
      <div className="ph">
        <h2>Operator cash</h2>
        <span className="sub">Settlement basis, USD</span>
        <span className="sp" />
        <div className="legend" aria-label="Legend">
          <span><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="var(--wait)" strokeWidth="1.6" strokeDasharray="5 3" /></svg>Wait</span>
          <span><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="var(--ink)" strokeWidth="2" /></svg>Relocate</span>
          <span><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="var(--rule-min)" strokeWidth="1.4" /></svg>Minimum $50,000</span>
          {showGhost && <span><svg width="24" height="8"><line x1="0" y1="4" x2="24" y2="4" stroke="var(--sig)" strokeWidth="1.4" strokeDasharray="2 2" /></svg>Before this edit</span>}
        </div>
      </div>
      <div className="chart" ref={ref}>
        <svg ref={svgRef} onPointerMove={onMove} onPointerUp={onUp} role="img" aria-label="Operator cash step chart">
          <defs>
            <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="var(--breach-soft)" /><line x1="0" y1="0" x2="0" y2="5" stroke="var(--breach)" strokeWidth="1" opacity=".5" />
            </pattern>
          </defs>
          {[1, 2, 3, 4].map((k) => <rect key={k} x={xDay(7 * (k - 1))} y={0} width={7 * dayW} height={chartBot} fill={k % 2 ? '#f5f6f3' : 'transparent'} />)}
          {[0, 2_500_000, 5_000_000, 7_500_000, 10_000_000, 12_500_000].map((c) => (
            <g key={c}>
              <line x1={ml} x2={xDay(WINDOW_DAYS)} y1={y(c)} y2={y(c)} stroke="var(--rule-2)" />
              <text x={ml - 6} y={y(c) + 3.5} textAnchor="end" className="l-text">{fmtUSDk(c)}</text>
            </g>
          ))}
          {[0, 7, 14, 21].map((dd) => <text key={dd} x={xDay(dd) + 3} y={chartBot + 14} className="l-text">{fmtDayShort(dd)}</text>)}
          <text x={xDay(WINDOW_DAYS)} y={chartBot + 14} textAnchor="end" className="l-text">31 Jan</text>
          <line x1={ml} x2={xDay(WINDOW_DAYS)} y1={chartBot} y2={chartBot} stroke="var(--rule)" />

          {breachRects.map((b, i) => <rect key={i} className="fade-in" x={b.x0} width={Math.max(3, b.x1 - b.x0)} y={y(MIN_CASH)} height={y(b.v) - y(MIN_CASH)} fill="url(#hatch)" stroke="var(--breach)" strokeWidth={0.6} />)}
          <line x1={ml} x2={xDay(WINDOW_DAYS)} y1={y(MIN_CASH)} y2={y(MIN_CASH)} stroke="var(--rule-min)" strokeWidth={1.4} />
          <text x={xDay(WINDOW_DAYS) + 6} y={y(MIN_CASH) + 4} className="l-text" fill="var(--rule-min)">Min. $50,000</text>

          <path d={path(tre, 'wait')} fill="none" stroke="var(--wait)" strokeWidth={1.6} strokeDasharray="6 4" />
          {showGhost && <path d={path(d.base, 'relocate')} fill="none" stroke="var(--sig)" strokeWidth={1.3} strokeDasharray="2 2.5" opacity={0.8} />}
          <path key={`rel-${state.run?.rev}-${d.open('treasury')}`} className={showGhost ? 'path-new' : ''} d={path(tre, 'relocate')} fill="none" stroke="var(--ink)" strokeWidth={2.1} strokeLinejoin="round" />
          <text x={xDay(WINDOW_DAYS) + 6} y={yW + 4} className="l-text">Wait {fmtUSDk(endW)}</text>
          <g data-anchor="END:chart">
            <text x={xDay(WINDOW_DAYS) + 6} y={yR + 4} className="l-strong" fill={endChanged ? 'var(--sig)' : undefined}>Relocate {fmtUSDk(endR)}</text>
          </g>

          {fb && (() => {
            const row = tre.relocate.rows.find((r) => r.event.id === fb.lowestEventId)!;
            const x = X(row.event), y0 = y(MIN_CASH), y1 = y(MIN_CASH - fb.depth);
            const l1 = `${fmtUSD(-fb.depth)} below minimum${fb.intraday ? ' · same day' : ''}`;
            return (
              <g className="fade-in">
                <line x1={x - 7} x2={x - 7} y1={y0} y2={y1} stroke="var(--breach)" />
                <line x1={x - 10} x2={x - 4} y1={y1} y2={y1} stroke="var(--breach)" />
                <text x={x + 12} y={y1 + 14} className="l-text" fill="var(--breach)" fontWeight={600}>{l1}</text>
                <text x={x + 12} y={y1 + 27} className="l-text">{fb.lowestEventId}{fb.endEventId ? ` → ${fb.endEventId}` : ''}</text>
              </g>
            );
          })()}

          <line x1={clockX} x2={clockX} y1={laneTop} y2={chartBot} stroke="var(--ink-2)" strokeDasharray="2 3" opacity={0.6} />

          {/* settlement lane */}
          <line x1={ml} x2={xDay(WINDOW_DAYS)} y1={laneTop + laneH} y2={laneTop + laneH} stroke="var(--rule)" />
          {laneEvents.map(({ e, removed, added }) => {
            const x = X(e);
            const yy = laneTop + laneH / 2 + 2;
            const row = tre.relocate.rows.find((r) => r.event.id === e.id);
            const isSel = sel?.id === e.id;
            const short = e.id.replace('RCV-ES-', 'R').replace('INV-ES-', 'I').replace('PAY-REL-001', 'PAY').replace('RCV-DEP-001', 'DEP');
            const ch = d.changed.has(`${e.id}:gross`) || d.changed.has(`${e.id}:date`) || d.changed.has(`${e.id}:cash`);
            const stroke = removed ? 'var(--faint)' : ch ? 'var(--sig)' : 'var(--ink)';
            let shape;
            if (e.kind === 'invoice') shape = <rect x={x - 4} y={yy - 4} width={8} height={8} fill="#fff" stroke={stroke} strokeWidth={isSel ? 2 : 1.2} />;
            else if (e.category === 'relocation_payment') shape = <path d={`M${x - 5},${yy - 4} h10 l-5,9z`} fill={removed ? 'none' : stroke} stroke={stroke} strokeDasharray={e.pending ? '2 1.5' : undefined} />;
            else shape = <path d={`M${x - 5},${yy + 5} h10 l-5,-9z`} fill={removed ? 'none' : e.category === 'deposit_receipt' ? '#fff' : stroke} stroke={stroke} strokeWidth={isSel ? 2 : 1.2} />;
            return (
              <g key={e.id + (removed ? '-rm' : '')} className={e.draggable && !removed ? 'drag' : 'hit'} data-anchor={`${e.id}:marker`} opacity={removed ? 0.75 : 1}
                onPointerDown={e.draggable && !removed ? (pe) => { pe.stopPropagation(); (pe.target as Element).setPointerCapture?.(pe.pointerId); setDrag({ id: e.id, moved: false }); } : undefined}
                onClick={e.draggable ? undefined : () => dispatch({ type: 'SELECT', selection: { kind: 'event', id: e.id, plan: 'relocate' } })}>
                <rect x={x - 10} y={laneTop} width={20} height={laneH} fill="transparent" />
                {e.draggable && !removed && <rect x={x - 8} y={yy - 8} width={16} height={16} rx={2} fill="none" stroke="var(--faint)" strokeDasharray="2 2" />}
                {shape}
                {removed && <line x1={x - 7} x2={x + 7} y1={yy - 7} y2={yy + 7} stroke="var(--ink-2)" />}
                <text x={x + (e.id === 'RCV-DEP-001' ? (t.depositPosition === 'before' ? -9 : 9) : e.id === 'PAY-REL-001' ? (t.depositPosition === 'before' ? 8 : -8) : 0)} y={laneTop + 6} textAnchor="middle" className="l-mono" fontSize={9.5} fill={removed ? 'var(--faint)' : ch ? 'var(--sig)' : undefined}>{short}</text>
                <title>{`${e.id} · ${e.label}${row ? ` · cash ${fmtUSD(row.cashDelta, { sign: true })}` : ''}${e.draggable ? ' · drag to move settlement date' : ''}${removed ? ' · removed in this revision' : ''}`}</title>
                {added && <circle cx={x} cy={yy} r={9} fill="none" stroke="var(--sig)" />}
              </g>
            );
          })}

          {/* clickable points: both plans at every cash event */}
          {tre.timeline.filter((x) => x.event.kind === 'cash' || x.event.kind === 'window').map((tt) => {
            const x = X(tt.event);
            return (
              <g key={tt.event.id}>
                <g className="hit" onClick={() => dispatch({ type: 'SELECT', selection: { kind: 'event', id: tt.event.id, plan: 'wait', pop: true } })}>
                  <circle cx={x} cy={y(tt.waitBalance)} r={8} fill="transparent" />
                  <circle cx={x} cy={y(tt.waitBalance)} r={2.6} fill="#fff" stroke="var(--wait)" strokeWidth={1.3} />
                </g>
                {tt.relocate && (
                  <g className="hit" data-anchor={`${tt.event.id}:headroom`} data-primary="1" onClick={() => dispatch({ type: 'SELECT', selection: { kind: 'event', id: tt.event.id, plan: 'relocate', pop: true } })}>
                    <circle cx={x} cy={y(tt.relocateBalance)} r={8} fill="transparent" />
                    <circle cx={x} cy={y(tt.relocateBalance)} r={sel?.id === tt.event.id ? 4.5 : 3.2} fill={tt.relocate.breach ? 'var(--breach)' : 'var(--ink)'} stroke="#fff" strokeWidth={1.4} />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        {sel?.pop && <PointPopover r={tre} id={sel.id} plan={sel.plan} x={xOf.get(sel.id) ?? 0} w={w} onClose={() => dispatch({ type: 'SELECT', selection: null })} onEvidence={(id) => dispatch({ type: 'AUDIT', open: true, focus: id })} />}
      </div>
    </section>
  );
}

function PointPopover({ r, id, plan, x, w, onClose, onEvidence }: { r: EngineResult; id: string; plan?: 'wait' | 'relocate'; x: number; w: number; onClose: () => void; onEvidence: (id: string) => void }) {
  const tt = r.timeline.find((t) => t.event.id === id);
  if (!tt) return null;
  const prev = tt.index > 0 ? r.timeline[tt.index - 1] : null;
  const col = (which: 'wait' | 'relocate') => {
    const row = tt[which];
    const bal = which === 'wait' ? tt.waitBalance : tt.relocateBalance;
    const open = row ? row.opening : prev ? (which === 'wait' ? prev.waitBalance : prev.relocateBalance) : bal;
    return { open, amt: row ? fmtUSD(row.cashDelta, { sign: true }) : 'no event', close: bal, head: bal - MIN_CASH };
  };
  const W = col('wait'), R = col('relocate');
  const left = Math.min(Math.max(8, x - 150), w - 318);
  return (
    <div className="pop" style={{ left, top: 46 }} role="dialog" aria-label={`Balances at ${id}`}>
      <button className="x" onClick={onClose} aria-label="Close">×</button>
      <div className="h"><b className="mono" style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>{id}</b> <span style={{ color: 'var(--muted)' }}>{fmtDay(tt.event.day)} · seq {tt.event.seq}</span></div>
      <div style={{ marginBottom: 4 }}>{tt.event.label}</div>
      <table>
        <thead><tr><th /><th style={{ color: plan === 'wait' ? 'var(--sig)' : undefined }}>Wait</th><th style={{ color: plan !== 'wait' ? 'var(--sig)' : undefined }}>Relocate</th></tr></thead>
        <tbody>
          <tr><td>Opening balance</td><td>{fmtUSD(W.open)}</td><td>{fmtUSD(R.open)}</td></tr>
          <tr><td>Event amount</td><td>{W.amt}</td><td>{R.amt}</td></tr>
          <tr><td>Closing balance</td><td>{fmtUSD(W.close)}</td><td className={R.close < MIN_CASH ? 'neg' : ''}>{fmtUSD(R.close)}</td></tr>
          <tr><td>Minimum required</td><td>{fmtUSD(MIN_CASH)}</td><td>{fmtUSD(MIN_CASH)}</td></tr>
          <tr><td>Headroom</td><td>{fmtUSD(W.head, { sign: true })}</td><td className={R.head < 0 ? 'neg' : ''}>{fmtUSD(R.head, { sign: true })}</td></tr>
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 4, marginTop: 6, flexWrap: 'wrap' }}>
        {tt.event.sourceIds.map((s) => <button key={s} className="idb" onClick={() => onEvidence(s)}>{s.replace(':', ' · ')}</button>)}
      </div>
    </div>
  );
}
