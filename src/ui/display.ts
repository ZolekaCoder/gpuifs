import { useMemo } from 'react';
import { compute, type Domain, type EngineResult } from '../engine';
import type { AcceptedChange } from '../agents/types';
import { activeTerms, type UIState } from './store';

/**
 * Staged display. Each object renders from the previous revision until the
 * agent that owns it has had its change accepted by the engine; then it
 * renders from the new revision. Unaffected objects never change.
 */
export interface Display {
  base: EngineResult;
  target: EngineResult;
  open: (d: Domain) => boolean;
  res: (d: Domain) => EngineResult;
  changed: Map<string, AcceptedChange>;
  isCurrentChange: boolean;
}

export function useDisplay(s: UIState): Display {
  const run = s.run;
  const draftTarget = s.draft;
  const base = useMemo(() => compute(run ? run.baseTerms : activeTerms(s)), [run?.baseTerms, s.revIdx]);
  const target = useMemo(() => compute(draftTarget ?? (run ? run.targetTerms : activeTerms(s))), [run?.targetTerms, draftTarget, s.revIdx]);
  const gates = run?.gates ?? [];
  const live = !!draftTarget;
  const open = (d: Domain) => live || !run || gates.includes(d);
  const changed = useMemo(() => {
    const m = new Map<string, AcceptedChange>();
    for (const c of run?.accepted ?? []) {
      m.set(c.anchor, c);
      if (!m.has(c.objectId)) m.set(c.objectId, c);
    }
    return m;
  }, [run?.accepted]);
  return { base, target, open, res: (d) => (open(d) ? target : base), changed, isCurrentChange: !!run && run.status !== 'local' };
}
