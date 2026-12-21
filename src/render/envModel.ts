/**
 * Environment model (time of day + season → sun, palette, weather). Pure numbers only, so it is
 * unit-testable without WebGL. Purely visual: it never feeds back into the simulation.
 */

import type { Season, TimeSetting } from '../config/settings';

export type { Season, TimeSetting };
export type Weather = 'none' | 'petals' | 'fireflies' | 'leaves' | 'snow';

export const TIMES: readonly TimeSetting[] = ['auto', 'dawn', 'day', 'dusk', 'night'];
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export interface ScenicPreset {
  id: string;
  time: TimeSetting;
  season: Season;
  zh: string;
  en: string;
}

/** "美景" presets: curated time + season combinations. */
export const PRESETS: readonly ScenicPreset[] = [
  { id: 'halloween', time: 'auto', season: 'autumn', zh: '万圣夜（随时钟到黎明）', en: 'Halloween night (clock to dawn)' },
  { id: 'sakura', time: 'day', season: 'spring', zh: '春日樱花', en: 'Cherry blossom day' },
  { id: 'summerNoon', time: 'day', season: 'summer', zh: '盛夏晴空', en: 'Summer sky' },
  { id: 'fireflies', time: 'night', season: 'summer', zh: '夏夜萤火', en: 'Firefly night' },
  { id: 'autumnDusk', time: 'dusk', season: 'autumn', zh: '秋日黄昏', en: 'Autumn dusk' },
  { id: 'snowDay', time: 'day', season: 'winter', zh: '冬日初雪', en: 'First snow' },
  { id: 'snowNight', time: 'night', season: 'winter', zh: '雪夜', en: 'Snowy night' },
];

export interface EnvState {
  hour: number; // 0..24
  season: Season;
  /** sun elevation in degrees (negative below the horizon) */
  sunElevation: number;
  /** sun azimuth in radians, measured in the xz plane (0 = +x / east) */
  sunAzimuth: number;
  /** 0 = deep night, 1 = full day */
  day: number;
  /** 0..1, strongest close to sunrise / sunset */
  golden: number;
  snow: number; // 0..1 ground / roof snow cover
  weather: Weather;
  cloudCoverage: number;
  palette: Palette;
}

export interface Palette {
  grass: number;
  park: number;
  foliage: readonly number[];
  sunColor: number;
  sunIntensity: number;
  moonIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fog: number;
  fogDensity: number;
  exposure: number;
  windowGlow: number;
  envIntensity: number;
  bloom: number;
  ice: number;
}

interface SeasonSpec {
  rise: number;
  set: number;
  maxElev: number;
  grass: number;
  park: number;
  foliage: readonly number[];
  snow: number;
  clouds: number;
  dayWeather: Weather;
  nightWeather: Weather;
}

