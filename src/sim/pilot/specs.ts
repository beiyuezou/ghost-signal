/** Handling and capabilities of player-driven vehicles (R23). Units: m, m/s, rad/s, ticks. */
import type { DroneKind, UnitKind } from '../types';

export interface VehicleSpec {
  /** top speed, boosted top speed, reverse top speed */
  max: number;
  boost: number;
  reverse: number;
  accel: number;
  brake: number;
  /** coasting deceleration when no throttle */
  drag: number;
  /** max yaw rate at full steer */
  turn: number;
  /** yaw rate per m/s of speed (0 = turns on the spot, like a person) */
  turnK: number;
  /** collision footprint: half width and half length */
  radius: number;
  length: number;
  /** speed cap factor away from roads and the base */
  offroad: number;
  /** rubble it can climb, in voxel layers (2 m each) */
  climb: number;
  kits: number;
  carry: number;
  verify: boolean;
  /** interaction distance to victims / signal error circle, horizontal */
  reach: number;
  /** health lost per tick standing in fire of intensity 1 */
  fireDmg: number;
  verifyTicks: number;
  deliverTicks: number;
  pickupTicks: number;
}

export const UNIT_SPECS: Record<UnitKind, VehicleSpec> = {
  // on foot: slow, turns on the spot, squeezes through alleys and climbs low rubble
  WALKER: { max: 2.2, boost: 4.2, reverse: 1.2, accel: 4, brake: 8, drag: 5, turn: 3.2, turnK: 0, radius: 0.4, length: 0.4, offroad: 1, climb: 2, kits: 2, carry: 1, verify: true, reach: 9, fireDmg: 1.0, verifyTicks: 15, deliverTicks: 12, pickupTicks: 25 },
  // bicycle: quick, light, carries medicine but nobody can ride pillion
  BIKE: { max: 6, boost: 9, reverse: 1.5, accel: 3, brake: 7, drag: 1.2, turn: 2.6, turnK: 0.55, radius: 0.6, length: 0.9, offroad: 0.7, climb: 0, kits: 3, carry: 0, verify: true, reach: 12, fireDmg: 0.8, verifyTicks: 20, deliverTicks: 15, pickupTicks: 0 },
  // rescue car: fast on roads, slow off them, carries three injured people
  CAR: { max: 10, boost: 15, reverse: 3, accel: 4, brake: 9, drag: 0.8, turn: 1.5, turnK: 0.22, radius: 1.3, length: 2.1, offroad: 0.4, climb: 0, kits: 6, carry: 3, verify: true, reach: 20, fireDmg: 0.5, verifyTicks: 30, deliverTicks: 20, pickupTicks: 30 },
};

export interface DronePilotSpec {
  boostMul: number;
  accel: number;
  brake: number;
  drag: number;
  reverse: number;
  turn: number;
  climb: number;
  radius: number;
  reach: number;
  /** highest altitude above the surface at which it can act on a victim */
  actAlt: number;
  /** extra battery drain per tick inside a fire / smoke no-fly column */
  noFlyDrain: number;
}

export const DRONE_PILOT: DronePilotSpec = { boostMul: 1.45, accel: 6, brake: 12, drag: 2.5, reverse: 3, turn: 2, climb: 5, radius: 0.8, reach: 10, actAlt: 40, noFlyDrain: 0.15 };

export const DRONE_CAPS: Record<DroneKind, { verify: boolean; kits: number; carry: number; verifyTicks: number; deliverTicks: number; pickupTicks: number }> = {
  SCOUT: { verify: true, kits: 0, carry: 0, verifyTicks: 12, deliverTicks: 0, pickupTicks: 0 },
  COURIER: { verify: false, kits: 3, carry: 0, verifyTicks: 0, deliverTicks: 20, pickupTicks: 0 },
  LIFTER: { verify: false, kits: 0, carry: 1, verifyTicks: 0, deliverTicks: 0, pickupTicks: 30 },
};

/** Distance from the base centre that counts as "home" for drop-off and resupply. */
export const BASE_RADIUS = 14;
/** Ticks a downed unit needs before it is back at base, ready again. */
export const RECOVER_TICKS = 300;
/** Above this speed an interaction cannot start (and a running one is cancelled). */
export const ACT_MAX_SPEED = 0.8;
/** Carried victims lose vitality at this fraction of the trapped rate. */
export const CARRIED_MULT = 0.25;

export const UNIT_PREFIX: Record<UnitKind, string> = { WALKER: 'W', BIKE: 'B', CAR: 'V' };
