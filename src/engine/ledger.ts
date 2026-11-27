import { assertCents, fmtUSD, type Cents } from './money';
import { LAST_DAY, SITE_A_POWER_DAY, fmtDay, fmtDayShort, clampDay } from './dates';
import {
  OPENING_CASH, MIN_CASH, QUOTE_FOUR_RACKS, EARLY_SERVICE_RATE, QUOTED_LOT_SIZE,
  NOMINAL_COMMISSIONING_DAYS, SITE_A_RACKS, SITE_B_BAYS,
} from './dealpack';
import type { Terms } from './scenario';

/* ------------------------------------------------------------------ types */

export type PlanId = 'wait' | 'relocate';
export type EventKind = 'window' | 'cash' | 'invoice' | 'milestone';
export type EventCategory =
  | 'window_open' | 'window_close'
  | 'relocation_payment' | 'deposit_receipt' | 'service_receipt'
  | 'service_invoice'
  | 'rack_transit' | 'rack_installed' | 'rack_powered' | 'rack_commissioned' | 'rack_accepted';

export interface LedgerEvent {
  /** Stable ID shared by chart, inspector, agent record and replay. */
  id: string;
  day: number;
  /** Stable intraday sequence. Lower settles first. */
  seq: number;
  plan: PlanId | 'both';
  kind: EventKind;
  category: EventCategory;
  label: string;
  /** Primary evidence ID first. */
  sourceIds: string[];
  /** Gross document amount (invoice / receipt before credit / payment). */
  docAmount: Cents;
  hypothetical: boolean;
  /** Proposed receipts may be dragged on the timeline. */
  draggable: boolean;
  rackIds?: string[];
  /** Relocation payment whose price is unknown (no supplier quote). */
  pending?: boolean;
  note?: string;
}

export interface LedgerRow {
  event: LedgerEvent;
  /** Cash effect actually settled by this event (0 for non-cash events). */
  cashDelta: Cents;
  opening: Cents;
  closing: Cents;
  minRequired: Cents;
  headroom: Cents;
  breach: boolean;
  /** Invoiced but not yet settled (gross). */
  arOutstanding: Cents;
  /** Deposit credit not yet applied to an invoice. */
  creditPool: Cents;
  creditApplied: Cents;
  cumCharges: Cents;
}

export interface BreachInterval {
  startEventId: string;
  startDay: number;
  endEventId: string | null;
  endDay: number | null;
  /** Recovered on the same date it began. */
  intraday: boolean;
  depth: Cents; // positive amount below minimum at the lowest point
  lowestEventId: string;
}

export interface PlanResult {
  plan: PlanId;
  rows: LedgerRow[];
  endCash: Cents;
  minHeadroom: Cents;
  minHeadroomEventId: string;
  breaches: BreachInterval[];
  feasible: boolean;
}

export type RankingStatus = 'RELOCATE' | 'WAIT' | 'NO_FEASIBLE_PLAN' | 'QUOTE_REQUIRED';

export interface Ranking {
  status: RankingStatus;
  /** Relocate end-of-window cash minus Wait, after relocation cost. */
  incremental: Cents | null;
  waitFeasible: boolean;
  relocateFeasible: boolean | null;
  reason: string;
}

export interface Summary {
  /** Net cash settled in window (relocate plan). */
  cashSettled: Cents;
  /** Invoiced but outstanding at window close. */
  arOutstanding: Cents;
  /** Incremental early-service charges invoiced (gross). */
  earlyServiceCharges: Cents;
  /** Relocation cost (supplier payment). */
  relocationCost: Cents | null;
  depositReceived: Cents;
  /** Early-service cash collected after deposit credit. */
  serviceCollections: Cents;
  unappliedCredit: Cents;
}

export interface ExcludedFlow {
  label: string;
  day: number;
  reason: string;
  sourceId: string;
}

export interface QuoteInfo {
  amount: Cents | null;
  sourceId: string;
  required: boolean;
  hypothetical: boolean;
}

export interface TimelineEntry {
  event: LedgerEvent;
  index: number;
  wait: LedgerRow | null;      // row for this event if it belongs to wait
  relocate: LedgerRow | null;  // row for this event if it belongs to relocate
  /** Balance of each plan immediately after this entry (carried forward). */
  waitBalance: Cents;
  relocateBalance: Cents;
}

