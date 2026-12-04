/**
 * 3D A* over the voxel grid (column heightfield + per-sector no-fly ceilings).
 * Shared verbatim by the Navigator Web Worker and the synchronous fallback,
 * so both produce identical paths for identical inputs (replay determinism).
 */
import { MIN_LAYER, VOXEL, VOXELS_PER_SECTOR, type Vec3 } from '../types';
import { isBlocked, segmentFree, toVoxel, voxelCenter, type GridLike } from '../world/voxelGrid';

export interface PlanInput extends GridLike {
  start: Vec3;
  goal: Vec3;
  cruiseLayer: number;
  maxExpanded?: number;
}

export interface PlanOutput {
  path: Vec3[] | null;
  cost: number;
  expanded: number;
  /** number of leading waypoints that are a vertical escape out of a blocked start voxel */
  escape: number;
}

const SQ2 = Math.SQRT2;
const CLIMB_EXTRA = 0.6; // extra cost per vertical metre
const HAZARD_NEAR = 1.5; // extra cost per voxel near a no-fly column
const CRUISE_PULL = 0.01; // per layer of deviation from cruise layer on horizontal moves

// Reusable buffers (per thread)
let cap = 0;
let gScore = new Float32Array(0);
let parent = new Int32Array(0);
let stamp = new Uint32Array(0);
let closed = new Uint8Array(0);
let gen = 0;
let topBuf = new Uint8Array(0);
let nearBuf = new Uint8Array(0);

function ensure(n: number): void {
  if (n > cap) {
    cap = n;
    gScore = new Float32Array(n);
    parent = new Int32Array(n);
    stamp = new Uint32Array(n);
    closed = new Uint8Array(n);
    gen = 0;
  }
  gen++;
  if (gen === 0xffffffff) {
    stamp.fill(0);
    gen = 1;
  }
}

class Heap {
  keys = new Float64Array(1024);
  vals = new Int32Array(1024);
  size = 0;
  clear(): void {
    this.size = 0;
  }
  push(k: number, v: number): void {
    if (this.size === this.keys.length) {
      const nk = new Float64Array(this.size * 2);
      nk.set(this.keys);
      const nv = new Int32Array(this.size * 2);
      nv.set(this.vals);
      this.keys = nk;
      this.vals = nv;
    }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pk = this.keys[p] as number;
      if (pk < k || (pk === k && (this.vals[p] as number) <= v)) break;
      this.keys[i] = pk;
      this.vals[i] = this.vals[p] as number;
      i = p;
    }
    this.keys[i] = k;
    this.vals[i] = v;
  }
  pop(): number {
    const top = this.vals[0] as number;
    const k = this.keys[--this.size] as number;
    const v = this.vals[this.size] as number;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= this.size) break;
      const r = l + 1;
      let c = l;
      if (r < this.size) {
        const lk = this.keys[l] as number;
        const rk = this.keys[r] as number;
        if (rk < lk || (rk === lk && (this.vals[r] as number) < (this.vals[l] as number))) c = r;
      }
      const ck = this.keys[c] as number;
      if (ck > k || (ck === k && (this.vals[c] as number) >= v)) break;
      this.keys[i] = ck;
      this.vals[i] = this.vals[c] as number;
      i = c;
    }
    this.keys[i] = k;
    this.vals[i] = v;
    return top;
  }
}
const heap = new Heap();

const DIRS: [number, number, number, number][] = [
  [1, 0, 0, VOXEL],
  [-1, 0, 0, VOXEL],
  [0, 0, 1, VOXEL],
  [0, 0, -1, VOXEL],
  [1, 0, 1, VOXEL * SQ2],
  [1, 0, -1, VOXEL * SQ2],
  [-1, 0, 1, VOXEL * SQ2],
  [-1, 0, -1, VOXEL * SQ2],
  [0, 1, 0, VOXEL * (1 + CLIMB_EXTRA)],
  [0, -1, 0, VOXEL * (1 + CLIMB_EXTRA)],
];

