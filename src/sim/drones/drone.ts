import type { Drone, DroneKind, MissionType, Vec3 } from '../types';

export interface DroneSpec {
  speed: number; // m/s
  payload: number;
  sensorRange: number; // m
  drainPerMetre: number; // battery % per metre flown
  label: string;
}

export const SPECS: Record<DroneKind, DroneSpec> = {
  SCOUT: { speed: 15, payload: 0, sensorRange: 30, drainPerMetre: 0.08, label: 'S' },
  COURIER: { speed: 11, payload: 3, sensorRange: 15, drainPerMetre: 0.1, label: 'C' },
  LIFTER: { speed: 8.5, payload: 1, sensorRange: 12, drainPerMetre: 0.12, label: 'L' },
};

export const HOVER_DRAIN = 0.012; // % per tick while airborne
export const CHARGE_RATE = 0.5; // % per tick on a pad
export const SAFETY_MARGIN = 1.2;

export const MISSION_KIND: Record<Exclude<MissionType, 'RETURN'>, DroneKind> = {
  VERIFY: 'SCOUT',
  SEARCH: 'SCOUT',
  DELIVER: 'COURIER',
  EXTRACT: 'LIFTER',
};

/** Ticks spent hovering on target to complete a task. */
export function taskTicks(type: MissionType, count: number): number {
  switch (type) {
    case 'VERIFY':
      return 15;
    case 'SEARCH':
      return 40;
    case 'DELIVER':
      return 30;
    case 'EXTRACT':
      return 25 + 15 * Math.max(1, count);
    default:
      return 0;
  }
}

export function createDrone(idx: number, kind: DroneKind, home: Vec3): Drone {
  const spec = SPECS[kind];
  return {
    id: `${spec.label}-${idx + 1}`,
    idx,
    kind,
    pos: { ...home },
    home: { ...home },
    battery: 100,
    speed: spec.speed,
    payload: spec.payload,
    sensorRange: spec.sensorRange,
    state: 'IDLE',
    pathIdx: 0,
    pathEscape: 0,
    holding: false,
    holdSince: -1,
    holdRetryAt: 0,
    taskUntil: 0,
    cruiseLayer: 22 + idx * 2,
    distance: 0,
    yieldTicks: 0,
  };
}

export const AIRBORNE: ReadonlySet<Drone['state']> = new Set(['EN_ROUTE', 'ON_TASK', 'RETURNING', 'FAULT']);

export function isAtHome(d: Drone): boolean {
  return Math.hypot(d.pos.x - d.home.x, d.pos.y - d.home.y, d.pos.z - d.home.z) < 0.6;
}
