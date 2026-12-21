/* Core simulation types. Pure data: no DOM, no Three.js. */
import type { LevelConfig } from '../config/levelSchema';

export type Tick = number;
/** y is altitude in metres; x/z are the ground plane (metres). */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const TICK_MS = 100;
export const SECTOR_SIZE = 10; // metres
export const VOXEL = 2; // metres
export const VOXELS_PER_SECTOR = SECTOR_SIZE / VOXEL;
export const MAX_ALT = 120; // metres
export const LAYERS = MAX_ALT / VOXEL; // 60
export const MIN_LAYER = 1;

export enum SectorKind {
  ROAD = 0,
  BLOCK = 1,
  PARK = 2,
  RIVER = 3,
  BASE = 4,
}

export type Material = 'CONCRETE' | 'BRICK' | 'WOOD' | 'GLASS';
export type Damage = 0 | 1 | 2; // intact / partial / collapsed

export interface Building {
  idx: number;
  id: string;
  sector: number;
  /** footprint in metres */
  x: number;
  z: number;
  w: number;
  d: number;
  height: number;
  floors: number;
  material: Material;
  initialDamage: Damage;
  look: number; // visual variation seed 0..1
}

export interface CityModel {
  size: number; // sectors per side
  sectorKinds: SectorKind[];
  buildings: Building[];
  /** building indices per sector */
  sectorBuildings: number[][];
  base: Vec3;
  baseSector: number;
  pads: Vec3[];
  /** per-sector fire spread multiplier from materials */
  flammability: number[];
  /** per-sector initial fuel */
  initialFuel: number[];
}

export interface VoxelGrid {
  nx: number; // voxels along x
  nz: number;
  ny: number; // layers
  /** per voxel column: layers [0, solid) are blocked (buildings / debris) */
  solid: Uint8Array;
  solidVersion: number;
  /** per sector: layers [0, noFlyTop) are no-fly (fire, smoke column, collapse) */
  noFlyTop: number[];
  noFlyVersion: number;
}

export type HazardKind = 'COLLAPSE' | 'AFTERSHOCK';
export interface Hazard {
  id: string;
  kind: HazardKind;
  sector: number;
  buildingIdx: number; // -1 for aftershock
  startsAt: Tick;
  endsAt: Tick;
  magnitude: number;
}

export type SignalState = 'HIDDEN' | 'DETECTED' | 'CONFIRMED' | 'GHOST' | 'RESOLVED' | 'EXPIRED';

export interface ReasonCode {
  k: string;
  v?: number | string;
}

export interface Priority {
  score: number;
  reasons: ReasonCode[];
  lockedByPlayer: boolean;
  /** last score written to the black box (internal) */
  logged: number;
}

export interface SosSignal {
  id: string;
  pos: Vec3; // reported position (with error)
  errorRadius: number;
  strength: number;
  credibility: number;
  isGhost: boolean;
  state: SignalState;
  victimIds: string[];
  appearAt: Tick;
  firstSeen: Tick; // -1 until detected
  lastSwept: Tick;
  peopleEstimate: number;
  vitalityEstimate: number; // shown estimate (ghosts fake it)
  suspectedGhost: boolean;
  revealedBy?: 'SCOUT' | 'THERMAL' | 'DRONE';
  origin: 'SCHEDULE' | 'COLLAPSE';
  priority?: Priority;
}

/** CARRIED: picked up by a piloted vehicle, on the way to base. */
export type VictimState = 'TRAPPED' | 'SUPPLIED' | 'CARRIED' | 'EXTRACTED' | 'LOST';
export interface Victim {
  id: string;
  pos: Vec3;
  sector: number;
  vitality: number;
  state: VictimState;
  signalId: string;
  extractedAt?: Tick;
  extractedVitality?: number;
}

export type DroneKind = 'SCOUT' | 'COURIER' | 'LIFTER';
/** MANUAL: flown by the player (CREW and random faults leave it alone). */
export type DroneState = 'IDLE' | 'EN_ROUTE' | 'ON_TASK' | 'RETURNING' | 'CHARGING' | 'FAULT' | 'LOST' | 'MANUAL';
export type FaultKind = 'DISCONNECT' | 'GPS_DRIFT' | 'BATTERY_DROP' | 'COMMS_LAG';

export interface Fault {
  kind: FaultKind;
  since: Tick;
  until: Tick; // auto-clear tick (or loss deadline for DISCONNECT)
  reconnectingUntil?: Tick;
}

export interface Drone {
  id: string;
  idx: number;
  kind: DroneKind;
  pos: Vec3;
  home: Vec3;
  battery: number;
  speed: number;
  payload: number;
  sensorRange: number;
  state: DroneState;
  /** state to resume after a fault clears */
  resumeState?: DroneState;
  path?: Vec3[];
  pathIdx: number;
  pathCommittedAt?: Tick;
  /** leading waypoints of the current path that are an escape climb out of a no-fly voxel */
  pathEscape: number;
  missionId?: string;
  fault?: Fault;
  navReqId?: string;
  /** goal of the current navigation (for replans / hold retries) */
  navGoal?: Vec3;
  holding: boolean;
  /** tick the current hold started (-1 when not holding) */
  holdSince: number;
  holdRetryAt: Tick;
  taskUntil: Tick;
  cruiseLayer: number;
  distance: number;
  /** remaining yield ticks before trying to climb around a blocker */
  yieldTicks: number;
  /** piloting only (absent until the player first flies this drone) */
  heading?: Heading;
  vel?: number;
  kits?: number;
  carrying?: string[];
}

/** Unit heading as a normalised ground-plane vector (avoids trig in the sim). */
export interface Heading {
  x: number;
  z: number;
}

