import type { BlackBoxEvent, EventSource, Tick } from '../types';

/**
 * Append-only Black Box. Events are frozen on insert; seq must strictly increase.
 * There is intentionally no API to modify or remove events.
 */
export class EventLog {
  private readonly events: BlackBoxEvent[] = [];
  private snapshot: readonly BlackBoxEvent[] | null = null;

  append(evts: readonly BlackBoxEvent[]): void {
    for (const e of evts) {
      const last = this.events[this.events.length - 1];
      if (last && e.seq <= last.seq) {
        throw new Error(`Black box seq must strictly increase (got ${e.seq} after ${last.seq})`);
      }
      if (last && e.tick < last.tick) {
        throw new Error(`Black box tick must not decrease (got ${e.tick} after ${last.tick})`);
      }
      this.events.push(deepFreeze({ ...e }));
    }
    if (evts.length) this.snapshot = null;
  }

  get length(): number {
    return this.events.length;
  }

  /** Frozen snapshot of all events (cached until the next append). */
  all(): readonly BlackBoxEvent[] {
    if (!this.snapshot) this.snapshot = Object.freeze(this.events.slice());
    return this.snapshot;
  }

  at(i: number): BlackBoxEvent | undefined {
    return this.events[i];
  }

  /** Events with tick <= t (binary search, events are tick-ordered). */
  upTo(t: Tick): readonly BlackBoxEvent[] {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.events[mid] as BlackBoxEvent).tick <= t) lo = mid + 1;
      else hi = mid;
    }
    return this.events.slice(0, lo);
  }

  filter(sources: ReadonlySet<EventSource> | null, types: ReadonlySet<string> | null): BlackBoxEvent[] {
    return this.events.filter(
      (e) => (!sources || sources.has(e.source)) && (!types || types.has(e.type)),
    );
  }
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}
