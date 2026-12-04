/**
 * CREW · Navigator client (R6). Requests are issued at tick t and applied at the
 * deterministic tick t+2, using the worker result if present or a synchronous
 * fallback otherwise. Both run the same planPath on the same snapshot.
 */
import type { Ctx } from '../ctx';
import type { Drone, NavRequest, NavResult, Vec3, WorldState } from '../types';
import { segmentFree } from '../world/voxelGrid';
import { planPath } from './pathfinding';

export const NAV_DELAY = 2;
export const HOLD_RETRY = 20;

export function requestPath(c: Ctx, d: Drone, goal: Vec3): NavRequest {
  const s = c.s;
  const req: NavRequest = {
    id: c.id('N'),
    droneId: d.id,
    requestTick: s.tick,
    applyAt: s.tick + NAV_DELAY,
    start: { ...d.pos },
    goal: { ...goal },
    cruiseLayer: d.cruiseLayer,
    solid: s.grid.solid,
    solidVersion: s.grid.solidVersion,
    noFlyTop: s.grid.noFlyTop,
  };
  s.pendingNav = [...s.pendingNav.filter((r) => r.droneId !== d.id), req];
  d.navReqId = req.id;
  d.navGoal = { ...goal };
  return req;
}

export function planFromRequest(req: NavRequest, nx: number, nz: number, ny: number): NavResult {
  const out = planPath({ nx, nz, ny, solid: req.solid, noFlyTop: req.noFlyTop, start: req.start, goal: req.goal, cruiseLayer: req.cruiseLayer });
  return { id: req.id, path: out.path, cost: out.cost, expanded: out.expanded, escape: out.escape };
}

/** Remaining path from current position is free of blocked voxels (ignores escape segment). */
export function remainingPathFree(s: WorldState, d: Drone): boolean {
  if (!d.path) return true;
  let prev = d.pos;
  for (let i = d.pathIdx; i < d.path.length; i++) {
    const p = d.path[i] as Vec3;
    // segments ending at index <= pathEscape are the vertical escape climb
    if (i > d.pathEscape && !segmentFree(s.grid, prev, p)) return false;
    prev = p;
  }
  return true;
}

/** Committed path validity at commit tick (P4): every non-escape segment is free. */
export function pathValidNow(s: WorldState, path: readonly Vec3[], escape: number): boolean {
  for (let i = escape; i + 1 < path.length; i++) {
    if (!segmentFree(s.grid, path[i] as Vec3, path[i + 1] as Vec3)) return false;
  }
  return true;
}

export function stepNavigator(c: Ctx, results: ReadonlyMap<string, NavResult> | undefined): void {
  const s = c.s;
  const due = s.pendingNav.filter((r) => r.applyAt <= s.tick);
  if (due.length === 0) return;
  s.pendingNav = s.pendingNav.filter((r) => r.applyAt > s.tick);
  for (const req of due) {
    const d = s.drones.find((x) => x.id === req.droneId);
    if (!d || d.navReqId !== req.id) continue;
    d.navReqId = undefined;
    if (d.state !== 'EN_ROUTE' && d.state !== 'RETURNING') continue;
    const res = results?.get(req.id) ?? planFromRequest(req, s.grid.nx, s.grid.nz, s.grid.ny);
    const startMoved = Math.hypot(d.pos.x - req.start.x, d.pos.y - req.start.y, d.pos.z - req.start.z) > 0.01;
    if (!res.path) {
      if (!d.holding) d.holdSince = s.tick;
      d.holding = true;
      d.holdRetryAt = s.tick + HOLD_RETRY;
      d.path = undefined;
      c.emit('NAVIGATOR', 'PATH_FAILED', { droneId: d.id }, [{ k: 'hold' }]);
      raiseBlockedAlert(c, d);
      continue;
    }
    if (startMoved || !pathValidNow(s, res.path, res.escape)) {
      requestPath(c, d, req.goal);
      continue;
    }
    d.path = res.path;
    d.pathIdx = 1;
    d.pathEscape = res.escape;
    d.pathCommittedAt = s.tick;
    d.holding = false;
    d.holdSince = -1;
    d.yieldTicks = 0;
    c.emit('NAVIGATOR', 'PATH_COMMITTED', {
      droneId: d.id,
      waypoints: res.path.length,
      length: Math.round(pathLength(res.path)),
      goal: roundVec(req.goal),
    });
  }
}

/** R6.2: replan when the route crosses a new no-fly voxel; retry held drones. */
export function stepReplan(c: Ctx, gridChanged: boolean): void {
  const s = c.s;
  for (const d of s.drones) {
    if (d.state !== 'EN_ROUTE' && d.state !== 'RETURNING') continue;
    if (d.navReqId) continue;
    const goal = d.navGoal;
    if (d.holding && s.tick >= d.holdRetryAt && goal) {
      requestPath(c, d, goal);
      continue;
    }
    if (gridChanged && d.path && !remainingPathFree(s, d)) {
      c.emit('NAVIGATOR', 'REPLAN', { droneId: d.id }, [{ k: 'replan' }]);
      const g = d.navGoal ?? (d.path[d.path.length - 1] as Vec3);
      d.path = undefined;
      requestPath(c, d, g);
    }
  }
}

function raiseBlockedAlert(c: Ctx, d: Drone): void {
  const s = c.s;
  if (s.alerts.some((a) => !a.resolved && a.droneId === d.id && a.fault === 'PATH_BLOCKED')) return;
  s.alerts.push({ id: c.id('A'), droneId: d.id, fault: 'PATH_BLOCKED', createdAt: s.tick, autoAt: -1, suggestion: { t: 'RECALL', droneId: d.id }, resolved: false });
}

export function pathLength(p: readonly Vec3[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1] as Vec3;
    const b = p[i] as Vec3;
    l += Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  return l;
}

const roundVec = (v: Vec3): Vec3 => ({ x: Math.round(v.x), y: Math.round(v.y), z: Math.round(v.z) });
