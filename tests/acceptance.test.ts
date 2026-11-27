/**
 * Acceptance tests. They run against the same engine module the interface
 * imports (src/engine), with no mocks.
 */
import { describe, it, expect } from 'vitest';
import {
  compute, caseById, cloneTerms, usd, previewMove, rackStatesAt, SIGNED_TERMS,
  type EngineResult, type Terms,
} from '../src/engine';

const D = (dollars: number) => usd(dollars);
const relocateCashPath = (r: EngineResult) => [r.relocate.rows[0].opening, ...r.relocate.rows.filter((x) => x.event.kind === 'cash').map((x) => x.closing)];

describe('Signed terms, four racks moved', () => {
  const r = compute(caseById('signed').terms);
  it('cash falls to $30,000 after the $70,000 relocation payment', () => {
    const pay = r.relocate.rows.find((x) => x.event.id === 'PAY-REL-001')!;
    expect(pay.opening).toBe(D(100_000));
    expect(pay.cashDelta).toBe(D(-70_000));
    expect(pay.closing).toBe(D(30_000));
  });
  it('minimum headroom is −$20,000', () => {
    expect(r.relocate.minHeadroom).toBe(D(-20_000));
    expect(r.relocate.breaches[0].depth).toBe(D(20_000));
    expect(r.relocate.breaches[0].startEventId).toBe('PAY-REL-001');
  });
  it('generates no early-service receipts', () => {
    expect(r.events.filter((e) => e.category === 'service_receipt')).toHaveLength(0);
    expect(r.summary.earlyServiceCharges).toBe(0);
  });
  it('keeps four commissioned racks visibly unaccepted', () => {
    const com = r.timeline.findIndex((x) => x.event.id === 'PHY-COM-B01');
    const states = rackStatesAt(r, r.timeline.length - 1).filter((s) => s.site === 'B');
    expect(com).toBeGreaterThan(0);
    expect(states).toHaveLength(4);
    expect(states.every((s) => s.state === 'commissioned')).toBe(true);
  });
  it('ranks Wait (relocation infeasible)', () => {
    expect(r.ranking.status).toBe('WAIT');
    expect(r.ranking.relocateFeasible).toBe(false);
    expect(r.wait.endCash).toBe(D(100_000));
  });
});

describe('Amendment, three billable weeks, no deposit', () => {
  const r = compute(caseById('amendment').terms);
  it('$72,000 additional charges over three billable weeks', () => {
    expect(r.billableWeeks).toEqual([2, 3, 4]);
    expect(r.summary.earlyServiceCharges).toBe(D(72_000));
  });
  it('$2,000 more end-of-window cash than waiting after the $70,000 move', () => {
    expect(r.relocate.endCash - r.wait.endCash).toBe(D(2_000));
    expect(r.ranking.incremental).toBe(D(2_000));
  });
  it('without a deposit, the initial breach still occurs', () => {
    expect(r.relocate.feasible).toBe(false);
    expect(r.relocate.breaches[0].depth).toBe(D(20_000));
    expect(r.ranking.status).toBe('WAIT');
  });
  it('issuing an invoice does not change cash', () => {
    for (const row of r.relocate.rows.filter((x) => x.event.kind === 'invoice')) {
      expect(row.cashDelta).toBe(0);
      expect(row.closing).toBe(row.opening);
    }
  });
});

describe('$20,000 deposit settled immediately before relocation', () => {
  const r = compute(caseById('deposit-before').terms);
  it('cash moves $100,000 → $120,000 → $50,000', () => {
    expect(relocateCashPath(r).slice(0, 3)).toEqual([D(100_000), D(120_000), D(50_000)]);
  });
  it('remaining collections total $52,000', () => {
    expect(r.summary.serviceCollections).toBe(D(52_000));
    const receipts = r.relocate.rows.filter((x) => x.event.category === 'service_receipt').map((x) => x.cashDelta);
    expect(receipts).toEqual([D(4_000), D(24_000), D(24_000)]);
  });
  it('is feasible (threshold met exactly) and ranks Relocate at +$2,000', () => {
    expect(r.relocate.minHeadroom).toBe(0);
    expect(r.relocate.feasible).toBe(true);
    expect(r.ranking.status).toBe('RELOCATE');
    expect(r.ranking.incremental).toBe(D(2_000));
  });
});

