/**
 * Game Controller: fixed 10 Hz step loop, time scaling, command queue, Navigator
 * worker plumbing, checkpoints for black-box scrubbing, and replay playback (design 5.4).
 */
import type { LevelConfig } from '../config/levelSchema';
import { EventLog } from '../sim/blackbox/eventLog';
import { commandsFromLog, startReplay, advanceReplay, type ReplayCursor } from '../sim/blackbox/replay';
import { REPLAY_FORMAT, REPLAY_VERSION, type ReplayFile } from '../sim/blackbox/serialize';
import { validateCommand } from '../sim/commands';
import { hashState } from '../sim/hash';
import { createWorld } from '../sim/init';
import { NEUTRAL } from '../sim/pilot/pilot';
import { step } from '../sim/step';
import { TICK_MS, type BlackBoxEvent, type Command, type PilotInput, type WorldState } from '../sim/types';
import { NavWorkerClient } from './navWorkerClient';
import { SENSOR_COOLDOWN, SENSOR_MAX, useStore, type SensorState } from '../state/store';
import { reactToEvents, type Reactor } from './reactions';

export interface RenderTarget {
  setWorld(s: WorldState): void;
  frame(prev: WorldState, cur: WorldState, alpha: number, dtMs: number): void;
  drawCalls(): number;
}

export interface Note {
  tick: number;
  text: string;
}

const CHECKPOINT = 10;
/** Test-only: `?e2e=1&turbo=N` runs N ticks per frame so E2E can reach the debrief quickly. */
const TURBO = (() => {
  if (typeof location === 'undefined') return 0;
  const q = new URLSearchParams(location.search);
  return q.get('e2e') === '1' ? Math.max(0, Math.min(2000, Number(q.get('turbo') ?? 0))) : 0;
})();

export class GameController {
  readonly cfg: LevelConfig;
  readonly seed: number;
  log = new EventLog();
  notes: Note[] = [];
  prev!: WorldState;
  cur!: WorldState;
  private queue: Command[] = [];
  private checkpoints = new Map<number, WorldState>();
  private commands = new Map<number, Command[]>();
  private nav = new NavWorkerClient();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private lowFpsFor = 0;
  private fpsAvg = 60;
  private finished = false;
  private replay: ReplayCursor | null = null;
  private replayFile: ReplayFile | null = null;
  private viewState: WorldState | null = null;
  private replayPlaying = false;
  private viewAcc = 0;
  disposed = false;

  readonly variant: number;

  constructor(cfg: LevelConfig, seed: number, private renderer: RenderTarget, private reactor: Reactor, replayFile?: ReplayFile, variant = 0) {
    this.cfg = cfg;
    this.seed = seed;
    this.variant = replayFile ? replayFile.variant : variant;
    this.replayFile = replayFile ?? null;
  }

  get isReplay(): boolean {
    return this.replay !== null;
  }

  get queued(): number {
    return this.queue.length;
  }

