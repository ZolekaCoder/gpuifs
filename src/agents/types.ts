import type { Terms, RankingStatus, Domain, ChangeKind, TermField } from '../engine';

export type AgentRole = 'operations' | 'procurement' | 'contracts' | 'lab' | 'treasury';
export type Actor = AgentRole | 'you';
export type RunMode = 'live' | 'replay';

export const AGENTS: AgentRole[] = ['operations', 'procurement', 'contracts', 'lab', 'treasury'];

export const ROLE: Record<Actor, { name: string; mono: string; owns: string }> = {
  operations: { name: 'Operations', mono: 'OPS', owns: 'Deployment schedule and rack placement' },
  procurement: { name: 'Procurement', mono: 'PRC', owns: 'Supplier quote and relocation payment' },
  contracts: { name: 'Contracts', mono: 'CTR', owns: 'Signed contract versus proposed amendment' },
  lab: { name: 'Lab Commercial', mono: 'LAB', owns: 'Early-service invoices, acceptance and deposit' },
  treasury: { name: 'Treasury', mono: 'TRY', owns: 'Settlement schedule, minimum cash and ranking' },
  you: { name: 'You', mono: 'YOU', owns: 'Scenario edits' },
};

/** Domain → owning agent. */
export const DOMAIN_OWNER: Record<Exclude<Domain, 'input'>, AgentRole> = {
  schedule: 'operations',
  procurement: 'procurement',
  contracts: 'contracts',
  commercial: 'lab',
  treasury: 'treasury',
};

/** Term fields each agent watches directly. */
export const WATCH: Record<AgentRole, TermField[]> = {
  operations: ['racksToMove', 'commissioningLeadDays'],
  procurement: ['racksToMove', 'quote'],
  contracts: ['partialAcceptance', 'depositResponse'],
  lab: ['partialAcceptance', 'depositAmount', 'depositResponse'],
  treasury: ['depositSettlement', 'receiptDays'],
};

/** Who an agent hands work to when its downstream domain changed. */
export const DOWNSTREAM: Record<AgentRole, AgentRole[]> = {
  operations: ['procurement', 'contracts', 'lab', 'treasury'],
  procurement: ['treasury'],
  contracts: ['lab', 'treasury'],
  lab: ['treasury'],
  treasury: [],
};

export interface Anchor {
  agent: Actor;
  objectId: string;
  anchor: string;
}

/** Event stream from the agent host to the UI. Every message carries its revision. */
export type RippleMessage =
  | { type: 'revision'; rev: number; runId: string; mode: RunMode; model: string; label: string; edits: AcceptedChange[]; woken: AgentRole[]; t: number }
  | { type: 'rejected'; rev: number; runId: string; problems: string[]; t: number }
  | { type: 'evaluating'; rev: number; runId: string; agent: AgentRole; objectId: string; anchor: string; field: string; t: number }
  | { type: 'finding'; rev: number; runId: string; agent: AgentRole; objectId: string; anchor: string; field: string; text: string; evidenceId: string; severity: 'info' | 'warn' | 'breach'; t: number }
  | ({ type: 'accepted'; runId: string; t: number } & AcceptedChange)
  | { type: 'handoff'; rev: number; runId: string; from: Anchor; to: Anchor; reason: string; t: number }
  | { type: 'proposal'; rev: number; runId: string; agent: AgentRole; objectId: string; anchor: string; text: string; terms: Terms; outcome: string; t: number }
  | { type: 'checked'; rev: number; runId: string; agent: AgentRole; anchor: string; text: string; t: number }
  | { type: 'settled'; rev: number; runId: string; decision: RankingStatus; incremental: number | null; headline: string; acted: AgentRole[]; checked: AgentRole[]; idle: AgentRole[]; t: number }
  | { type: 'error'; rev: number; runId: string; message: string; t: number };

export interface AcceptedChange {
  rev: number;
  agent: Actor;
  domain: Domain;
  objectId: string;
  anchor: string;
  field: string;
  from: string;
  to: string;
  kind: ChangeKind;
  evidenceId: string;
  label: string;
}
