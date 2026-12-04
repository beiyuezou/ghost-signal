import type { BlackBoxEvent, EventSource } from '../types';

export const REPLAY_FORMAT = 'ghost-signal-replay';
export const REPLAY_VERSION = 1;

export interface ReplayFile {
  format: typeof REPLAY_FORMAT;
  version: number;
  levelId: string;
  seed: number;
  /** fairness city variant; absent in older files = 0 */
  variant: number;
  createdAt: string;
  finalTick: number;
  finalHash: string;
  finalScore: number;
  events: BlackBoxEvent[];
}

const SOURCES: ReadonlySet<EventSource> = new Set(['PLAYER', 'TRIAGE', 'DISPATCHER', 'NAVIGATOR', 'WATCHDOG', 'WORLD']);

export function serializeLog(events: readonly BlackBoxEvent[]): string {
  return JSON.stringify(events);
}

export function deserializeLog(json: string): BlackBoxEvent[] {
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw)) throw new Error('Black box log must be an array');
  return raw.map((e, i) => parseEvent(e, i));
}

function parseEvent(e: unknown, i: number): BlackBoxEvent {
  if (typeof e !== 'object' || e === null) throw new Error(`event ${i}: not an object`);
  const o = e as Record<string, unknown>;
  if (!Number.isInteger(o.seq) || !Number.isInteger(o.tick)) throw new Error(`event ${i}: bad seq/tick`);
  if (typeof o.source !== 'string' || !SOURCES.has(o.source as EventSource)) throw new Error(`event ${i}: bad source`);
  if (typeof o.type !== 'string') throw new Error(`event ${i}: bad type`);
  if (o.reason !== undefined && typeof o.reason !== 'string') throw new Error(`event ${i}: bad reason`);
  const ev: BlackBoxEvent = {
    seq: o.seq as number,
    tick: o.tick as number,
    source: o.source as EventSource,
    type: o.type,
    payload: o.payload ?? null,
  };
  if (o.reason !== undefined) ev.reason = o.reason as string;
  return ev;
}

export function serializeReplay(r: ReplayFile): string {
  return JSON.stringify(r);
}

export function deserializeReplay(json: string): ReplayFile {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('Replay is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new Error('Replay must be an object');
  const o = raw as Record<string, unknown>;
  if (o.format !== REPLAY_FORMAT) throw new Error('Not a GHOST SIGNAL replay file');
  if (o.version !== REPLAY_VERSION) throw new Error(`Unsupported replay version ${String(o.version)}`);
  if (typeof o.levelId !== 'string' || !Number.isInteger(o.seed)) throw new Error('Replay missing level/seed');
  if (!Array.isArray(o.events)) throw new Error('Replay missing events');
  const events = deserializeLog(JSON.stringify(o.events));
  return {
    format: REPLAY_FORMAT,
    version: REPLAY_VERSION,
    levelId: o.levelId,
    seed: o.seed as number,
    variant: Number.isInteger(o.variant) && (o.variant as number) >= 0 && (o.variant as number) < 64 ? (o.variant as number) : 0,
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : '',
    finalTick: Number.isInteger(o.finalTick) ? (o.finalTick as number) : 0,
    finalHash: typeof o.finalHash === 'string' ? o.finalHash : '',
    finalScore: typeof o.finalScore === 'number' ? o.finalScore : 0,
    events,
  };
}
