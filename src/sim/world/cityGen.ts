import type { LevelConfig } from '../../config/levelSchema';
import { createRng, deriveSeed, hashNoise, type Rng } from '../rng';
import {
  LAYERS,
  SECTOR_SIZE,
  SectorKind,
  VOXEL,
  VOXELS_PER_SECTOR,
  type Building,
  type CityModel,
  type Damage,
  type Material,
  type Vec3,
} from '../types';

export interface CityGenResult {
  city: CityModel;
  damage: Damage[];
  solid: Uint8Array;
}

const FLOOR_H = 3;

export function generateCity(seed: number, cfg: LevelConfig): CityGenResult {
  const rng = createRng(deriveSeed(seed, 0xc17));
  const n = cfg.gridSize;
  const kinds: SectorKind[] = new Array<SectorKind>(n * n).fill(SectorKind.BLOCK);
  const at = (x: number, z: number): number => z * n + x;
  const set = (x: number, z: number, k: SectorKind): void => {
    if (x >= 0 && z >= 0 && x < n && z < n) kinds[at(x, z)] = k;
  };

  // 1. grid roads
  const roadCols = linesFor(rng, n);
  const roadRows = linesFor(rng, n);
  for (const c of roadCols) for (let z = 0; z < n; z++) set(c, z, SectorKind.ROAD);
  for (const r of roadRows) for (let x = 0; x < n; x++) set(x, r, SectorKind.ROAD);

  // 2. meandering avenue (west → east)
  let row = Math.floor(n / 2) + rng.int(-3, 3);
  for (let x = 0; x < n; x++) {
    set(x, row, SectorKind.ROAD);
    if (rng.chance(0.18)) {
      const nr = Math.min(n - 3, Math.max(2, row + (rng.chance(0.5) ? 1 : -1)));
      set(x, nr, SectorKind.ROAD);
      row = nr;
    }
  }

  // 3. river (north → south), width 2, bridges where roads cross
  const leftSide = rng.chance(0.5);
  let col = leftSide ? rng.int(Math.floor(n * 0.15), Math.floor(n * 0.3)) : rng.int(Math.floor(n * 0.65), Math.floor(n * 0.8));
  const roadSet = new Set<number>();
  kinds.forEach((k, i) => k === SectorKind.ROAD && roadSet.add(i));
  for (let z = 0; z < n; z++) {
    for (let w = 0; w < 2; w++) {
      const i = at(col + w, z);
      if (col + w < n) kinds[i] = roadSet.has(i) ? SectorKind.ROAD : SectorKind.RIVER;
    }
    if (rng.chance(0.25)) col = Math.min(n - 3, Math.max(1, col + (rng.chance(0.5) ? 1 : -1)));
  }

  // 4. base: 2x2 near centre, not river
  const { bx, bz } = findBase(kinds, n);
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) set(bx + dx, bz + dz, SectorKind.BASE);
  // clear a ring of road around base for open approach
  for (let dz = -1; dz <= 2; dz++)
    for (let dx = -1; dx <= 2; dx++) {
      const x = bx + dx;
      const z = bz + dz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      if (kinds[at(x, z)] === SectorKind.BLOCK) set(x, z, SectorKind.PARK);
    }

  // 5. parks
  const parks = rng.int(3, 3 + Math.floor(n / 8));
  for (let i = 0; i < parks; i++) {
    const x = rng.int(1, n - 2);
    const z = rng.int(1, n - 2);
    if (kinds[at(x, z)] === SectorKind.BLOCK) set(x, z, SectorKind.PARK);
    if (rng.chance(0.5) && kinds[at(x + 1, z)] === SectorKind.BLOCK) set(x + 1, z, SectorKind.PARK);
  }

  // 6. buildings
  const buildings: Building[] = [];
  const sectorBuildings: number[][] = Array.from({ length: n * n }, () => []);
  const cx = n / 2;
  const radius = n * 0.72;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const s = at(x, z);
      if (kinds[s] !== SectorKind.BLOCK) continue;
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cx) / radius;
      const zone = Math.max(0, 1 - d);
      const ox = x * SECTOR_SIZE;
      const oz = z * SECTOR_SIZE;
      const layout = rng.next();
      const rects: [number, number, number, number][] =
        layout < 0.4
          ? [[1, 1, 8, 8]]
          : layout < 0.7
            ? rng.chance(0.5)
              ? [[1, 1, 8, 3.6], [1, 5.4, 8, 3.6]]
              : [[1, 1, 3.6, 8], [5.4, 1, 3.6, 8]]
            : [[1, 1, 3.6, 3.6], [5.4, 1, 3.6, 3.6], [1, 5.4, 3.6, 3.6], [5.4, 5.4, 3.6, 3.6]];
      for (const [rx, rz, rw, rd] of rects) {
        const noise = hashNoise(seed, x * 7 + Math.floor(rx), z * 7 + Math.floor(rz));
        const maxF = 3 + Math.round(27 * Math.pow(zone, 1.3) * (0.55 + 0.45 * noise));
        const floors = Math.max(3, Math.min(30, rng.int(3, Math.max(3, maxF))));
        const material = pickMaterial(rng, floors);
        const idx = buildings.length;
        buildings.push({
          idx,
          id: `B${idx}`,
          sector: s,
          x: ox + rx,
          z: oz + rz,
          w: rw,
          d: rd,
          height: floors * FLOOR_H,
          floors,
          material,
          initialDamage: 0,
          look: rng.next(),
        });
        sectorBuildings[s]?.push(idx);
      }
    }
  }

  // 7. damage
  const ratio = rng.range(cfg.collapseRatio[0], cfg.collapseRatio[1]);
  const damage: Damage[] = buildings.map(() => 0);
  const order = buildings.map((b) => b.idx);
  shuffle(rng, order);
  const nDamaged = Math.round(ratio * buildings.length);
  for (let i = 0; i < nDamaged; i++) {
    const b = buildings[order[i] as number] as Building;
    const dmg: Damage = rng.chance(0.5) ? 1 : 2;
    b.initialDamage = dmg;
    damage[b.idx] = dmg;
  }

  // 8. solid heightfield
  const nv = n * VOXELS_PER_SECTOR;
  const solid = new Uint8Array(nv * nv);
  for (const b of buildings) stampBuilding(solid, nv, b, damage[b.idx] as Damage);

  // 9. base + pads
  const base: Vec3 = { x: (bx + 1) * SECTOR_SIZE, y: 3, z: (bz + 1) * SECTOR_SIZE };
  const pads: Vec3[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++) pads.push({ x: base.x - 6 + c * 4 + 1, y: 3, z: base.z - 4 + r * 4 + 1 });

  return {
    city: {
      size: n,
      sectorKinds: kinds,
      buildings,
      sectorBuildings,
      base,
      baseSector: at(bx, bz),
      pads,
      ...fireFields(kinds, buildings, sectorBuildings),
    },
    damage,
    solid,
  };
}

