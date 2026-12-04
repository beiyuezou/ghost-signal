/** Web Audio core: context, buses (music / sfx / voice), noise sources, envelope helpers (R15). */

export interface Buses {
  ctx: AudioContext;
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
  voice: GainNode;
  noise: AudioBuffer;
  pink: AudioBuffer;
}

let buses: Buses | null = null;
let focusGain = 1;
const masterLevel = 0.9;

export function audio(): Buses | null {
  return buses;
}

/** Must be called from a user gesture. Safe to call repeatedly. */
export function initAudio(): Buses | null {
  if (buses) {
    if (buses.ctx.state === 'suspended') void buses.ctx.resume();
    return buses;
  }
  const Ctor: typeof AudioContext | undefined =
    typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
  if (!Ctor) return null;
  const ctx = new Ctor();
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);
  const mk = () => {
    const g = ctx.createGain();
    g.connect(master);
    return g;
  };
  buses = { ctx, master, music: mk(), sfx: mk(), voice: mk(), noise: makeNoise(ctx, false), pink: makeNoise(ctx, true) };
  applyMaster();
  const onVis = () => {
    focusGain = document.hidden || !document.hasFocus() ? 0.25 : 1;
    applyMaster();
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('blur', onVis);
  window.addEventListener('focus', onVis);
  return buses;
}

function applyMaster(): void {
  if (!buses) return;
  buses.master.gain.setTargetAtTime(masterLevel * focusGain, buses.ctx.currentTime, 0.2);
}

export function setVolumes(music: number, sfx: number, voice: number): void {
  if (!buses) return;
  const t = buses.ctx.currentTime;
  buses.music.gain.setTargetAtTime(music * 0.5, t, 0.1);
  buses.sfx.gain.setTargetAtTime(sfx, t, 0.05);
  buses.voice.gain.setTargetAtTime(voice, t, 0.05);
}

function makeNoise(ctx: AudioContext, pink: boolean): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (pink) {
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    } else d[i] = w;
  }
  return buf;
}

export function noiseSource(b: Buses, pink = false, loop = false): AudioBufferSourceNode {
  const src = b.ctx.createBufferSource();
  src.buffer = pink ? b.pink : b.noise;
  src.loop = loop;
  return src;
}

/** Attack/decay envelope on a gain node. */
export function env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

export function tone(b: Buses, out: AudioNode, type: OscillatorType, freq: number, t: number, peak: number, attack: number, decay: number, endFreq?: number): void {
  const o = b.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + attack + decay);
  const g = b.ctx.createGain();
  env(g, t, peak, attack, decay);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + attack + decay + 0.05);
}

export function noiseBurst(b: Buses, out: AudioNode, t: number, peak: number, dur: number, filter: BiquadFilterType, freq: number, q = 1, pink = false): void {
  const src = noiseSource(b, pink);
  const f = b.ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = b.ctx.createGain();
  env(g, t, peak, 0.005, dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random());
  src.stop(t + dur + 0.1);
}
