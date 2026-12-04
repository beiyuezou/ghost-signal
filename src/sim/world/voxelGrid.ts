import { LAYERS, MIN_LAYER, VOXEL, VOXELS_PER_SECTOR, type Vec3, type VoxelGrid } from '../types';

export interface GridLike {
  nx: number;
  nz: number;
  ny: number;
  solid: Uint8Array;
  noFlyTop: ArrayLike<number>;
}

export function createGrid(sectors: number, solid: Uint8Array): VoxelGrid {
  const n = sectors * VOXELS_PER_SECTOR;
  return {
    nx: n,
    nz: n,
    ny: LAYERS,
    solid,
    solidVersion: 0,
    noFlyTop: new Array<number>(sectors * sectors).fill(0),
    noFlyVersion: 0,
  };
}

export const colIndex = (g: { nx: number }, vx: number, vz: number): number => vz * g.nx + vx;

export function sectorOfVoxel(g: { nx: number }, vx: number, vz: number): number {
  const sectors = g.nx / VOXELS_PER_SECTOR;
  return Math.floor(vz / VOXELS_PER_SECTOR) * sectors + Math.floor(vx / VOXELS_PER_SECTOR);
}

export function toVoxel(p: Vec3): [number, number, number] {
  return [Math.floor(p.x / VOXEL), Math.floor(p.y / VOXEL), Math.floor(p.z / VOXEL)];
}

export function voxelCenter(vx: number, vy: number, vz: number): Vec3 {
  return { x: (vx + 0.5) * VOXEL, y: (vy + 0.5) * VOXEL, z: (vz + 0.5) * VOXEL };
}

export function voxelKey(g: { nx: number; nz: number }, vx: number, vy: number, vz: number): number {
  return (vy * g.nz + vz) * g.nx + vx;
}

export function inBounds(g: GridLike, vx: number, vy: number, vz: number): boolean {
  return vx >= 0 && vz >= 0 && vy >= MIN_LAYER && vx < g.nx && vz < g.nz && vy < g.ny;
}

export function isSolid(g: GridLike, vx: number, vy: number, vz: number): boolean {
  return vy < (g.solid[colIndex(g, vx, vz)] as number);
}

export function isNoFly(g: GridLike, vx: number, vy: number, vz: number): boolean {
  return vy < (g.noFlyTop[sectorOfVoxel(g, vx, vz)] as number);
}

/** Blocked for flight: out of bounds, solid, or no-fly. */
export function isBlocked(g: GridLike, vx: number, vy: number, vz: number): boolean {
  if (!inBounds(g, vx, vy, vz)) return true;
  return isSolid(g, vx, vy, vz) || isNoFly(g, vx, vy, vz);
}

export function isBlockedAt(g: GridLike, p: Vec3): boolean {
  const [vx, vy, vz] = toVoxel(p);
  return isBlocked(g, vx, vy, vz);
}

/** Surface altitude (metres) of the column containing world point (x,z). */
export function surfaceAlt(g: GridLike, x: number, z: number): number {
  const vx = Math.min(g.nx - 1, Math.max(0, Math.floor(x / VOXEL)));
  const vz = Math.min(g.nz - 1, Math.max(0, Math.floor(z / VOXEL)));
  return (g.solid[colIndex(g, vx, vz)] as number) * VOXEL;
}

/**
 * Exact voxel traversal (Amanatides & Woo 3D DDA) of segment a→b.
 * The callback returns false to stop early. Returns false if stopped.
 */
export function traverseSegment(a: Vec3, b: Vec3, cb: (vx: number, vy: number, vz: number) => boolean): boolean {
  let [x, y, z] = toVoxel(a);
  const [ex, ey, ez] = toVoxel(b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(VOXEL / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(VOXEL / dy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(VOXEL / dz) : Infinity;
  const bound = (p: number, v: number, s: number, d: number): number =>
    s === 0 ? Infinity : ((s > 0 ? (v + 1) * VOXEL : v * VOXEL) - p) / d;
  let tMaxX = bound(a.x, x, stepX, dx);
  let tMaxY = bound(a.y, y, stepY, dy);
  let tMaxZ = bound(a.z, z, stepZ, dz);
  if (!cb(x, y, z)) return false;
  let guard = 0;
  while ((x !== ex || y !== ey || z !== ez) && guard++ < 4096) {
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      if (tMaxX > 1) break;
      x += stepX;
      tMaxX += tDeltaX;
    } else if (tMaxY <= tMaxZ) {
      if (tMaxY > 1) break;
      y += stepY;
      tMaxY += tDeltaY;
    } else {
      if (tMaxZ > 1) break;
      z += stepZ;
      tMaxZ += tDeltaZ;
    }
    if (!cb(x, y, z)) return false;
  }
  return true;
}

/** True when every voxel the straight segment passes through is free. */
export function segmentFree(g: GridLike, a: Vec3, b: Vec3): boolean {
  return traverseSegment(a, b, (vx, vy, vz) => !isBlocked(g, vx, vy, vz));
}

/** Every voxel the polyline passes through (exact traversal). */
export function pathVoxels(path: readonly Vec3[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    traverseSegment(path[i] as Vec3, path[i + 1] as Vec3, (x, y, z) => {
      out.push([x, y, z]);
      return true;
    });
  }
  return out;
}
