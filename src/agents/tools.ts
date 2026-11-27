import type { Tool } from '@mozaik-ai/core';
import {
  evidence, fmtUSD, fmtDay, remedies, MIN_CASH,
  type EngineResult, type ObjectChange, type Terms,
} from '../engine';
import type { AgentRole } from './types';

/**
 * Tools given to each agent for one revision. `inspect_changes` returns the
 * engine's object-level diff for the agent's own domain; agents explain and
 * route it, but never compute values themselves.
 */
export interface RippleToolContext {
  role: AgentRole;
  edit: ObjectChange[];
  domainChanges: ObjectChange[];
  base: EngineResult;
  target: EngineResult;
  terms: Terms;
}

const noArgs = { type: 'object', properties: {}, required: [], additionalProperties: false };
const tool = (name: string, description: string, invoke: (a: any) => unknown, parameters: Record<string, any> = noArgs): Tool => ({
  type: 'function', name, description, parameters, strict: false, invoke: async (a: any) => invoke(a ?? {}),
});

export function objectionFor(r: EngineResult): string | null {
  const b = r.relocate.breaches[0];
  if (!b) return null;
  const span = b.intraday ? `, intraday until ${b.endEventId}` : b.endEventId ? `, until ${b.endEventId} (${fmtDay(b.endDay!)})` : ', not recovered in window';
  return `${fmtUSD(b.depth)} below minimum at settlement of ${b.lowestEventId} (${fmtDay(b.startDay)}${span})`;
}

export function ledgerDigest(r: EngineResult) {
  return {
    min_required_cash: fmtUSD(MIN_CASH),
    breach: r.relocate.breaches[0]
      ? { event_id: r.relocate.breaches[0].lowestEventId, depth: fmtUSD(r.relocate.breaches[0].depth), intraday: r.relocate.breaches[0].intraday, recovered_by: r.relocate.breaches[0].endEventId, text: objectionFor(r) }
      : null,
    min_headroom: fmtUSD(r.relocate.minHeadroom, { sign: true }),
    end_cash_wait: fmtUSD(r.wait.endCash),
    end_cash_relocate: fmtUSD(r.relocate.endCash),
    incremental_vs_wait: r.ranking.incremental == null ? null : fmtUSD(r.ranking.incremental, { sign: true }),
    ranking: r.ranking.status,
    reason: r.ranking.reason,
  };
}

export function rippleTools(ctx: RippleToolContext): Tool[] {
  const tools: Tool[] = [
    tool('inspect_changes', 'Object-level consequences in your domain for this revision, computed by the deterministic engine (object, field, previous value, new value, evidence).', () => ({
      your_role: ctx.role,
      user_edit: ctx.edit.map((c) => ({ object: c.objectId, field: c.field, from: c.from, to: c.to })),
      changes: ctx.domainChanges.map((c) => ({ anchor: c.anchor, object: c.objectId, field: c.field, from: c.from, to: c.to, kind: c.kind, evidence_id: c.evidenceId, label: c.label })),
      commissioning_day: ctx.target.commissioningDay == null ? null : fmtDay(ctx.target.commissioningDay),
      billable_weeks: ctx.target.billableWeeks,
      previous_billable_weeks: ctx.base.billableWeeks,
    })),
    tool('read_evidence', 'Read a deal-pack row by evidence ID.', (a: { id?: string }) => {
      const e = a.id ? evidence(a.id) : undefined;
      return e ? { id: e.id, document: e.docTitle, status: e.status, text: e.text } : { error: `unknown evidence ${a.id}` };
    }, { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false }),
  ];
  if (ctx.role === 'treasury') {
    tools.push(tool('run_ledger', 'Run the deterministic event-sourced ledger for the previous and the new revision.', () => ({
      previous: ledgerDigest(ctx.base),
      current: ledgerDigest(ctx.target),
    })));
  }
  if (ctx.role === 'lab') {
    tools.push(tool('evaluate_remedies', 'Candidate commercial remedies for a minimum-cash breach, each evaluated by the engine. Proposals are never applied automatically.', () => ({
      remedies: remedies(ctx.terms).map((r) => ({ id: r.id, text: r.text, feasible: r.feasible, incremental_vs_wait: r.incremental == null ? null : fmtUSD(r.incremental, { sign: true }), ranking: r.status })),
    })));
  }
  return tools;
}

export const PHASE_TOOLS: Record<string, string[]> = {
  evaluate: ['inspect_changes'],
  'treasury:evaluate': ['inspect_changes', 'run_ledger'],
  'lab:remedy': ['evaluate_remedies'],
};
