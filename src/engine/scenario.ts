import { usd, fmtUSD, type Cents } from './money';
import { fmtDayShort } from './dates';
import { NOMINAL_COMMISSIONING_DAYS } from './dealpack';

export interface Placement {
  rackId: string;
  bay: string;
}

export type IntradayPosition = 'before' | 'after';

/**
 * The contractual inputs of a scenario revision. The signed terms are the
 * reference; anything that differs from SIGNED_TERMS is hypothetical until
 * approved.
 */
export interface Terms {
  /** Racks proposed for relocation to Site B (0–4). */
  placements: Placement[];
  /** Days from relocation to commissioning complete. */
  commissioningLeadDays: number;
  /** AMD-LAB-01 §2.3 — relocated racks accepted individually on commissioning. */
  partialAcceptance: boolean;
  /** AMD-LAB-01 §3.1 prepayment, integer cents. */
  depositAmount: Cents;
  /** LAB-AUTH-03 R2 — the Lab refuses the prepayment. */
  depositRefused: boolean;
  /** Proposed settlement date of the deposit (day index). */
  depositDay: number;
  /** Order relative to the supplier payment when both settle the same day. */
  depositPosition: IntradayPosition;
  /** Judge-entered price for a lot size QUO-SUP-0147 does not cover. */
  quoteOverride: Cents | null;
  /** Dragged settlement dates for proposed receipts, keyed by event ID. */
  receiptDays: Record<string, number>;
}

export const DEFAULT_PLACEMENTS: Placement[] = [
  { rackId: 'A5', bay: 'B1' },
  { rackId: 'A6', bay: 'B2' },
  { rackId: 'A7', bay: 'B3' },
  { rackId: 'A8', bay: 'B4' },
];

export const SIGNED_TERMS: Terms = Object.freeze({
  placements: DEFAULT_PLACEMENTS,
  commissioningLeadDays: NOMINAL_COMMISSIONING_DAYS,
  partialAcceptance: false,
  depositAmount: 0,
  depositRefused: false,
  depositDay: 0,
  depositPosition: 'before',
  quoteOverride: null,
  receiptDays: {},
}) as Terms;

export function cloneTerms(t: Terms): Terms {
  return {
    ...t,
    placements: t.placements.map((p) => ({ ...p })),
    receiptDays: { ...t.receiptDays },
  };
}

export type CaseId =
  | 'signed'
  | 'amendment'
  | 'deposit-before'
  | 'deposit-after'
  | 'two-week'
  | 'missing-quote'
  | 'deposit-refused';

export interface CaseDef {
  id: CaseId;
  label: string;
  note: string;
  terms: Terms;
}

const amend = (patch: Partial<Terms>): Terms => ({ ...cloneTerms(SIGNED_TERMS), partialAcceptance: true, ...patch });

export const CASES: CaseDef[] = [
  { id: 'signed', label: 'Signed contract · 4 racks moved', note: 'Signed terms only. No early-service receipts.', terms: cloneTerms(SIGNED_TERMS) },
  { id: 'amendment', label: 'Amendment · no deposit', note: 'Partial acceptance, 3 billable weeks, no prepayment.', terms: amend({}) },
  { id: 'deposit-before', label: 'Amendment · deposit before supplier payment', note: '$20,000 prepayment settles 04 Jan before the $70,000 payment.', terms: amend({ depositAmount: usd(20_000), depositDay: 0, depositPosition: 'before' }) },
  { id: 'deposit-after', label: 'Amendment · deposit after supplier payment', note: '$20,000 prepayment settles 04 Jan after the $70,000 payment.', terms: amend({ depositAmount: usd(20_000), depositDay: 0, depositPosition: 'after' }) },
  { id: 'two-week', label: 'Amendment · two-week commissioning', note: '14-day commissioning, deposit before payment. Two billable weeks.', terms: amend({ commissioningLeadDays: 14, depositAmount: usd(20_000), depositDay: 0, depositPosition: 'before' }) },
  { id: 'missing-quote', label: 'Two racks · no supplier quote', note: 'QUO-SUP-0147 prices four racks only. Ranking withheld.', terms: amend({ placements: DEFAULT_PLACEMENTS.slice(0, 2) }) },
  { id: 'deposit-refused', label: 'Amendment · Lab refuses deposit', note: 'Prepayment requested but declined under LAB-AUTH-03 R2.', terms: amend({ depositAmount: usd(20_000), depositRefused: true }) },
];

