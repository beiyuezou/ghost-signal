/** Battery requirements used by Dispatcher (R5.2/R5.3, P3) and Watchdog. */
import { estimateCost } from '../crew/pathfinding';
import type { Drone, MissionType, Vec3 } from '../types';
import { HOVER_DRAIN, SAFETY_MARGIN, SPECS, taskTicks } from './drone';

/** Battery % needed to fly drone → goal, do the task, then fly goal → home. */
export function roundTripNeed(d: Drone, goal: Vec3, type: MissionType, count = 1): number {
  const spec = SPECS[d.kind];
  const out = estimateCost(d.pos, goal);
  const back = estimateCost(goal, d.home);
  const flightTicks = ((out + back) / d.speed) * 10;
  return (out + back) * spec.drainPerMetre + (flightTicks + taskTicks(type, count)) * HOVER_DRAIN;
}

export function batteryOk(d: Drone, goal: Vec3, type: MissionType, count = 1): boolean {
  return d.battery >= roundTripNeed(d, goal, type, count) * SAFETY_MARGIN;
}

/** Battery % needed to get home from the current position. */
export function returnNeed(d: Drone): number {
  const spec = SPECS[d.kind];
  const back = estimateCost(d.pos, d.home);
  return back * spec.drainPerMetre + (back / d.speed) * 10 * HOVER_DRAIN;
}
