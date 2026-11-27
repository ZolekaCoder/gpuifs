import { usd, type Cents } from './money';

/**
 * FICTIONAL DEAL PACK — every figure below is an invented input for the
 * hackathon scenario. Nothing here is drawn from a real company or contract.
 * Public industry references (used only for physical plausibility of the
 * 3D model) live separately in PUBLIC_SOURCES and never feed the engine.
 */

export const OPENING_CASH: Cents = usd(100_000);
export const MIN_CASH: Cents = usd(50_000);
export const QUOTE_FOUR_RACKS: Cents = usd(70_000);
export const EARLY_SERVICE_RATE: Cents = usd(6_000); // per rack per week
export const DEPOSIT_AUTHORITY: Cents = usd(20_000);
export const NOMINAL_COMMISSIONING_DAYS = 7;
export const QUOTED_LOT_SIZE = 4;

export type SiteId = 'A' | 'B';

export interface RackSpec {
  id: string;
  site: SiteId;
  bay: string;
  movable: boolean;
  note: string;
}

/** Site A: eight racks installed, waiting for power. A5–A8 are movable. */
export const SITE_A_RACKS: RackSpec[] = Array.from({ length: 8 }, (_, i) => {
  const n = i + 1;
  const movable = n >= 5;
  return {
    id: `A${n}`,
    site: 'A' as const,
    bay: `A${n}`,
    movable,
    note: movable
      ? 'Movable — not bound to Site A storage fabric (SITE-A-SCH R2)'
      : 'Fixed — cabled to Site A storage fabric (SITE-A-SCH R2)',
  };
});

export interface BaySpec {
  id: string;
  site: SiteId;
  available: boolean;
  occupant?: string;
}

export const SITE_B_BAYS: BaySpec[] = [
  { id: 'B1', site: 'B', available: true },
  { id: 'B2', site: 'B', available: true },
  { id: 'B3', site: 'B', available: true },
  { id: 'B4', site: 'B', available: true },
  { id: 'B5', site: 'B', available: false, occupant: 'Existing tenant T-14' },
  { id: 'B6', site: 'B', available: false, occupant: 'Existing tenant T-14' },
  { id: 'B7', site: 'B', available: false, occupant: 'Existing tenant T-09' },
  { id: 'B8', site: 'B', available: false, occupant: 'Existing tenant T-09' },
];

export type EvidenceStatus = 'signed' | 'proposed — unsigned' | 'quoted' | 'policy' | 'register' | 'schedule' | 'judge input';

export interface Evidence {
  /** Stable ID used in chart, inspector, agent record and replay. */
  id: string;
  docId: string;
  docTitle: string;
  docType: 'Clause' | 'Schedule row' | 'Quote line' | 'Policy' | 'Register row' | 'Memo row' | 'Judge input';
  locator: string;
  status: EvidenceStatus;
  text: string;
  fields?: [string, string][];
}

