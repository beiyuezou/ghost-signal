/**
 * Instanced buildings with physically based facades (R7.1, R16.1): floor ledges, glass windows that
 * reflect the environment map by day and glow at night, roof snow, collapse-warning bands, plus
 * instanced rooftop equipment and rubble.
 */
import * as THREE from 'three';
import { solidHeight } from '../sim/world/cityGen';
import type { Building, Damage, WorldState } from '../sim/types';
import type { EnvState } from './envModel';
import { hash01 } from './util';

/** Facade palettes per material: realistic plaster / brick / curtain-wall / timber tones. */
const PALETTE: Record<Building['material'], number[]> = {
  CONCRETE: [0xc9c3b8, 0xb8b2a6, 0xd6d0c4, 0xa9a59d, 0xe1dccf],
  BRICK: [0x9c5a44, 0xb06b4f, 0x8a4a3a, 0xc08060, 0xa76a52],
  GLASS: [0x6f8796, 0x5c7584, 0x8aa1ae, 0x7a8f9b],
  WOOD: [0xb89a74, 0xa3825d, 0xcbb08a, 0x8f6f4f],
};

export interface CityMeshes {
  group: THREE.Group;
  update(s: WorldState, dt: number, time: number): void;
  setFlash(on: boolean): void;
  setEnv(e: EnvState): void;
  buildingTop(idx: number): number;
}

