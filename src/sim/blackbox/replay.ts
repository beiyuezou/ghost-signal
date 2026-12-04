/** Replay: rebuild any tick purely from seed + black-box events (R12.3, R12.4, P2). */
import type { LevelConfig } from '../../config/levelSchema';
import { createWorld } from '../init';
import { step } from '../step';
import type { BlackBoxEvent, Command, WorldState } from '../types';
import { EventLog } from './eventLog';

/** Player commands recorded in the log, keyed by the tick they were applied on. */
export function commandsFromLog(events: readonly BlackBoxEvent[]): Map<number, Command[]> {
  const out = new Map<number, Command[]>();
  for (const e of events) {
    if (e.source !== 'PLAYER' || (e.type !== 'COMMAND' && e.type !== 'COMMAND_REJECTED')) continue;
    const cmd = (e.payload as { command: Command }).command;
    const list = out.get(e.tick) ?? [];
    list.push(cmd);
    out.set(e.tick, list);
  }
  return out;
}

export interface ReplayCursor {
  readonly cfg: LevelConfig;
  readonly seed: number;
  readonly commands: Map<number, Command[]>;
  readonly checkpoints: Map<number, WorldState>;
  readonly log: EventLog;
  state: WorldState;
}

export const CHECKPOINT_EVERY = 50;

export function startReplay(cfg: LevelConfig, seed: number, events: readonly BlackBoxEvent[], variant = 0): ReplayCursor {
  const created = createWorld(seed, cfg, variant);
  const log = new EventLog();
  log.append(created.events);
  const checkpoints = new Map<number, WorldState>([[0, created.state]]);
  return { cfg, seed, commands: commandsFromLog(events), checkpoints, log, state: created.state };
}

/** Advance the cursor to `tick` (only forward), recording checkpoints. Returns ticks advanced. */
export function advanceReplay(cur: ReplayCursor, tick: number, budget = Infinity): number {
  let n = 0;
  while (cur.state.tick < tick && cur.state.status === 'running' && n < budget) {
    const out = step(cur.state, cur.commands.get(cur.state.tick + 1) ?? []);
    cur.state = out.state;
    cur.log.append(out.events);
    if (cur.state.tick % CHECKPOINT_EVERY === 0) cur.checkpoints.set(cur.state.tick, cur.state);
    n++;
  }
  if (cur.state.status !== 'running') cur.checkpoints.set(cur.state.tick, cur.state);
  return n;
}

/** State at an arbitrary tick, using the nearest checkpoint at or before it. */
export function stateAt(cur: ReplayCursor, tick: number): WorldState {
  let best = 0;
  for (const t of cur.checkpoints.keys()) if (t <= tick && t > best) best = t;
  let s = cur.checkpoints.get(best) as WorldState;
  while (s.tick < tick && s.status === 'running') s = step(s, cur.commands.get(s.tick + 1) ?? []).state;
  return s;
}