/** Per-sector ceiling below which voxels count as "near hazard". */
function nearHazardTops(g: GridLike): Int16Array {
  const s = g.nx / VOXELS_PER_SECTOR;
  const out = new Int16Array(s * s);
  for (let z = 0; z < s; z++) {
    for (let x = 0; x < s; x++) {
      let m = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const zz = z + dz;
          if (xx < 0 || zz < 0 || xx >= s || zz >= s) continue;
          const t = g.noFlyTop[zz * s + xx] as number;
          if (t > m) m = t;
        }
      }
      out[z * s + x] = m > 0 ? m + 3 : 0;
    }
  }
  return out;
}

export function planPath(inp: PlanInput): PlanOutput {
  const { nx, nz, ny } = inp;
  const total = nx * nz * ny;
  ensure(total);
  const maxExp = inp.maxExpanded ?? 600000;

  let [sx, sy, sz] = toVoxel(inp.start);
  sx = Math.min(nx - 1, Math.max(0, sx));
  sz = Math.min(nz - 1, Math.max(0, sz));
  sy = Math.min(ny - 1, Math.max(MIN_LAYER, sy));
  const [gx, gy, gz] = toVoxel(inp.goal);
  if (isBlocked(inp, gx, gy, gz)) return { path: null, cost: Infinity, expanded: 0, escape: 0 };

  // Escape manoeuvre: if the start voxel is blocked (e.g. fire appeared below), climb straight up.
  const prefix: Vec3[] = [];
  while (isBlocked(inp, sx, sy, sz)) {
    sy++;
    if (sy >= ny) return { path: null, cost: Infinity, expanded: 0, escape: 0 };
    prefix.push(voxelCenter(sx, sy, sz));
  }

  const near = nearHazardTops(inp);
  const sectors = nx / VOXELS_PER_SECTOR;
  // per-column blocked ceiling (solid or no-fly) and near-hazard ceiling
  const cols = nx * nz;
  if (topBuf.length < cols) {
    topBuf = new Uint8Array(cols);
    nearBuf = new Uint8Array(cols);
  }
  const top = topBuf;
  const nearTop = nearBuf;
  for (let z = 0; z < nz; z++) {
    const srow = Math.floor(z / VOXELS_PER_SECTOR) * sectors;
    for (let x = 0; x < nx; x++) {
      const sec = srow + Math.floor(x / VOXELS_PER_SECTOR);
      const c = z * nx + x;
      const so = inp.solid[c] as number;
      const nf = inp.noFlyTop[sec] as number;
      top[c] = Math.max(so, nf, MIN_LAYER);
      nearTop[c] = near[sec] as number;
    }
  }
  const idx = (x: number, y: number, z: number): number => (y * nz + z) * nx + x;
  const free = (x: number, y: number, z: number): boolean =>
    x >= 0 && z >= 0 && x < nx && z < nz && y < ny && y >= (top[z * nx + x] as number);
  // Admissible: horizontal and vertical moves are separate, so cost >= octile(xz) + vertical cost.
  const VCOST = VOXEL * (1 + CLIMB_EXTRA);
  const h = (x: number, y: number, z: number): number => {
    const dx = Math.abs(x - gx);
    const dz = Math.abs(z - gz);
    const mx = dx > dz ? dx : dz;
    const mn = dx > dz ? dz : dx;
    return (mx + (SQ2 - 1) * mn) * VOXEL + Math.abs(y - gy) * VCOST;
  };

  const startI = idx(sx, sy, sz);
  const goalI = idx(gx, gy, gz);
  heap.clear();
  const touched: number[] = [];
  stamp[startI] = gen;
  closed[startI] = 0;
  gScore[startI] = 0;
  parent[startI] = -1;
  heap.push(h(sx, sy, sz), startI);
  let expanded = 0;
  let found = false;
  const plane = nx * nz;

  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur] === 1) continue;
    closed[cur] = 1;
    touched.push(cur);
    if (cur === goalI) {
      found = true;
      break;
    }
    if (++expanded > maxExp) break;
    const cy = Math.floor(cur / plane);
    const rem = cur - cy * plane;
    const cz = Math.floor(rem / nx);
    const cx = rem - cz * nx;
    const cg = gScore[cur] as number;
    for (let d = 0; d < DIRS.length; d++) {
      const dir = DIRS[d] as [number, number, number, number];
      const x = cx + dir[0];
      const y = cy + dir[1];
      const z = cz + dir[2];
      if (!free(x, y, z)) continue;
      // no corner cutting
      if (dir[0] !== 0 && dir[2] !== 0 && (!free(cx + dir[0], cy, cz) || !free(cx, cy, cz + dir[2]))) continue;
      const ni = idx(x, y, z);
      const seen = stamp[ni] === gen;
      if (seen && closed[ni] === 1) continue;
      let stepCost = dir[3];
      if (y < (nearTop[z * nx + x] as number)) stepCost += HAZARD_NEAR;
      if (dir[1] === 0) stepCost += CRUISE_PULL * Math.abs(y - inp.cruiseLayer);
      const ng = cg + stepCost;
      if (!seen) {
        stamp[ni] = gen;
        closed[ni] = 0;
        gScore[ni] = Infinity;
      }
      if (ng < (gScore[ni] as number)) {
        gScore[ni] = ng;
        parent[ni] = cur;
        heap.push(ng + h(x, y, z), ni);
      }
    }
  }
  for (const t of touched) closed[t] = 0;
  if (!found) return { path: null, cost: Infinity, expanded, escape: 0 };

  const raw: Vec3[] = [];
  let c = goalI;
  while (c !== -1) {
    const cy = Math.floor(c / plane);
    const rem = c - cy * plane;
    const cz = Math.floor(rem / nx);
    const cx = rem - cz * nx;
    raw.push(voxelCenter(cx, cy, cz));
    c = parent[c] as number;
  }
  raw.reverse();
  const smooth = smoothPath(inp, raw);
  const startPos = { ...inp.start };
  const second = smooth[1];
  const skipFirst = prefix.length === 0 && second !== undefined && segmentFree(inp, startPos, second);
  const path = [startPos, ...prefix, ...(skipFirst ? smooth.slice(1) : smooth)];
  return { path: dedupe(path), cost: gScore[goalI] as number, expanded, escape: prefix.length };
}

