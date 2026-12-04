/** Procedural sound effects + spoken prompts (R15.1). No audio files. */
import type { SfxName, VoiceKey } from '../game/reactions';
import type { Lang } from '../config/settings';
import { audio, noiseBurst, tone, type Buses } from './synth';

let lastPlayed: Partial<Record<SfxName, number>> = {};

function spatial(b: Buses, pos?: { x: number; y: number; z: number }): AudioNode {
  if (!pos) return b.sfx;
  const p = b.ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = 40;
  p.rolloffFactor = 1.2;
  p.positionX.value = pos.x;
  p.positionY.value = pos.y;
  p.positionZ.value = pos.z;
  p.connect(b.sfx);
  return p;
}

export function playSfx(name: SfxName, pos?: { x: number; y: number; z: number }): void {
  const b = audio();
  if (!b) return;
  const now = b.ctx.currentTime;
  const minGap: Partial<Record<SfxName, number>> = { click: 0.03, blip: 0.08, plan: 0.25, radio: 0.2, warning: 0.3, alarm: 0.4 };
  if ((lastPlayed[name] ?? -1) + (minGap[name] ?? 0.05) > now) return;
  lastPlayed[name] = now;
  const out = spatial(b, pos);
  const t = now + 0.005;
  switch (name) {
    case 'click':
      tone(b, out, 'square', 1800, t, 0.05, 0.002, 0.03);
      break;
    case 'error':
      tone(b, out, 'square', 180, t, 0.12, 0.005, 0.12);
      tone(b, out, 'square', 140, t + 0.12, 0.12, 0.005, 0.16);
      break;
    case 'blip':
      tone(b, out, 'sine', 1320, t, 0.18, 0.004, 0.35, 990);
      break;
    case 'confirm':
      tone(b, out, 'triangle', 660, t, 0.16, 0.01, 0.18);
      tone(b, out, 'triangle', 990, t + 0.1, 0.16, 0.01, 0.25);
      break;
    case 'ghost': {
      tone(b, out, 'sine', 880, t, 0.12, 0.3, 1.4, 220);
      tone(b, out, 'sine', 893, t, 0.08, 0.3, 1.4, 233);
      noiseBurst(b, out, t, 0.06, 1.2, 'bandpass', 2400, 8, true);
      break;
    }
    case 'rescue':
      [523, 659, 784, 1046].forEach((f, i) => tone(b, out, 'triangle', f, t + i * 0.09, 0.18, 0.01, 0.4));
      break;
    case 'alarm':
      for (let i = 0; i < 3; i++) {
        tone(b, out, 'square', 880, t + i * 0.26, 0.08, 0.005, 0.12);
        tone(b, out, 'square', 660, t + i * 0.26 + 0.13, 0.08, 0.005, 0.12);
      }
      break;
    case 'crash':
      noiseBurst(b, out, t, 0.5, 0.9, 'lowpass', 900, 0.7);
      tone(b, out, 'sawtooth', 220, t, 0.15, 0.01, 0.8, 40);
      break;
    case 'rumble':
      noiseBurst(b, out, t, 0.6, 2.6, 'lowpass', 140, 0.5, true);
      tone(b, out, 'sine', 42, t, 0.5, 0.2, 2.4, 28);
      break;
    case 'collapse':
      noiseBurst(b, out, t, 0.55, 1.8, 'lowpass', 500, 0.6);
      noiseBurst(b, out, t + 0.15, 0.3, 1.2, 'bandpass', 1400, 1.5);
      break;
    case 'warning':
      tone(b, out, 'triangle', 520, t, 0.1, 0.01, 0.15);
      tone(b, out, 'triangle', 520, t + 0.22, 0.1, 0.01, 0.15);
      break;
    case 'radio':
      noiseBurst(b, out, t, 0.08, 0.12, 'bandpass', 2200, 2);
      tone(b, out, 'square', 1200, t + 0.12, 0.04, 0.003, 0.06);
      break;
    case 'plan':
      tone(b, out, 'sine', 740, t, 0.06, 0.005, 0.1);
      break;
    case 'nvOn':
      tone(b, out, 'sine', 300, t, 0.08, 0.02, 0.5, 4200);
      break;
    case 'thermalOn':
      tone(b, out, 'sawtooth', 120, t, 0.06, 0.02, 0.4, 600);
      noiseBurst(b, out, t, 0.04, 0.3, 'highpass', 3000);
      break;
    case 'scan':
      tone(b, out, 'sine', 200, t, 0.1, 0.01, 0.6, 1600);
      break;
  }
}

const VOICE: Record<Lang, Record<VoiceKey, string>> = {
  zh: {
    newSignal: '新的求救信号',
    ghost: '幽灵信号',
    rescue: '已救出',
    droneLost: '无人机坠毁',
    fault: '无人机故障',
    aftershock: '余震',
    confirmed: '信号已确认',
  },
  en: {
    newSignal: 'New S O S signal',
    ghost: 'Ghost signal',
    rescue: 'Survivor extracted',
    droneLost: 'Drone down',
    fault: 'Drone fault',
    aftershock: 'Aftershock',
    confirmed: 'Signal confirmed',
  },
};

let lastVoice = 0;
export function speak(key: VoiceKey, lang: Lang, volume: number): void {
  if (volume <= 0 || typeof speechSynthesis === 'undefined') return;
  const now = performance.now();
  if (now - lastVoice < 2500 && key !== 'droneLost') return;
  lastVoice = now;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(VOICE[lang][key]);
    u.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
    u.volume = volume * (document.hasFocus() ? 1 : 0.3);
    u.rate = 1.1;
    u.pitch = 0.7;
    speechSynthesis.speak(u);
  } catch {
    /* speech unavailable */
  }
}

export function _resetSfxForTests(): void {
  lastPlayed = {};
}
