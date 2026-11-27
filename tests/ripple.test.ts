/**
 * Edit-and-response loop tests. Real Mozaik runtime (@mozaik-ai/core) with
 * the deterministic replay model as inference runner — the path the app's
 * "Recorded replay" mode uses.
 */
import { describe, it, expect } from 'vitest';
import { runRipple } from '../src/agents/ripple';
import { partition } from '../src/agents/staleness';
import { caseById, cloneTerms, usd } from '../src/engine';
import type { RippleMessage } from '../src/agents/types';

const base = caseById('deposit-before').terms;
const run = (next: ReturnType<typeof cloneTerms>, label = 'edit', rev = 2) =>
  runRipple({ prevTerms: base, nextTerms: next, rev, label, mode: 'replay', replayLatencyMs: 0, paceMs: 0 });
const of = <T extends RippleMessage['type']>(ms: RippleMessage[], t: T) => ms.filter((m) => m.type === t) as Extract<RippleMessage, { type: T }>[];

describe('Commissioning 7 → 14 days', () => {
  it('Operations moves commissioning, Lab drops the $24,000 week-2 receipt, Treasury ranks Wait by $22,000', async () => {
    const r = await run({ ...cloneTerms(base), commissioningLeadDays: 14 }, 'Commissioning lead → 14 days');
    const acc = of(r.messages, 'accepted');
    expect(acc[0]).toMatchObject({ agent: 'you', objectId: 'OPS-COMM-07', field: 'lead', from: '7 days', to: '14 days' });
    expect(acc.find((a) => a.objectId === 'PHY-COM-B01')).toMatchObject({ agent: 'operations', field: 'effective', from: '11 Jan', to: '18 Jan' });
    expect(acc.find((a) => a.objectId === 'RCV-ES-W2')).toMatchObject({ agent: 'lab', field: 'gross', from: '$24,000', to: '—', kind: 'removed', evidenceId: 'AMD-LAB-01:§2.1' });
    expect(acc.find((a) => a.objectId === 'DECISION' && a.field === 'ranking')).toMatchObject({ agent: 'treasury', from: 'RELOCATE', to: 'WAIT' });
    expect(acc.find((a) => a.objectId === 'DECISION' && a.field === 'incremental')).toMatchObject({ to: '−$22,000' });
    // Every accepted change carries revision, agent, object, field, values and evidence.
    for (const a of acc) {
      expect(a.rev).toBe(2);
      for (const k of ['agent', 'objectId', 'field', 'from', 'to', 'evidenceId'] as const) expect(a[k]).toBeTruthy();
    }
    // Causal order: operations → lab → treasury, with handoffs between the affected objects.
    const order = acc.filter((a) => a.agent !== 'you').map((a) => a.agent);
    expect(order.indexOf('lab')).toBeGreaterThan(order.lastIndexOf('operations'));
    expect(order.indexOf('treasury')).toBeGreaterThan(order.lastIndexOf('lab'));
    const h = of(r.messages, 'handoff');
    expect(h.map((x) => `${x.from.agent}>${x.to.agent}`)).toEqual(['operations>lab', 'lab>treasury']);
    expect(of(r.messages, 'finding').find((f) => f.agent === 'lab')!.anchor).toBe('RCV-ES-W2:gross');
    expect(r.settled!.decision).toBe('WAIT');
    expect(r.settled!.incremental).toBe(usd(-22_000));
    expect(r.settled!.headline).toContain('RCV-ES-W2 ($24,000) drops out');
    expect(r.settled!.headline).toContain('Wait wins by $22,000');
    expect(r.settled!.idle.sort()).toEqual(['contracts', 'procurement']);
  });
});

describe('Deposit moved after the supplier payment', () => {
  it('only Treasury acts; breach at PAY-REL-001; no physical change; Lab proposes (not applies) a remedy', async () => {
    const r = await run({ ...cloneTerms(base), depositPosition: 'after' }, 'Deposit settles after supplier payment');
    const acc = of(r.messages, 'accepted').filter((a) => a.agent !== 'you');
    expect(acc.every((a) => a.agent === 'treasury')).toBe(true);
    expect(acc.some((a) => a.domain === 'schedule')).toBe(false);
    expect(acc.find((a) => a.objectId === 'PAY-REL-001')).toMatchObject({ field: 'headroom', from: '$0', to: '−$20,000' });
    const f = of(r.messages, 'finding').find((x) => x.agent === 'treasury')!;
    expect(f).toMatchObject({ anchor: 'PAY-REL-001:headroom', severity: 'breach' });
    expect(f.text).toMatch(/^\$20,000 below minimum at settlement/);
    const p = of(r.messages, 'proposal')[0];
    expect(p.agent).toBe('lab');
    expect(p.terms.depositPosition).toBe('before');
    expect(r.settled!.decision).toBe('WAIT');
    expect(r.settled!.acted).toEqual(['treasury']);
    expect(r.settled!.idle).toContain('operations');
  });
});

describe('Other edits', () => {
  it('missing quote: Procurement flags it and ranking is withheld', async () => {
    const r = await run({ ...cloneTerms(base), placements: base.placements.slice(0, 2) }, 'Racks moved → 2');
    expect(of(r.messages, 'accepted').find((a) => a.objectId === 'PAY-REL-001')).toMatchObject({ agent: 'procurement', to: 'quote required' });
    expect(r.settled!.decision).toBe('QUOTE_REQUIRED');
  });
  it('rejected deposit: Lab withdraws the prepayment and Treasury records the breach', async () => {
    const r = await run({ ...cloneTerms(base), depositRefused: true }, 'Lab refuses the deposit');
    expect(of(r.messages, 'accepted').find((a) => a.objectId === 'RCV-DEP-001')).toMatchObject({ agent: 'lab', kind: 'removed' });
    expect(r.settled!.decision).toBe('WAIT');
  });
  it('invalid revision is rejected by the engine before any agent runs', async () => {
    const r = await run({ ...cloneTerms(base), depositAmount: usd(50_000) });
    expect(r.rejected).toBe(true);
    expect(of(r.messages, 'evaluating')).toHaveLength(0);
  });
  it('stale: messages from a superseded revision are discarded', async () => {
    const a = await run({ ...cloneTerms(base), commissioningLeadDays: 14 }, 'x', 2);
    const b = await run({ ...cloneTerms(base), depositPosition: 'after' }, 'y', 3);
    const { applied, discarded } = partition(3, [...a.messages, ...b.messages]);
    expect(discarded).toHaveLength(a.messages.length);
    expect(applied.every((m) => m.rev === 3)).toBe(true);
  });
  it('is reproducible', async () => {
    const strip = (ms: RippleMessage[]) => ms.map(({ t, runId, ...m }: any) => m);
    const a = await run({ ...cloneTerms(base), commissioningLeadDays: 14 });
    const b = await run({ ...cloneTerms(base), commissioningLeadDays: 14 });
    expect(strip(a.messages)).toEqual(strip(b.messages));
  });
});
