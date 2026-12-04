/** Battery requirements used by Dispatcher (R5.2/R5.3, P3) and Watchdog. */
import { estimateCost } from '../crew/pathfinding';
import { VOXEL, type Drone, type MissionType, type Vec3 } from '../types';
import { sectorOfVoxel, toVoxel, type GridLike } from '../world/voxelGrid';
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

/** Vertical metres a drone must climb to leave the no-fly column it is in (0 if outside one). */
export function escapeClimb(d: Drone, g: GridLike): number {
  const [vx, , vz] = toVoxel(d.pos);
  if (vx < 0 || vz < 0 || vx >= g.nx || vz >= g.nz) return 0;
  const top = (g.noFlyTop[sectorOfVoxel(g, vx, vz)] as number) * VOXEL;
  return Math.max(0, top + VOXEL - d.pos.y);
}

/** Battery % needed to get home from the current position, including any escape climb. */
export function returnNeed(d: Drone, g?: GridLike): number {
  const spec = SPECS[d.kind];
  const climb = g ? escapeClimb(d, g) : 0;
  const back = estimateCost(d.pos, d.home) + climb * 2.6; // climb out and back down
  // time spent inside a hazard drains at 3× hover rate
  const hazardTicks = (climb / d.speed) * 10;
  return back * spec.drainPerMetre + (back / d.speed) * 10 * HOVER_DRAIN + hazardTicks * HOVER_DRAIN * 2;
}
