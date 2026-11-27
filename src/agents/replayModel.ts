import { FunctionCallItem, ModelMessageItem, SemanticEvent, type InferenceInput, type InferenceOutput, type InferenceRunner } from '@mozaik-ai/core';
import { PHASE_TOOLS } from './tools';
import type { AgentOutput } from './prompts';
import type { AgentRole } from './types';

/**
 * DETERMINISTIC REPLAY MODEL — a clearly labelled stand-in for an LLM.
 * Plugged into Mozaik via `inferenceRunnerConfig.runner`, so the runtime,
 * participants, handlers, agent loops, tool calls and events are the real
 * ones. It calls the phase's tools in a fixed order, then writes findings
 * from the tool outputs with fixed rules. `latencyMs` paces it so the
 * workspace response is watchable; tests use 0.
 */
export class ReplayInferenceRunner implements InferenceRunner {
  private seq = 0;
  constructor(private latencyMs = 380) {}

  async run(input: InferenceInput): Promise<InferenceOutput> {
    if (this.latencyMs) await new Promise((r) => setTimeout(r, this.latencyMs));
    const items = input.context.getItems() as any[];
    const dev = items.find((i) => i.type === 'message' && i.role === 'developer');
    const role = (dev?.content?.text.match(/ROLE: (\w+)/)?.[1] ?? 'operations') as AgentRole;
    let lastUser = -1;
    items.forEach((it, i) => { if (it.type === 'message' && it.role === 'user') lastUser = i; });
    const userText: string = items[lastUser]?.content?.text ?? '';
    const phase = userText.match(/\[phase:(\w+)\]/)?.[1] ?? 'evaluate';
    const ctx = JSON.parse(userText.match(/CONTEXT_JSON: (.*)$/s)?.[1] ?? '{}');

    const names = new Map<string, string>();
    const out: Record<string, any> = {};
    for (const it of items.slice(lastUser + 1)) {
      if (it.type === 'function_call') names.set(it.callId, it.name);
      if (it.type === 'function_call_output') out[names.get(it.callId)!] = JSON.parse(it.output.text);
    }
    const needed = PHASE_TOOLS[`${role}:${phase}`] ?? PHASE_TOOLS[phase] ?? [];
    const next = needed.find((n) => !(n in out));
    if (next) {
      return { items: [FunctionCallItem.rehydrate({ callId: `replay_${++this.seq}`, name: next, args: '{}' })], tokenUsage: undefined, rowResponse: { replay: true } };
    }
    return { items: [ModelMessageItem.rehydrate({ text: JSON.stringify(compose(role, phase, out, ctx)) })], tokenUsage: undefined, rowResponse: { replay: true } };
  }

  async *stream(input: InferenceInput): AsyncGenerator<SemanticEvent> {
    yield SemanticEvent.create('inference.output', 'replay-model', await this.run(input));
  }
}

type C = { anchor: string; object: string; field: string; from: string; to: string; kind: string; evidence_id: string; label: string };

