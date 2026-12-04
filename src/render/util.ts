import * as THREE from 'three';

/** Deterministic visual hash in [0,1) (rendering only, never used by the sim). */
export function hash01(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function lerpV(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, t: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
}

export const LAYER_MAIN = 0;
export const LAYER_HEAT = 2;
export const LAYER_PICK = 3;

export const KIND_COLOR: Record<string, number> = { SCOUT: 0x39ff6a, COURIER: 0xf2f5ff, LIFTER: 0xc38bff };
export const KIND_GLYPH: Record<string, string> = { SCOUT: '▲', COURIER: '■', LIFTER: '◆' };
export const STATE_COLOR: Record<string, number> = { DETECTED: 0xffb000, CONFIRMED: 0x39ff6a, GHOST: 0x7ff6ff, RESOLVED: 0x39ff6a, EXPIRED: 0xff3b30 };

export function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}
