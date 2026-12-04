/** Where a drone must hover to perform a mission on a signal. */
import { MIN_LAYER, SECTOR_SIZE, VOXEL, type MissionType, type SosSignal, type Vec3, type WorldState } from '../types';
import { colIndex, isBlocked, sectorOfVoxel, voxelCenter } from '../world/voxelGrid';

const HOVER_ABOVE: Record<Exclude<MissionType, 'RETURN'>, number> = { VERIFY: 8, SEARCH: 8, DELIVER: 5, EXTRACT: 3 };
const MAX_ABOVE: Record<Exclude<MissionType, 'RETURN'>, number> = { VERIFY: 30, SEARCH: 30, DELIVER: 14, EXTRACT: 8 };

export function goalFor(s: WorldState, sig: SosSignal, type: Exclude<MissionType, 'RETURN'>): Vec3 | null {
  const g = s.grid;
  const size = s.city.size * SECTOR_SIZE;
  const x = Math.min(size - 0.5, Math.max(0.5, sig.pos.x));
  const z = Math.min(size - 0.5, Math.max(0.5, sig.pos.z));
  const vx = Math.floor(x / VOXEL);
  const vz = Math.floor(z / VOXEL);
  const surfaceL = g.solid[colIndex(g, vx, vz)] as number;
  const nofly = g.noFlyTop[sectorOfVoxel(g, vx, vz)] as number;
  let vy = Math.max(MIN_LAYER, surfaceL + Math.ceil(HOVER_ABOVE[type] / VOXEL) - 1, nofly);
  while (vy < g.ny && isBlocked(g, vx, vy, vz)) vy++;
  if (vy >= g.ny) return null;
  if ((vy - surfaceL) * VOXEL > MAX_ABOVE[type]) return null;
  return voxelCenter(vx, vy, vz);
}