function compose(role: AgentRole, phase: string, o: Record<string, any>, ctx: any): AgentOutput {
  const res = (findings: AgentOutput['findings'], summary: string, remedy_id = ''): AgentOutput => ({ findings, summary, remedy_id });

  if (role === 'lab' && phase === 'remedy') {
    const best = (o.evaluate_remedies.remedies as any[]).find((r) => r.feasible);
    if (!best) return res([{ anchor: ctx.remedyAnchor, text: 'No remedy within Lab authority restores minimum cash', evidence_id: 'LAB-AUTH-03:R2' }], 'No feasible remedy.');
    return res([{ anchor: ctx.remedyAnchor, text: `Proposal: ${best.text.charAt(0).toLowerCase()}${best.text.slice(1)}`, evidence_id: 'AMD-LAB-01:§3.1' }], `Proposed remedy restores minimum cash (${best.incremental_vs_wait} vs Wait).`, best.id);
  }

  const changes: C[] = o.inspect_changes?.changes ?? [];
  const find = (pred: (c: C) => boolean) => changes.find(pred);

  switch (role) {
    case 'operations': {
      const com = find((c) => c.object === 'PHY-COM-B01');
      const f: AgentOutput['findings'] = [];
      if (com) f.push({ anchor: com.anchor, text: com.kind === 'removed' ? 'Commissioning falls outside the window' : `Commissioning moves ${com.from} → ${com.to} per crew plan`, evidence_id: com.evidence_id });
      const racks = changes.filter((c) => c.object.startsWith('RACK-'));
      if (racks.length) f.push({ anchor: racks[0].anchor, text: `${racks.map((r) => r.object.slice(5)).join(', ')} placement ${racks[0].from} → ${racks[0].to}`, evidence_id: 'SITE-B-CAP:R2' });
      if (!f.length && changes[0]) f.push({ anchor: changes[0].anchor, text: `${changes[0].label}: ${changes[0].from} → ${changes[0].to}`, evidence_id: changes[0].evidence_id });
      return res(f, 'Deployment schedule updated.');
    }
    case 'procurement': {
      const pay = find((c) => c.object === 'PAY-REL-001');
      if (!pay) return res([], 'Quote unaffected.');
      const text = pay.to === 'quote required' ? 'No supplier price for this lot size' : `Relocation price ${pay.from} → ${pay.to}${pay.evidence_id === 'JUDGE-QUOTE' ? ' (unconfirmed quote)' : ''}`;
      return res([{ anchor: pay.anchor, text, evidence_id: pay.to === 'quote required' ? 'QUO-SUP-0147:L2' : pay.evidence_id }], text);
    }
    case 'contracts': {
      const st = find((c) => c.object === 'AMD-LAB-01');
      const acc = find((c) => c.object === 'PHY-ACC-B01');
      const f: AgentOutput['findings'] = [];
      if (st) f.push({ anchor: st.anchor, text: st.to.startsWith('invoked') ? 'Partial acceptance exists only in unsigned AMD-LAB-01' : 'Signed MSA §4.2 applies: billing after all 8 racks', evidence_id: st.to.startsWith('invoked') ? 'AMD-LAB-01:§2.3' : 'MSA-CUST-2026:§4.2' });
      if (acc && !st) f.push({ anchor: acc.anchor, text: `Partial acceptance ${acc.kind === 'removed' ? 'withdrawn' : 'effective ' + acc.to}`, evidence_id: 'AMD-LAB-01:§2.3' });
      return res(f, 'Contract position checked.');
    }
    case 'lab': {
      const removedRcv = changes.filter((c) => c.object.startsWith('RCV-ES') && c.kind === 'removed');
      const addedRcv = changes.filter((c) => c.object.startsWith('RCV-ES') && c.kind === 'added');
      const dep = find((c) => c.object === 'RCV-DEP-001');
      const total = find((c) => c.object === 'CHG-ES');
      const f: AgentOutput['findings'] = [];
      if (removedRcv.length) {
        const wk = removedRcv.map((c) => c.object.slice(-1));
        const starts: Record<string, string> = { '1': '04 Jan', '2': '11 Jan', '3': '18 Jan', '4': '25 Jan' };
        f.push({ anchor: removedRcv[0].anchor, text: `Week ${wk.join(', ')} not billable: accepted ${o.inspect_changes.commissioning_day?.slice(4, 10) ?? 'later'}, after week began ${starts[wk[0]]}`, evidence_id: 'AMD-LAB-01:§2.1' });
      } else if (addedRcv.length) {
        f.push({ anchor: addedRcv[0].anchor, text: `Weeks ${addedRcv.map((c) => c.object.slice(-1)).join(', ')} now billable under AMD-LAB-01`, evidence_id: 'AMD-LAB-01:§2.1' });
      }
      if (dep) f.push({ anchor: dep.anchor, text: dep.kind === 'removed' ? 'Prepayment withdrawn: Lab declines' : `Prepayment ${dep.from} → ${dep.to}`, evidence_id: dep.kind === 'removed' ? 'LAB-AUTH-03:R2' : 'AMD-LAB-01:§3.1' });
      if (total && f.length < 2) f.push({ anchor: total.anchor, text: `Early-service charges ${total.from} → ${total.to}`, evidence_id: total.evidence_id });
      return res(f, 'Commercial position updated.');
    }
    case 'treasury': {
      const cur = o.run_ledger.current, prev = o.run_ledger.previous;
      const f: AgentOutput['findings'] = [];
      if (cur.breach && (!prev.breach || prev.breach.depth !== cur.breach.depth || prev.breach.event_id !== cur.breach.event_id)) {
        f.push({ anchor: `${cur.breach.event_id}:headroom`, text: `${cur.breach.depth} below minimum at settlement${cur.breach.intraday ? ' (intraday)' : ''}`, evidence_id: 'TRY-POL-2027:§2' });
      }
      const credit = find((c) => c.field === 'cash' && c.object.startsWith('RCV-ES'));
      if (credit && !f.length) f.push({ anchor: credit.anchor, text: `Deposit credit moves here: cash ${credit.from} → ${credit.to}`, evidence_id: 'AMD-LAB-01:§3.1' });
      if (cur.ranking !== prev.ranking || cur.incremental_vs_wait !== prev.incremental_vs_wait) {
        const inc = cur.incremental_vs_wait;
        const text = cur.ranking === 'QUOTE_REQUIRED'
          ? 'Ranking withheld until a quote is entered'
          : cur.breach
            ? 'Relocate infeasible: Wait wins'
            : inc && inc.startsWith('−')
              ? `Relocate ${cur.end_cash_relocate} vs Wait ${cur.end_cash_wait}: Wait wins by ${inc.slice(1)}`
              : `Relocate ${cur.end_cash_relocate} vs Wait ${cur.end_cash_wait}: Relocate wins by ${inc?.replace('+', '')}`;
        f.push({ anchor: 'DECISION:ranking', text, evidence_id: 'TRY-POL-2027:§2' });
      }
      if (!f.length) f.push({ anchor: 'DECISION:ranking', text: `Holds minimum cash; ranking unchanged (${cur.ranking})`, evidence_id: 'TRY-POL-2027:§2' });
      return res(f.slice(0, 2), cur.reason);
    }
  }
}