/** Height (m) of a building's solid volume for a damage level. */
export function solidHeight(b: Building, dmg: Damage): number {
  if (dmg === 0) return b.height;
  if (dmg === 1) return Math.max(FLOOR_H * 2, Math.round(b.height * 0.55));
  return Math.min(12, Math.max(3, Math.round(b.height * 0.22)));
}

export function stampBuilding(solid: Uint8Array, nv: number, b: Building, dmg: Damage): void {
  const layers = Math.min(LAYERS - 4, Math.ceil(solidHeight(b, dmg) / VOXEL));
  forFootprint(b, nv, (c) => {
    solid[c] = Math.max(solid[c] as number, layers);
  });
}

export function forFootprint(b: Building, nv: number, cb: (col: number, vx: number, vz: number) => void): void {
  const x0 = Math.floor(b.x / VOXEL);
  const z0 = Math.floor(b.z / VOXEL);
  const x1 = Math.ceil((b.x + b.w) / VOXEL);
  const z1 = Math.ceil((b.z + b.d) / VOXEL);
  for (let vz = z0; vz < z1; vz++)
    for (let vx = x0; vx < x1; vx++) {
      const cxm = (vx + 0.5) * VOXEL;
      const czm = (vz + 0.5) * VOXEL;
      if (cxm >= b.x && cxm <= b.x + b.w && czm >= b.z && czm <= b.z + b.d) cb(vz * nv + vx, vx, vz);
    }
}

const MAT_FLAM: Record<Material, number> = { WOOD: 1.6, BRICK: 0.9, CONCRETE: 0.6, GLASS: 0.8 };

function fireFields(
  kinds: SectorKind[],
  buildings: Building[],
  sectorBuildings: number[][],
): { flammability: number[]; initialFuel: number[] } {
  const flammability: number[] = [];
  const initialFuel: number[] = [];
  kinds.forEach((k, s) => {
    if (k === SectorKind.BLOCK) {
      const bs = (sectorBuildings[s] ?? []).map((i) => buildings[i] as Building);
      const f = bs.length ? bs.reduce((a, b) => a + MAT_FLAM[b.material], 0) / bs.length : 0.5;
      const floors = bs.reduce((a, b) => a + b.floors, 0);
      flammability.push(f);
      initialFuel.push(Math.min(1.6, 0.4 + floors / 40));
    } else if (k === SectorKind.PARK) {
      flammability.push(1.0);
      initialFuel.push(0.35);
    } else if (k === SectorKind.ROAD) {
      flammability.push(0.25);
      initialFuel.push(0.06);
    } else {
      flammability.push(0);
      initialFuel.push(0);
    }
  });
  return { flammability, initialFuel };
}

function linesFor(rng: Rng, n: number): number[] {
  const out: number[] = [];
  let p = rng.int(1, 3);
  while (p < n - 1) {
    out.push(p);
    p += rng.int(3, 5);
  }
  return out;
}

function pickMaterial(rng: Rng, floors: number): Material {
  const r = rng.next();
  if (floors >= 15) return r < 0.5 ? 'GLASS' : 'CONCRETE';
  if (floors <= 5) return r < 0.4 ? 'WOOD' : r < 0.8 ? 'BRICK' : 'CONCRETE';
  return r < 0.45 ? 'CONCRETE' : r < 0.8 ? 'BRICK' : 'GLASS';
}

function findBase(kinds: SectorKind[], n: number): { bx: number; bz: number } {
  const c = Math.floor(n / 2) - 1;
  for (let r = 0; r < n; r++) {
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = c + dx;
        const z = c + dz;
        if (x < 1 || z < 1 || x + 1 >= n - 1 || z + 1 >= n - 1) continue;
        let ok = true;
        for (let k = 0; k < 4 && ok; k++) {
          const kk = kinds[(z + (k >> 1)) * n + x + (k & 1)];
          if (kk === SectorKind.RIVER) ok = false;
        }
        if (ok) return { bx: x, bz: z };
      }
  }
  return { bx: c, bz: c };
}

export function shuffle<T>(rng: Rng, arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const t = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = t;
  }
}