  start(): void {
    if (this.replayFile) {
      this.replay = startReplay(this.cfg, this.seed, this.replayFile.events, this.variant);
      this.log = this.replay.log;
      this.cur = this.replay.state;
      this.prev = this.cur;
      this.commands = this.replay.commands;
      this.checkpoints.set(0, this.cur);
      useStore.getState().set({ replayMode: true, replayProgress: 0, paused: true, viewTick: 0 });
    } else {
      const created = createWorld(this.seed, this.cfg, this.variant);
      this.log.append(created.events);
      this.cur = created.state;
      this.prev = this.cur;
      this.checkpoints.set(0, this.cur);
      this.nav.setDims(this.cur.grid.nx, this.cur.grid.nz, this.cur.grid.ny);
      this.nav.onRestart = () => this.note('workerRestarted');
      this.nav.start();
    }
    this.renderer.setWorld(this.cur);
    this.publish(this.cur);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private note(key: 'workerRestarted'): void {
    const text = useStore.getState().t(key);
    this.notes.push({ tick: this.cur.tick, text });
    useStore.getState().set({ logVersion: useStore.getState().logVersion + 1 });
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min(250, now - this.last);
    this.last = now;
    const st = useStore.getState();
    this.trackFps(dt);

    if (this.replay) {
      this.replayTick(dt);
    } else if (this.finished) {
      this.reviewTick(dt);
    } else if (!st.paused && st.viewTick === null) {
      this.acc = TURBO ? TICK_MS * TURBO : Math.min(this.acc + dt * st.speed, TICK_MS * 8);
      let n = 0;
      const cap = TURBO || st.speed;
      while (this.acc >= TICK_MS && n < cap && this.cur.status === 'running') {
        this.stepOnce();
        this.acc -= TICK_MS;
        n++;
      }
      if (this.cur.status !== 'running') this.acc = 0;
    } else if (this.finished || st.viewTick === null) {
      this.acc = 0;
    }

    const shown = this.viewState;
    if (shown) this.renderer.frame(shown, shown, 1, dt);
    else this.renderer.frame(this.prev, this.cur, Math.min(1, this.acc / TICK_MS), dt);
    this.raf = requestAnimationFrame(this.loop);
  };

  private trackFps(dt: number): void {
    if (dt <= 0) return;
    this.fpsAvg = this.fpsAvg * 0.95 + (1000 / dt) * 0.05;
    const st = useStore.getState();
    if (this.fpsAvg < 40 && st.settings.autoQuality && st.settings.quality !== 'low') {
      this.lowFpsFor += dt;
      if (this.lowFpsFor > 5000 && !st.perfHint) st.set({ perfHint: true });
    } else this.lowFpsFor = 0;
  }

  get fps(): number {
    return this.fpsAvg;
  }

  private stepOnce(): void {
    const cmds = this.queue.splice(0);
    const results = this.nav.takeResults();
    const before = new Set(this.cur.pendingNav.map((r) => r.id));
    const out = step(this.cur, cmds, results);
    this.prev = this.cur;
    this.cur = out.state;
    this.log.append(out.events);
    const now = new Set(this.cur.pendingNav.map((r) => r.id));
    this.nav.forget([...before].filter((id) => !now.has(id)));
    this.nav.submit(this.cur.pendingNav.filter((r) => !before.has(r.id)));
    if (cmds.length) this.commands.set(this.cur.tick, cmds);
    if (this.cur.tick % CHECKPOINT === 0 || this.cur.status !== 'running') this.checkpoints.set(this.cur.tick, this.cur);
    this.tickSensors(0.1);
    this.publish(this.cur);
    reactToEvents(this.reactor, out.events, this.cur);
    if (this.cur.status !== 'running') this.finish();
  }

  private tickSensors(dtSec: number): void {
    const st = useStore.getState();
    const upd = (s: SensorState): SensorState => {
      if (s.active) {
        const energy = s.energy - dtSec;
        if (energy <= 0) return { active: false, energy: 0, cooldown: SENSOR_COOLDOWN };
        return { ...s, energy };
      }
      if (s.cooldown > 0) {
        const cooldown = Math.max(0, s.cooldown - dtSec);
        return { active: false, cooldown, energy: cooldown === 0 ? SENSOR_MAX : s.energy };
      }
      return s.energy < SENSOR_MAX ? { ...s, energy: SENSOR_MAX } : s;
    };
    const nv = upd(st.nv);
    const thermal = upd(st.thermal);
    const viewMode = thermal.active ? 'thermal' : nv.active ? 'nv' : 'normal';
    if (nv !== st.nv || thermal !== st.thermal || viewMode !== st.viewMode) st.set({ nv, thermal, viewMode });
  }

  toggleSensor(which: 'nv' | 'thermal'): void {
    const st = useStore.getState();
    const s = st[which];
    const other = which === 'nv' ? 'thermal' : 'nv';
    if (this.replay) {
      const active = !s.active;
      st.set({ [which]: { ...s, active }, [other]: { ...st[other], active: false }, viewMode: active ? which : 'normal' } as never);
      return;
    }
    if (s.active) {
      st.set({ [which]: { active: false, energy: s.energy, cooldown: SENSOR_COOLDOWN }, viewMode: 'normal' } as never);
      this.reactor.sfx('click');
      return;
    }
    if (s.cooldown > 0) {
      st.toast(`${st.t(which === 'nv' ? 'nightVision' : 'thermal')} · ${st.t('cooldown')} ${Math.ceil(s.cooldown)}s`, 'warn');
      this.reactor.sfx('error');
      return;
    }
    const o = st[other];
    const patch: Record<string, unknown> = { [which]: { active: true, energy: SENSOR_MAX, cooldown: 0 }, viewMode: which };
    if (o.active) patch[other] = { active: false, energy: o.energy, cooldown: SENSOR_COOLDOWN };
    st.set(patch as never);
    this.reactor.sfx(which === 'nv' ? 'nvOn' : 'thermalOn');
  }

  private publish(s: WorldState): void {
    useStore.getState().set({ snap: s, liveTick: this.cur.tick, logVersion: this.log.length + this.notes.length });
  }

  /** Queue a player command. Returns a rejection reason, or null if accepted. */
  command(cmd: Command): string | null {
    if (this.replay || this.finished) return 'replay';
    const err = validateCommand(this.cur, cmd);
    const st = useStore.getState();
    if (err) {
      st.toast(`${st.t('rejected')}：${err}`, 'warn');
      this.reactor.sfx('error');
      return err;
    }
    this.queue.push(cmd);
    this.reactor.sfx('click');
    if (st.viewTick !== null) this.viewAt(null);
    return null;
  }

  /**
   * Keyboard state while piloting. Silent (no click, no toast) and only queued when it changes;
   * a still-queued input is replaced, so a paused game never piles up commands.
   */
  pilotInput(input: PilotInput): void {
    if (this.replay || this.finished) return;
    const last = this.queue[this.queue.length - 1];
    let prev: PilotInput = this.cur.pilot.input;
    // taking or releasing a vehicle resets the input to neutral (see sim/pilot)
    for (const c of this.queue) prev = c.t === 'PILOT_INPUT' ? c.input : c.t === 'PILOT_TAKE' || c.t === 'PILOT_RELEASE' ? NEUTRAL : prev;
    const takeQueued = this.queue.some((c) => c.t === 'PILOT_TAKE');
    if (!this.cur.pilot.target && !takeQueued) return;
    if (prev.throttle === input.throttle && prev.steer === input.steer && prev.lift === input.lift && prev.boost === input.boost && prev.brake === input.brake) return;
    const cmd: Command = { t: 'PILOT_INPUT', input };
    if (last?.t === 'PILOT_INPUT') this.queue[this.queue.length - 1] = cmd;
    else this.queue.push(cmd);
    if (useStore.getState().viewTick !== null) this.viewAt(null);
  }

  /** Scrub to a tick (null = live). Rebuilt from checkpoints + recorded commands only. */
  viewAt(tick: number | null): void {
    const st = useStore.getState();
    if (tick === null || (!this.replay && tick >= this.cur.tick)) {
      this.viewState = null;
      st.set({ viewTick: null });
      this.publish(this.cur);
      return;
    }
    const s = this.stateAt(tick);
    this.viewState = s;
    st.set({ viewTick: s.tick, snap: s });
  }

  private stateAt(tick: number): WorldState {
    const t = Math.max(0, Math.min(tick, this.cur.tick));
    let best = 0;
    for (const k of this.checkpoints.keys()) if (k <= t && k > best) best = k;
    let s = this.checkpoints.get(best) as WorldState;
    while (s.tick < t && s.status === 'running') {
      s = step(s, this.commands.get(s.tick + 1) ?? []).state;
      if (s.tick % CHECKPOINT === 0) this.checkpoints.set(s.tick, s);
    }
    return s;
  }

  setReplayPlaying(p: boolean): void {
    this.replayPlaying = p;
  }

  get replayIsPlaying(): boolean {
    return this.replayPlaying;
  }

  /** Results-screen replay of a live game. */
  enterReview(): void {
    this.replayPlaying = false;
    this.viewAt(0);
  }

  reviewTick(dt: number): void {
    if (!this.replayPlaying) return;
    const st = useStore.getState();
    this.viewAcc += dt * st.speed;
    const n = Math.floor(this.viewAcc / TICK_MS);
    if (n <= 0) return;
    this.viewAcc -= n * TICK_MS;
    const next = (st.viewTick ?? 0) + n;
    if (next >= this.cur.tick) {
      this.replayPlaying = false;
      this.viewAt(this.replay ? this.cur.tick : null);
      return;
    }
    this.viewAt(next);
  }

  private replayTick(dt: number): void {
    const cur = this.replay as ReplayCursor;
    const file = this.replayFile as ReplayFile;
    const st = useStore.getState();
    if (st.replayProgress !== null) {
      advanceReplay(cur, file.finalTick || 1e9, 250);
      this.cur = cur.state;
      for (const [k, v] of cur.checkpoints) this.checkpoints.set(k, v);
      const done = cur.state.status !== 'running' || cur.state.tick >= file.finalTick;
      st.set({ replayProgress: done ? null : cur.state.tick / Math.max(1, file.finalTick), liveTick: cur.state.tick, logVersion: cur.log.length });
      if (done) {
        const ok = !file.finalHash || hashState(cur.state) === file.finalHash;
        st.toast(st.t(ok ? 'replayVerified' : 'replayMismatch'), ok ? 'ok' : 'danger');
        st.set({ result: { levelId: this.cfg.id, seed: this.seed, state: cur.state, newBest: false, fromReplay: true, verified: ok } });
        this.viewAt(0);
      }
      return;
    }
    this.reviewTick(dt);
  }

  exportReplay(): ReplayFile {
    return {
      format: REPLAY_FORMAT,
      version: REPLAY_VERSION,
      levelId: this.cfg.id,
      seed: this.seed,
      variant: this.variant,
      createdAt: new Date().toISOString(),
      finalTick: this.cur.tick,
      finalHash: hashState(this.cur),
      finalScore: this.cur.score.total,
      events: [...this.log.all()],
    };
  }

  /** Commands recovered from the log, used to verify replay integrity in tests. */
  recordedCommands(): Map<number, Command[]> {
    return commandsFromLog(this.log.all());
  }

  events(): readonly BlackBoxEvent[] {
    return this.log.all();
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.reactor.onFinish(this);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.nav.stop();
  }
}
