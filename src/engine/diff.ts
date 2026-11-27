import { fmtUSD, usd } from './money';
import { fmtDayShort, LAST_DAY } from './dates';
import { DEPOSIT_AUTHORITY, SITE_A_RACKS, SITE_B_BAYS } from './dealpack';
import { cloneTerms, diffTerms, type Terms, type TermField } from './scenario';
import { compute, type EngineResult, type LedgerEvent, type RankingStatus } from './ledger';

/**
 * Object-level change model. Every consequence of an edit is expressed as an
 * ObjectChange owned by one domain (and therefore one agent), naming the
 * exact object and field, previous and new value, and the evidence behind it.
 * Values always come from the deterministic engine.
 */

export type Domain = 'input' | 'schedule' | 'procurement' | 'contracts' | 'commercial' | 'treasury';
export type ChangeKind = 'changed' | 'added' | 'removed';

export interface ObjectChange {
  domain: Domain;
  objectId: string;
  field: string;
  /** UI anchor: `${objectId}:${field}` unless stated otherwise. */
  anchor: string;
  from: string;
  to: string;
  kind: ChangeKind;
  evidenceId: string;
  label: string;
}

const chg = (c: Omit<ObjectChange, 'anchor'> & { anchor?: string }): ObjectChange => ({ anchor: `${c.objectId}:${c.field}`, ...c });

/* ------------------------------------------------------------ user edits */

const EDIT_TARGET: Record<TermField, { objectId: string; field: string; evidenceId: string }> = {
  racksToMove: { objectId: 'SCHED', field: 'racks', evidenceId: 'SITE-A-SCH:R2' },
  commissioningLeadDays: { objectId: 'OPS-COMM-07', field: 'lead', evidenceId: 'OPS-COMM-07:R1' },
  partialAcceptance: { objectId: 'AMD-LAB-01', field: 'partialAcceptance', evidenceId: 'AMD-LAB-01:§2.3' },
  depositAmount: { objectId: 'AMD-LAB-01', field: 'deposit', evidenceId: 'AMD-LAB-01:§3.1' },
  depositResponse: { objectId: 'AMD-LAB-01', field: 'response', evidenceId: 'LAB-AUTH-03:R2' },
  depositSettlement: { objectId: 'RCV-DEP-001', field: 'date', evidenceId: 'AMD-LAB-01:§3.1' },
  quote: { objectId: 'QUO-SUP-0147', field: 'price', evidenceId: 'QUO-SUP-0147:L1' },
  receiptDays: { objectId: 'RECEIPTS', field: 'date', evidenceId: 'AMD-LAB-01:§2.1' },
};

/** The user's own edit, expressed as input-domain changes. */
export function editChanges(prev: Terms, next: Terms): ObjectChange[] {
  const out: ObjectChange[] = [];
  for (const d of diffTerms(prev, next)) {
    if (d.field === 'receiptDays') {
      const ids = new Set([...Object.keys(prev.receiptDays), ...Object.keys(next.receiptDays)]);
      for (const id of ids) {
        if (prev.receiptDays[id] === next.receiptDays[id]) continue;
        out.push(chg({ domain: 'input', objectId: id, field: 'date', kind: 'changed', evidenceId: 'JUDGE-EDIT', label: `${id} settlement date`, from: prev.receiptDays[id] == null ? 'contract date' : fmtDayShort(prev.receiptDays[id]), to: next.receiptDays[id] == null ? 'contract date' : fmtDayShort(next.receiptDays[id]) }));
      }
      continue;
    }
    const t = EDIT_TARGET[d.field];
    out.push(chg({ domain: 'input', objectId: t.objectId, field: t.field, kind: 'changed', evidenceId: t.evidenceId, label: d.label, from: d.from, to: d.to }));
  }
  return out;
}

/** Fields each agent watches directly (it wakes when the user edits them). */
export function changedTermFields(prev: Terms, next: Terms): TermField[] {
  return diffTerms(prev, next).map((d) => d.field);
}

/* ------------------------------------------------------- consequence diff */

const day = (e?: LedgerEvent) => (e ? fmtDayShort(e.day) : '—');

