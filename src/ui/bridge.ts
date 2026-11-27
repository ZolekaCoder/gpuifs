import type { RippleMessage, RunMode } from '../agents/types';
import type { Terms } from '../engine';

/** API exposed by electron/preload.ts. Mozaik runs in the Electron main process. */
export interface SimBridge {
  liveAvailable(): Promise<{ ok: boolean; reason: string }>;
  commit(req: { prevTerms: Terms; nextTerms: Terms; rev: number; label: string; mode: RunMode }): Promise<{ ok: true } | { error: string }>;
  onMessage(cb: (m: RippleMessage) => void): () => void;
  captureMode(): boolean;
  captureOptions(): CaptureOptions;
  captureFrame(name: string): Promise<void>;
  captureDone(): void;
}

export interface CaptureOptions {
  script: string | null;
  out: string | null;
}

declare global {
  interface Window { sim?: SimBridge }
}

export const bridge: SimBridge | null = typeof window !== 'undefined' && window.sim ? window.sim : null;
