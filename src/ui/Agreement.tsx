import { useState, type Dispatch } from 'react';
import { cloneTerms, fmtUSD, usd, EARLY_SERVICE_RATE, type Terms } from '../engine';
import { currentRevision, type Action, type UIState } from './store';
import type { Display } from './display';

export function Agreement({ state, dispatch, d, onCommit }: { state: UIState; dispatch: Dispatch<Action>; d: Display; onCommit: (t: Terms, label: string) => void }) {
  const t = currentRevision(state).terms;
  const com = d.res('commercial');
  const proc = d.res('procurement');
  const n = t.placements.length;
  const [quote, setQuote] = useState('');
  const edit = (patch: Partial<Terms>, label: string) => onCommit({ ...cloneTerms(t), ...patch }, label);
  const cls = (anchor: string) => (d.changed.has(anchor) ? 'chg-cell' : '');
  const was = (anchor: string) => {
    const c = d.changed.get(anchor);
    return c && c.agent !== 'you' ? <span className="was">{c.from}</span> : null;
  };
  const ev = (id: string, label: string) => <button className="idb" onClick={() => dispatch({ type: 'AUDIT', open: true, focus: id })}>{label}</button>;
  const charges = com.summary.earlyServiceCharges;

  return (
    <section className="agree" aria-label="Commercial agreement">
      <div className="ph">
        <h2>Commercial agreement</h2>
        <span className="sub">Signed terms are fixed; amendment terms are proposals until signed</span>
      </div>
      <table>
        <thead>
          <tr>
            <th className="k">Term</th>
            <th>Customer contract {ev('MSA-CUST-2026:§4.2', 'MSA-CUST-2026')} <span className="tg signed">Signed</span></th>
            <th className="prop">Lab amendment {ev('AMD-LAB-01:§2.1', 'AMD-LAB-01')} <span className="tg prop">Proposed · unsigned</span></th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="k">Billing trigger</td>
            <td className="signed">All 8 racks accepted · §4.2</td>
            <td className={`prop ${cls('AMD-LAB-01:status')}`} data-anchor="AMD-LAB-01:status">
              <div className="ctlrow" data-anchor="AMD-LAB-01:partialAcceptance">
                <button className="lbtn" aria-pressed={t.partialAcceptance} onClick={() => edit({ partialAcceptance: !t.partialAcceptance }, t.partialAcceptance ? 'Signed terms only (no partial acceptance)' : 'Invoke partial acceptance (AMD-LAB-01)')}>
                  {t.partialAcceptance ? 'Invoked' : 'Not invoked'}
                </button>
                <span>Partial acceptance on commissioning · §2.3</span>
              </div>
            </td>
          </tr>
          <tr>
            <td className="k">Early service</td>
            <td className="signed">None before full acceptance</td>
            <td className={`prop ${cls('CHG-ES:total')}`} data-anchor="CHG-ES:total">
              {fmtUSD(EARLY_SERVICE_RATE)} / rack / week · {com.billableWeeks.length} week{com.billableWeeks.length === 1 ? '' : 's'} ={' '}
              <span className="val">{fmtUSD(charges)}</span>{was('CHG-ES:total')}
            </td>
          </tr>
          <tr>
            <td className="k">Lab prepayment</td>
            <td className="signed">—</td>
            <td className={`prop ${cls('AMD-LAB-01:deposit')} ${cls('AMD-LAB-01:response')}`}>
              <div className="ctlrow">
                <select className="lsel" aria-label="Prepayment amount" data-anchor="AMD-LAB-01:deposit" value={t.depositAmount}
                  onChange={(e) => edit({ depositAmount: Number(e.target.value), depositRefused: false }, `Deposit → ${fmtUSD(Number(e.target.value))}`)}>
                  {[0, 5_000, 10_000, 15_000, 20_000].map((v) => <option key={v} value={usd(v)}>{fmtUSD(usd(v))}</option>)}
                </select>
                <button className="lbtn" data-anchor="AMD-LAB-01:response" aria-pressed={t.depositRefused} disabled={t.depositAmount === 0}
                  onClick={() => edit({ depositRefused: !t.depositRefused }, t.depositRefused ? 'Lab agrees to the deposit' : 'Lab refuses the deposit')}>
                  {t.depositRefused ? 'Lab refuses' : 'Lab agrees'}
                </button>
                <span>credit to earliest invoices · §3.1</span>
              </div>
            </td>
          </tr>
          <tr>
            <td className="k">Relocation price</td>
            <td colSpan={2} className={cls('PAY-REL-001:gross')} data-anchor="QUO-SUP-0147:price">
              <div className="ctlrow">
                {proc.quote.required
                  ? <span className="tg breach">Supplier quote required for {n} racks</span>
                  : <span className="val">{fmtUSD(proc.quote.amount ?? 0)}</span>}
                {was('PAY-REL-001:gross')}
                <span>upfront on 04 Jan · {ev(proc.quote.sourceId, proc.quote.sourceId.replace(':', ' · '))}</span>
                {proc.quote.hypothetical && <span className="tg prop">Unconfirmed</span>}
                <span style={{ flex: 1 }} />
                <input className="lsel" style={{ width: 92 }} type="number" min={0} step={1000} placeholder="Enter quote $" aria-label="Enter supplier quote in dollars" value={quote} onChange={(e) => setQuote(e.target.value)} />
                <button className="lbtn" disabled={!quote} onClick={() => { edit({ quoteOverride: usd(Number(quote)) }, `Supplier quote → ${fmtUSD(usd(Number(quote)))}`); setQuote(''); }}>Set</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
