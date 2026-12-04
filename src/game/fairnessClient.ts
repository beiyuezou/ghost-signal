/** Resolves the fair city variant for (level, seed) in a worker, cached; sync fallback if workers fail. */
import { getLevel } from '../config/levels';
import { fairnessApplies, resolveFairVariant } from '../sim/fairness';
import type { FairOut } from '../workers/fairness.worker';

const cache = new Map<string, number>();

export async function fairVariant(levelId: string, seed: number): Promise<number> {
  const cfg = getLevel(levelId);
  if (!fairnessApplies(cfg)) return 0;
  const key = `${levelId}:${seed}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let variant: number;
  try {
    variant = await new Promise<number>((resolve, reject) => {
      const w = new Worker(new URL('../workers/fairness.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<FairOut>) => {
        w.terminate();
        if (ev.data.ok) resolve(ev.data.variant);
        else reject(new Error(ev.data.error));
      };
      w.onerror = (e) => {
        e.preventDefault();
        w.terminate();
        reject(new Error('fairness worker failed'));
      };
      w.postMessage({ levelId, seed });
    });
  } catch {
    variant = resolveFairVariant(cfg, seed).variant;
  }
  cache.set(key, variant);
  return variant;
}