export function diffResults(a: EngineResult, b: EngineResult): ObjectChange[] {
  const out: ObjectChange[] = [];
  const A = new Map(a.events.map((e) => [e.id, e]));
  const B = new Map(b.events.map((e) => [e.id, e]));
  const ids = [...new Set([...A.keys(), ...B.keys()])];

  // Schedule (Operations): physical milestones and rack placements.
  for (const id of ids) {
    const ea = A.get(id), eb = B.get(id);
    const e = (eb ?? ea)!;
    if (e.kind !== 'milestone') continue;
    const isAcc = e.category === 'rack_accepted';
    if (ea && eb) {
      if (ea.day !== eb.day) out.push(chg({ domain: 'schedule', objectId: id, field: 'effective', kind: 'changed', from: day(ea), to: day(eb), evidenceId: eb.sourceIds[0], label: e.label.split(' · ')[0] }));
    } else {
      out.push(chg({ domain: isAcc ? 'contracts' : 'schedule', objectId: id, field: 'effective', kind: ea ? 'removed' : 'added', from: day(ea), to: day(eb), evidenceId: e.sourceIds[0], label: e.label.split(' · ')[0] }));
    }
  }
  const pa = new Map(a.terms.placements.map((p) => [p.rackId, p.bay]));
  const pb = new Map(b.terms.placements.map((p) => [p.rackId, p.bay]));
  for (const r of SITE_A_RACKS) {
    if (pa.get(r.id) === pb.get(r.id)) continue;
    out.push(chg({ domain: 'schedule', objectId: `RACK-${r.id}`, field: 'destination', kind: 'changed', from: pa.get(r.id) ?? `Site A/${r.id}`, to: pb.get(r.id) ?? `Site A/${r.id}`, evidenceId: 'SITE-B-CAP:R2', label: `Rack ${r.id} destination` }));
  }

  // Procurement: relocation payment price.
  const payA = A.get('PAY-REL-001'), payB = B.get('PAY-REL-001');
  const price = (e?: LedgerEvent) => (!e ? '—' : e.pending ? 'quote required' : fmtUSD(e.docAmount));
  if (price(payA) !== price(payB)) {
    out.push(chg({ domain: 'procurement', objectId: 'PAY-REL-001', field: 'gross', kind: payA && payB ? 'changed' : payA ? 'removed' : 'added', from: price(payA), to: price(payB), evidenceId: b.quote.sourceId, label: 'Relocation payment' }));
  }

  // Contracts: amendment clause status.
  if (a.terms.partialAcceptance !== b.terms.partialAcceptance) {
    const s = (v: boolean) => (v ? 'invoked (proposed, unsigned)' : 'not invoked');
    out.push(chg({ domain: 'contracts', objectId: 'AMD-LAB-01', field: 'status', kind: 'changed', from: s(a.terms.partialAcceptance), to: s(b.terms.partialAcceptance), evidenceId: 'MSA-CUST-2026:§4.2', label: 'Amendment AMD-LAB-01' }));
  }

  // Commercial (Lab): invoices, receipt gross, deposit, total charges.
  for (const id of ids) {
    const ea = A.get(id), eb = B.get(id);
    const e = (eb ?? ea)!;
    if (!['service_invoice', 'service_receipt', 'deposit_receipt'].includes(e.category)) continue;
    const ga = ea ? fmtUSD(ea.docAmount) : '—', gb = eb ? fmtUSD(eb.docAmount) : '—';
    if (ga !== gb) out.push(chg({ domain: 'commercial', objectId: id, field: 'gross', kind: ea && eb ? 'changed' : ea ? 'removed' : 'added', from: ga, to: gb, evidenceId: e.sourceIds[0], label: e.label }));
  }
  if (a.summary.earlyServiceCharges !== b.summary.earlyServiceCharges) {
    out.push(chg({ domain: 'commercial', objectId: 'CHG-ES', field: 'total', kind: 'changed', from: fmtUSD(a.summary.earlyServiceCharges), to: fmtUSD(b.summary.earlyServiceCharges), evidenceId: 'AMD-LAB-01:§2.1', label: 'Early-service charges' }));
  }

  // Treasury: settled cash, headroom at the critical event, end cash, ranking.
  const RA = new Map(a.relocate.rows.map((r) => [r.event.id, r]));
  const RB = new Map(b.relocate.rows.map((r) => [r.event.id, r]));
  for (const id of ids) {
    const ra = RA.get(id), rb = RB.get(id);
    if (!ra || !rb || ra.event.kind !== 'cash') continue;
    if (ra.cashDelta !== rb.cashDelta && ra.event.category === 'service_receipt') {
      out.push(chg({ domain: 'treasury', objectId: id, field: 'cash', kind: 'changed', from: fmtUSD(ra.cashDelta, { sign: true }), to: fmtUSD(rb.cashDelta, { sign: true }), evidenceId: 'AMD-LAB-01:§3.1', label: `${id} cash after deposit credit` }));
    }
  }
  const crit = b.relocate.breaches[0]?.lowestEventId ?? a.relocate.breaches[0]?.lowestEventId;
  if (crit && RA.get(crit) && RB.get(crit) && RA.get(crit)!.headroom !== RB.get(crit)!.headroom) {
    out.push(chg({ domain: 'treasury', objectId: crit, field: 'headroom', kind: 'changed', from: fmtUSD(RA.get(crit)!.headroom, { sign: true }), to: fmtUSD(RB.get(crit)!.headroom, { sign: true }), evidenceId: 'TRY-POL-2027:§2', label: 'Headroom after settlement' }));
  } else if (a.relocate.minHeadroom !== b.relocate.minHeadroom) {
    out.push(chg({ domain: 'treasury', objectId: 'CASH', field: 'minHeadroom', kind: 'changed', from: fmtUSD(a.relocate.minHeadroom, { sign: true }), to: fmtUSD(b.relocate.minHeadroom, { sign: true }), evidenceId: 'TRY-POL-2027:§2', label: 'Minimum headroom' }));
  }
  if (a.relocate.endCash !== b.relocate.endCash) {
    out.push(chg({ domain: 'treasury', objectId: 'END', field: 'relocate', kind: 'changed', from: fmtUSD(a.relocate.endCash), to: fmtUSD(b.relocate.endCash), evidenceId: 'TRY-POL-2027:§1', label: 'Relocate end-of-window cash' }));
  }
  const inc = (r: EngineResult) => (r.ranking.incremental == null ? 'withheld' : fmtUSD(r.ranking.incremental, { sign: true }));
  if (inc(a) !== inc(b)) {
    out.push(chg({ domain: 'treasury', objectId: 'DECISION', field: 'incremental', kind: 'changed', from: inc(a), to: inc(b), evidenceId: 'TRY-POL-2027:§2', label: 'Relocate vs Wait' }));
  }
  if (a.ranking.status !== b.ranking.status) {
    out.push(chg({ domain: 'treasury', objectId: 'DECISION', field: 'ranking', kind: 'changed', from: a.ranking.status, to: b.ranking.status, evidenceId: 'TRY-POL-2027:§2', label: 'Engine ranking' }));
  }
  return out;
}

