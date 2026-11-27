import {
  caseById, cloneTerms, makeRevision, compute, SIGNED_TERMS,
  type CaseId, type Revision, type Terms, type Domain, type ClockPoint,
} from '../engine';
import type { AcceptedChange, AgentRole, RippleMessage, RunMode, Actor } from '../agents/types';

export type Selection = { kind: 'event'; id: string; plan?: 'wait' | 'relocate'; pop?: boolean } | { kind: 'rack'; id: string } | null;

export interface Annotation {
  key: string;
  agent: Actor;
  anchor: string;
  state: 'evaluating' | 'finding' | 'checked' | 'proposal';
  text: string;
  evidenceId?: string;
  severity?: 'info' | 'warn' | 'breach';
  t: number;
  seq: number;
}

export interface Trace {
  id: string;
  from: string;
  to: string;
  fromAgent: Actor;
  toAgent: Actor;
  born: number;
}

export interface RunView {
  rev: number;
  label: string;
  baseTerms: Terms;
  targetTerms: Terms;
  status: 'pending' | 'running' | 'settled' | 'rejected' | 'error' | 'local';
  mode: RunMode | null;
  model: string | null;
  gates: Domain[];
  accepted: AcceptedChange[];
  annotations: Annotation[];
  traces: Trace[];
  proposal: Extract<RippleMessage, { type: 'proposal' }> | null;
  settled: Extract<RippleMessage, { type: 'settled' }> | null;
  woken: AgentRole[];
  problems: string[];
  error: string | null;
  startedAt: number;
}

export interface LogEntry {
  msg: RippleMessage;
  discarded: boolean;
}

export interface UIState {
  revisions: Revision[];
  revIdx: number;
  caseId: CaseId | 'custom';
  draft: Terms | null;
  clock: ClockPoint;
  playing: boolean;
  selection: Selection;
  selectedRacks: string[];
  movePreview: { rackIds: string[]; bays: string[] } | null;
  runMode: RunMode;
  liveAvailable: { ok: boolean; reason: string };
  run: RunView | null;
  log: LogEntry[];
  auditOpen: boolean;
  evidenceFocus: string | null;
  cameraResetTick: number;
  annotSeq: number;
}

export type Action =
  | { type: 'LOAD_CASE'; caseId: CaseId }
  | { type: 'COMMIT'; terms: Terms; label: string; author?: Revision['author']; local?: boolean }
  | { type: 'SET_DRAFT'; terms: Terms | null }
  | { type: 'CLOCK'; clock: ClockPoint }
  | { type: 'STEP'; delta: 1 | -1 }
  | { type: 'PLAY'; playing: boolean }
  | { type: 'RESET_CLOCK' }
  | { type: 'SELECT'; selection: Selection }
  | { type: 'TOGGLE_RACK'; id: string }
  | { type: 'SET_RACKS'; ids: string[] }
  | { type: 'PREVIEW_MOVE'; preview: { rackIds: string[]; bays: string[] } | null }
  | { type: 'SET_MODE'; mode: RunMode }
  | { type: 'LIVE_AVAILABLE'; value: { ok: boolean; reason: string } }
  | { type: 'MSG'; msg: RippleMessage }
  | { type: 'AUDIT'; open: boolean; focus?: string | null }
  | { type: 'DISMISS_PROPOSAL' }
  | { type: 'RESET_CAMERA' }
  | { type: 'TICK' };

export const ALL_GATES: Domain[] = ['input', 'schedule', 'procurement', 'contracts', 'commercial', 'treasury'];

export const currentRevision = (s: UIState) => s.revisions[s.revIdx];
export const activeTerms = (s: UIState) => s.draft ?? currentRevision(s).terms;

function idleRun(rev: Revision): RunView {
  return {
    rev: rev.rev, label: rev.label, baseTerms: rev.terms, targetTerms: rev.terms, status: 'local', mode: null, model: null,
    gates: ALL_GATES, accepted: [], annotations: [], traces: [], proposal: null, settled: null, woken: [], problems: [], error: null, startedAt: 0,
  };
}

