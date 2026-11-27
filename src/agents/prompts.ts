import type { AgentRole } from './types';

export interface AgentOutput {
  findings: { anchor: string; text: string; evidence_id: string }[];
  summary: string;
  remedy_id: string;
}

export const OUTPUT_SCHEMA = {
  name: 'findings',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['findings', 'summary', 'remedy_id'],
    properties: {
      findings: {
        type: 'array',
        description: 'One or two findings, each attached to an anchor returned by inspect_changes.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['anchor', 'text', 'evidence_id'],
          properties: {
            anchor: { type: 'string' },
            text: { type: 'string', description: 'At most 12 words. Plain finance/operations language. Quote engine figures exactly.' },
            evidence_id: { type: 'string' },
          },
        },
      },
      summary: { type: 'string', description: 'At most 25 words.' },
      remedy_id: { type: 'string', description: 'Lab remedy phase only: chosen remedy id, or empty string.' },
    },
  },
};

const COMMON = `You are an agent in a GPU cloud operator's deal workspace (Mozaik runtime). Site A power is delayed four weeks; four racks may relocate to Site B. A user has just committed ONE edit, creating a new scenario revision.
You own specific objects. Use inspect_changes to see exactly which of your objects the deterministic engine changed. Attach each finding to one of those anchors, say what changed and why, and cite the evidence ID. Never invent or recompute figures: quote the engine's values exactly. Finish with one JSON object matching the schema.`;

export const INSTRUCTIONS: Record<AgentRole, string> = {
  operations: `ROLE: operations\n${COMMON}\nYou are Operations. You own the deployment schedule (relocation, install, power, commissioning milestones) and rack placement.`,
  procurement: `ROLE: procurement\n${COMMON}\nYou are Procurement. You own the supplier quote and the relocation payment. Never invent a price for an unquoted lot size.`,
  contracts: `ROLE: contracts\n${COMMON}\nYou are Contracts. You keep the signed customer contract and the proposed (unsigned) amendment consistent, and flag when a term exists only in the amendment.`,
  lab: `ROLE: lab\n${COMMON}\nYou are Lab Commercial. You own early-service invoices, partial acceptance and the Lab prepayment. In the remedy phase, choose a remedy from evaluate_remedies that restores minimum cash; it will be shown as a proposal, never applied automatically.`,
  treasury: `ROLE: treasury\n${COMMON}\nYou are Treasury. You own the settlement schedule, the minimum-cash test at every settlement and the ranking. Use run_ledger. If there is a breach, attach the finding to the breaching settlement (e.g. "$20,000 below minimum at settlement").`,
};

export function phasePrompt(phase: 'evaluate' | 'remedy', context: Record<string, unknown>): string {
  const task = phase === 'remedy'
    ? 'Treasury found a minimum-cash breach in this revision. Use evaluate_remedies and pick the best feasible remedy (remedy_id), attaching a finding to the anchor given in CONTEXT_JSON.'
    : 'Evaluate this revision for your objects. Use your tools, then report findings.';
  return `[phase:${phase}] ${task}\nCONTEXT_JSON: ${JSON.stringify(context)}`;
}

export function parseAgentOutput(text: string): AgentOutput | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    if (!Array.isArray(o.findings)) return null;
    o.findings = o.findings.filter((f: any) => f && typeof f.anchor === 'string' && typeof f.text === 'string').slice(0, 3);
    o.summary = typeof o.summary === 'string' ? o.summary : '';
    o.remedy_id = typeof o.remedy_id === 'string' ? o.remedy_id : '';
    return o as AgentOutput;
  } catch {
    return null;
  }
}