/* ------------------------------------------------------------ validation */

export function validateTerms(t: Terms): string[] {
  const p: string[] = [];
  if (t.placements.length > 4) p.push('Site B has four compatible bays.');
  const bays = new Set<string>();
  for (const pl of t.placements) {
    const r = SITE_A_RACKS.find((x) => x.id === pl.rackId);
    if (!r?.movable) p.push(`${pl.rackId} is not movable (SITE-A-SCH R2).`);
    if (!SITE_B_BAYS.find((b) => b.id === pl.bay)?.available) p.push(`Bay ${pl.bay} is not available.`);
    if (bays.has(pl.bay)) p.push(`Bay ${pl.bay} assigned twice.`);
    bays.add(pl.bay);
  }
  if (t.commissioningLeadDays < 1 || t.commissioningLeadDays > LAST_DAY) p.push('Commissioning lead time must fall inside the window.');
  if (t.depositAmount < 0 || t.depositAmount > DEPOSIT_AUTHORITY) p.push('Deposit exceeds Lab authority ($20,000, LAB-AUTH-03 R1).');
  if (t.quoteOverride != null && t.quoteOverride < 0) p.push('Quote must be positive.');
  return p;
}

/* -------------------------------------------------------------- remedies */

export interface Remedy {
  id: string;
  text: string;
  terms: Terms;
  feasible: boolean;
  incremental: number | null;
  status: RankingStatus;
}