export const EVIDENCE: Evidence[] = [
  {
    id: 'TRY-POL-2027:§1', docId: 'TRY-POL-2027', docTitle: 'Treasury liquidity policy FY2027', docType: 'Policy', locator: '§1', status: 'policy',
    text: 'Opening unrestricted cash available to the operator on 04 Jan 2027 is $100,000. No other operator cash flows are forecast between 04 Jan and 31 Jan 2027.',
    fields: [['Opening unrestricted cash', '$100,000'], ['Other flows in window', 'None']],
  },
  {
    id: 'TRY-POL-2027:§2', docId: 'TRY-POL-2027', docTitle: 'Treasury liquidity policy FY2027', docType: 'Policy', locator: '§2', status: 'policy',
    text: 'Unrestricted cash must not fall below $50,000 after any settlement, including intraday sequencing. The minimum is a threshold test, not a target balance.',
    fields: [['Minimum required cash', '$50,000'], ['Test point', 'After every settlement']],
  },
  {
    id: 'SITE-A-SCH:R1', docId: 'SITE-A-SCH', docTitle: 'Site A deployment schedule rev 7', docType: 'Schedule row', locator: 'Row 1', status: 'schedule',
    text: 'Eight racks (A1–A8) installed in Hall A1, awaiting utility energisation.',
    fields: [['Racks planned', '8'], ['State', 'Installed, unpowered']],
  },
  {
    id: 'SITE-A-SCH:R2', docId: 'SITE-A-SCH', docTitle: 'Site A deployment schedule rev 7', docType: 'Schedule row', locator: 'Row 2', status: 'schedule',
    text: 'Racks A5–A8 are not bound to the Site A storage fabric and may be relocated. Racks A1–A4 are fixed.',
    fields: [['Movable racks', 'A5, A6, A7, A8'], ['Fixed racks', 'A1, A2, A3, A4']],
  },
  {
    id: 'SITE-A-SCH:R3', docId: 'SITE-A-SCH', docTitle: 'Site A deployment schedule rev 7', docType: 'Schedule row', locator: 'Row 3', status: 'schedule',
    text: 'Utility energisation moved from Mon 04 Jan 2027 to Mon 01 Feb 2027 (four-week delay) by the distribution network operator.',
    fields: [['Original energisation', '04 Jan 2027'], ['Revised energisation', '01 Feb 2027'], ['Delay', '4 weeks']],
  },
  {
    id: 'SITE-B-CAP:R2', docId: 'SITE-B-CAP', docTitle: 'Site B capacity register', docType: 'Register row', locator: 'Row 2', status: 'register',
    text: 'Bays B1–B4 are vacant, energised and compatible with the Site A rack form factor and power density. Bays B5–B8 are occupied by existing tenants.',
    fields: [['Available compatible bays', '4 (B1–B4)'], ['Occupied bays', 'B5–B8']],
  },
  {
    id: 'QUO-SUP-0147:L1', docId: 'QUO-SUP-0147', docTitle: 'Relocation quote — rack logistics supplier', docType: 'Quote line', locator: 'Line 1', status: 'quoted',
    text: 'Relocation of four racks from Site A to Site B, including de-installation, transport, re-installation and power hook-up: $70,000, payable in full upfront on 04 Jan 2027.',
    fields: [['Lot size', '4 racks'], ['Price', '$70,000'], ['Payment', 'Upfront, 04 Jan 2027']],
  },
  {
    id: 'QUO-SUP-0147:L2', docId: 'QUO-SUP-0147', docTitle: 'Relocation quote — rack logistics supplier', docType: 'Quote line', locator: 'Line 2', status: 'quoted',
    text: 'No price is offered for lots smaller than four racks. A separate quote is required.',
    fields: [['Smaller lots', 'Supplier quote required']],
  },
  {
    id: 'QUO-SUP-0147:L3', docId: 'QUO-SUP-0147', docTitle: 'Relocation quote — rack logistics supplier', docType: 'Quote line', locator: 'Line 3', status: 'quoted',
    text: 'Schedule: de-install and transport on day of payment; re-installed at destination next day; power hook-up the day after. Nominal commissioning 7 days from relocation.',
    fields: [['Installed at B', 'Day +1'], ['Powered at B', 'Day +2'], ['Nominal commissioning', '7 days']],
  },
  {
    id: 'OPS-COMM-07:R1', docId: 'OPS-COMM-07', docTitle: 'Commissioning crew plan', docType: 'Schedule row', locator: 'Row 1', status: 'schedule',
    text: 'Commissioning (burn-in, fabric validation, acceptance test readiness) completes 7 days after relocation, subject to crew availability.',
    fields: [['Commissioning lead time', '7 days']],
  },
  {
    id: 'MSA-CUST-2026:§4.2', docId: 'MSA-CUST-2026', docTitle: 'Signed customer contract (base cluster)', docType: 'Clause', locator: '§4.2', status: 'signed',
    text: 'Billing for the reserved cluster begins after all eight racks are accepted by the Customer. No charges accrue for partial deployments.',
    fields: [['Billing trigger', 'All 8 racks accepted'], ['Partial deployment charges', 'None']],
  },
  {
    id: 'MSA-CUST-2026:§4.3', docId: 'MSA-CUST-2026', docTitle: 'Signed customer contract (base cluster)', docType: 'Clause', locator: '§4.3', status: 'signed',
    text: 'Acceptance testing is performed on the complete eight-rack cluster after commissioning.',
    fields: [['Acceptance unit', 'Full cluster (8 racks)']],
  },
  {
    id: 'AMD-LAB-01:§2.1', docId: 'AMD-LAB-01', docTitle: 'Proposed amendment — early inference workload', docType: 'Clause', locator: '§2.1', status: 'proposed — unsigned',
    text: 'A separate inference workload may use accepted relocated racks at $6,000 per rack per week. Each billable week is invoiced at its start and payable at its week-end (Sunday). A week is billable only if the racks were commissioned and accepted before it began.',
    fields: [['Rate', '$6,000 / rack / week'], ['Invoice', 'Start of billable week'], ['Settlement', 'Week-end (Sunday)']],
  },
  {
    id: 'AMD-LAB-01:§2.2', docId: 'AMD-LAB-01', docTitle: 'Proposed amendment — early inference workload', docType: 'Clause', locator: '§2.2', status: 'proposed — unsigned',
    text: 'Early-service charges are additional to, and do not change, the base contract (MSA-CUST-2026).',
    fields: [['Base contract', 'Unchanged']],
  },
  {
    id: 'AMD-LAB-01:§2.3', docId: 'AMD-LAB-01', docTitle: 'Proposed amendment — early inference workload', docType: 'Clause', locator: '§2.3', status: 'proposed — unsigned',
    text: 'The Lab will accept relocated racks individually upon commissioning (partial acceptance), solely for the early inference workload.',
    fields: [['Partial acceptance', 'On commissioning']],
  },
  {
    id: 'AMD-LAB-01:§3.1', docId: 'AMD-LAB-01', docTitle: 'Proposed amendment — early inference workload', docType: 'Clause', locator: '§3.1', status: 'proposed — unsigned',
    text: 'The Lab may prepay up to $20,000, creditable against the earliest early-service invoices. Settlement date to be agreed.',
    fields: [['Prepayment cap', '$20,000'], ['Credit order', 'Earliest invoices first']],
  },
  {
    id: 'LAB-AUTH-03:R1', docId: 'LAB-AUTH-03', docTitle: 'Lab procurement authority memo', docType: 'Memo row', locator: 'Row 1', status: 'policy',
    text: 'Lab Commercial holds delegated authority to prepay up to $20,000 to a compute supplier without further approval.',
    fields: [['Deposit authority', '$20,000']],
  },
  {
    id: 'LAB-AUTH-03:R2', docId: 'LAB-AUTH-03', docTitle: 'Lab procurement authority memo', docType: 'Memo row', locator: 'Row 2', status: 'policy',
    text: 'Lab Commercial may decline any prepayment request at its discretion.',
    fields: [['Refusal', 'Permitted']],
  },
  {
    id: 'JUDGE-QUOTE', docId: 'JUDGE-QUOTE', docTitle: 'Hypothetical supplier quote entered by judge', docType: 'Judge input', locator: '—', status: 'judge input',
    text: 'A relocation price for a lot size not covered by QUO-SUP-0147, entered in the simulator. Hypothetical until a supplier quote is received.',
  },
  {
    id: 'JUDGE-EDIT', docId: 'JUDGE-EDIT', docTitle: 'Judge scenario edit', docType: 'Judge input', locator: '—', status: 'judge input',
    text: 'A term changed in the simulator. Unapproved terms are hypothetical; the signed terms are preserved alongside.',
  },
];