/** Remove collinear nodes, then string-pull with sampled line-of-sight checks. */
export function smoothPath(g: GridLike, raw: Vec3[]): Vec3[] {
  if (raw.length <= 2) return raw;
  const out: Vec3[] = [raw[0] as Vec3];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    let best = anchor + 1;
    const limit = Math.min(raw.length - 1, anchor + 48);
    for (let j = limit; j > anchor + 1; j--) {
      if (segmentFree(g, raw[anchor] as Vec3, raw[j] as Vec3)) {
        best = j;
        break;
      }
    }
    out.push(raw[best] as Vec3);
    anchor = best;
  }
  return out;
}

function dedupe(p: Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  for (const v of p) {
    const l = out[out.length - 1];
    if (!l || Math.abs(l.x - v.x) + Math.abs(l.y - v.y) + Math.abs(l.z - v.z) > 1e-6) out.push(v);
  }
  return out;
}

/** Cheap admissible-ish path cost estimate used by Triage / Dispatcher (metres). */
export function estimateCost(a: Vec3, b: Vec3): number {
  const horiz = Math.hypot(a.x - b.x, a.z - b.z);
  const climb = Math.abs(a.y - b.y);
  return horiz * 1.15 + climb * (1 + CLIMB_EXTRA) + 10;
}
