import { createRng, type Rng } from './rng';
import type { BlackBoxEvent, EventSource, ReasonCode, WorldState } from './types';
import { formatReasons } from './reasons';

/** Per-step mutable context: RNG bound to the draft state + event emitter. */
export interface Ctx {
  s: WorldState;
  rng: Rng;
  events: BlackBoxEvent[];
  emit(source: EventSource, type: string, payload: unknown, reasons?: ReasonCode[] | string): void;
  id(prefix: string): string;
}

export function makeCtx(s: WorldState): Ctx {
  const rng = createRng(s.rngState);
  const events: BlackBoxEvent[] = [];
  return {
    s,
    rng,
    events,
    emit(source, type, payload, reasons) {
      const ev: BlackBoxEvent = { seq: s.seq++, tick: s.tick, source, type, payload };
      if (typeof reasons === 'string') ev.reason = reasons;
      else if (reasons && reasons.length) ev.reason = formatReasons(reasons, 'zh');
      events.push(ev);
    },
    id(prefix) {
      return `${prefix}${s.idCounter++}`;
    },
  };
}

export function closeCtx(c: Ctx): void {
  c.s.rngState = c.rng.state();
}