function makeFacadeMaterial(uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aLook; attribute float aWarn; attribute float aDamage; attribute float aGlass;
        varying vec3 vWPos; varying vec3 vObjN; varying float vLook; varying float vWarn; varying float vDamage; varying float vGlass;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gsW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gsW = instanceMatrix * gsW;
        #endif
        vWPos = (modelMatrix * gsW).xyz; vObjN = normal; vLook = aLook; vWarn = aWarn; vDamage = aDamage; vGlass = aGlass;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform float uFlash; uniform float uGlow; uniform float uSnow; uniform vec3 uRoofSnow; uniform float uDay; uniform vec3 uSkyTint;
        varying vec3 vWPos; varying vec3 vObjN; varying float vLook; varying float vWarn; varying float vDamage; varying float vGlass;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gsWin; float gsRoof; float gsLit; float gsLedge;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 an = abs(vObjN);
        gsRoof = step(0.5, an.y);
        float u = mix(vWPos.x, vWPos.z, step(0.5, an.x));
        // window grid: glass towers get tall ribbon windows, others punched windows
        vec2 cellSize = mix(vec2(2.4, 3.0), vec2(1.6, 3.0), vGlass);
        vec2 g = vec2(u / cellSize.x, vWPos.y / cellSize.y);
        vec2 cell = floor(g); vec2 f = fract(g);
        vec2 fw = fwidth(g);
        float aa = 1.0 - smoothstep(0.3, 0.7, max(fw.x, fw.y));
        float wx = mix(smoothstep(0.18, 0.2, f.x) * (1.0 - smoothstep(0.8, 0.82, f.x)), smoothstep(0.04, 0.06, f.x) * (1.0 - smoothstep(0.94, 0.96, f.x)), vGlass);
        float wy = smoothstep(0.26, 0.28, f.y) * (1.0 - smoothstep(0.8, 0.82, f.y));
        gsWin = wx * wy * (1.0 - gsRoof) * step(2.6, vWPos.y) * mix(0.45, 1.0, aa) * (1.0 - vDamage * 0.85);
        // ground floor plinth and per-floor ledges
        gsLedge = (1.0 - gsRoof) * (step(f.y, 0.07) + step(vWPos.y, 2.6) * 0.6);
        float hh = h21(cell + vLook * 97.0 + an.x * 13.0);
        // blackout: only candles / flashlights / generators — about one window in ten
        gsLit = step(0.9, hh) * (1.0 - vDamage);
        // facade weathering and dirt towards the ground
        float grime = h21(floor(vWPos.xz * 0.7) + floor(vWPos.y * 0.35));
        diffuseColor.rgb *= 0.9 + 0.12 * grime;
        diffuseColor.rgb *= mix(1.0, 0.78, smoothstep(6.0, 0.0, vWPos.y) * (1.0 - gsRoof));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72, gsLedge);
        vec3 glassNight = mix(vec3(0.07, 0.09, 0.11), vec3(0.1, 0.16, 0.2), vGlass);
        // daylight: glass picks up the sky, brighter towards the top of the building
        vec3 glassDay = uSkyTint * mix(0.32, 0.55, vGlass) * (0.8 + 0.25 * h21(cell * 1.7));
        vec3 glassTint = mix(glassNight, glassDay, uDay);
        diffuseColor.rgb = mix(diffuseColor.rgb, glassTint, gsWin);
        // roofs: tar / gravel, snow in winter
        float gravel = h21(floor(vWPos.xz * 3.0));
        vec3 roofCol = mix(vec3(0.22, 0.22, 0.23), vec3(0.3, 0.29, 0.28), gravel);
        diffuseColor.rgb = mix(diffuseColor.rgb, roofCol, gsRoof * (1.0 - vDamage));
        diffuseColor.rgb = mix(diffuseColor.rgb, uRoofSnow, gsRoof * uSnow * (0.85 + 0.15 * gravel));
        // ledge snow on facades in winter
        diffuseColor.rgb = mix(diffuseColor.rgb, uRoofSnow, uSnow * (1.0 - gsRoof) * step(f.y, 0.05) * 0.8);
        // rubble look for damaged volumes
        float grit = h21(floor(vWPos.xz * 2.0) + floor(vWPos.y * 2.0));
        diffuseColor.rgb *= mix(1.0, 0.5 + 0.55 * grit, vDamage);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.06, gsWin);
        roughnessFactor = mix(roughnessFactor, 0.95, gsRoof * (1.0 - uSnow));
        roughnessFactor = mix(roughnessFactor, 0.55, gsRoof * uSnow);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.85, gsWin * (0.6 + 0.4 * vGlass));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float flick = 0.85 + 0.15 * sin(uTime * (1.5 + h21(cell) * 5.0) + h21(cell) * 60.0);
        float hue = h21(cell + 7.3);
        vec3 warm = hue > 0.85 ? vec3(0.62, 0.78, 1.0) : hue > 0.55 ? vec3(1.0, 0.78, 0.48) : vec3(1.0, 0.62, 0.3);
        // interior depth: brighter at the top of each window
        float interior = 0.55 + 0.45 * smoothstep(0.28, 0.8, fract(vWPos.y / 3.0));
        totalEmissiveRadiance += gsWin * gsLit * warm * flick * interior * 2.2 * uGlow;
        float pulse = mix(1.0, 0.5 + 0.5 * sin(uTime * 9.0), uFlash);
        float band = 0.35 + 0.65 * step(0.85, fract(vWPos.y / 3.0));
        totalEmissiveRadiance += vec3(1.0, 0.62, 0.0) * vWarn * pulse * band * 1.1;`,
      );
  };
  return mat;
}

export function createCity(s: WorldState): CityMeshes {
  const group = new THREE.Group();
  const bs = s.city.buildings;
  const n = bs.length;

  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const look = new Float32Array(n);
  const warn = new Float32Array(n);
  const dmg = new Float32Array(n);
  const glass = new Float32Array(n);
  box.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 1));
  box.setAttribute('aWarn', new THREE.InstancedBufferAttribute(warn, 1));
  box.setAttribute('aDamage', new THREE.InstancedBufferAttribute(dmg, 1));
  box.setAttribute('aGlass', new THREE.InstancedBufferAttribute(glass, 1));

  const uniforms = {
    uTime: { value: 0 },
    uFlash: { value: 1 },
    uGlow: { value: 1 },
    uSnow: { value: 0 },
    uRoofSnow: { value: new THREE.Color(0xf4f7fb) },
    uDay: { value: 0 },
    uSkyTint: { value: new THREE.Color(0x9fb8d6) },
  };
  const mesh = new THREE.InstancedMesh(box, makeFacadeMaterial(uniforms), n);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const color = new THREE.Color();
  const heights = new Float32Array(n);
  const target = new Float32Array(n);
  const m4 = new THREE.Matrix4();
  for (const b of bs) {
    look[b.idx] = b.look;
    glass[b.idx] = b.material === 'GLASS' ? 1 : 0;
    const d = s.buildingDamage[b.idx] as Damage;
    dmg[b.idx] = d === 2 ? 1 : d === 1 ? 0.35 : 0;
    heights[b.idx] = target[b.idx] = solidHeight(b, d);
    const pal = PALETTE[b.material];
    color.setHex(pal[Math.floor(b.look * pal.length) % pal.length] as number);
    color.offsetHSL(0, 0, (hash01(b.idx * 3.1) - 0.5) * 0.06);
    mesh.setColorAt(b.idx, color);
  }
  const writeMatrix = (b: Building) => {
    m4.makeScale(b.w, Math.max(0.1, heights[b.idx] as number), b.d);
    m4.setPosition(b.x + b.w / 2, 0, b.z + b.d / 2);
    mesh.setMatrixAt(b.idx, m4);
  };
  bs.forEach(writeMatrix);
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);

  // rooftop equipment: AC units, water tanks, parapet caps (one instanced mesh)
  const PER_ROOF = 3;
  const roofGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.6, metalness: 0.4 });
  const roofs = new THREE.InstancedMesh(roofGeo, roofMat, n * PER_ROOF);
  roofs.castShadow = true;
  roofs.receiveShadow = true;
  const rebuildRoofs = () => {
    let k = 0;
    for (const b of bs) {
      if ((dmg[b.idx] as number) > 0.5 || b.w < 3) continue;
      const top = heights[b.idx] as number;
      for (let i = 0; i < PER_ROOF; i++) {
        const r = (j: number) => hash01(b.idx * 57 + i * 13 + j);
        if (r(0) < 0.35) continue;
        const sx = 0.6 + r(1) * 1.4;
        const sy = 0.5 + r(2) * (b.floors > 12 ? 2.2 : 0.9);
        m4.makeScale(sx, sy, 0.6 + r(3) * 1.2).setPosition(b.x + 0.8 + r(4) * (b.w - 1.6), top, b.z + 0.8 + r(5) * (b.d - 1.6));
        roofs.setMatrixAt(k, m4);
        color.setHSL(0.58, 0.05, 0.42 + r(6) * 0.25);
        roofs.setColorAt(k, color);
        k++;
      }
    }
    roofs.count = k;
    roofs.instanceMatrix.needsUpdate = true;
    if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
  };
  rebuildRoofs();
  group.add(roofs);

  // rubble pieces
  const MAX_DEBRIS = n * 14;
  const debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.6, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), MAX_DEBRIS);
  debris.castShadow = true;
  debris.receiveShadow = true;
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const rebuildDebris = (dmgs: readonly Damage[]) => {
    let k = 0;
    for (const b of bs) {
      const d = dmgs[b.idx] as Damage;
      if (d === 0) continue;
      const count = d === 2 ? 14 : 6;
      const pile = solidHeight(b, d);
      const pal = PALETTE[b.material];
      for (let i = 0; i < count && k < MAX_DEBRIS; i++) {
        const r = (j: number) => hash01(b.idx * 131 + i * 17 + j);
        const onTop = d === 2;
        const px = b.x - 1 + r(1) * (b.w + 2);
        const pz = b.z - 1 + r(2) * (b.d + 2);
        const inside = px > b.x && px < b.x + b.w && pz > b.z && pz < b.z + b.d;
        const py = onTop && inside ? pile * (0.8 + r(3) * 0.3) : r(3) * 1.2;
        const size = 1 + r(4) * (onTop ? 3 : 2);
        e.set(r(5) * 3, r(6) * 3, r(7) * 3);
        q.setFromEuler(e);
        pos.set(px, py, pz);
        scl.set(size, size * (0.35 + r(8) * 0.5), size * (0.6 + r(9) * 0.6));
        m4.compose(pos, q, scl);
        debris.setMatrixAt(k, m4);
        color.setHex(pal[Math.floor(r(10) * pal.length)] as number).multiplyScalar(0.55 + r(11) * 0.3);
        debris.setColorAt(k, color);
        k++;
      }
    }
    debris.count = k;
    debris.instanceMatrix.needsUpdate = true;
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
  };
  rebuildDebris(s.buildingDamage);
  group.add(debris);

  let lastDamage = s.buildingDamage;
  let lastHazards = '';
  return {
    group,
    buildingTop: (idx) => heights[idx] as number,
    setFlash: (on) => {
      uniforms.uFlash.value = on ? 1 : 0;
    },
    setEnv: (env) => {
      uniforms.uGlow.value = env.palette.windowGlow;
      uniforms.uSnow.value = env.snow;
      uniforms.uDay.value = env.day;
      uniforms.uSkyTint.value.setHex(env.palette.fog).convertSRGBToLinear();
      roofMat.color.setHex(env.snow > 0.5 ? 0xe8edf2 : 0x8a8f96);
    },
    update(st, dt, time) {
      uniforms.uTime.value = time;
      if (st.buildingDamage !== lastDamage) {
        let changed = false;
        for (const b of bs) {
          const d = st.buildingDamage[b.idx] as Damage;
          if (d !== lastDamage[b.idx]) {
            changed = true;
            target[b.idx] = solidHeight(b, d);
            dmg[b.idx] = d === 2 ? 1 : 0.35;
          }
        }
        if (changed) {
          rebuildDebris(st.buildingDamage);
          (box.getAttribute('aDamage') as THREE.InstancedBufferAttribute).needsUpdate = true;
        }
        lastDamage = st.buildingDamage;
      }
      const hk = st.hazards.map((h) => h.buildingIdx).join(',');
      if (hk !== lastHazards) {
        warn.fill(0);
        for (const h of st.hazards) if (h.kind === 'COLLAPSE' && h.buildingIdx >= 0) warn[h.buildingIdx] = 1;
        (box.getAttribute('aWarn') as THREE.InstancedBufferAttribute).needsUpdate = true;
        lastHazards = hk;
      }
      // animate collapsing heights
      let moved = false;
      for (const b of bs) {
        const h = heights[b.idx] as number;
        const t = target[b.idx] as number;
        if (Math.abs(h - t) > 0.01) {
          heights[b.idx] = t + (h - t) * Math.exp(-dt * 2.2);
          if (Math.abs((heights[b.idx] as number) - t) < 0.05) heights[b.idx] = t;
          writeMatrix(b);
          moved = true;
        }
      }
      if (moved) {
        mesh.instanceMatrix.needsUpdate = true;
        rebuildRoofs();
      }
    },
  };
}