export function initialState(caseId: CaseId = 'signed'): UIState {
  const c = caseById(caseId);
  const rev = makeRevision(1, caseId === 'signed' ? 'Signed contract' : c.label, caseId === 'signed' ? 'Signed contract' : 'Case preset', c.terms);
  const r = compute(rev.terms);
  const pay = r.events.find((e) => e.id === 'PAY-REL-001');
  return {
    revisions: [rev], revIdx: 0, caseId, draft: null,
    clock: pay ? { day: pay.day, seq: pay.seq } : { day: 0, seq: 0 },
    playing: false,
    selection: pay ? { kind: 'event', id: 'PAY-REL-001', plan: 'relocate' } : null,
    selectedRacks: [], movePreview: null,
    runMode: 'replay', liveAvailable: { ok: false, reason: 'Checking…' },
    run: idleRun(rev), log: [], auditOpen: false, evidenceFocus: null, cameraResetTick: 0, annotSeq: 0,
  };
}

const TRACE_MS = 2200;

function upsertAnnot(list: Annotation[], a: Annotation): Annotation[] {
  return [...list.filter((x) => !(x.agent === a.agent && (x.anchor === a.anchor || x.state === 'evaluating'))), a];
}

export function reducer(s: UIState, a: Action): UIState {
  switch (a.type) {
    case 'LOAD_CASE': {
      const fresh = initialState(a.caseId);
      const nextRev = s.revisions[s.revisions.length - 1].rev + 1;
      const rev = { ...fresh.revisions[0], rev: nextRev };
      return { ...s, revisions: [...s.revisions, rev], revIdx: s.revisions.length, caseId: a.caseId, draft: null, run: idleRun(rev), clock: fresh.clock, selection: fresh.selection, movePreview: null, selectedRacks: [] };
    }
    case 'COMMIT': {
      const prev = currentRevision(s);
      const rev = makeRevision(s.revisions[s.revisions.length - 1].rev + 1, a.label, a.author ?? 'Judge', a.terms, prev.terms);
      if (rev.changes.length === 0) return { ...s, draft: null };
      const run: RunView = {
        ...idleRun(rev), baseTerms: cloneTerms(prev.terms), targetTerms: cloneTerms(a.terms),
        status: a.local ? 'local' : 'pending', gates: a.local ? ALL_GATES : [], startedAt: Date.now(),
      };
      return { ...s, revisions: [...s.revisions, rev], revIdx: s.revisions.length, caseId: 'custom', draft: null, run, movePreview: null };
    }
    case 'SET_DRAFT':
      return { ...s, draft: a.terms ? cloneTerms(a.terms) : null };
    case 'CLOCK':
      return { ...s, clock: a.clock };
    case 'STEP': {
      const r = compute(activeTerms(s));
      const tl = r.timeline.map((t) => t.event);
      const after = (e: { day: number; seq: number }) => e.day > s.clock.day || (e.day === s.clock.day && e.seq > s.clock.seq);
      const target = a.delta === 1 ? tl.find(after) : [...tl].reverse().find((e) => e.day < s.clock.day || (e.day === s.clock.day && e.seq < s.clock.seq));
      if (!target) return { ...s, playing: false };
      return { ...s, clock: { day: target.day, seq: target.seq } };
    }
    case 'PLAY':
      return { ...s, playing: a.playing, clock: a.playing && s.clock.day >= 27 && s.clock.seq >= 99 ? { day: 0, seq: 0 } : s.clock };
    case 'RESET_CLOCK':
      return { ...s, clock: { day: 0, seq: 0 }, playing: false };
    case 'SELECT':
      return { ...s, selection: a.selection };
    case 'TOGGLE_RACK': {
      const has = s.selectedRacks.includes(a.id);
      return { ...s, selectedRacks: has ? s.selectedRacks.filter((x) => x !== a.id) : [...s.selectedRacks, a.id].slice(-4), selection: { kind: 'rack', id: a.id } };
    }
    case 'SET_RACKS':
      return { ...s, selectedRacks: a.ids.slice(0, 4) };
    case 'PREVIEW_MOVE':
      return { ...s, movePreview: a.preview };
    case 'SET_MODE':
      return { ...s, runMode: a.mode };
    case 'LIVE_AVAILABLE':
      return { ...s, liveAvailable: a.value };
    case 'AUDIT':
      return { ...s, auditOpen: a.open, evidenceFocus: a.focus === undefined ? s.evidenceFocus : a.focus };
    case 'DISMISS_PROPOSAL':
      return s.run ? { ...s, run: { ...s.run, proposal: null, annotations: s.run.annotations.filter((x) => x.state !== 'proposal') } } : s;
    case 'RESET_CAMERA':
      return { ...s, cameraResetTick: s.cameraResetTick + 1 };
    case 'TICK':
      return s.run && s.run.traces.some((t) => Date.now() - t.born > TRACE_MS)
        ? { ...s, run: { ...s.run, traces: s.run.traces.filter((t) => Date.now() - t.born <= TRACE_MS) } }
        : s;
    case 'MSG':
      return applyMessage(s, a.msg);
  }
}

