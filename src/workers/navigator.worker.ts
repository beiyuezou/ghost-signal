/// <reference lib="webworker" />
/** CREW · Navigator worker: runs the shared 3D A* off the main thread (R6.4). */
import { planPath } from '../sim/crew/pathfinding';
import type { Vec3 } from '../sim/types';

export type NavWorkerIn =
  | { type: 'grid'; version: number; nx: number; nz: number; ny: number; solid: Uint8Array }
  | { type: 'plan'; id: string; solidVersion: number; noFlyTop: number[]; start: Vec3; goal: Vec3; cruiseLayer: number }
  | { type: 'ping'; n: number };

export type NavWorkerOut =
  | { type: 'result'; id: string; path: Vec3[] | null; cost: number; expanded: number; escape: number; ms: number }
  | { type: 'missingGrid'; id: string; version: number }
  | { type: 'pong'; n: number };

const grids = new Map<number, Uint8Array>();
let dims = { nx: 0, nz: 0, ny: 0 };

self.onmessage = (ev: MessageEvent<NavWorkerIn>) => {
  const msg = ev.data;
  if (msg.type === 'ping') {
    (self as unknown as Worker).postMessage({ type: 'pong', n: msg.n } satisfies NavWorkerOut);
    return;
  }
  if (msg.type === 'grid') {
    grids.set(msg.version, msg.solid);
    dims = { nx: msg.nx, nz: msg.nz, ny: msg.ny };
    // keep only the latest few versions
    const keys = [...grids.keys()].sort((a, b) => a - b);
    while (keys.length > 4) grids.delete(keys.shift() as number);
    return;
  }
  const solid = grids.get(msg.solidVersion);
  if (!solid) {
    (self as unknown as Worker).postMessage({ type: 'missingGrid', id: msg.id, version: msg.solidVersion } satisfies NavWorkerOut);
    return;
  }
  const t0 = performance.now();
  const out = planPath({ ...dims, solid, noFlyTop: msg.noFlyTop, start: msg.start, goal: msg.goal, cruiseLayer: msg.cruiseLayer });
  (self as unknown as Worker).postMessage({
    type: 'result',
    id: msg.id,
    path: out.path,
    cost: out.cost,
    expanded: out.expanded,
    escape: out.escape,
    ms: performance.now() - t0,
  } satisfies NavWorkerOut);
};
