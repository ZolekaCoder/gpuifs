import { useLayoutEffect, useRef, useState, type Dispatch } from 'react';
import { evidenceLabel } from '../engine';
import { ROLE } from '../agents/types';
import type { Action, Annotation, Trace, UIState } from './store';

const EMPTY_A: Annotation[] = [];
const EMPTY_T: Trace[] = [];
type Rect = { x: number; y: number; w: number; h: number };
interface Placed { a: Annotation; card: Rect; anchor: Rect; compact: boolean }
interface TracePos { id: string; from: Rect; to: Rect; label: string; born: number }

/** Locate the on-screen element for an anchor ID (prefers primary, visible elements). */
function locate(anchor: string): Rect | null {
  const tryOne = (sel: string) => {
    const els = [...document.querySelectorAll<HTMLElement>(`[data-anchor="${CSS.escape(sel)}"]`)];
    const vis = els.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight);
    const hit = vis.find((v) => v.el.dataset.primary) ?? vis[0];
    return hit ? { x: hit.r.left, y: hit.r.top, w: hit.r.width, h: hit.r.height } : null;
  };
  const obj = anchor.split(':').slice(0, -1).join(':') || anchor;
  return tryOne(anchor) ?? tryOne(`${obj}:marker`) ?? tryOne(`${obj}:gross`) ?? tryOne(`${obj}:headroom`) ?? tryOne(`${obj}:date`);
}

const overlap = (a: Rect, b: Rect, pad = 6) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

function place(anchor: Rect, w: number, h: number, taken: Rect[], avoid: Rect[]): Rect {
  const cx = anchor.x + anchor.w / 2, cy = anchor.y + anchor.h / 2;
  const c: Rect[] = [
    { x: anchor.x + anchor.w + 22, y: cy - h / 2, w, h },
    { x: cx + 14, y: anchor.y - h - 18, w, h },
    { x: cx - w - 14, y: anchor.y - h - 18, w, h },
    { x: cx + 14, y: anchor.y + anchor.h + 18, w, h },
    { x: anchor.x - w - 22, y: cy - h / 2, w, h },
    { x: cx - w - 14, y: anchor.y + anchor.h + 18, w, h },
    { x: cx + 30, y: anchor.y - h - 56, w, h },
    { x: cx - w - 30, y: anchor.y - h - 56, w, h },
    { x: cx + 30, y: anchor.y + anchor.h + 56, w, h },
  ];
  const W = window.innerWidth, H = window.innerHeight;
  const fits = (r: Rect) => r.x > 6 && r.y > 44 && r.x + r.w < W - 6 && r.y + r.h < H - 42;
  return c.find((r) => fits(r) && !taken.some((t) => overlap(t, r)) && !avoid.some((t) => overlap(t, r, 2)))
    ?? c.find((r) => fits(r) && !taken.some((t) => overlap(t, r)))
    ?? c.find(fits) ?? c[0];
}

const edgePoint = (card: Rect, p: { x: number; y: number }) => ({
  x: Math.max(card.x, Math.min(p.x, card.x + card.w)),
  y: Math.max(card.y, Math.min(p.y, card.y + card.h)),
});

