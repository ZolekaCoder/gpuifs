import {
  defineRuntime, RuntimeState, createAgent, createHuman, SituationSpecification, SemanticEvent, Agent,
  DefaultInferenceRunner, ModelMessageItem, supportedModels,
  type SituationContext, type SituationHandler, type InferenceRunner, type InferenceInput, type InferenceOutput,
} from '@mozaik-ai/core';
import {
  compute, cloneTerms, diffResults, editChanges, changedTermFields, validateTerms, remedies, fmtUSD,
  type EngineResult, type ObjectChange, type Terms, type Domain,
} from '../engine';
import { rippleTools } from './tools';
import { INSTRUCTIONS, OUTPUT_SCHEMA, parseAgentOutput, phasePrompt, type AgentOutput } from './prompts';
import { ReplayInferenceRunner } from './replayModel';
import {
  AGENTS, DOMAIN_OWNER, DOWNSTREAM, WATCH,
  type AcceptedChange, type AgentRole, type RippleMessage, type RunMode,
} from './types';

// Mozaik's cloud exporter warns on every loop when MOZAIK_API_KEY is unset.
// Telemetry stays disabled in that case; only the repeated notice is silenced.
const warn = console.warn.bind(console);
console.warn = (...a: unknown[]) => {
  if (typeof a[0] === 'string' && a[0].startsWith('mozaik cloud: no API key')) return;
  warn(...a);
};

export const DEFAULT_LIVE_MODEL = process.env.MOZAIK_MODEL || 'claude-sonnet-5-5';

export function liveAvailable(model = DEFAULT_LIVE_MODEL): { ok: boolean; reason: string } {
  const spec = supportedModels.find((m) => m.specification.name === model);
  if (!spec) return { ok: false, reason: `Model ${model} is not in Mozaik's supported list.` };
  const key = spec.specification.provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : spec.specification.provider === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY';
  return process.env[key] ? { ok: true, reason: `${model} via ${key}` } : { ok: false, reason: `Set ${key} to run live Mozaik agents (${model}).` };
}

export interface RippleOptions {
  prevTerms: Terms;
  nextTerms: Terms;
  rev: number;
  label: string;
  mode: RunMode;
  model?: string;
  onMessage?: (m: RippleMessage) => void;
  runner?: InferenceRunner;
  signal?: { cancelled: boolean };
  /** Delay between successive accepted changes of one agent (ms). */
  paceMs?: number;
  replayLatencyMs?: number;
  timeoutMs?: number;
}

export interface RippleResult {
  rev: number;
  messages: RippleMessage[];
  settled: Extract<RippleMessage, { type: 'settled' }> | null;
  rejected: boolean;
}

const OWNED: Record<AgentRole, Exclude<Domain, 'input'>> = {
  operations: 'schedule', procurement: 'procurement', contracts: 'contracts', lab: 'commercial', treasury: 'treasury',
};

class RippleState extends RuntimeState {
  woken = new Set<AgentRole>();
  pending = new Set<AgentRole>();
  phase = new Map<string, 'evaluate' | 'remedy'>();
  acted = new Set<AgentRole>();
  checked = new Set<AgentRole>();
  treasuryQueued = false;
  remedyRequested = false;
  closed = false;
  findingAnchor = new Map<AgentRole, string>();
  remedyAnchor = 'RCV-DEP-001:date';
}

class When extends SituationSpecification {
  constructor(private test: (c: SituationContext) => boolean) { super(); }
  isSatisfiedBy(c: SituationContext) { return this.test(c); }
}

class GuardedRunner implements InferenceRunner {
  private inner = new DefaultInferenceRunner(supportedModels, { validate() {} } as any);
  constructor(private onError: (e: unknown) => void) {}
  async run(input: InferenceInput): Promise<InferenceOutput> {
    try { return await this.inner.run(input); } catch (e) {
      this.onError(e);
      return { items: [ModelMessageItem.rehydrate({ text: '{"findings":[],"summary":"model error","remedy_id":""}' })], tokenUsage: undefined, rowResponse: null };
    }
  }
  stream(input: InferenceInput) { return this.inner.stream(input); }
}

