/** Instanced vegetation: seasonal deciduous trees, evergreen conifers, autumn jack-o'-lanterns. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SECTOR_SIZE, SectorKind, type WorldState } from '../sim/types';
import type { EnvState } from './envModel';
import { hash01 } from './util';

interface TreeSpot {
  x: number;
  z: number;
  s: number;
  conifer: boolean;
  seed: number;
}

export interface Vegetation {
  group: THREE.Group;
  setEnv(e: EnvState): void;
  update(time: number): void;
}

function spots(s: WorldState): TreeSpot[] {
  const n = s.city.size;
  const out: TreeSpot[] = [];
  const kind = (x: number, z: number) => (x < 0 || z < 0 || x >= n || z >= n ? -1 : s.city.sectorKinds[z * n + x]);
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const k = kind(x, z);
      const X = x * SECTOR_SIZE;
      const Z = z * SECTOR_SIZE;
      const i = z * n + x;
      if (k === SectorKind.PARK) {
        for (let j = 0; j < 6; j++) {
          const r = hash01(i * 7.3 + j * 1.9);
          out.push({ x: X + 1.2 + hash01(i * 3 + j) * 7.6, z: Z + 1.2 + hash01(i * 11 + j * 5) * 7.6, s: 0.75 + r * 0.6, conifer: r < 0.3, seed: hash01(i + j * 13) });
        }
      } else if (k === SectorKind.BLOCK) {
        // street trees on the sidewalk facing a road
        const sides: [number, number, number, number][] = [
          [0, -1, 0, 0.6],
          [0, 1, 0, 9.4],
          [-1, 0, 0.6, 0],
          [1, 0, 9.4, 0],
        ];
        for (const [dx, dz, ox, oz] of sides) {
          if (kind(x + dx, z + dz) !== SectorKind.ROAD) continue;
          for (let j = 0; j < 2; j++) {
            const t = 2.5 + j * 5;
            const px = X + (dx === 0 ? t : ox);
            const pz = Z + (dz === 0 ? t : oz);
            out.push({ x: px, z: pz, s: 0.5 + hash01(px * 3.1 + pz) * 0.2, conifer: false, seed: hash01(px + pz * 7) });
          }
        }
      }
    }
  return out;
}

export function createVegetation(s: WorldState): Vegetation {
  const group = new THREE.Group();
  const list = spots(s);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();

  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 2.6, 6).translate(0, 1.3, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 0.95 }), list.length);
  // deciduous crown: three overlapping lumpy spheres
  const crownGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(1.15, 1).translate(0, 3.2, 0),
    new THREE.IcosahedronGeometry(0.85, 1).translate(0.6, 2.8, 0.3),
    new THREE.IcosahedronGeometry(0.8, 1).translate(-0.5, 2.9, -0.35),
  ]);
  const jitter = crownGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < jitter.count; i++) {
    const k = 1 + (hash01(i * 1.7) - 0.5) * 0.18;
    jitter.setXYZ(i, jitter.getX(i) * k, 2.6 + (jitter.getY(i) - 2.6) * k, jitter.getZ(i) * k);
  }
  crownGeo.computeVertexNormals();
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
  // conifer: stacked cones; snow caps via vertex height in the shader
  const coniferGeo = mergeGeometries([
    new THREE.ConeGeometry(1.4, 2.4, 8).translate(0, 2.2, 0),
    new THREE.ConeGeometry(1.1, 2.0, 8).translate(0, 3.4, 0),
    new THREE.ConeGeometry(0.75, 1.6, 8).translate(0, 4.5, 0),
  ]);
  const coniferUni = { uSnow: { value: 0 } };
  const coniferMat = new THREE.MeshStandardMaterial({ color: 0x24502f, roughness: 0.9, flatShading: true });
  coniferMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, coniferUni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normal.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow; varying float vUp;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), uSnow * smoothstep(0.25, 0.55, vUp));');
  };
  const conifers = new THREE.InstancedMesh(coniferGeo, coniferMat, list.length);

  let nc = 0;
  let nd = 0;
  list.forEach((t, i) => {
    q.setFromAxisAngle(v.set(0, 1, 0), t.seed * Math.PI * 2);
    sc.setScalar(t.s);
    m4.compose(v.set(t.x, 0, t.z), q, sc);
    trunks.setMatrixAt(i, m4);
    if (t.conifer) conifers.setMatrixAt(nc++, m4);
    else crowns.setMatrixAt(nd++, m4);
  });
  conifers.count = nc;
  crowns.count = nd;
  for (const m of [trunks, crowns, conifers]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.instanceMatrix.needsUpdate = true;
  }
  group.add(trunks, crowns, conifers);

  // jack-o'-lanterns: autumn only, glow at night
  const lanternSpots = list.filter((t) => t.seed > 0.86).slice(0, 48);
  const pumpkinGeo = new THREE.SphereGeometry(0.42, 14, 10).scale(1.15, 0.85, 1.15).translate(0, 0.36, 0);
  const pumpkinUni = { uGlow: { value: 1 }, uTime: { value: 0 } };
  const pumpkinMat = new THREE.MeshStandardMaterial({ color: 0xe0701e, roughness: 0.6 });
  pumpkinMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, pumpkinUni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow; uniform float uTime; varying vec3 vP;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float ang = atan(vP.z, vP.x);
        float rib = 0.85 + 0.15 * abs(sin(ang * 4.0));
        diffuseColor.rgb *= rib;
        // carved face on the +x side: two eyes and a grin
        vec2 f = vec2(vP.z, vP.y - 0.4);
        float front = step(0.25, vP.x);
        float eyes = step(length((f - vec2(0.14, 0.08)) * vec2(1.0, 1.4)), 0.07) + step(length((f - vec2(-0.14, 0.08)) * vec2(1.0, 1.4)), 0.07);
        float mouth = step(abs(f.y + 0.1 + 0.25 * f.x * f.x * 6.0), 0.035) * step(abs(f.x), 0.22);
        float carve = front * clamp(eyes + mouth, 0.0, 1.0);
        float fl = 0.8 + 0.2 * sin(uTime * 9.0 + vP.y * 10.0);
        totalEmissiveRadiance += vec3(1.0, 0.55, 0.1) * carve * uGlow * 3.0 * fl;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.02, 0.0), carve * (1.0 - uGlow));`,
      );
  };
  const pumpkins = new THREE.InstancedMesh(pumpkinGeo, pumpkinMat, Math.max(1, lanternSpots.length));
  lanternSpots.forEach((t, i) => {
    q.setFromAxisAngle(v.set(0, 1, 0), t.seed * 40);
    m4.compose(v.set(t.x + 0.9, 0, t.z + 0.6), q, sc.setScalar(1));
    pumpkins.setMatrixAt(i, m4);
  });
  pumpkins.count = lanternSpots.length;
  pumpkins.castShadow = true;
  group.add(pumpkins);

  let lastSeason = '';
  return {
    group,
    update(time) {
      pumpkinUni.uTime.value = time;
    },
    setEnv(env) {
      pumpkins.visible = env.season === 'autumn';
      pumpkinUni.uGlow.value = 1 - env.day * 0.85;
      coniferUni.uSnow.value = env.snow;
      if (env.season === lastSeason) return;
      lastSeason = env.season;
      const fol = env.palette.foliage;
      crowns.visible = fol.length > 0;
      let k = 0;
      list.forEach((t) => {
        if (t.conifer) return;
        if (fol.length) {
          // spring: mostly blossom with some fresh green; autumn: mixed reds and golds
          col.setHex(fol[Math.floor(hash01(t.seed * 977) * fol.length)] as number);
          col.offsetHSL((hash01(t.seed * 31) - 0.5) * 0.03, 0, (hash01(t.seed * 53) - 0.5) * 0.08);
        }
        crowns.setColorAt(k++, col);
      });
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      (trunks.material as THREE.MeshStandardMaterial).color.setHex(env.season === 'winter' ? 0x4a3a2e : 0x5b4330);
      coniferMat.color.setHex(env.season === 'winter' ? 0x1f4029 : env.season === 'summer' ? 0x2b5a33 : 0x24502f);
    },
  };
}