const EVIDENCE_BY_ID = new Map(EVIDENCE.map((e) => [e.id, e]));
export function evidence(id: string): Evidence | undefined {
  return EVIDENCE_BY_ID.get(id);
}

/** Display form: "QUO-SUP-0147 · Line 1" */
export function evidenceLabel(id: string): string {
  const e = evidence(id);
  return e ? (e.locator === '—' ? e.docId : `${e.docId} · ${e.locator}`) : id;
}

/**
 * Public industry references. Used only to make the 3D model physically
 * plausible (rack geometry, aisle layout). They supply no financial input.
 */
export const PUBLIC_SOURCES = [
  { id: 'PUB-EIA-310', title: 'ECIA EIA-310 — Cabinets, Racks, Panels and Associated Equipment', use: '19-inch rack width; 1U = 44.45 mm (1.75 in). Rack model uses 42U enclosures.' },
  { id: 'PUB-TIA-942', title: 'ANSI/TIA-942 — Telecommunications Infrastructure Standard for Data Centers', use: 'Hot/cold aisle arrangement, overhead cable pathways and service clearances in the hall model.' },
  { id: 'PUB-ASHRAE-TC99', title: 'ASHRAE TC 9.9 — Thermal Guidelines for Data Processing Environments', use: 'Front-to-back airflow orientation of rack rows.' },
  { id: 'PUB-UPTIME-TIER', title: 'Uptime Institute — Tier Standard: Topology', use: 'Row-end power distribution and overhead busway depicted as illustrative distribution path.' },
];
