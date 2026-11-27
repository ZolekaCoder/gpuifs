import { useEffect, useRef, type Dispatch } from 'react';
import {
  fmtUSD, fmtDayShort, cloneTerms, LAST_DAY, weekStartDay, weekEndDay, MIN_CASH, compareEvents,
  type LedgerEvent, type LedgerRow, type Terms,
} from '../engine';
import { currentRevision, type Action, type UIState } from './store';
import type { Display } from './display';

const DESC: Record<string, string> = {
  window_open: 'Opening balance', relocation_payment: 'Supplier relocation payment', deposit_receipt: 'Lab prepayment',
  service_invoice: 'Invoice · early service', service_receipt: 'Receipt · early service',
};

export function PaymentSheet({ state, dispatch, d, onCommit }: { state: UIState; dispatch: Dispatch<Action>; d: Display; onCommit: (t: Terms, label: string) => void }) {
  const t = currentRevision(state).terms;
  const com = d.res('commercial');
  const tre = d.res('treasury');
  const proc = d.res('procurement');
  const scrollRef = useRef<HTMLDivElement>(null);

  const isFin = (e: LedgerEvent) => e.kind === 'cash' || e.kind === 'invoice' || e.category === 'window_open';
  const inCom = new Map(com.events.filter(isFin).map((e) => [e.id, e]));
  const removed = d.isCurrentChange && d.open('commercial') ? d.base.events.filter((e) => isFin(e) && !inCom.has(e.id)) : [];
  const rows: { e: LedgerEvent; removed: boolean }[] = [
    ...[...inCom.values()].map((e) => ({ e: e.id === 'RCV-DEP-001' ? d.target.events.find((x) => x.id === e.id) ?? e : e, removed: false })),
    ...removed.map((e) => ({ e, removed: true })),
  ].sort((a, b) => compareEvents(a.e, b.e));
  const R = new Map(tre.relocate.rows.map((r) => [r.event.id, r]));
  const B = new Map(d.base.relocate.rows.map((r) => [r.event.id, r]));

  // Keep the field an agent is attached to in view.
  const focusAnchor = state.run?.annotations.slice(-1)[0]?.anchor;
  useEffect(() => {
    if (!focusAnchor || !scrollRef.current) return;
    const box = scrollRef.current;
    const el = box.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(focusAnchor)}"]`);
    if (!el) return;
    const top = el.offsetTop - 26, bottom = el.offsetTop + el.offsetHeight + 26;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }, [focusAnchor]);

  const setDate = (e: LedgerEvent, day: number) => {
    const n = cloneTerms(t);
    if (e.id === 'RCV-DEP-001') n.depositDay = day; else n.receiptDays[e.id] = day;
    onCommit(n, `${e.id} settlement → ${fmtDayShort(day)}`);
  };
  const setPos = (pos: 'before' | 'after') => onCommit({ ...cloneTerms(t), depositPosition: pos, depositDay: 0 }, pos === 'after' ? 'Deposit settles after supplier payment' : 'Deposit settles before supplier payment');

  const cell = (anchor: string, content: React.ReactNode, extra = '') => {
    const c = d.changed.get(anchor);
    const show = c && c.agent !== 'you' ? <span className="was">{c.from}</span> : null;
    return <td className={`${extra} ${c ? 'chg-cell' : ''}`} data-anchor={anchor}>{content}{show}</td>;
  };
  const clockIdx = (e: LedgerEvent) => e.day === state.clock.day && e.seq === state.clock.seq;
  const selId = state.selection?.kind === 'event' ? state.selection.id : null;

  return (
    <section className="sheet" aria-label="Payment timeline">
      <div className="ph">
        <h2>Payment timeline</h2>
        <span className="sub">Relocate plan · intraday order shown by sequence · invoices do not move cash</span>
      </div>
      <div className="scroll" ref={scrollRef}>
        <table>
          <thead>
            <tr>
              <th className="l">Date</th><th className="l">Order</th><th className="l">Event</th><th className="l">Description</th>
              <th>Gross</th><th>Credit</th><th>Cash</th><th>Balance</th><th>Headroom</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ e, removed: rm }) => {
              const row: LedgerRow | undefined = rm ? B.get(e.id) : R.get(e.id);
              const gross = e.category === 'relocation_payment' ? proc.events.find((x) => x.id === e.id) : e;
              const editable = (e.category === 'deposit_receipt' || e.category === 'service_receipt') && !rm;
              const k = e.category === 'service_receipt' ? Number(e.id.slice(-1)) : 0;
              const lo = e.category === 'service_receipt' ? weekStartDay(k) : 0;
              const sameDayAsPay = e.id === 'RCV-DEP-001' && e.day === 0;
              const hr = row ? row.headroom : null;
              return (
                <tr key={e.id + (rm ? '-rm' : '')} className={`${rm ? 'removed' : ''} ${clockIdx(e) ? 'cur' : ''} ${selId === e.id ? 'sel' : ''}`}
                  onClick={() => !rm && dispatch({ type: 'SELECT', selection: { kind: 'event', id: e.id, plan: 'relocate', pop: true } })}>
                  <td className="l" data-anchor={`${e.id}:date`}>
                    {editable ? (
                      <select className="cellsel" aria-label={`${e.id} settlement date`} value={e.day} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => setDate(e, Number(ev.target.value))}>
                        {Array.from({ length: LAST_DAY + 1 - lo }, (_, i) => lo + i).map((dd) => <option key={dd} value={dd}>{fmtDayShort(dd)}</option>)}
                      </select>
                    ) : fmtDayShort(e.day)}
                  </td>
                  <td className={`l ${d.changed.has('RCV-DEP-001:date') && e.id === 'RCV-DEP-001' ? 'chg-cell' : ''}`}>
                    {sameDayAsPay && !rm ? (
                      <span style={{ display: 'inline-flex', gap: 2 }} onClick={(ev) => ev.stopPropagation()}>
                        <button className="minibtn" aria-pressed={t.depositPosition === 'before'} onClick={() => setPos('before')} title="Before supplier payment">Before</button>
                        <button className="minibtn" aria-pressed={t.depositPosition === 'after'} onClick={() => setPos('after')} title="After supplier payment">After</button>
                      </span>
                    ) : <span style={{ color: 'var(--faint)' }}>{e.seq}</span>}
                  </td>
                  <td className="id">{e.id}</td>
                  <td className="desc" title={e.label}>{rm ? 'Removed in this revision' : DESC[e.category] ?? e.label}{e.hypothetical && !rm ? ' · proposed' : ''}</td>
                  {cell(`${e.id}:gross`, e.category === 'window_open' ? '' : gross?.pending ? 'quote req.' : fmtUSD(gross?.docAmount ?? 0))}
                  {cell(`${e.id}:credit`, row && row.creditApplied ? `−${fmtUSD(row.creditApplied)}` : '')}
                  {cell(`${e.id}:cash`, e.category === 'window_open' ? '' : row ? (row.cashDelta === 0 ? '$0' : fmtUSD(row.cashDelta, { sign: true })) : '')}
                  <td>{row ? fmtUSD(row.closing) : ''}</td>
                  {cell(`${e.id}:headroom-cell`, hr == null ? '' : fmtUSD(hr, { sign: true }), hr != null && hr < 0 ? 'neg' : '')}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="l" colSpan={4}>End of window · 31 Jan · Wait {fmtUSD(tre.wait.endCash)}</td>
              <td colSpan={3} />
              <td className={d.changed.has('END:relocate') && d.open('treasury') ? 'chg-cell' : ''} data-anchor="END:sheet">{fmtUSD(tre.relocate.endCash)}</td>
              <td className={tre.relocate.minHeadroom < 0 ? 'neg' : ''}>min {fmtUSD(tre.relocate.minHeadroom, { sign: true })}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

export { MIN_CASH, weekEndDay };