function headline(label: string, base: EngineResult, target: EngineResult, changes: ObjectChange[]): string {
  const b = target.relocate.breaches[0], b0 = base.relocate.breaches[0];
  const removed = changes.filter((c) => c.domain === 'commercial' && c.kind === 'removed' && c.objectId.startsWith('RCV-ES'));
  const pay = changes.find((c) => c.objectId === 'PAY-REL-001');
  let what = '';
  if (b && (!b0 || b0.depth !== b.depth || b0.lowestEventId !== b.lowestEventId)) what = `${fmtUSD(b.depth)} below minimum at ${b.lowestEventId}${b.intraday ? ', same day' : ''}`;
  else if (removed.length) what = `${removed.map((r) => r.objectId).join(', ')} (${removed[0].from}) drops out`;
  else if (pay) what = `relocation price ${pay.from} → ${pay.to}`;
  else if (!b && b0) what = 'minimum cash restored';
  const r = target.ranking;
  const inc = r.incremental ?? 0;
  const decision = r.status === 'RELOCATE' ? `Relocate wins by ${fmtUSD(inc)}`
    : r.status === 'WAIT' ? (b ? 'Wait wins: Relocate breaches minimum cash' : `Wait wins by ${fmtUSD(-inc)}`)
      : r.status === 'QUOTE_REQUIRED' ? 'ranking withheld until a supplier quote is entered' : 'no feasible plan';
  return [label, what, decision].filter(Boolean).join(' · ');
}