export function caseById(id: CaseId): CaseDef {
  const c = CASES.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown case ${id}`);
  return c;
}

export type TermField =
  | 'racksToMove'
  | 'commissioningLeadDays'
  | 'partialAcceptance'
  | 'depositAmount'
  | 'depositResponse'
  | 'depositSettlement'
  | 'quote'
  | 'receiptDays';

export const FIELD_LABEL: Record<TermField, string> = {
  racksToMove: 'Racks moved',
  commissioningLeadDays: 'Commissioning lead time',
  partialAcceptance: 'Partial acceptance',
  depositAmount: 'Deposit amount',
  depositResponse: 'Lab deposit response',
  depositSettlement: 'Deposit settlement',
  quote: 'Relocation quote',
  receiptDays: 'Receipt settlement dates',
};

export function fieldValue(t: Terms, f: TermField): string {
  switch (f) {
    case 'racksToMove':
      return t.placements.length === 0 ? '0 (wait)' : `${t.placements.length} (${t.placements.map((p) => p.rackId).join(', ')})`;
    case 'commissioningLeadDays':
      return `${t.commissioningLeadDays} days`;
    case 'partialAcceptance':
      return t.partialAcceptance ? 'Yes (AMD-LAB-01 §2.3)' : 'No';
    case 'depositAmount':
      return fmtUSD(t.depositAmount);
    case 'depositResponse':
      return t.depositAmount === 0 ? '—' : t.depositRefused ? 'Refused' : 'Agreed';
    case 'depositSettlement':
      return t.depositAmount === 0 ? '—' : `${fmtDayShort(t.depositDay)} · ${t.depositPosition} supplier payment`;
    case 'quote':
      return t.quoteOverride == null ? 'Per QUO-SUP-0147' : `${fmtUSD(t.quoteOverride)} (judge)`;
    case 'receiptDays': {
      const k = Object.keys(t.receiptDays);
      return k.length === 0 ? 'Per AMD-LAB-01 §2.1' : k.map((id) => `${id}→${fmtDayShort(t.receiptDays[id])}`).join(', ');
    }
  }
}

export const ALL_FIELDS: TermField[] = [
  'racksToMove', 'commissioningLeadDays', 'partialAcceptance', 'depositAmount', 'depositResponse', 'depositSettlement', 'quote', 'receiptDays',
];

export interface FieldChange {
  field: TermField;
  label: string;
  from: string;
  to: string;
}

export function diffTerms(a: Terms, b: Terms): FieldChange[] {
  return ALL_FIELDS.filter((f) => fieldValue(a, f) !== fieldValue(b, f)).map((f) => ({
    field: f,
    label: FIELD_LABEL[f],
    from: fieldValue(a, f),
    to: fieldValue(b, f),
  }));
}

/** Terms that differ from the signed contract and are therefore hypothetical. */
export function hypotheticalFields(t: Terms): TermField[] {
  return diffTerms(SIGNED_TERMS, t).map((c) => c.field);
}

export type RevisionAuthor = 'Signed contract' | 'Judge' | 'Agents' | 'Case preset';

export interface Revision {
  rev: number;
  label: string;
  author: RevisionAuthor;
  terms: Terms;
  changes: FieldChange[];
  hypothetical: boolean;
}

export function makeRevision(rev: number, label: string, author: RevisionAuthor, terms: Terms, prev?: Terms): Revision {
  return {
    rev,
    label,
    author,
    terms: cloneTerms(terms),
    changes: diffTerms(prev ?? SIGNED_TERMS, terms),
    hypothetical: hypotheticalFields(terms).length > 0,
  };
}

export const fmtRev = (rev: number) => `R${String(rev).padStart(2, '0')}`;
