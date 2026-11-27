import { useLayoutEffect, useRef, useState, type Dispatch } from 'react';
import {
  WINDOW_DAYS, LAST_DAY, fmtDayShort, cloneTerms, autoBays, SITE_A_RACKS,
  type Terms,
} from '../engine';
import { currentRevision, type Action, type UIState } from './store';
import type { Display } from './display';
import { Icon } from './Shell';

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, set] = useState({ w: 600, h: 200 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => set({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function Schedule({ state, dispatch, d, onCommit }: { state: UIState; dispatch: Dispatch<Action>; d: Display; onCommit: (t: Terms, label: string) => void }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState(false);
  const t = currentRevision(state).terms;
  const sch = d.res('schedule');
  const com = d.res('commercial');
  const n = t.placements.length;

  const ml = 150, mr = 64, top = 22;
  const dayW = (w - ml - mr) / WINDOW_DAYS;
  const x = (day: number) => ml + day * dayW;
  const rowH = Math.min(40, (h - top - 8) / 3);
  const rowY = (i: number) => top + 6 + i * rowH;

  const ev = (id: string) => sch.events.find((e) => e.id === id);
  const L = sch.terms.commissioningLeadDays;
  const moved = sch.terms.placements.map((p) => p.rackId);
  const fixed = SITE_A_RACKS.filter((r) => !moved.includes(r.id)).map((r) => r.id);
  const comEv = ev('PHY-COM-B01'), accEv = ev('PHY-ACC-B01');
  const comChange = d.changed.get('PHY-COM-B01:effective');
  const oldCom = comChange ? d.base.events.find((e) => e.id === 'PHY-COM-B01') : undefined;

  const setLead = (v: number) => onCommit({ ...cloneTerms(t), commissioningLeadDays: Math.max(3, Math.min(21, v)) }, `Commissioning lead → ${Math.max(3, Math.min(21, v))} days`);
  const setRacks = (k: number) => {
    k = Math.max(0, Math.min(4, k));
    const movable = SITE_A_RACKS.filter((r) => r.movable).map((r) => r.id);
    const keep = t.placements.slice(0, k);
    const add = movable.filter((id) => !keep.some((p) => p.rackId === id)).slice(0, k - keep.length);
    const bays = autoBays({ ...t, placements: keep }, add);
    onCommit({ ...cloneTerms(t), placements: [...keep, ...add.map((id, i) => ({ rackId: id, bay: bays[i] }))] }, `Racks moved → ${k}`);
  };

  const dayAt = (clientX: number) => Math.round((clientX - svgRef.current!.getBoundingClientRect().left - ml) / dayW);
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const v = Math.max(3, Math.min(21, dayAt(e.clientX)));
    if (v !== (state.draft ?? t).commissioningLeadDays) dispatch({ type: 'SET_DRAFT', terms: { ...cloneTerms(t), commissioningLeadDays: v } });
  };
  const onUp = () => {
    if (!drag) return;
    setDrag(false);
    const v = state.draft?.commissioningLeadDays;
    dispatch({ type: 'SET_DRAFT', terms: null });
    if (v != null && v !== t.commissioningLeadDays) setLead(v);
  };

  const leadChanged = d.changed.has('OPS-COMM-07:lead');
  const racksChanged = d.changed.has('SCHED:racks');
  const segs: { from: number; to: number; label: string; fill: string; hatch?: boolean }[] = [];
  if (n > 0) {
    segs.push({ from: 0, to: 1, label: 'Transit', fill: '#3a4048' });
    segs.push({ from: 1, to: 2, label: 'Inst.', fill: '#454c55' });
    segs.push({ from: 2, to: Math.min(L, WINDOW_DAYS), label: 'Powered · burn-in', fill: '#5a636d' });
    if (comEv) {
      if (accEv) segs.push({ from: accEv.day, to: WINDOW_DAYS, label: 'Commissioned · accepted (partial)', fill: '#8b96a1' });
      else segs.push({ from: comEv.day, to: WINDOW_DAYS, label: 'Commissioned · not accepted (MSA §4.2)', fill: '#6d7782', hatch: true });
    }
  }
  const weeks = [1, 2, 3, 4];
  const billable = com.billableWeeks;
  const prevBillable = d.base.billableWeeks;
  const clockX = x(state.clock.day) + dayW * Math.min(0.9, state.clock.seq / 100);

  return (
    <section className="sched" aria-label="Commissioning schedule">
      <div className="ph">
        <h2>Commissioning schedule</h2>
        <span className="sub">Operations · OPS-COMM-07 crew plan</span>
        <span className="sp" />
        <span className="ctl">Racks moved
          <span className={`stepper ${racksChanged ? 'chg' : ''}`} data-anchor="SCHED:racks">
            <button aria-label="Fewer racks" onClick={() => setRacks(n - 1)}><Icon name="minus" /></button>
            <output>{n}</output>
            <button aria-label="More racks" onClick={() => setRacks(n + 1)}><Icon name="plus" /></button>
          </span>
        </span>
        <span className="ctl">Commissioning lead
          <span className={`stepper ${leadChanged ? 'chg' : ''}`} data-anchor="OPS-COMM-07:lead">
            <button aria-label="Shorter commissioning" onClick={() => setLead(t.commissioningLeadDays - 1)}><Icon name="minus" /></button>
            <output>{(state.draft ?? t).commissioningLeadDays} days</output>
            <button aria-label="Longer commissioning" onClick={() => setLead(t.commissioningLeadDays + 1)}><Icon name="plus" /></button>
          </span>
        </span>
      </div>
      <div ref={ref} style={{ position: 'relative', minHeight: 0 }}>
        <svg ref={svgRef} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} role="img" aria-label="Rack deployment Gantt chart">
          <defs>
            <pattern id="unacc" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="#6d7782" /><line x1="0" y1="0" x2="0" y2="5" stroke="#3d444c" strokeWidth="1.6" />
            </pattern>
          </defs>
          {weeks.map((k) => (
            <g key={k}>
              <rect x={x(7 * (k - 1))} y={0} width={7 * dayW} height={h} fill={k % 2 ? '#1b1f23' : '#181b1f'} />
              <text x={x(7 * (k - 1)) + 5} y={14} className="g-text">Week {k} · {fmtDayShort(7 * (k - 1))}</text>
            </g>
          ))}
          {Array.from({ length: WINDOW_DAYS + 1 }, (_, i) => <line key={i} x1={x(i)} x2={x(i)} y1={top} y2={top + 4} stroke="#4a525b" />)}

          {/* Row 0: fixed racks at Site A */}
          <text x={12} y={rowY(0) + rowH / 2 - 2} className="g-strong">{fixed.length ? `${fixed[0]}–${fixed[fixed.length - 1]}` : '—'} · Site A</text>
          <text x={12} y={rowY(0) + rowH / 2 + 11} className="g-text">{fixed.length} racks · awaiting power</text>
          <rect x={x(0)} y={rowY(0) + 7} width={x(WINDOW_DAYS) - x(0)} height={rowH - 14} rx={2} fill="#2c3238" stroke="#3a4148" />
          <text x={x(0) + 8} y={rowY(0) + rowH / 2 + 4} className="g-text">Installed · unpowered (utility delay, SITE-A-SCH R3)</text>
          <path d={`M${x(WINDOW_DAYS) + 6},${rowY(0) + rowH / 2} l6,-6 l6,6 l-6,6z`} fill="none" stroke="#98a1a9" />
          <text x={x(WINDOW_DAYS) + 22} y={rowY(0) + rowH / 2 + 4} className="g-text">01 Feb</text>

          {/* Row 1: relocated racks */}
          <text x={12} y={rowY(1) + rowH / 2 - 2} className="g-strong">{n ? `${moved.join(', ')}` : 'No relocation'}</text>
          <text x={12} y={rowY(1) + rowH / 2 + 11} className="g-text">{n ? `→ Site B ${sch.terms.placements.map((p) => p.bay).join(', ')}` : 'Wait for Site A'}</text>
          {segs.map((s, i) => {
            const sw = Math.max(0, x(s.to) - x(s.from));
            return (
              <g key={i} className="fade-in">
                <rect x={x(s.from) + 0.5} y={rowY(1) + 7} width={Math.max(0, sw - 1)} height={rowH - 14} rx={2} fill={s.hatch ? 'url(#unacc)' : s.fill} />
                {sw > s.label.length * 5.6 + 10 && <text x={x(s.from) + 6} y={rowY(1) + rowH / 2 + 4} className="g-text" fill="#eef1f3">{s.label}</text>}
              </g>
            );
          })}
          {oldCom && comEv && oldCom.day !== comEv.day && (
            <g>
              <path d={`M${x(oldCom.day)},${rowY(1) + 2} l6,6 l-6,6 l-6,-6z`} fill="none" stroke="#98a1a9" strokeDasharray="2 2" />
              <text x={x(oldCom.day) + 9} y={rowY(1) + 12} className="g-text">was {fmtDayShort(oldCom.day)}</text>
            </g>
          )}
          {comEv && (
            <g data-anchor="PHY-COM-B01:effective" className="drag" onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); setDrag(true); }}>
              <rect x={x(comEv.day) - 12} y={rowY(1)} width={24} height={rowH} fill="transparent" />
              <line x1={x(comEv.day)} x2={x(comEv.day)} y1={rowY(1) + 2} y2={rowY(1) + rowH - 2} stroke={comChange ? 'var(--sig-g)' : '#e3e7ea'} strokeWidth={1.5} />
              <path d={`M${x(comEv.day)},${rowY(1) + rowH - 14} l6,6 l-6,6 l-6,-6z`} fill={comChange ? 'var(--sig-g)' : '#e3e7ea'} stroke="#121417" />
              <title>Drag to change commissioning date (PHY-COM-B01)</title>
            </g>
          )}

          {/* Row 2: billable weeks under the amendment */}
          <text x={12} y={rowY(2) + rowH / 2 - 2} className="g-strong">Billable weeks</text>
          <text x={12} y={rowY(2) + rowH / 2 + 11} className="g-text">AMD-LAB-01 §2.1 · proposed</text>
          {weeks.map((k) => {
            const on = billable.includes(k);
            const was = prevBillable.includes(k) && !on && d.open('commercial') && d.isCurrentChange;
            const x0 = x(7 * (k - 1)) + 2, ww = 7 * dayW - 4;
            return (
              <g key={k} data-anchor={`WEEK-${k}:billable`}>
                <rect x={x0} y={rowY(2) + 8} width={ww} height={rowH - 16} rx={2} fill={on ? '#c9d0d6' : 'transparent'} stroke={was ? 'var(--sig-g)' : '#4a525b'} strokeDasharray={on ? undefined : '3 3'} />
                <text x={x0 + 6} y={rowY(2) + rowH / 2 + 4} className="g-text" fill={on ? '#15181b' : was ? 'var(--sig-g)' : '#7f8890'}>
                  {on ? `W${k} · ${n} × $6,000` : was ? `W${k} · no longer billable` : `W${k} · not billable`}
                </text>
              </g>
            );
          })}

          <line x1={clockX} x2={clockX} y1={top} y2={h} stroke="#e3e7ea" strokeWidth={1} strokeDasharray="2 3" opacity={0.7} />
        </svg>
      </div>
    </section>
  );
}
