import type { RippleMessage } from './types';

/**
 * Every agent message is bound to the revision it was produced for. Once a
 * newer revision is committed, late messages from superseded revisions are
 * discarded, never applied.
 */
export function isCurrent(currentRev: number, m: { rev: number }): boolean {
  return m.rev === currentRev;
}

export function partition(currentRev: number, msgs: RippleMessage[]) {
  return {
    applied: msgs.filter((m) => isCurrent(currentRev, m)),
    discarded: msgs.filter((m) => !isCurrent(currentRev, m)),
  };
}