export function runRipple(opts: RippleOptions): Promise<RippleResult> {
  const { rev, mode } = opts;
  const model = mode === 'replay' ? 'deterministic-replay' : opts.model ?? DEFAULT_LIVE_MODEL;
  const runId = `rip-${rev}-${Date.now().toString(36)}`;
  const t0 = Date.now();
  const pace = opts.paceMs ?? 160;
  const messages: RippleMessage[] = [];
  const emit = (m: any) => {
    const msg = { ...m, rev, runId, t: Date.now() - t0 } as RippleMessage;
    messages.push(msg);
    if (!opts.signal?.cancelled) opts.onMessage?.(msg);
  };

  const prev = cloneTerms(opts.prevTerms), next = cloneTerms(opts.nextTerms);
  const problems = validateTerms(next);
  if (problems.length) {
    emit({ type: 'rejected', problems });
    return Promise.resolve({ rev, messages, settled: null, rejected: true });
  }

  const base = compute(prev), target = compute(next);
  const edits = editChanges(prev, next);
  const changes = diffResults(base, target);
  const byDomain = (d: Domain) => changes.filter((c) => c.domain === d);
  const fields = changedTermFields(prev, next);
  const direct = AGENTS.filter((a) => WATCH[a].some((f) => fields.includes(f)));

  const toAccepted = (c: ObjectChange, agent: AcceptedChange['agent']): AcceptedChange => ({
    rev, agent, domain: c.domain, objectId: c.objectId, anchor: c.anchor, field: c.field, from: c.from, to: c.to, kind: c.kind, evidenceId: c.evidenceId, label: c.label,
  });

  // The engine accepted the user's revision: announce it, then its edits.
  emit({ type: 'revision', mode, model, label: opts.label, edits: edits.map((e) => toAccepted(e, 'you')), woken: direct });
  for (const e of edits) emit({ type: 'accepted', ...toAccepted(e, 'you') });

  let liveError: string | null = null;
  const runner = opts.runner ?? (mode === 'replay' ? new ReplayInferenceRunner(opts.replayLatencyMs ?? 380) : new GuardedRunner((e) => (liveError = String(e))));
  const rt = defineRuntime<RippleState>();
  const state = new RippleState();
  rt.initializeRuntime({ state, inferenceRunnerConfig: { runner } });

  return new Promise<RippleResult>((resolve) => {
    let settledMsg: RippleResult['settled'] = null;
    const finish = () => {
      if (state.closed) return;
      state.closed = true;
      clearTimeout(timer);
      const idle = AGENTS.filter((a) => !state.woken.has(a));
      settledMsg = {
        type: 'settled', rev, runId, t: Date.now() - t0,
        decision: target.ranking.status, incremental: target.ranking.incremental,
        headline: headline(opts.label, base, target, changes),
        acted: [...state.acted], checked: [...state.checked].filter((a) => !state.acted.has(a)), idle,
      };
      messages.push(settledMsg);
      if (!opts.signal?.cancelled) opts.onMessage?.(settledMsg);
      resolve({ rev, messages, settled: settledMsg, rejected: false });
    };
    const timer = setTimeout(() => {
      emit({ type: 'error', message: `Agent run timed out${liveError ? `: ${liveError}` : ''}. Engine values shown.` });
      // Engine is authoritative: release every remaining change so the workspace is consistent.
      for (const a of AGENTS) if (!state.acted.has(a)) for (const c of byDomain(OWNED[a])) emit({ type: 'accepted', ...toAccepted(c, a) });
      finish();
    }, opts.timeoutMs ?? (mode === 'live' ? 180_000 : 30_000));

    const coordinator = createHuman({ name: 'Revision coordinator', capabilities: ['routing'], handlers: [] });
    const roleOf = new Map<string, AgentRole>();
    const agentOf = new Map<AgentRole, Agent>();

    const firstAnchor = (role: AgentRole) => byDomain(OWNED[role])[0]?.anchor ?? edits.find((e) => WATCH[role].length)?.anchor ?? 'DECISION:ranking';

    const wake = (role: AgentRole, phase: 'evaluate' | 'remedy', extra: Record<string, unknown> = {}) => {
      if (state.closed || opts.signal?.cancelled) return;
      const agent = agentOf.get(role)!;
      state.woken.add(role);
      state.pending.add(role);
      state.phase.set(agent.getId(), phase);
      const anchor = phase === 'remedy' ? String(extra.remedyAnchor) : firstAnchor(role);
      const [objectId, field] = [anchor.split(':').slice(0, -1).join(':') || anchor, anchor.split(':').pop()!];
      emit({ type: 'evaluating', agent: role, objectId, anchor, field });
      rt.runLoop(agent.getId(), phasePrompt(phase, { edit: opts.label, revision: rev, ...extra }), {
        model: mode === 'replay' ? 'deterministic-replay' : model,
        context: agent.getMemory().getContext(),
        tools: agent.getTools(),
        structuredOutput: mode === 'live' ? OUTPUT_SCHEMA : undefined,
        maxOutputTokens: 2000,
      });
    };

    const queue = (role: AgentRole) => {
      if (role === 'treasury') { state.treasuryQueued = true; return; }
      rt.sendEvent(SemanticEvent.create('handoff', coordinator.getId(), { to: role }), coordinator.getId());
    };
    const flush = () => {
      const others = [...state.pending].filter((r) => r !== 'treasury');
      if (state.treasuryQueued && others.length === 0 && !state.pending.has('treasury')) {
        state.treasuryQueued = false;
        rt.sendEvent(SemanticEvent.create('handoff', coordinator.getId(), { to: 'treasury' }), coordinator.getId());
        return;
      }
      if (state.pending.size === 0 && !state.treasuryQueued) {
        // Safety net: cash moved but nobody routed it to Treasury.
        if (!state.woken.has('treasury') && byDomain('treasury').length > 0) {
          const from = [...state.acted].pop() ?? 'operations';
          const src = state.findingAnchor.get(from) ?? firstAnchor(from);
          emit({ type: 'handoff', from: { agent: from, objectId: src.split(':')[0], anchor: src }, to: { agent: 'treasury', objectId: firstAnchor('treasury').split(':')[0], anchor: firstAnchor('treasury') }, reason: `${from} → treasury` });
          rt.sendEvent(SemanticEvent.create('handoff', coordinator.getId(), { to: 'treasury' }), coordinator.getId());
          return;
        }
        finish();
      }
    };

    for (const role of AGENTS) {
      const handlers: SituationHandler[] = [
        { specification: new When(({ event }) => event.type === 'revision.committed' && (event.payload as any).direct.includes(role)), processor: { apply: () => (role === 'treasury' && direct.length > 1 ? queue('treasury') : wake(role, 'evaluate')) } },
        { specification: new When(({ event }) => event.type === 'handoff' && (event.payload as any).to === role), processor: { apply: () => { if (!state.woken.has(role)) wake(role, 'evaluate'); } } },
      ];
      if (role === 'lab') handlers.push({ specification: new When(({ event }) => event.type === 'remedy.requested'), processor: { apply: ({ event }) => wake('lab', 'remedy', event.payload as any) } });
      const ctx = { role, edit: edits, domainChanges: byDomain(OWNED[role]), base, target, terms: next };
      const agent = createAgent({
        name: role, capabilities: ['inference', role], instruction: INSTRUCTIONS[role],
        tools: rippleTools(ctx), handlers,
      });
      roleOf.set(agent.getId(), role);
      agentOf.set(role, agent);
    }

    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const onAnswer = async (agentId: string, text: string) => {
      const role = roleOf.get(agentId)!;
      const phase = state.phase.get(agentId)!;
      if (state.closed) return;
      const out: AgentOutput = parseAgentOutput(text) ?? { findings: [], summary: 'invalid output', remedy_id: '' };
      const domain = OWNED[role];
      const own = byDomain(domain);
      const allowed = new Set([...own.map((c) => c.anchor), 'DECISION:ranking', ...target.relocate.breaches.map((b) => `${b.lowestEventId}:headroom`)]);
      const fallback = own[0]?.anchor ?? firstAnchor(role);

      if (phase === 'remedy') {
        const f = out.findings[0];
        const chosen = remedies(next).find((r) => r.id === out.remedy_id && r.feasible) ?? remedies(next).find((r) => r.feasible);
        const remedyAnchor = state.remedyAnchor;
        if (f) emit({ type: 'finding', agent: 'lab', objectId: remedyAnchor.split(':')[0], anchor: remedyAnchor, field: remedyAnchor.split(':').pop(), text: f.text, evidenceId: f.evidence_id || 'AMD-LAB-01:§3.1', severity: 'info' });
        if (chosen) emit({ type: 'proposal', agent: 'lab', objectId: remedyAnchor.split(':')[0], anchor: remedyAnchor, text: chosen.text, terms: chosen.terms, outcome: `${chosen.status} · ${chosen.incremental == null ? '' : fmtUSD(chosen.incremental, { sign: true }) + ' vs Wait'}` });
        state.pending.delete(role);
        return flush();
      }

      // Findings: attach only to anchors this agent actually owns this revision.
      const findings = out.findings.length ? out.findings : own.slice(0, 1).map((c) => ({ anchor: c.anchor, text: `${c.label}: ${c.from} → ${c.to}`, evidence_id: c.evidenceId }));
      for (const f of findings) {
        const anchor = allowed.has(f.anchor) ? f.anchor : fallback;
        const breach = role === 'treasury' && anchor.endsWith(':headroom');
        state.findingAnchor.set(role, state.findingAnchor.get(role) ?? anchor);
        emit({ type: 'finding', agent: role, objectId: anchor.split(':').slice(0, -1).join(':'), anchor, field: anchor.split(':').pop(), text: f.text, evidenceId: f.evidence_id || own[0]?.evidenceId || 'TRY-POL-2027:§2', severity: breach ? 'breach' : own.some((c) => c.anchor === anchor && c.kind === 'removed') ? 'warn' : 'info' });
      }

      // Engine-validated changes owned by this agent, released one by one.
      if (own.length === 0) {
        state.checked.add(role);
        emit({ type: 'checked', agent: role, anchor: fallback, text: out.summary || 'No change to owned objects.' });
      } else {
        state.acted.add(role);
        for (const c of own) {
          await delay(pace);
          if (state.closed) return;
          emit({ type: 'accepted', ...toAccepted(c, role) });
        }
      }

      // Hand work to downstream owners whose objects this revision changes.
      const srcAnchor = state.findingAnchor.get(role) ?? fallback;
      const targets = DOWNSTREAM[role].filter((d) => !state.woken.has(d) && !state.pending.has(d) && byDomain(OWNED[d]).length > 0);
      // Treasury is handed work by the last upstream owner whose change moves cash.
      const upstreamStillToRun = targets.some((d) => d !== 'treasury') || [...state.pending].some((p) => p !== role && p !== 'treasury');
      for (const d of targets) {
        if (d === 'treasury' && (state.treasuryQueued || upstreamStillToRun)) { if (upstreamStillToRun) state.treasuryQueued = state.treasuryQueued; continue; }
        emit({ type: 'handoff', from: { agent: role, objectId: srcAnchor.split(':')[0], anchor: srcAnchor }, to: { agent: d, objectId: firstAnchor(d).split(':')[0], anchor: firstAnchor(d) }, reason: `${role} → ${d}` });
        queue(d);
      }

      // Treasury objection → Lab looks for a remedy (proposal only).
      if (role === 'treasury' && !target.relocate.feasible && !state.remedyRequested) {
        const b = target.relocate.breaches[0];
        const cands = remedies(next).filter((r) => r.feasible);
        if (cands.length) {
          state.remedyRequested = true;
          const remedyAnchor = next.depositAmount > 0 && !next.depositRefused ? 'RCV-DEP-001:date' : 'AMD-LAB-01:deposit';
          emit({ type: 'handoff', from: { agent: 'treasury', objectId: b.lowestEventId, anchor: `${b.lowestEventId}:headroom` }, to: { agent: 'lab', objectId: remedyAnchor.split(':')[0], anchor: remedyAnchor }, reason: 'minimum-cash breach → remedy' });
          state.remedyAnchor = remedyAnchor;
          state.pending.delete(role);
          rt.sendEvent(SemanticEvent.create('remedy.requested', coordinator.getId(), { remedyAnchor, objection: b.lowestEventId }), coordinator.getId());
          return;
        }
      }
      state.pending.delete(role);
      flush();
    };

    coordinator.setHandlers([{
      specification: new When(({ event }) => event.type === 'model.answer' && roleOf.has(event.producerId)),
      processor: { apply: ({ event }) => { setTimeout(() => onAnswer(event.producerId, (event.payload as any)?.answer?.content?.text ?? ''), 0); } },
    }]);

    rt.join(coordinator);
    for (const a of agentOf.values()) rt.join(a);

    if (direct.length === 0) {
      // Nothing watched changed directly (should not happen for a real edit).
      return finish();
    }
    rt.sendEvent(SemanticEvent.create('revision.committed', coordinator.getId(), { rev, direct }), coordinator.getId());
  });
}