/** Apply one agent-host message. Late messages from superseded revisions are logged and discarded. */
export function applyMessage(s: UIState, m: RippleMessage): UIState {
  const run = s.run;
  if (!run || m.rev !== run.rev) return { ...s, log: [...s.log, { msg: m, discarded: true }] };
  const log = [...s.log, { msg: m, discarded: false }];
  const seq = s.annotSeq + 1;
  const now = Date.now();
  let r: RunView = run;
  switch (m.type) {
    case 'revision':
      r = { ...r, status: 'running', mode: m.mode, model: m.model, woken: m.woken, gates: [...new Set([...r.gates, 'input' as Domain])] };
      break;
    case 'rejected': {
      // Engine refused the revision: drop it and return to the previous one.
      const revisions = s.revisions.filter((x) => x.rev !== m.rev);
      const back = revisions[revisions.length - 1];
      return { ...s, log, revisions, revIdx: revisions.length - 1, run: { ...idleRun(back), status: 'rejected', problems: m.problems } };
    }
    case 'evaluating':
      r = { ...r, annotations: upsertAnnot(r.annotations, { key: `${m.agent}:eval`, agent: m.agent, anchor: m.anchor, state: 'evaluating', text: 'Evaluating…', t: now, seq }) };
      break;
    case 'finding':
      r = { ...r, annotations: upsertAnnot(r.annotations, { key: `${m.agent}:${m.anchor}`, agent: m.agent, anchor: m.anchor, state: 'finding', text: m.text, evidenceId: m.evidenceId, severity: m.severity, t: now, seq }) };
      break;
    case 'checked':
      r = { ...r, annotations: upsertAnnot(r.annotations, { key: `${m.agent}:${m.anchor}`, agent: m.agent, anchor: m.anchor, state: 'checked', text: `Checked · ${m.text}`, t: now, seq }) };
      break;
    case 'accepted':
      r = { ...r, accepted: [...r.accepted, m], gates: [...new Set([...r.gates, m.domain])] };
      break;
    case 'handoff':
      r = { ...r, traces: [...r.traces, { id: `${m.from.anchor}>${m.to.anchor}:${seq}`, from: m.from.anchor, to: m.to.anchor, fromAgent: m.from.agent, toAgent: m.to.agent, born: now }] };
      break;
    case 'proposal':
      r = { ...r, proposal: m, annotations: [...r.annotations.filter((x) => !(x.agent === 'lab' && x.anchor === m.anchor)), { key: 'lab:proposal', agent: 'lab', anchor: m.anchor, state: 'proposal', text: m.text, evidenceId: 'AMD-LAB-01:§3.1', t: now, seq }] };
      break;
    case 'settled':
      r = { ...r, status: 'settled', settled: m, gates: ALL_GATES, annotations: r.annotations.filter((x) => x.state !== 'evaluating') };
      break;
    case 'error':
      r = { ...r, status: 'error', error: m.message, gates: ALL_GATES };
      break;
  }
  return { ...s, log, run: r, annotSeq: seq };
}