export interface EngineResult {
  terms: Terms;
  racksMoved: number;
  quote: QuoteInfo;
  billableWeeks: number[];
  commissioningDay: number | null;
  events: LedgerEvent[];
  timeline: TimelineEntry[];
  wait: PlanResult;
  relocate: PlanResult;
  summary: Summary;
  ranking: Ranking;
  excluded: ExcludedFlow[];
}

/* -------------------------------------------------------------- sequence */

export const SEQ = {
  windowOpen: 0,
  milestone: 10,
  acceptance: 11,
  depositBefore: 20,
  supplierPayment: 30,
  transit: 31,
  depositAfter: 40,
  invoice: 50,
  receipt: 60,
  windowClose: 99,
} as const;

export function compareEvents(a: LedgerEvent, b: LedgerEvent): number {
  return a.day - b.day || a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/* ----------------------------------------------------------------- quote */

export function quoteFor(t: Terms): QuoteInfo {
  const n = t.placements.length;
  if (n === 0) return { amount: 0, sourceId: 'QUO-SUP-0147:L1', required: false, hypothetical: false };
  if (n === QUOTED_LOT_SIZE && t.quoteOverride == null) {
    return { amount: QUOTE_FOUR_RACKS, sourceId: 'QUO-SUP-0147:L1', required: false, hypothetical: false };
  }
  if (t.quoteOverride != null) {
    return { amount: assertCents(t.quoteOverride, 'quoteOverride'), sourceId: 'JUDGE-QUOTE', required: false, hypothetical: true };
  }
  return { amount: null, sourceId: 'QUO-SUP-0147:L2', required: true, hypothetical: false };
}

/** Week k (1..4) spans days 7(k-1)..7k-1. Billable iff commissioned and accepted by its first day. */
export function billableWeeksFor(t: Terms): number[] {
  if (!t.partialAcceptance || t.placements.length === 0) return [];
  const weeks: number[] = [];
  for (let k = 1; k <= 4; k++) if (7 * (k - 1) >= t.commissioningLeadDays) weeks.push(k);
  return weeks;
}

export const weekStartDay = (k: number) => 7 * (k - 1);
export const weekEndDay = (k: number) => 7 * k - 1;

/* ---------------------------------------------------------------- events */

export function buildEvents(t: Terms): LedgerEvent[] {
  const ev: LedgerEvent[] = [];
  const n = t.placements.length;
  const rackIds = t.placements.map((p) => p.rackId);
  const rackList = rackIds.join(', ');
  const L = t.commissioningLeadDays;
  const leadSource = L === NOMINAL_COMMISSIONING_DAYS ? ['OPS-COMM-07:R1'] : ['JUDGE-EDIT', 'OPS-COMM-07:R1'];

  ev.push({
    id: 'WIN-OPEN', day: 0, seq: SEQ.windowOpen, plan: 'both', kind: 'window', category: 'window_open',
    label: 'Comparison window opens · opening unrestricted cash', sourceIds: ['TRY-POL-2027:§1', 'SITE-A-SCH:R3'],
    docAmount: OPENING_CASH, hypothetical: false, draggable: false,
  });

  if (n > 0) {
    const q = quoteFor(t);
    ev.push({
      id: 'PAY-REL-001', day: 0, seq: SEQ.supplierPayment, plan: 'relocate', kind: 'cash', category: 'relocation_payment',
      label: q.required ? `Relocation payment · ${n} rack${n > 1 ? 's' : ''} · supplier quote required` : `Relocation payment · ${n} racks A→B`,
      sourceIds: [q.sourceId], docAmount: q.amount ?? 0, hypothetical: q.hypothetical, draggable: false,
      pending: q.required, rackIds,
    });
    ev.push({
      id: 'PHY-MOV-001', day: 0, seq: SEQ.transit, plan: 'relocate', kind: 'milestone', category: 'rack_transit',
      label: `De-installed at Site A, in transit · ${rackList}`, sourceIds: ['QUO-SUP-0147:L3'], docAmount: 0,
      hypothetical: false, draggable: false, rackIds,
    });
    ev.push({
      id: 'PHY-INS-B01', day: 1, seq: SEQ.milestone, plan: 'relocate', kind: 'milestone', category: 'rack_installed',
      label: `Installed at Site B, unpowered · ${t.placements.map((p) => `${p.rackId}→${p.bay}`).join(', ')}`,
      sourceIds: ['QUO-SUP-0147:L3', 'SITE-B-CAP:R2'], docAmount: 0, hypothetical: false, draggable: false, rackIds,
    });
    ev.push({
      id: 'PHY-PWR-B01', day: 2, seq: SEQ.milestone, plan: 'relocate', kind: 'milestone', category: 'rack_powered',
      label: `Powered at Site B · ${rackList}`, sourceIds: ['QUO-SUP-0147:L3'], docAmount: 0, hypothetical: false, draggable: false, rackIds,
    });
    if (L <= LAST_DAY) {
      ev.push({
        id: 'PHY-COM-B01', day: L, seq: SEQ.milestone, plan: 'relocate', kind: 'milestone', category: 'rack_commissioned',
        label: `Commissioned at Site B · ${rackList}`, sourceIds: leadSource, docAmount: 0,
        hypothetical: L !== NOMINAL_COMMISSIONING_DAYS, draggable: false, rackIds,
        note: t.partialAcceptance ? undefined : 'Not accepted: MSA-CUST-2026 §4.2/§4.3 require all eight racks. Racks stay commissioned, unaccepted.',
      });
      if (t.partialAcceptance) {
        ev.push({
          id: 'PHY-ACC-B01', day: L, seq: SEQ.acceptance, plan: 'relocate', kind: 'milestone', category: 'rack_accepted',
          label: `Customer-accepted (partial) · ${rackList}`, sourceIds: ['AMD-LAB-01:§2.3'], docAmount: 0,
          hypothetical: true, draggable: false, rackIds,
        });
      }
    }

    for (const k of billableWeeksFor(t)) {
      const gross = EARLY_SERVICE_RATE * n;
      const invDay = weekStartDay(k);
      ev.push({
        id: `INV-ES-W${k}`, day: invDay, seq: SEQ.invoice, plan: 'relocate', kind: 'invoice', category: 'service_invoice',
        label: `Invoice · early service week ${k} · ${n} × ${fmtUSD(EARLY_SERVICE_RATE)}`, sourceIds: ['AMD-LAB-01:§2.1'],
        docAmount: gross, hypothetical: true, draggable: false, rackIds,
      });
      const rcvId = `RCV-ES-W${k}`;
      const override = t.receiptDays[rcvId];
      const day = override == null ? weekEndDay(k) : clampDay(override, invDay, LAST_DAY);
      ev.push({
        id: rcvId, day, seq: SEQ.receipt, plan: 'relocate', kind: 'cash', category: 'service_receipt',
        label: `Receipt · early service week ${k}`, sourceIds: ['AMD-LAB-01:§2.1', 'AMD-LAB-01:§3.1'],
        docAmount: gross, hypothetical: true, draggable: true, rackIds,
        note: override == null ? undefined : `Settlement date moved from ${fmtDayShort(weekEndDay(k))} (hypothetical).`,
      });
    }

    if (t.depositAmount > 0 && !t.depositRefused) {
      const day = clampDay(t.depositDay);
      ev.push({
        id: 'RCV-DEP-001', day, seq: t.depositPosition === 'before' ? SEQ.depositBefore : SEQ.depositAfter,
        plan: 'relocate', kind: 'cash', category: 'deposit_receipt',
        label: `Lab prepayment · ${t.depositPosition} supplier payment`, sourceIds: ['AMD-LAB-01:§3.1', 'LAB-AUTH-03:R1'],
        docAmount: assertCents(t.depositAmount, 'depositAmount'), hypothetical: true, draggable: true,
      });
    }
  }

  ev.push({
    id: 'WIN-CLOSE', day: LAST_DAY, seq: SEQ.windowClose, plan: 'both', kind: 'window', category: 'window_close',
    label: 'Comparison window closes · end-of-window cash', sourceIds: ['SITE-A-SCH:R3'], docAmount: 0,
    hypothetical: false, draggable: false,
  });

  return ev.sort(compareEvents);
}

/* ----------------------------------------------------------------- plans */

function runPlan(events: LedgerEvent[], plan: PlanId): PlanResult {
  let cash = OPENING_CASH;
  let ar = 0;
  let pool = 0;
  let cumCharges = 0;
  const rows: LedgerRow[] = [];

  for (const e of events) {
    if (e.plan !== plan && e.plan !== 'both') continue;
    const opening = cash;
    let delta = 0;
    let creditApplied = 0;
    switch (e.category) {
      case 'relocation_payment':
        delta = -e.docAmount;
        break;
      case 'deposit_receipt':
        delta = e.docAmount;
        pool += e.docAmount;
        break;
      case 'service_invoice':
        // Issuing an invoice does not change cash.
        ar += e.docAmount;
        cumCharges += e.docAmount;
        break;
      case 'service_receipt':
        creditApplied = Math.min(pool, e.docAmount);
        pool -= creditApplied;
        delta = e.docAmount - creditApplied;
        ar -= e.docAmount;
        break;
      default:
        break;
    }
    cash += delta;
    assertCents(cash, 'cash');
    rows.push({
      event: e, cashDelta: delta, opening, closing: cash, minRequired: MIN_CASH,
      headroom: cash - MIN_CASH, breach: cash < MIN_CASH, arOutstanding: ar, creditPool: pool,
      creditApplied, cumCharges,
    });
  }

  // Breach intervals — tested after every settlement, including intraday.
  const breaches: BreachInterval[] = [];
  let open: BreachInterval | null = null;
  let minHeadroom = OPENING_CASH - MIN_CASH;
  let minHeadroomEventId = 'WIN-OPEN';
  for (const r of rows) {
    if (r.headroom < minHeadroom) {
      minHeadroom = r.headroom;
      minHeadroomEventId = r.event.id;
    }
    if (r.breach) {
      if (!open) {
        open = { startEventId: r.event.id, startDay: r.event.day, endEventId: null, endDay: null, intraday: false, depth: -r.headroom, lowestEventId: r.event.id };
      } else if (-r.headroom > open.depth) {
        open.depth = -r.headroom;
        open.lowestEventId = r.event.id;
      }
    } else if (open) {
      open.endEventId = r.event.id;
      open.endDay = r.event.day;
      open.intraday = open.endDay === open.startDay;
      breaches.push(open);
      open = null;
    }
  }
  if (open) breaches.push(open);

  return {
    plan, rows, endCash: cash, minHeadroom, minHeadroomEventId, breaches, feasible: breaches.length === 0,
  };
}

/* --------------------------------------------------------------- compute */

export function compute(t: Terms): EngineResult {
  const events = buildEvents(t);
  const wait = runPlan(events, 'wait');
  const relocate = runPlan(events, 'relocate');
  const quote = quoteFor(t);
  const n = t.placements.length;

  // Merged timeline: one entry per ledger event, both balances carried forward.
  const waitById = new Map(wait.rows.map((r) => [r.event.id, r]));
  const relById = new Map(relocate.rows.map((r) => [r.event.id, r]));
  let wBal = OPENING_CASH;
  let rBal = OPENING_CASH;
  const timeline: TimelineEntry[] = events.map((e, index) => {
    const w = waitById.get(e.id) ?? null;
    const r = relById.get(e.id) ?? null;
    if (w) wBal = w.closing;
    if (r) rBal = r.closing;
    return { event: e, index, wait: w, relocate: r, waitBalance: wBal, relocateBalance: rBal };
  });

  const last = relocate.rows[relocate.rows.length - 1];
  const summary: Summary = {
    cashSettled: relocate.endCash - OPENING_CASH,
    arOutstanding: last.arOutstanding,
    earlyServiceCharges: last.cumCharges,
    relocationCost: n === 0 ? 0 : quote.amount,
    depositReceived: relocate.rows.filter((r) => r.event.category === 'deposit_receipt').reduce((s, r) => s + r.cashDelta, 0),
    serviceCollections: relocate.rows.filter((r) => r.event.category === 'service_receipt').reduce((s, r) => s + r.cashDelta, 0),
    unappliedCredit: last.creditPool,
  };

  const ranking = rank(t, wait, relocate, quote);

  const excluded: ExcludedFlow[] = [
    { label: 'Site A utility energisation', day: SITE_A_POWER_DAY, reason: 'Occurs after the four-week window; same date in both plans.', sourceId: 'SITE-A-SCH:R3' },
    { label: 'Base-contract billing (all eight racks accepted)', day: SITE_A_POWER_DAY + NOMINAL_COMMISSIONING_DAYS, reason: 'Starts after Site A racks are powered and the full cluster is accepted. Identical start date and amounts in both plans, so excluded from the comparison.', sourceId: 'MSA-CUST-2026:§4.2' },
  ];
  if (summary.unappliedCredit > 0) {
    excluded.push({ label: 'Unapplied Lab prepayment credit', day: LAST_DAY, reason: `${fmtUSD(summary.unappliedCredit)} remains creditable against later invoices (or refundable). It is held in cash here but is a liability.`, sourceId: 'AMD-LAB-01:§3.1' });
  }

  return {
    terms: t,
    racksMoved: n,
    quote,
    billableWeeks: billableWeeksFor(t),
    commissioningDay: n > 0 ? t.commissioningLeadDays : null,
    events,
    timeline,
    wait,
    relocate,
    summary,
    ranking,
    excluded,
  };
}

/**
 * Ranking rule: feasibility against the minimum cash requirement at every
 * event first; then, among feasible plans, end-of-window incremental cash
 * after relocation cost.
 */
export function rank(t: Terms, wait: PlanResult, relocate: PlanResult, quote: QuoteInfo): Ranking {
  const n = t.placements.length;
  if (n === 0) {
    return { status: wait.feasible ? 'WAIT' : 'NO_FEASIBLE_PLAN', incremental: 0, waitFeasible: wait.feasible, relocateFeasible: null, reason: 'No racks selected for relocation. The plan is to wait for Site A power.' };
  }
  if (quote.required) {
    return {
      status: 'QUOTE_REQUIRED', incremental: null, waitFeasible: wait.feasible, relocateFeasible: null,
      reason: `Supplier quote required for a ${n}-rack lot (QUO-SUP-0147 L2). Ranking withheld until a quote is entered.`,
    };
  }
  const incremental = relocate.endCash - wait.endCash;
  if (!relocate.feasible && !wait.feasible) {
    return { status: 'NO_FEASIBLE_PLAN', incremental, waitFeasible: false, relocateFeasible: false, reason: 'Both plans breach minimum cash.' };
  }
  if (!relocate.feasible) {
    const b = relocate.breaches[0];
    return {
      status: 'WAIT', incremental, waitFeasible: wait.feasible, relocateFeasible: false,
      reason: `Relocate is infeasible: ${fmtUSD(b.depth)} below minimum at ${b.lowestEventId} (${fmtDay(b.startDay)})${b.intraday ? ', intraday' : ''}. Wait keeps ${fmtUSD(wait.minHeadroom)} headroom.`,
    };
  }
  if (!wait.feasible) {
    return { status: 'RELOCATE', incremental, waitFeasible: false, relocateFeasible: true, reason: 'Only Relocate holds minimum cash.' };
  }
  if (incremental > 0) {
    return {
      status: 'RELOCATE', incremental, waitFeasible: true, relocateFeasible: true,
      reason: `Both plans hold minimum cash. Relocate ends the window ${fmtUSD(incremental)} ahead of Wait after the ${fmtUSD(quote.amount ?? 0)} move.`,
    };
  }
  return {
    status: 'WAIT', incremental, waitFeasible: true, relocateFeasible: true,
    reason: `Both plans hold minimum cash, but Relocate ends the window ${fmtUSD(-incremental)} behind Wait after the ${fmtUSD(quote.amount ?? 0)} move.`,
  };
}

/* ------------------------------------------------------- physical state */

export type RackState = 'installed' | 'in_transit' | 'powered' | 'commissioned' | 'accepted';

export const RACK_STATE_LABEL: Record<RackState, string> = {
  installed: 'Installed · unpowered',
  in_transit: 'In transit',
  powered: 'Powered',
  commissioned: 'Commissioned',
  accepted: 'Customer-accepted',
};

/** Ordinal for non-colour encoding (pip count). */
export const RACK_STATE_STEP: Record<RackState, number> = {
  in_transit: 0, installed: 1, powered: 2, commissioned: 3, accepted: 4,
};

export interface RackTransition {
  state: RackState;
  day: number;
  eventId: string;
  site: 'A' | 'B';
  bay: string;
}

export interface RackStatus {
  rackId: string;
  movable: boolean;
  site: 'A' | 'B';
  bay: string;
  state: RackState;
  since: number;
  /** Destination if a move is proposed but not yet executed. */
  proposedBay: string | null;
  /** Full projected transition list (with effective dates), for labels. */
  transitions: RackTransition[];
  appliedThrough: number; // number of transitions reached at cursor
}

const CATEGORY_TO_STATE: Partial<Record<EventCategory, RackState>> = {
  rack_transit: 'in_transit',
  rack_installed: 'installed',
  rack_powered: 'powered',
  rack_commissioned: 'commissioned',
  rack_accepted: 'accepted',
};

/** Rack states after the timeline entry at `cursor` has been applied. */
export function rackStatesAt(result: EngineResult, cursor: number): RackStatus[] {
  const placement = new Map(result.terms.placements.map((p) => [p.rackId, p.bay]));
  return SITE_A_RACKS.map((spec) => {
    const transitions: RackTransition[] = [{ state: 'installed', day: 0, eventId: 'WIN-OPEN', site: 'A', bay: spec.bay }];
    const dest = placement.get(spec.id);
    for (const e of result.events) {
      const st = CATEGORY_TO_STATE[e.category];
      if (!st || !e.rackIds?.includes(spec.id)) continue;
      const site = st === 'in_transit' ? 'A' : 'B';
      transitions.push({ state: st, day: e.day, eventId: e.id, site, bay: site === 'B' ? dest! : spec.bay });
    }
    const reachedIds = new Set(result.timeline.slice(0, cursor + 1).map((x) => x.event.id));
    let applied = 0;
    transitions.forEach((tr, i) => {
      if (i === 0 || reachedIds.has(tr.eventId)) applied = i + 1;
    });
    const cur = transitions[applied - 1];
    return {
      rackId: spec.id,
      movable: spec.movable,
      site: cur.site,
      bay: cur.bay,
      state: cur.state,
      since: cur.day,
      proposedBay: dest && cur.site === 'A' ? dest : null,
      transitions,
      appliedThrough: applied,
    };
  });
}

/* ---------------------------------------------------------- move preview */

export interface MovePreview {
  rackIds: string[];
  bays: string[];
  capacityAvailable: number;
  capacityAfter: number;
  fits: boolean;
  quote: QuoteInfo;
  earliestCommissioningDay: number;
  problems: string[];
}

/** Preview a move before committing it: capacity, cost and earliest commissioning. */
export function previewMove(t: Terms, rackIds: string[], bays: string[]): MovePreview {
  const problems: string[] = [];
  const others = t.placements.filter((p) => !rackIds.includes(p.rackId));
  const usedBays = new Set(others.map((p) => p.bay));
  const freeBays = SITE_B_BAYS.filter((b) => b.available && !usedBays.has(b.id)).map((b) => b.id);
  for (const id of rackIds) {
    const spec = SITE_A_RACKS.find((r) => r.id === id);
    if (!spec) problems.push(`${id} is not a Site A rack.`);
    else if (!spec.movable) problems.push(`${id} is fixed (SITE-A-SCH R2).`);
  }
  for (const b of bays) if (!freeBays.includes(b)) problems.push(`Bay ${b} is not available.`);
  if (rackIds.length !== bays.length) problems.push('Each rack needs one destination bay.');
  const total = others.length + rackIds.length;
  if (total > 4) problems.push('Site B has four compatible bays.');
  const next: Terms = { ...t, placements: [...others, ...rackIds.map((r, i) => ({ rackId: r, bay: bays[i] }))] };
  return {
    rackIds,
    bays,
    capacityAvailable: freeBays.length,
    capacityAfter: freeBays.length - rackIds.length,
    fits: problems.length === 0,
    quote: quoteFor(next),
    earliestCommissioningDay: t.commissioningLeadDays,
    problems,
  };
}

/** Pick free destination bays for a set of racks (lowest bay first). */
export function autoBays(t: Terms, rackIds: string[]): string[] {
  const others = t.placements.filter((p) => !rackIds.includes(p.rackId));
  const used = new Set(others.map((p) => p.bay));
  return SITE_B_BAYS.filter((b) => b.available && !used.has(b.id)).map((b) => b.id).slice(0, rackIds.length);
}

/* ------------------------------------------------------- clock by point */

export interface ClockPoint {
  day: number;
  seq: number;
}

/** Index of the last timeline entry at or before a (day, seq) point. */
export function indexAtPoint(result: EngineResult, p: ClockPoint): number {
  let idx = 0;
  result.timeline.forEach((t, i) => {
    if (t.event.day < p.day || (t.event.day === p.day && t.event.seq <= p.seq)) idx = i;
  });
  return idx;
}

export function rackStatesAtPoint(result: EngineResult, p: ClockPoint): RackStatus[] {
  return rackStatesAt(result, indexAtPoint(result, p));
}
