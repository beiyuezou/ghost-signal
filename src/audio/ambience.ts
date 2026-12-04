/** Ambient beds: wind, distant sirens, radio static, radar sweep tick, eerie music, drone hum (R15.1). */
import type { Drone, Vec3 } from '../sim/types';
import { audio, noiseBurst, noiseSource, tone, type Buses } from './synth';

interface Hum {
  osc: OscillatorNode;
  osc2: OscillatorNode;
  gain: GainNode;
  pan: PannerNode;
}

const MINOR = [0, 3, 5, 7, 10, 12, 15];

export class Ambience {
  private b: Buses | null = null;
  private nodes: AudioNode[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private hums = new Map<string, Hum>();
  private windGain: GainNode | null = null;
  private running = false;

  start(): void {
    this.b = audio();
    const b = this.b;
    if (!b || this.running) return;
    this.running = true;
    // wind: pink noise → band-pass with a slow LFO on frequency and gain
    const wind = noiseSource(b, true, true);
    const bp = b.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 400;
    bp.Q.value = 0.6;
    const wg = b.ctx.createGain();
    wg.gain.value = 0.12;
    const lfo = b.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoAmt = b.ctx.createGain();
    lfoAmt.gain.value = 260;
    lfo.connect(lfoAmt).connect(bp.frequency);
    wind.connect(bp).connect(wg).connect(b.sfx);
    wind.start();
    lfo.start();
    this.windGain = wg;
    this.nodes.push(wind, lfo);

    // music pad: detuned saws on a minor chord through a slow low-pass sweep
    const pad = b.ctx.createGain();
    pad.gain.value = 0.05;
    const lp = b.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const lfo2 = b.ctx.createOscillator();
    lfo2.frequency.value = 0.03;
    const lfo2Amt = b.ctx.createGain();
    lfo2Amt.gain.value = 260;
    lfo2.connect(lfo2Amt).connect(lp.frequency);
    lfo2.start();
    this.nodes.push(lfo2);
    for (const [f, det] of [[55, -7], [65.4, 5], [82.4, -3], [110, 9]] as const) {
      const o = b.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start();
      this.nodes.push(o);
    }
    lp.connect(pad).connect(b.music);

    // music box: sparse minor-pentatonic notes
    this.timers.push(
      setInterval(() => {
        if (!this.b || Math.random() < 0.35) return;
        const n = MINOR[Math.floor(Math.random() * MINOR.length)] as number;
        const f = 440 * Math.pow(2, (n - 9) / 12) * (Math.random() < 0.3 ? 2 : 1);
        tone(this.b, this.b.music, 'sine', f, this.b.ctx.currentTime, 0.07, 0.01, 2.2);
        tone(this.b, this.b.music, 'sine', f * 2.01, this.b.ctx.currentTime, 0.015, 0.01, 1.2);
      }, 1700),
    );
    // distant siren every ~25 s
    this.timers.push(setInterval(() => this.siren(), 25000));
    // radio static crackles
    this.timers.push(
      setInterval(() => {
        if (!this.b || Math.random() < 0.6) return;
        noiseBurst(this.b, this.b.sfx, this.b.ctx.currentTime, 0.03, 0.25 + Math.random() * 0.4, 'bandpass', 1800 + Math.random() * 1500, 3);
      }, 3000),
    );
    setTimeout(() => this.siren(), 4000);
  }

  private siren(): void {
    const b = this.b;
    if (!b) return;
    const t = b.ctx.currentTime;
    const o = b.ctx.createOscillator();
    o.type = 'sine';
    const g = b.ctx.createGain();
    const p = b.ctx.createStereoPanner();
    p.pan.value = Math.random() * 2 - 1;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.025, t + 1.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 7);
    for (let i = 0; i < 7; i++) {
      o.frequency.setValueAtTime(620, t + i);
      o.frequency.linearRampToValueAtTime(860, t + i + 0.5);
      o.frequency.linearRampToValueAtTime(620, t + i + 1);
    }
    const lp = b.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    o.connect(lp).connect(g).connect(p).connect(b.sfx);
    o.start(t);
    o.stop(t + 7.2);
  }

  /** Radar sweep tick: called by the UI when the sweep crosses north. */
  sweep(): void {
    const b = this.b;
    if (!b) return;
    tone(b, b.sfx, 'sine', 180, b.ctx.currentTime, 0.035, 0.01, 0.5, 120);
  }

  setWind(speed: number): void {
    if (this.b && this.windGain) this.windGain.gain.setTargetAtTime(0.06 + Math.min(0.2, speed * 0.02), this.b.ctx.currentTime, 1);
  }

  /** Update listener (camera) and per-drone hums; hum attenuates with distance via PannerNode. */
  update(listener: Vec3, forward: Vec3, drones: readonly Drone[]): void {
    const b = this.b;
    if (!b) return;
    const L = b.ctx.listener;
    const t = b.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(listener.x, t, 0.05);
      L.positionY.setTargetAtTime(listener.y, t, 0.05);
      L.positionZ.setTargetAtTime(listener.z, t, 0.05);
      L.forwardX.setTargetAtTime(forward.x, t, 0.05);
      L.forwardY.setTargetAtTime(forward.y, t, 0.05);
      L.forwardZ.setTargetAtTime(forward.z, t, 0.05);
    }
    const alive = new Set<string>();
    for (const d of drones) {
      const flying = d.state === 'EN_ROUTE' || d.state === 'ON_TASK' || d.state === 'RETURNING' || d.state === 'FAULT';
      if (!flying) continue;
      alive.add(d.id);
      let h = this.hums.get(d.id);
      if (!h) h = this.makeHum(b, d);
      h.pan.positionX.setTargetAtTime(d.pos.x, t, 0.05);
      h.pan.positionY.setTargetAtTime(d.pos.y, t, 0.05);
      h.pan.positionZ.setTargetAtTime(d.pos.z, t, 0.05);
      const base = d.kind === 'LIFTER' ? 70 : d.kind === 'COURIER' ? 95 : 130;
      h.osc.frequency.setTargetAtTime(base * (d.state === 'FAULT' ? 0.8 + Math.random() * 0.3 : 1), t, 0.1);
    }
    for (const [id, h] of this.hums) {
      if (alive.has(id)) continue;
      h.gain.gain.setTargetAtTime(0, t, 0.2);
      h.osc.stop(t + 1);
      h.osc2.stop(t + 1);
      this.hums.delete(id);
    }
  }

  private makeHum(b: Buses, d: Drone): Hum {
    const osc = b.ctx.createOscillator();
    osc.type = 'sawtooth';
    const osc2 = b.ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 31;
    const lp = b.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const gain = b.ctx.createGain();
    gain.gain.value = 0.05;
    const pan = b.ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = 25;
    pan.rolloffFactor = 1.6;
    const am = b.ctx.createGain();
    am.gain.value = 0.3;
    osc2.connect(am).connect(gain.gain);
    osc.connect(lp).connect(gain).connect(pan).connect(b.sfx);
    osc.start();
    osc2.start();
    const h = { osc, osc2, gain, pan };
    this.hums.set(d.id, h);
    return h;
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    for (const n of this.nodes) {
      try {
        (n as OscillatorNode).stop();
      } catch {
        /* already stopped */
      }
    }
    this.nodes = [];
    for (const h of this.hums.values()) {
      try {
        h.osc.stop();
        h.osc2.stop();
      } catch {
        /* noop */
      }
    }
    this.hums.clear();
    this.running = false;
  }
}