/** Ground rescue units, driven only by the player (CREW never dispatches them). */
export type UnitKind = 'WALKER' | 'BIKE' | 'CAR';
/** DOWN: overcome by fire or smoke, recovering at base. */
export type UnitState = 'READY' | 'DOWN';

export interface Unit {
  id: string;
  kind: UnitKind;
  pos: Vec3;
  home: Vec3;
  heading: Heading;
  /** signed forward speed, m/s */
  speed: number;
  health: number;
  kits: number;
  carrying: string[];
  state: UnitState;
  downUntil: Tick;
}

/** Keyboard state, sampled once per tick. Only changes are recorded as commands. */
export interface PilotInput {
  throttle: -1 | 0 | 1;
  steer: -1 | 0 | 1;
  /** drones only: climb / descend */
  lift: -1 | 0 | 1;
  boost: boolean;
  brake: boolean;
}

export type PilotTarget = { kind: 'drone' | 'unit'; id: string };
export type PilotActionKind = 'VERIFY' | 'DELIVER' | 'PICKUP';

export interface PilotAction {
  kind: PilotActionKind;
  signalId: string;
  startedAt: Tick;
  until: Tick;
}

export interface PilotState {
  target: PilotTarget | null;
  input: PilotInput;
  action: PilotAction | null;
  /** set by the first PILOT_TAKE; until then units and pilot stay out of the state hash */
  used: boolean;
  stats: { verified: number; supplied: number; extracted: number };
}

export type MissionType = 'VERIFY' | 'SEARCH' | 'DELIVER' | 'EXTRACT' | 'RETURN';
export type MissionStatus = 'PROPOSED' | 'ACTIVE' | 'DONE' | 'FAILED' | 'CANCELLED';
export interface Mission {
  id: string;
  type: MissionType;
  targetSignalId?: string;
  droneId?: string;
  createdBy: 'CREW' | 'PLAYER';
  status: MissionStatus;
  proposedAt: Tick;
  startedAt?: Tick;
  endedAt?: Tick;
  benefit: number;
  reasons: ReasonCode[];
  wasted?: boolean;
}

export type Command =
  | { t: 'ACCEPT_PLAN' }
  | { t: 'REASSIGN'; droneId: string; missionId: string }
  | { t: 'DISPATCH'; droneId: string; signalId: string; type: MissionType }
  | { t: 'SET_PRIORITY'; signalId: string; score: number }
  | { t: 'UNLOCK_PRIORITY'; signalId: string }
  | { t: 'RECALL'; droneId: string }
  | { t: 'CANCEL_MISSION'; missionId: string }
  | { t: 'MARK_GHOST'; signalId: string }
  | { t: 'THERMAL_SCAN'; pos: Vec3 }
  | { t: 'RECONNECT'; droneId: string }
  | { t: 'SET_MODE'; mode: 'AUTO' | 'MANUAL' }
  | { t: 'PILOT_TAKE'; target: PilotTarget }
  | { t: 'PILOT_RELEASE' }
  | { t: 'PILOT_INPUT'; input: PilotInput }
  | { t: 'PILOT_ACT' };

export type EventSource = 'PLAYER' | 'TRIAGE' | 'DISPATCHER' | 'NAVIGATOR' | 'WATCHDOG' | 'WORLD';

export interface BlackBoxEvent {
  seq: number;
  tick: Tick;
  source: EventSource;
  type: string;
  payload: unknown;
  reason?: string;
}

export interface Alert {
  id: string;
  droneId: string;
  fault: FaultKind | 'LOW_BATTERY' | 'PATH_BLOCKED';
  createdAt: Tick;
  autoAt: Tick;
  suggestion: Command | null;
  resolved: boolean;
}

export interface ScoreState {
  rescued: number;
  vitalityBonus: number;
  crashed: number;
  ghostWaste: number;
  total: number;
  lost: number;
  totalVictims: number;
}

export interface NavRequest {
  id: string;
  droneId: string;
  requestTick: Tick;
  applyAt: Tick;
  start: Vec3;
  goal: Vec3;
  cruiseLayer: number;
  /** snapshot references (immutable) */
  solid: Uint8Array;
  solidVersion: number;
  noFlyTop: number[];
}

export interface NavResult {
  id: string;
  path: Vec3[] | null;
  cost: number;
  expanded: number;
  escape: number;
}

export interface WorldState {
  tick: Tick;
  seed: number;
  /** city variant chosen by the fairness check (0 = original layout for this seed) */
  variant: number;
  levelId: string;
  config: LevelConfig;
  city: CityModel;
  grid: VoxelGrid;
  rngState: number;
  seq: number;
  idCounter: number;
  // fields per sector
  fire: number[];
  fuel: number[];
  smoke: number[];
  buildingDamage: Damage[];
  hazards: Hazard[];
  signals: SosSignal[];
  victims: Victim[];
  drones: Drone[];
  units: Unit[];
  pilot: PilotState;
  missions: Mission[];
  alerts: Alert[];
  wind: { dir: number; speed: number };
  score: ScoreState;
  status: 'running' | 'won' | 'lost';
  mode: 'AUTO' | 'MANUAL';
  pendingNav: NavRequest[];
  lastThermalTick: Tick;
  nextAftershock: Tick;
  aftershocksDone: number;
  nextWindShift: Tick;
  windShiftsDone: number;
  /** tick of the last aftershock and its magnitude (render: camera shake) */
  lastShake: { tick: Tick; magnitude: number };
  /** player-rejected drone/signal/type pairs: CREW will not re-propose until `until` */
  vetoes: { key: string; until: Tick }[];
  /** last tick a FIRE_SPREAD summary was logged, and ignitions since then */
  lastFireLog: Tick;
  pendingIgnitions: number[];
  endedAt: Tick;
}

export interface StepOutput {
  state: WorldState;
  events: BlackBoxEvent[];
}