export function AnnotationLayer({ state, dispatch, onApply }: { state: UIState; dispatch: Dispatch<Action>; onApply: () => void }) {
  const run = state.run;
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [traces, setTraces] = useState<TracePos[]>([]);
  const last = useRef('');
  const sizes = useRef(new Map<string, { w: number; h: number }>());

  const annots = run && run.status !== 'local' ? run.annotations : EMPTY_A;
  const rawTraces = run?.traces ?? EMPTY_T;

  useLayoutEffect(() => {
    let raf = 0;
    const frame = () => {
      const recent = [...annots].sort((a, b) => b.seq - a.seq);
      const fullAgents = new Set(recent.slice(0, 2).map((a) => a.agent));
      const anchors = annots.map((a) => locate(a.anchor));
      const out: Placed[] = [];
      const taken: Rect[] = [];
      const avoid = anchors.filter(Boolean) as Rect[];
      // Place in seq order so earlier findings keep their spot.
      [...annots].sort((a, b) => a.seq - b.seq).forEach((a) => {
        const anchor = locate(a.anchor);
        if (!anchor) return;
        const compact = a.state !== 'proposal' && a.state !== 'evaluating' && !fullAgents.has(a.agent) && !(a.severity === 'breach');
        const sz = sizes.current.get(a.key + (compact ? ':c' : ':f')) ?? { w: compact ? 210 : 250, h: compact ? 36 : a.state === 'proposal' ? 108 : 66 };
        const card = place(anchor, sz.w, sz.h, taken, avoid.filter((r) => r !== anchor));
        taken.push(card);
        out.push({ a, card, anchor, compact });
      });
      const tp: TracePos[] = [];
      for (const t of rawTraces) {
        const f = locate(t.from), to = locate(t.to);
        if (f && to) tp.push({ id: t.id, from: f, to, label: `${ROLE[t.fromAgent].mono} → ${ROLE[t.toAgent].mono}`, born: t.born });
      }
      const key = JSON.stringify([out.map((p) => [p.a.key, p.a.state, p.compact, Math.round(p.card.x), Math.round(p.card.y), Math.round(p.anchor.x), Math.round(p.anchor.y)]), tp.map((t) => [t.id, Math.round(t.from.x), Math.round(t.to.y)])]);
      if (key !== last.current) {
        last.current = key;
        setPlaced(out);
        setTraces(tp);
      }
      raf = requestAnimationFrame(frame);
    };
    if (annots.length || rawTraces.length) raf = requestAnimationFrame(frame);
    else if (last.current !== '') { setPlaced([]); setTraces([]); last.current = ''; }
    return () => cancelAnimationFrame(raf);
  }, [annots, rawTraces]);

  // Expire traces (the source finding stays).
  useLayoutEffect(() => {
    if (!rawTraces.length) return;
    const id = setInterval(() => dispatch({ type: 'TICK' }), 300);
    return () => clearInterval(id);
  }, [rawTraces.length]);

  const measure = (key: string) => (el: HTMLDivElement | null) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const prev = sizes.current.get(key);
    if (!prev || Math.abs(prev.w - r.width) > 2 || Math.abs(prev.h - r.height) > 2) sizes.current.set(key, { w: r.width, h: r.height });
  };

  if (!placed.length && !traces.length) return null;
  const newest = Math.max(0, ...placed.map((p) => p.a.seq));

  return (
    <div className="annot-layer" aria-live="polite">
      <svg aria-hidden>
        {traces.map((t) => {
          const a = { x: t.from.x + t.from.w / 2, y: t.from.y + t.from.h / 2 };
          const b = { x: t.to.x + t.to.w / 2, y: t.to.y + t.to.h / 2 };
          const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - Math.max(40, Math.abs(a.x - b.x) * 0.18);
          const age = Date.now() - t.born;
          return (
            <g key={t.id} style={{ opacity: age > 1500 ? 0 : 1, transition: 'opacity 600ms ease' }}>
              <path d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`} fill="none" stroke="var(--sig)" strokeWidth={1.6} strokeDasharray="1200" strokeDashoffset="1200" style={{ animation: 'draw 900ms cubic-bezier(0.16,1,0.3,1) forwards' }} />
              <circle cx={b.x} cy={b.y} r={4} fill="var(--sig)" />
              <g transform={`translate(${mx},${my + 8})`}>
                <rect x={-28} y={-9} width={56} height={17} rx={3} fill="#15181b" />
                <text x={0} y={3.5} textAnchor="middle" fill="#eef1f3" style={{ font: '600 10px var(--mono)' }}>{t.label}</text>
              </g>
            </g>
          );
        })}
        {placed.map(({ a, card, anchor, compact }) => {
          const p = { x: anchor.x + anchor.w / 2, y: anchor.y + anchor.h / 2 };
          const e = edgePoint(card, p);
          const current = a.seq === newest || a.state === 'evaluating';
          const col = a.severity === 'breach' ? '#c2362c' : a.state === 'proposal' ? 'var(--ink-2)' : current ? 'var(--sig)' : '#7d868f';
          return (
            <g key={a.key}>
              <rect x={anchor.x - 2} y={anchor.y - 2} width={anchor.w + 4} height={anchor.h + 4} rx={3} fill="none" stroke={col} strokeWidth={1} strokeDasharray={a.state === 'proposal' ? '3 2' : undefined} opacity={compact ? 0.6 : 1} />
              <line x1={e.x} y1={e.y} x2={p.x} y2={p.y} stroke={col} strokeWidth={1} strokeDasharray={a.state === 'proposal' ? '3 2' : undefined} />
              <circle cx={p.x} cy={p.y} r={2.4} fill={col} />
            </g>
          );
        })}
      </svg>
      {placed.map(({ a, card, compact }) => {
        const role = ROLE[a.agent];
        const cls = `annot ${a.state} ${a.severity === 'breach' ? 'breach' : ''} ${compact ? 'compact' : ''}`;
        return (
          <div key={a.key} ref={measure(a.key + (compact ? ':c' : ':f'))} className={cls} style={{ left: card.x, top: card.y }} role="note"
            aria-label={`${role.name}: ${a.text}`}>
            <div className="who">
              <span className="mb">{role.mono}</span>{role.name}
              <span className="state">{a.state === 'evaluating' ? 'evaluating' : a.state === 'proposal' ? 'proposal · unsigned' : a.state === 'checked' ? 'checked' : a.anchor.replace(':', ' · ')}</span>
            </div>
            <div className="txt">{a.state === 'evaluating' ? `Checking ${a.anchor.replace(':', ' · ')}` : a.text}</div>
            {a.evidenceId && (
              <div className="ev">
                <button className="idb" style={{ color: 'inherit', borderColor: 'currentColor', opacity: 0.85 }} onClick={() => dispatch({ type: 'AUDIT', open: true, focus: a.evidenceId! })}>{evidenceLabel(a.evidenceId)}</button>
              </div>
            )}
            {a.state === 'proposal' && state.run?.proposal && (
              <>
                <div className="ev">Engine outcome if applied: {state.run.proposal.outcome}</div>
                <div className="acts">
                  <button className="lbtn primary" onClick={onApply}>Apply as new revision</button>
                  <button className="lbtn" onClick={() => dispatch({ type: 'DISMISS_PROPOSAL' })}>Dismiss</button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
