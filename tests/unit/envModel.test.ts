import { describe, expect, it } from 'vitest';
import { defaultSettings, sanitizeSettings } from '../../src/config/settings';
import { envKey, lerpColor, matchPreset, nextOf, presetHour, PRESETS, resolveEnv, resolveHour, SEASONS, sunElevation, TIMES } from '../../src/render/envModel';

describe('envModel', () => {
  it('sun is above the horizon by day and below at night in every season', () => {
    for (const s of SEASONS) {
      expect(sunElevation(presetHour('day', s), s)).toBeGreaterThan(15);
      expect(sunElevation(presetHour('night', s), s)).toBeLessThan(-10);
      const dawn = sunElevation(presetHour('dawn', s), s);
      const dusk = sunElevation(presetHour('dusk', s), s);
      expect(dawn).toBeGreaterThan(0);
      expect(dawn).toBeLessThan(15);
      expect(dusk).toBeGreaterThan(0);
      expect(dusk).toBeLessThan(15);
    }
  });

  it('winter sun stays lower than summer sun', () => {
    expect(sunElevation(presetHour('day', 'winter'), 'winter')).toBeLessThan(sunElevation(presetHour('day', 'summer'), 'summer'));
  });

  it('day factor, window glow and weather follow the time of day', () => {
    for (const s of SEASONS) {
      const day = resolveEnv('day', s, 0);
      const night = resolveEnv('night', s, 0);
      expect(day.day).toBeGreaterThan(0.9);
      expect(night.day).toBeLessThan(0.1);
      expect(night.palette.windowGlow).toBeGreaterThan(day.palette.windowGlow);
      expect(night.palette.moonIntensity).toBeGreaterThan(day.palette.moonIntensity);
      expect(day.palette.sunIntensity).toBeGreaterThan(night.palette.sunIntensity);
    }
    expect(resolveEnv('day', 'winter', 0).weather).toBe('snow');
    expect(resolveEnv('day', 'spring', 0).weather).toBe('petals');
    expect(resolveEnv('dusk', 'autumn', 0).golden).toBeGreaterThan(0.3);
  });

  it('auto mode follows the game clock and reaches dawn before 06:00', () => {
    for (const s of SEASONS) {
      expect(resolveHour('auto', s, 0)).toBeCloseTo(0, 5);
      expect(resolveEnv('auto', s, 1).day).toBeLessThan(0.1);
      const end = sunElevation(resolveHour('auto', s, 6), s);
      expect(end).toBeGreaterThan(1);
      expect(end).toBeLessThan(12);
      // the bend never runs the clock backwards
      for (let h = 0; h < 6; h += 0.05) expect(resolveHour('auto', s, h + 0.05)).toBeGreaterThan(resolveHour('auto', s, h));
    }
  });

  it('every palette value is finite and in range', () => {
    for (const t of TIMES) {
      for (const s of SEASONS) {
        for (const h of [0, 2, 4, 5.5]) {
          const e = resolveEnv(t, s, h);
          for (const [k, v] of Object.entries(e.palette)) {
            if (typeof v === 'number') {
              expect(Number.isFinite(v), `${t}/${s}/${k}`).toBe(true);
              expect(v).toBeGreaterThanOrEqual(0);
            }
          }
          expect(e.palette.fog).toBeLessThanOrEqual(0xffffff);
          expect(e.palette.exposure).toBeGreaterThan(0.3);
        }
      }
    }
  });

  it('presets are unique, valid and found by matchPreset', () => {
    const ids = new Set(PRESETS.map((p) => p.id));
    expect(ids.size).toBe(PRESETS.length);
    const combos = new Set(PRESETS.map((p) => `${p.time}|${p.season}`));
    expect(combos.size).toBe(PRESETS.length);
    for (const p of PRESETS) {
      expect(TIMES).toContain(p.time);
      expect(SEASONS).toContain(p.season);
      expect(matchPreset(p.time, p.season)?.id).toBe(p.id);
    }
    expect(PRESETS.find((p) => p.id === 'sakura')).toMatchObject({ time: 'day', season: 'spring' });
    expect(PRESETS.find((p) => p.id === 'halloween')).toMatchObject({ time: 'auto', season: 'autumn' });
  });

  it('helpers: lerpColor, nextOf, envKey', () => {
    expect(lerpColor(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(lerpColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(lerpColor(0x000000, 0xffffff, 2)).toBe(0xffffff);
    expect(nextOf(TIMES, 'night')).toBe('auto');
    expect(nextOf(SEASONS, 'spring')).toBe('summer');
    expect(envKey(resolveEnv('day', 'summer', 0))).not.toBe(envKey(resolveEnv('night', 'summer', 0)));
  });
});

describe('settings v2', () => {
  it('defaults: auto time, autumn, CRT off', () => {
    const d = defaultSettings();
    expect(d.schemaVersion).toBe(2);
    expect(d.timeOfDay).toBe('auto');
    expect(d.season).toBe('autumn');
    expect(d.crtOverlay).toBe(false);
  });

  it('migrates v1: CRT reset, new env fields filled in', () => {
    const s = sanitizeSettings({ schemaVersion: 1, crtOverlay: true, quality: 'low' });
    expect(s.schemaVersion).toBe(2);
    expect(s.crtOverlay).toBe(false);
    expect(s.quality).toBe('low');
    expect(s.timeOfDay).toBe('auto');
    expect(s.season).toBe('autumn');
  });

  it('theme: Seoul by default, CRT kept when saved, junk rejected', () => {
    expect(defaultSettings().theme).toBe('seoul');
    expect(sanitizeSettings({ schemaVersion: 2 }).theme).toBe('seoul');
    expect(sanitizeSettings({ schemaVersion: 2, theme: 'crt' }).theme).toBe('crt');
    expect(sanitizeSettings({ schemaVersion: 2, theme: 'vaporwave' }).theme).toBe('seoul');
  });

  it('keeps valid v2 values and rejects junk', () => {
    expect(sanitizeSettings({ schemaVersion: 2, crtOverlay: true, timeOfDay: 'dusk', season: 'winter' })).toMatchObject({ crtOverlay: true, timeOfDay: 'dusk', season: 'winter' });
    expect(sanitizeSettings({ schemaVersion: 2, timeOfDay: 'noon', season: 'monsoon' })).toMatchObject({ timeOfDay: 'auto', season: 'autumn' });
  });
});
