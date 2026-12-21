/** Colours for UI drawn on canvas (radar). CSS colours live in styles.css / theme-seoul.css. */
import type { Theme } from '../config/settings';

export interface RadarPalette {
  bg: string;
  ring: string;
  outline: string;
  sweep: string; // "r,g,b"
  beam: string;
  confirmed: string;
  ghost: string;
  detected: string;
  stale: string;
  drone: string;
  fault: string;
  base: string;
  fire: string; // "r,g,b"
  glow: number; // blip shadow blur in CSS px
}

export const RADAR: Record<Theme, RadarPalette> = {
  crt: {
    bg: '#010702', ring: 'rgba(57,255,106,0.22)', outline: 'rgba(57,255,106,0.12)', sweep: '57,255,106', beam: 'rgba(160,255,190,0.95)',
    confirmed: '#39ff6a', ghost: '#7ff6ff', detected: '#ffb000', stale: 'rgba(150,150,150,0.7)', drone: '#d8ffe2', fault: '#ffb000', base: '#39ff6a', fire: '255,70,30', glow: 14,
  },
  seoul: {
    bg: '#f4f6fa', ring: 'rgba(25,31,40,0.08)', outline: 'rgba(49,130,246,0.25)', sweep: '49,130,246', beam: 'rgba(49,130,246,0.9)',
    confirmed: '#12b886', ghost: '#8b5cf6', detected: '#ff8a00', stale: 'rgba(139,149,161,0.7)', drone: '#191f28', fault: '#ff8a00', base: '#3182f6', fire: '240,68,82', glow: 0,
  },
};
