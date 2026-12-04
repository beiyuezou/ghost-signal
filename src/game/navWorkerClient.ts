/**
 * Main-thread side of the Navigator worker. Results are only *offered* to the sim;
 * the sim applies them at request tick + 2 and falls back to a synchronous plan if
 * they are missing, so worker timing never affects determinism.
 * Heartbeat: 3 missed pongs ⇒ restart and resend pending requests (R20.2, 5.16).
 */
import type { NavRequest, NavResult } from '../sim/types';
import type { NavWorkerIn, NavWorkerOut } from '../workers/navigator.worker';

export class NavWorkerClient {
  private worker: Worker | null = null;
  private readonly results = new Map<string, NavResult>();
  private readonly pending = new Map<string, NavRequest>();
  private sentGrid = -1;
  private dims = { nx: 0, nz: 0, ny: 0 };
  private lastGrid: Uint8Array | null = null;
  private lastGridVersion = -1;
  private missed = 0;
  private pingN = 0;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  lastMs = 0;
  restarts = 0;
  onRestart: (() => void) | null = null;

  start(): void {
    this.spawn();
    this.heartbeat = setInterval(() => this.ping(), 1000);
  }

  private spawn(): void {
    try {
      this.worker = new Worker(new URL('../workers/navigator.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.worker = null; // sync fallback only
      return;
    }
    this.sentGrid = -1;
    this.worker.onmessage = (ev: MessageEvent<NavWorkerOut>) => this.onMessage(ev.data);
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.restart();
    };
    if (this.lastGrid) this.sendGrid(this.lastGridVersion, this.lastGrid);
    for (const r of this.pending.values()) this.post(r);
  }

  private restart(): void {
    this.worker?.terminate();
    this.worker = null;
    this.restarts++;
    this.missed = 0;
    this.spawn();
    this.onRestart?.();
  }

  private ping(): void {
    if (!this.worker) return;
    if (this.missed >= 3) {
      this.restart();
      return;
    }
    this.missed++;
    this.worker.postMessage({ type: 'ping', n: ++this.pingN } satisfies NavWorkerIn);
  }

  private onMessage(m: NavWorkerOut): void {
    if (m.type === 'pong') {
      this.missed = 0;
      return;
    }
    if (m.type === 'missingGrid') {
      const r = this.pending.get(m.id);
      if (r) {
        this.sendGrid(r.solidVersion, r.solid);
        this.post(r);
      }
      return;
    }
    if (!this.pending.has(m.id)) return;
    this.pending.delete(m.id);
    this.lastMs = m.ms;
    this.results.set(m.id, { id: m.id, path: m.path, cost: m.cost, expanded: m.expanded, escape: m.escape });
  }

  setDims(nx: number, nz: number, ny: number): void {
    this.dims = { nx, nz, ny };
  }

  private sendGrid(version: number, solid: Uint8Array): void {
    if (!this.worker) return;
    this.lastGrid = solid;
    this.lastGridVersion = version;
    this.worker.postMessage({ type: 'grid', version, ...this.dims, solid: solid.slice() } satisfies NavWorkerIn);
    this.sentGrid = Math.max(this.sentGrid, version);
  }

  private post(r: NavRequest): void {
    if (!this.worker) return;
    if (r.solidVersion > this.sentGrid || this.lastGridVersion !== r.solidVersion) this.sendGrid(r.solidVersion, r.solid);
    this.worker.postMessage({
      type: 'plan',
      id: r.id,
      solidVersion: r.solidVersion,
      noFlyTop: r.noFlyTop,
      start: r.start,
      goal: r.goal,
      cruiseLayer: r.cruiseLayer,
    } satisfies NavWorkerIn);
  }

  /** Submit new requests produced by the latest sim tick. */
  submit(reqs: readonly NavRequest[]): void {
    for (const r of reqs) {
      if (this.pending.has(r.id) || this.results.has(r.id)) continue;
      this.pending.set(r.id, r);
      this.post(r);
    }
  }

  /** Results available for the next step; consumed ones are dropped afterwards. */
  takeResults(): Map<string, NavResult> {
    return new Map(this.results);
  }

  forget(ids: Iterable<string>): void {
    for (const id of ids) {
      this.results.delete(id);
      this.pending.delete(id);
    }
  }

  stop(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.worker?.terminate();
    this.worker = null;
    this.results.clear();
    this.pending.clear();
  }
}
