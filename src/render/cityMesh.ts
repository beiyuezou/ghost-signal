/** Instanced buildings (procedural windows, collapse warning) + instanced rubble (R7.1, R16.1). */
import * as THREE from 'three';
import { solidHeight } from '../sim/world/cityGen';
import type { Building, Damage, WorldState } from '../sim/types';
import { hash01 } from './util';

const MAT_COLOR: Record<Building['material'], number> = {
  CONCRETE: 0x4a5266,
  BRICK: 0x5a3a32,
  GLASS: 0x2f4656,
  WOOD: 0x4a3a28,
};

export interface CityMeshes {
  group: THREE.Group;
  update(s: WorldState, dt: number, time: number): void;
  setFlash(on: boolean): void;
  buildingTop(idx: number): number;
}

export function createCity(s: WorldState): CityMeshes {
  const group = new THREE.Group();
  const bs = s.city.buildings;
  const n = bs.length;

  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const look = new Float32Array(n);
  const warn = new Float32Array(n);
  const dmg = new Float32Array(n);
  box.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 1));
  box.setAttribute('aWarn', new THREE.InstancedBufferAttribute(warn, 1));
  box.setAttribute('aDamage', new THREE.InstancedBufferAttribute(dmg, 1));

  const uniforms = { uTime: { value: 0 }, uFlash: { value: 1 } };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.uniforms.uFlash = uniforms.uFlash;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aLook; attribute float aWarn; attribute float aDamage;
        varying vec3 vWPos; varying vec3 vObjN; varying float vLook; varying float vWarn; varying float vDamage;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gsW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gsW = instanceMatrix * gsW;
        #endif
        vWPos = (modelMatrix * gsW).xyz; vObjN = normal; vLook = aLook; vWarn = aWarn; vDamage = aDamage;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform float uFlash;
        varying vec3 vWPos; varying vec3 vObjN; varying float vLook; varying float vWarn; varying float vDamage;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 an = abs(vObjN);
        float roof = step(0.5, an.y);
        float u = mix(vWPos.x, vWPos.z, step(0.5, an.x));
        vec2 g = vec2(u / 2.4, vWPos.y / 3.0);
        vec2 cell = floor(g);
        vec2 f = fract(g);
        vec2 fw = fwidth(g);
        float aa = 1.0 - smoothstep(0.25, 0.6, max(fw.x, fw.y));
        float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.28, f.y) * step(f.y, 0.78) * (1.0 - roof) * step(1.0, vWPos.y) * aa;
        float hh = h21(cell + vLook * 97.0 + an.x * 13.0);
        float lit = step(0.955, hh) * (1.0 - vDamage);
        float flick = 0.7 + 0.3 * sin(uTime * (2.0 + hh * 9.0) + hh * 60.0);
        vec3 warm = mix(vec3(1.0, 0.52, 0.18), vec3(0.55, 0.75, 1.0), step(0.985, hh));
        totalEmissiveRadiance += win * lit * warm * flick * 1.2;
        diffuseColor.rgb *= mix(1.0, 0.45, win) * (1.0 - vDamage * 0.35) * mix(1.0, 1.35, roof);
        // rubble texture for damaged volumes
        float grit = h21(floor(vWPos.xz * 2.0) + floor(vWPos.y * 2.0));
        diffuseColor.rgb *= mix(1.0, 0.6 + 0.6 * grit, vDamage);
        // collapse countdown warning (steady when flashing is reduced)
        float pulse = mix(1.0, 0.5 + 0.5 * sin(uTime * 9.0), uFlash);
        float band = 0.35 + 0.65 * step(0.85, fract(vWPos.y / 3.0));
        totalEmissiveRadiance += vec3(1.0, 0.62, 0.0) * vWarn * pulse * band * 0.9;`,
      );
  };
  const mesh = new THREE.InstancedMesh(box, mat, n);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const color = new THREE.Color();
  const heights = new Float32Array(n);
  const target = new Float32Array(n);
  const m4 = new THREE.Matrix4();
  for (const b of bs) {
    look[b.idx] = b.look;
    const d = s.buildingDamage[b.idx] as Damage;
    dmg[b.idx] = d === 2 ? 1 : d === 1 ? 0.35 : 0;
    heights[b.idx] = target[b.idx] = solidHeight(b, d);
    color.setHex(MAT_COLOR[b.material]).multiplyScalar(0.8 + b.look * 0.45);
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

  // rubble pieces
  const MAX_DEBRIS = n * 14;
  const dGeo = new THREE.BoxGeometry(1, 1, 1);
  const dMat = new THREE.MeshLambertMaterial({ color: 0x3a3836 });
  const debris = new THREE.InstancedMesh(dGeo, dMat, MAX_DEBRIS);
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
      for (let i = 0; i < count && k < MAX_DEBRIS; i++) {
        const r = (j: number) => hash01(b.idx * 131 + i * 17 + j);
        const onTop = d === 2;
        const px = b.x - 1 + r(1) * (b.w + 2);
        const pz = b.z - 1 + r(2) * (b.d + 2);
        const inside = px > b.x && px < b.x + b.w && pz > b.z && pz < b.z + b.d;
        const py = onTop && inside ? pile * (0.8 + r(3) * 0.3) : r(3) * 1.5;
        const size = 0.8 + r(4) * (onTop ? 2.8 : 1.8);
        e.set(r(5) * 3, r(6) * 3, r(7) * 3);
        q.setFromEuler(e);
        pos.set(px, py, pz);
        scl.set(size, size * (0.3 + r(8) * 0.6), size * (0.6 + r(9) * 0.6));
        m4.compose(pos, q, scl);
        debris.setMatrixAt(k, m4);
        color.setHSL(0.06, 0.08, 0.12 + r(10) * 0.14);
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
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