const SPEC: Record<Season, SeasonSpec> = {
  spring: { rise: 6.0, set: 18.4, maxElev: 55, grass: 0x6c9a45, park: 0x7fae52, foliage: [0xf6b8cb, 0xf9d3df, 0xfff0f4, 0xe995b0, 0x8cc36a], snow: 0, clouds: 0.35, dayWeather: 'petals', nightWeather: 'petals' },
  summer: { rise: 5.1, set: 19.4, maxElev: 72, grass: 0x5e9238, park: 0x66a040, foliage: [0x3d8434, 0x4c973d, 0x2f6b2a, 0x5aa646], snow: 0, clouds: 0.25, dayWeather: 'none', nightWeather: 'fireflies' },
  autumn: { rise: 6.3, set: 17.6, maxElev: 42, grass: 0x8a7f3e, park: 0x9c8a3a, foliage: [0xd8612a, 0xe9a03a, 0xb63c1e, 0xcf8a2a, 0xf2c14e], snow: 0, clouds: 0.45, dayWeather: 'leaves', nightWeather: 'leaves' },
  winter: { rise: 7.2, set: 16.8, maxElev: 28, grass: 0xe9eef3, park: 0xf1f4f8, foliage: [], snow: 1, clouds: 0.55, dayWeather: 'snow', nightWeather: 'snow' },
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function lerpColor(a: number, b: number, t: number): number {
  const k = clamp01(t);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return (Math.round(ar + (br - ar) * k) << 16) | (Math.round(ag + (bg - ag) * k) << 8) | Math.round(ab + (bb - ab) * k);
}

/** Hour shown for a fixed time setting in a season. */
export function presetHour(time: Exclude<TimeSetting, 'auto'>, season: Season): number {
  const s = SPEC[season];
  if (time === 'dawn') return s.rise + 0.45;
  if (time === 'dusk') return s.set - 0.5;
  // mid-morning, not noon: a lower sun gives facades a lit side and a shadow side
  if (time === 'day') return s.rise + (s.set - s.rise) * 0.24;
  return 23.2;
}

/** In auto mode the scene follows the game clock (00:00 → 06:00, so the last minutes reach dawn). */
export function resolveHour(time: TimeSetting, season: Season, clockHour: number): number {
  if (time !== 'auto') return presetHour(time, season);
  // the drill ends at 06:00; bend the last two hours so 06:00 lands just after sunrise in every
  // season (winter sunrise is after 06:00, summer sunrise is before it)
  const shift = SPEC[season].rise + 0.6 - 6;
  return (((clockHour + shift * smooth(4, 6, clockHour)) % 24) + 24) % 24;
}

export function sunElevation(hour: number, season: Season): number {
  const s = SPEC[season];
  const len = s.set - s.rise;
  const t = (hour - s.rise) / len; // 0 at sunrise, 1 at sunset
  if (t >= 0 && t <= 1) return s.maxElev * Math.sin(Math.PI * t);
  // below the horizon: dips to −30° at local midnight
  const night = 24 - len;
  const u = (((hour - s.set) % 24) + 24) % 24 / night;
  return -30 * Math.sin(Math.PI * u);
}

export function resolveEnv(time: TimeSetting, season: Season, clockHour: number): EnvState {
  const s = SPEC[season];
  const hour = resolveHour(time, season, clockHour);
  const elev = sunElevation(hour, season);
  const day = smooth(-7, 10, elev);
  const golden = smooth(-6, 2, elev) * (1 - smooth(4, 22, elev));
  const morning = hour < 12;
  const sunAzimuth = Math.PI * ((hour - s.rise) / (s.set - s.rise)) * 0.9 + (morning ? 0 : 0) - Math.PI * 0.05;

  // the Preetham horizon is pale; the fog has to meet it or the horizon shows a seam
  // refs/sakura: spring haze reads faintly pink-lilac, not the clean blue of summer.
  const noonFog = season === 'winter' ? 0xdde3ea : season === 'spring' ? 0xe6dae2 : 0xd2dfec;
  // refs/dusk: the horizon fades to a pale peach-lilac, not to orange-brown
  const goldenFog = season === 'winter' ? 0xd9c3c4 : season === 'spring' ? 0xeac2c6 : 0xe6bfa0;
  const nightFog = season === 'winter' ? 0x1a2236 : 0x121628;
  const fog = lerpColor(lerpColor(nightFog, goldenFog, smooth(-8, 0, elev)), noonFog, smooth(3, 25, elev));

  const sunColor = lerpColor(0xff8a4a, 0xfff3e2, smooth(2, 30, elev));
  const palette: Palette = {
    grass: lerpColor(lerpColor(s.grass, 0x1b2230, 0.25), s.grass, day),
    park: s.park,
    foliage: s.foliage,
    sunColor,
    // one clear sun: direct light carries the form, the sky fill stays low so shadows keep a blue tint
    sunIntensity: 3.1 * smooth(-3, 6, elev),
    moonIntensity: 1.0 * (1 - day),
    hemiSky: lerpColor(0x3a4c8c, season === 'winter' ? 0xb4c8e6 : 0x9cbcec, day),
    hemiGround: lerpColor(0x1c1a22, season === 'winter' ? 0xa8b0bc : 0x5c5a44, day),
    hemiIntensity: 1.05 - 0.25 * day,
    fog,
    fogDensity: (season === 'winter' ? 0.0013 : 0.00095) * (1 - 0.3 * day) + golden * 0.0002 + (1 - day) * 0.0006,
    exposure: 1.15 - 0.45 * day + golden * 0.1,
    windowGlow: 1 - 0.95 * smooth(-4, 8, elev),
    // the Preetham sky is HDR (≈10× display white): bake it in at a small fraction
    envIntensity: 0.015 + 0.07 * day,
    bloom: 0.08 + 0.5 * (1 - day) + golden * 0.15,
    ice: season === 'winter' ? 0.7 : 0,
  };
  return {
    hour,
    season,
    sunElevation: elev,
    sunAzimuth,
    day,
    golden,
    snow: s.snow,
    weather: day > 0.5 ? s.dayWeather : s.nightWeather,
    cloudCoverage: s.clouds,
    palette,
  };
}

/** Cache key: environment changes this coarse trigger expensive rebuilds (env map, textures). */
export function envKey(e: EnvState): string {
  return `${e.season}|${Math.round(e.hour * 4) / 4}`;
}

export function matchPreset(time: TimeSetting, season: Season): ScenicPreset | undefined {
  return PRESETS.find((p) => p.time === time && p.season === season);
}

export function nextOf<T>(list: readonly T[], cur: T): T {
  const i = list.indexOf(cur);
  return list[(i + 1) % list.length] as T;
}