describe('The same deposit settled immediately after relocation', () => {
  const r = compute(caseById('deposit-after').terms);
  it('closing cash on the day is still $50,000', () => {
    const day0 = r.relocate.rows.filter((x) => x.event.day === 0 && x.event.kind === 'cash');
    expect(day0.map((x) => x.event.id)).toEqual(['PAY-REL-001', 'RCV-DEP-001']);
    expect(day0[day0.length - 1].closing).toBe(D(50_000));
  });
  it('ledger and chart retain the earlier $20,000 breach as an intraday event', () => {
    const b = r.relocate.breaches[0];
    expect(b.depth).toBe(D(20_000));
    expect(b.startEventId).toBe('PAY-REL-001');
    expect(b.endEventId).toBe('RCV-DEP-001');
    expect(b.intraday).toBe(true);
    expect(r.relocate.feasible).toBe(false);
    expect(r.ranking.status).toBe('WAIT');
  });
});

describe('Two-week commissioning', () => {
  const r = compute(caseById('two-week').terms);
  it('two billable weeks yield $48,000', () => {
    expect(r.billableWeeks).toEqual([3, 4]);
    expect(r.summary.earlyServiceCharges).toBe(D(48_000));
  });
  it('relocation leaves $22,000 less cash than waiting', () => {
    expect(r.relocate.endCash - r.wait.endCash).toBe(D(-22_000));
    expect(r.ranking.status).toBe('WAIT');
  });
  it('holds without a deposit too (end-of-window delta unchanged)', () => {
    const t: Terms = { ...cloneTerms(caseById('two-week').terms), depositAmount: 0 };
    const r2 = compute(t);
    expect(r2.relocate.endCash - r2.wait.endCash).toBe(D(-22_000));
  });
});

describe('Explicit, reproducible states', () => {
  it('missing quote: fewer than four racks withholds ranking', () => {
    const r = compute(caseById('missing-quote').terms);
    expect(r.quote.required).toBe(true);
    expect(r.ranking.status).toBe('QUOTE_REQUIRED');
    expect(r.ranking.incremental).toBeNull();
    expect(r.events.find((e) => e.id === 'PAY-REL-001')!.pending).toBe(true);
    // Entering a quote releases the ranking.
    const r2 = compute({ ...cloneTerms(caseById('missing-quote').terms), quoteOverride: usd(40_000) });
    expect(r2.ranking.status).not.toBe('QUOTE_REQUIRED');
    expect(r2.quote.hypothetical).toBe(true);
  });
  it('move preview shows "Supplier quote required" for a smaller lot', () => {
    const t: Terms = { ...cloneTerms(SIGNED_TERMS), placements: [] };
    const p = previewMove(t, ['A5', 'A6'], ['B1', 'B2']);
    expect(p.fits).toBe(true);
    expect(p.quote.required).toBe(true);
    expect(p.capacityAvailable).toBe(4);
    expect(p.earliestCommissioningDay).toBe(7);
  });
  it('move preview rejects fixed racks and occupied bays', () => {
    const t: Terms = { ...cloneTerms(SIGNED_TERMS), placements: [] };
    expect(previewMove(t, ['A1'], ['B1']).fits).toBe(false);
    expect(previewMove(t, ['A5'], ['B6']).fits).toBe(false);
  });
  it('rejected deposit: no deposit receipt, breach remains', () => {
    const r = compute(caseById('deposit-refused').terms);
    expect(r.events.find((e) => e.id === 'RCV-DEP-001')).toBeUndefined();
    expect(r.relocate.breaches[0].depth).toBe(D(20_000));
    expect(r.ranking.status).toBe('WAIT');
  });
  it('is deterministic: same terms, identical result', () => {
    const a = JSON.stringify(compute(caseById('deposit-after').terms));
    const b = JSON.stringify(compute(caseById('deposit-after').terms));
    expect(a).toBe(b);
  });
  it('dragging a receipt snaps to a day and keeps the wait plan fixed', () => {
    const base = caseById('deposit-before').terms;
    const r0 = compute(base);
    const r1 = compute({ ...cloneTerms(base), depositDay: 3 });
    expect(r1.wait).toEqual(r0.wait);
    // Deposit on day 3 → breach from relocation until deposit.
    expect(r1.relocate.breaches[0].startEventId).toBe('PAY-REL-001');
    expect(r1.relocate.breaches[0].endDay).toBe(3);
    expect(r1.relocate.breaches[0].intraday).toBe(false);
  });
  it('all amounts are integer cents', () => {
    const r = compute(caseById('two-week').terms);
    for (const row of [...r.relocate.rows, ...r.wait.rows]) {
      for (const v of [row.opening, row.closing, row.cashDelta, row.arOutstanding]) expect(Number.isInteger(v)).toBe(true);
    }
  });
});