/** Candidate Lab remedies for a minimum-cash breach, each evaluated by the engine. */
export function remedies(t: Terms): Remedy[] {
  const c: { id: string; text: string; terms: Terms }[] = [];
  if (!t.depositRefused && t.depositAmount > 0 && (t.depositDay !== 0 || t.depositPosition !== 'before')) {
    c.push({ id: 'deposit-before', text: `Settle the ${fmtUSD(t.depositAmount)} prepayment on 04 Jan, before the supplier payment`, terms: { ...cloneTerms(t), depositDay: 0, depositPosition: 'before' } });
  }
  if (!t.depositRefused && t.depositAmount < DEPOSIT_AUTHORITY && t.partialAcceptance) {
    c.push({ id: 'deposit-max', text: `Prepay ${fmtUSD(DEPOSIT_AUTHORITY)} on 04 Jan, before the supplier payment`, terms: { ...cloneTerms(t), depositAmount: DEPOSIT_AUTHORITY, depositDay: 0, depositPosition: 'before' } });
  }
  if (!t.partialAcceptance && t.placements.length > 0) {
    c.push({ id: 'amend-deposit', text: `Invoke AMD-LAB-01 partial acceptance and prepay ${fmtUSD(DEPOSIT_AUTHORITY)} before the supplier payment`, terms: { ...cloneTerms(t), partialAcceptance: true, depositAmount: DEPOSIT_AUTHORITY, depositRefused: false, depositDay: 0, depositPosition: 'before' } });
  }
  return c.map((x) => {
    const r = compute(x.terms);
    return { ...x, feasible: r.relocate.feasible, incremental: r.ranking.incremental, status: r.ranking.status };
  });
}

/* --------------------------------------------------- change-one-thing text */

export interface ParsedChange {
  terms: Terms;
  label: string;
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, zero: 0, no: 0 };

/**
 * Deterministic parser for the "Change one thing" bar. Recognises the
 * scenario's editable facts; returns null if the sentence is not understood.
 */
export function parseChange(text: string, t: Terms): ParsedChange | null {
  const s = text.toLowerCase().replace(/,/g, '');
  const num = (m: string) => (m in WORDS ? WORDS[m] : Number(m));
  let m: RegExpMatchArray | null;
  const next = cloneTerms(t);

  if ((m = s.match(/commission\w*.*?(\d+)\s*(day|week)/))) {
    const n = Number(m[1]) * (m[2] === 'week' ? 7 : 1);
    next.commissioningLeadDays = n;
    return { terms: next, label: `Commissioning lead → ${n} days` };
  }
  if (/deposit|prepay/.test(s) && /refus|declin|reject/.test(s)) {
    next.depositRefused = true;
    if (next.depositAmount === 0) next.depositAmount = DEPOSIT_AUTHORITY;
    return { terms: next, label: 'Lab refuses the deposit' };
  }
  if (/deposit|prepay/.test(s) && /after/.test(s)) {
    next.depositPosition = 'after';
    next.depositDay = 0;
    return { terms: next, label: 'Deposit settles after supplier payment' };
  }
  if (/deposit|prepay/.test(s) && /before/.test(s)) {
    next.depositPosition = 'before';
    next.depositDay = 0;
    return { terms: next, label: 'Deposit settles before supplier payment' };
  }
  if ((m = s.match(/(?:deposit|prepay)\w*.*?\$?(\d+)\s*(k|000)?/))) {
    const v = usd(Number(m[1]) * (m[2] ? 1000 : 1));
    next.depositAmount = v;
    next.depositRefused = false;
    return { terms: next, label: `Deposit → ${fmtUSD(v)}` };
  }
  if ((m = s.match(/quote.*?\$?(\d+)\s*(k|000)?/))) {
    const v = usd(Number(m[1]) * (m[2] ? 1000 : 1));
    next.quoteOverride = v;
    return { terms: next, label: `Supplier quote → ${fmtUSD(v)}` };
  }
  if ((m = s.match(/(?:move|relocate)\s+(?:only\s+)?(\w+)\s+rack/))) {
    const n = num(m[1]);
    if (!Number.isFinite(n) || n < 0 || n > 4) return null;
    next.placements = ['A5', 'A6', 'A7', 'A8'].slice(0, n).map((r, i) => ({ rackId: r, bay: `B${i + 1}` }));
    return { terms: next, label: `Racks moved → ${n}` };
  }
  if (/signed terms|no amendment|without (the )?amendment|drop (the )?amendment/.test(s)) {
    next.partialAcceptance = false;
    return { terms: next, label: 'Signed terms only (no partial acceptance)' };
  }
  if (/partial acceptance|amendment/.test(s)) {
    next.partialAcceptance = true;
    return { terms: next, label: 'Invoke partial acceptance (AMD-LAB-01)' };
  }
  return null;
}

export const CHANGE_PRESETS: { text: string }[] = [
  { text: 'Commissioning takes 14 days' },
  { text: 'Deposit settles after the supplier payment' },
  { text: 'Lab refuses the deposit' },
  { text: 'Supplier quote rises to $80k' },
  { text: 'Move only two racks' },
];
