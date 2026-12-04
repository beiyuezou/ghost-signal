/// <reference lib="webworker" />
/** Runs the fairness check off the main thread so the loading screen stays responsive. */
import { getLevel } from '../config/levels';
import { resolveFairVariant, type FairnessResult } from '../sim/fairness';

export interface FairIn {
  levelId: string;
  seed: number;
}

export type FairOut = ({ ok: true } & FairnessResult) | { ok: false; error: string };

self.onmessage = (ev: MessageEvent<FairIn>) => {
  try {
    const r = resolveFairVariant(getLevel(ev.data.levelId), ev.data.seed);
    (self as unknown as Worker).postMessage({ ok: true, ...r } satisfies FairOut);
  } catch (e) {
    (self as unknown as Worker).postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies FairOut);
  }
};
