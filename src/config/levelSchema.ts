/* Level configuration schema + runtime validator (no external deps). */

export interface LevelConfig {
  id: string;
  order: number;
  name: { zh: string; en: string };
  brief: { zh: string; en: string };
  gridSize: number;
  durationTicks: number; // 0 = endless
  defaultSeed: number;
  collapseRatio: [number, number];
  drones: { SCOUT: number; COURIER: number; LIFTER: number };
  sites: number;
  victimsPerSite: [number, number];
  ghostRatio: number;
  signalPacing: { firstAt: number; interval: [number, number] };
  initialFires: number;
  fireSpread: number;
  wind: { speed: [number, number]; shifts: number };
  aftershocks: { count: number; firstAt: number; interval: [number, number] };
  faultRatePerMin: number;
  vitalityDecay: number;
  defaultMode: 'AUTO' | 'MANUAL';
  unlockRequires: string | null;
  tutorial: boolean;
  endless: boolean;
  /** player-driven ground units parked at base (default 1 / 1 / 1) */
  units?: { WALKER: number; BIKE: number; CAR: number };
  /** mission mode: win by doing this yourself (piloted vehicles only) */
  objective?: Objective;
}

export type ObjectiveKind = 'VERIFY' | 'SUPPLY' | 'EXTRACT';
export interface Objective {
  kind: ObjectiveKind;
  count: number;
  /** vehicle the player starts in */
  start: 'WALKER' | 'BIKE' | 'CAR';
}

export const DEFAULT_UNITS = { WALKER: 1, BIKE: 1, CAR: 1 } as const;

export type ValidationResult = { ok: true; value: LevelConfig } | { ok: false; errors: string[] };

type Check = (v: unknown) => string | null;

const isNum = (min: number, max: number): Check => (v) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? null : `expected number in [${min}, ${max}]`;
const isInt = (min: number, max: number): Check => (v) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? null : `expected integer in [${min}, ${max}]`;
const isStr: Check = (v) => (typeof v === 'string' && v.length > 0 ? null : 'expected non-empty string');
const isBool: Check = (v) => (typeof v === 'boolean' ? null : 'expected boolean');
const isRange = (min: number, max: number): Check => (v) => {
  if (!Array.isArray(v) || v.length !== 2) return 'expected [min, max]';
  const [a, b] = v as unknown[];
  const e = isNum(min, max)(a) ?? isNum(min, max)(b);
  if (e) return e;
  return (a as number) <= (b as number) ? null : 'range min > max';
};
const isI18n: Check = (v) => {
  if (typeof v !== 'object' || v === null) return 'expected {zh, en}';
  const o = v as Record<string, unknown>;
  return isStr(o.zh) ?? isStr(o.en);
};
const obj = (shape: Record<string, Check>): Check => (v) => {
  if (typeof v !== 'object' || v === null) return 'expected object';
  const o = v as Record<string, unknown>;
  for (const [k, c] of Object.entries(shape)) {
    const e = c(o[k]);
    if (e) return `${k}: ${e}`;
  }
  return null;
};

const SCHEMA: Record<keyof LevelConfig, Check> = {
  id: isStr,
  order: isInt(0, 99),
  name: isI18n,
  brief: isI18n,
  gridSize: isInt(12, 48),
  durationTicks: isInt(0, 20000),
  defaultSeed: isInt(0, 0xffffffff),
  collapseRatio: isRange(0, 0.6),
  drones: obj({ SCOUT: isInt(0, 6), COURIER: isInt(0, 6), LIFTER: isInt(1, 6) }),
  sites: isInt(1, 40),
  victimsPerSite: isRange(1, 6),
  ghostRatio: isNum(0, 0.5),
  signalPacing: obj({ firstAt: isInt(0, 5000), interval: isRange(10, 5000) }),
  initialFires: isInt(0, 20),
  fireSpread: isNum(0, 0.1),
  wind: obj({ speed: isRange(0, 20), shifts: isInt(0, 10) }),
  aftershocks: obj({ count: isInt(0, 20), firstAt: isInt(0, 100000), interval: isRange(10, 20000) }),
  faultRatePerMin: isNum(0, 5),
  vitalityDecay: isNum(0, 1),
  defaultMode: (v) => (v === 'AUTO' || v === 'MANUAL' ? null : 'expected AUTO|MANUAL'),
  unlockRequires: (v) => (v === null || typeof v === 'string' ? null : 'expected string|null'),
  tutorial: isBool,
  endless: isBool,
  units: (v) => (v === undefined ? null : obj({ WALKER: isInt(0, 3), BIKE: isInt(0, 3), CAR: isInt(0, 3) })(v)),
  objective: (v) =>
    v === undefined
      ? null
      : obj({
          kind: (k) => (k === 'VERIFY' || k === 'SUPPLY' || k === 'EXTRACT' ? null : 'expected VERIFY|SUPPLY|EXTRACT'),
          count: isInt(1, 20),
          start: (k) => (k === 'WALKER' || k === 'BIKE' || k === 'CAR' ? null : 'expected WALKER|BIKE|CAR'),
        })(v),
};

export function validateLevel(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null) return { ok: false, errors: ['config must be an object'] };
  const o = raw as Record<string, unknown>;
  for (const [k, check] of Object.entries(SCHEMA)) {
    const e = check(o[k]);
    if (e) errors.push(`${k}: ${e}`);
  }
  if (errors.length === 0) {
    const c = o as unknown as LevelConfig;
    if (c.drones.SCOUT + c.drones.COURIER + c.drones.LIFTER > 12) errors.push('drones: at most 12 drones');
    if (!c.endless && c.durationTicks === 0) errors.push('durationTicks: required unless endless');
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: o as unknown as LevelConfig };
}
