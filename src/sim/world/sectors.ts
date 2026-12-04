import { LAYERS, SECTOR_SIZE, VOXELS_PER_SECTOR, type Vec3, type WorldState } from '../types';
import { FIRE_ACTIVE } from '../hazards/fire';

export const NOFLY_FIRE_LAYERS = 15; // 30 m above the burning sector's tallest solid
const NOFLY_CAP = LAYERS - 6;

export function sectorOf(size: number, p: { x: number; z: number }): number {
  const x = Math.min(size - 1, Math.max(0, Math.floor(p.x / SECTOR_SIZE)));
  const z = Math.min(size - 1, Math.max(0, Math.floor(p.z / SECTOR_SIZE)));
  return z * size + x;
}

export function sectorCenter(size: number, s: number): Vec3 {
  const x = s % size;
  const z = (s - x) / size;
  return { x: (x + 0.5) * SECTOR_SIZE, y: 0, z: (z + 0.5) * SECTOR_SIZE };
}

/** Max solid layer count in a sector. */
export function sectorSolidTop(s: WorldState, sector: number): number {
  const n = s.city.size;
  const nv = s.grid.nx;
  const sx = (sector % n) * VOXELS_PER_SECTOR;
  const sz = Math.floor(sector / n) * VOXELS_PER_SECTOR;
  let m = 0;
  for (let z = 0; z < VOXELS_PER_SECTOR; z++)
    for (let x = 0; x < VOXELS_PER_SECTOR; x++) {
      const v = s.grid.solid[(sz + z) * nv + sx + x] as number;
      if (v > m) m = v;
    }
  return m;
}

/** Recompute per-sector no-fly ceilings from fire + collapse countdowns. */
export function updateNoFly(s: WorldState): void {
  const top = new Array<number>(s.fire.length).fill(0);
  for (let i = 0; i < s.fire.length; i++) {
    if ((s.fire[i] as number) > FIRE_ACTIVE) top[i] = Math.min(NOFLY_CAP, sectorSolidTop(s, i) + NOFLY_FIRE_LAYERS);
  }
  for (const h of s.hazards) {
    if (h.kind !== 'COLLAPSE') continue;
    const b = s.city.buildings[h.buildingIdx];
    if (!b) continue;
    const t = Math.min(NOFLY_CAP, Math.ceil(b.height / 2) + 5);
    if (t > (top[h.sector] as number)) top[h.sector] = t;
  }
  let changed = false;
  for (let i = 0; i < top.length; i++)
    if (top[i] !== s.grid.noFlyTop[i]) {
      changed = true;
      break;
    }
  if (changed) {
    s.grid = { ...s.grid, noFlyTop: top, noFlyVersion: s.grid.noFlyVersion + 1 };
  }
}

export function inHazard(s: WorldState, sector: number): boolean {
  if ((s.fire[sector] as number) > 0.2) return true;
  return s.hazards.some((h) => h.kind === 'COLLAPSE' && h.sector === sector);
}
