/** Headless runner used by tests, balance checks and replay reconstruction. */
import type { LevelConfig } from '../config/levelSchema';
import { EventLog } from './blackbox/eventLog';
import { createWorld } from './init';
import { step } from './step';
import type { Command, WorldState } from './types';

export interface HeadlessResult {
  state: WorldState;
  log: EventLog;
  states?: WorldState[];
}

export interface HeadlessOptions {
  maxTicks?: number;
  /** commands to inject: tick (the tick being produced) → commands */
  commands?: ReadonlyMap<number, Command[]>;
  keepStates?: boolean;
  onTick?: (s: WorldState) => void;
  /** city variant (default 0) */
  variant?: number;
}

export function runHeadless(cfg: LevelConfig, seed: number, opts: HeadlessOptions = {}): HeadlessResult {
  const created = createWorld(seed, cfg, opts.variant ?? 0);
  const log = new EventLog();
  log.append(created.events);
  let s = created.state;
  const states: WorldState[] | undefined = opts.keepStates ? [s] : undefined;
  const limit = opts.maxTicks ?? (cfg.durationTicks > 0 ? cfg.durationTicks + 5 : 30000);
  while (s.status === 'running' && s.tick < limit) {
    const cmds = opts.commands?.get(s.tick + 1) ?? [];
    const out = step(s, cmds);
    s = out.state;
    log.append(out.events);
    states?.push(s);
    opts.onTick?.(s);
  }
  return states ? { state: s, log, states } : { state: s, log };
}
