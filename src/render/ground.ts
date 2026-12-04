/** Ground (roads, parks, scorch/fire glow), river, trees and the command base with its radar dish. */
import * as THREE from 'three';
import { SECTOR_SIZE, SectorKind, type WorldState } from '../sim/types';
import { hash01 } from './util';

export interface GroundMeshes {
  group: THREE.Group;
  ground: THREE.Mesh;
  update(s: WorldState, time: number, sweep: number): void;
}

function groundTexture(s: WorldState): THREE.CanvasTexture {
  const n = s.city.size;
  const px = 64;
  const c = document.createElement('canvas');
  c.width = c.height = n * px;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const k = s.city.sectorKinds[z * n + x];
      const X = x * px;
      const Z = z * px;
      if (k === SectorKind.ROAD) {
        g.fillStyle = '#0c0d10';
        g.fillRect(X, Z, px, px);
        g.fillStyle = 'rgba(255,190,90,0.10)';
        const horiz = s.city.sectorKinds[z * n + Math.max(0, x - 1)] === SectorKind.ROAD || s.city.sectorKinds[z * n + Math.min(n - 1, x + 1)] === SectorKind.ROAD;
        for (let i = 0; i < 4; i++) {
          if (horiz) g.fillRect(X + i * 16 + 3, Z + px / 2 - 1, 8, 2);
          else g.fillRect(X + px / 2 - 1, Z + i * 16 + 3, 2, 8);
        }
      } else if (k === SectorKind.PARK) {
        g.fillStyle = '#0a140d';
        g.fillRect(X, Z, px, px);
        for (let i = 0; i < 30; i++) {
          g.fillStyle = `rgba(30,60,35,${0.2 + hash01(x * 91 + z * 7 + i) * 0.3})`;
          g.fillRect(X + hash01(i * 3 + x) * px, Z + hash01(i * 5 + z) * px, 3, 3);
        }
      } else if (k === SectorKind.RIVER) {
        g.fillStyle = '#04070c';
        g.fillRect(X, Z, px, px);
      } else if (k === SectorKind.BASE) {
        g.fillStyle = '#14171d';
        g.fillRect(X, Z, px, px);
        g.strokeStyle = 'rgba(57,255,106,0.25)';
        g.lineWidth = 2;
        g.strokeRect(X + 2, Z + 2, px - 4, px - 4);
      } else {
        g.fillStyle = '#141519';
        g.fillRect(X, Z, px, px);
        g.fillStyle = '#18191e';
        g.fillRect(X + 4, Z + 4, px - 8, px - 8);
      }
    }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createGround(s: WorldState): GroundMeshes {
  const group = new THREE.Group();
  const n = s.city.size;
  const W = n * SECTOR_SIZE;

  // dynamic per-sector fire/scorch texture (R = fire, G = burnt)
  const fireData = new Uint8Array(n * n * 4);
  const fireTex = new THREE.DataTexture(fireData, n, n, THREE.RGBAFormat);
  fireTex.magFilter = THREE.LinearFilter;
  fireTex.minFilter = THREE.LinearFilter;
  fireTex.needsUpdate = true;
  const uni = { uFire: { value: fireTex }, uTime: { value: 0 }, uWorld: { value: W } };
  const mat = new THREE.MeshLambertMaterial({ map: groundTexture(s) });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGW = (modelMatrix * vec4(transformed,1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uFire; uniform float uTime; uniform float uWorld; varying vec2 vGW;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec4 fs = texture2D(uFire, vGW / uWorld);
        diffuseColor.rgb *= 1.0 - fs.g * 0.7;
        float fl = 0.75 + 0.25 * sin(uTime * 7.0 + vGW.x * 0.3) * sin(uTime * 5.3 + vGW.y * 0.27);
        totalEmissiveRadiance += vec3(1.0, 0.35, 0.06) * fs.r * fs.r * 0.9 * fl;`,
      );
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 3200, W + 3200).rotateX(-Math.PI / 2).translate(W / 2, 0, W / 2), mat);
  // remap UVs so the city texture covers exactly [0, W]
  const uv = ground.geometry.getAttribute('uv') as THREE.BufferAttribute;
  const p = ground.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / W, 1 - p.getZ(i) / W);
  (mat.map as THREE.Texture).wrapS = (mat.map as THREE.Texture).wrapT = THREE.ClampToEdgeWrapping;
  ground.receiveShadow = true;
  group.add(ground);

  // river
  const quads: number[] = [];
  s.city.sectorKinds.forEach((k, i) => {
    if (k !== SectorKind.RIVER) return;
    const x = (i % n) * SECTOR_SIZE;
    const z = Math.floor(i / n) * SECTOR_SIZE;
    quads.push(x, 0.15, z, x + 10, 0.15, z, x + 10, 0.15, z + 10, x, 0.15, z, x + 10, 0.15, z + 10, x, 0.15, z + 10);
  });
  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
  const riverMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTime: uni.uTime },
    vertexShader: `varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vW;
      void main(){
        float w = sin(vW.x * 0.35 + uTime * 0.8) * sin(vW.z * 0.22 - uTime * 0.6) + sin((vW.x + vW.z) * 0.9 + uTime * 1.7) * 0.35;
        vec3 c = vec3(0.012, 0.03, 0.06) + vec3(0.16, 0.2, 0.32) * pow(max(w, 0.0), 6.0);
        gl_FragColor = vec4(c, 0.96);
      }`,
  });
  group.add(new THREE.Mesh(rGeo, riverMat));

  // trees in parks (bare, spooky)
  const parks = s.city.sectorKinds.map((k, i) => (k === SectorKind.PARK ? i : -1)).filter((i) => i >= 0);
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1.4, 5, 5).translate(0, 2.5, 0), new THREE.MeshLambertMaterial({ color: 0x0d1a12 }), Math.max(1, parks.length * 4));
  const m4 = new THREE.Matrix4();
  let t = 0;
  for (const i of parks)
    for (let j = 0; j < 4; j++) {
      const x = (i % n) * 10 + 1.5 + hash01(i * 7 + j) * 7;
      const z = Math.floor(i / n) * 10 + 1.5 + hash01(i * 13 + j) * 7;
      const sc = 0.7 + hash01(i + j * 3) * 0.7;
      m4.makeScale(sc, sc, sc).setPosition(x, 0, z);
      trees.setMatrixAt(t++, m4);
    }
  trees.count = t;
  trees.castShadow = true;
  group.add(trees);

  // base: pads with H, perimeter lights, radar dish
  const padTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#1a1e24';
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#39ff6a';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(64, 64, 54, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#39ff6a';
    g.font = 'bold 64px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('H', 64, 68);
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  })();
  const pads = new THREE.InstancedMesh(new THREE.CircleGeometry(1.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: padTex, transparent: true, opacity: 0.85 }), s.city.pads.length);
  s.city.pads.forEach((pp, i) => {
    m4.makeTranslation(pp.x, 0.08, pp.z);
    pads.setMatrixAt(i, m4);
  });
  group.add(pads);

  const dish = new THREE.Group();
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 9, 8).translate(0, 4.5, 0), new THREE.MeshLambertMaterial({ color: 0x2a2f36 }));
  const arm = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.8).translate(2.2, 9.2, 0), new THREE.MeshLambertMaterial({ color: 0x39404a, emissive: 0x0a2a12 }));
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  tip.position.set(0, 9.6, 0);
  dish.add(mast, arm, tip);
  const base = s.city.base;
  dish.position.set(base.x + 7, 0, base.z - 7);
  group.add(dish);

  const lightPts: number[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    lightPts.push(base.x + Math.cos(a) * 13, 0.6, base.z + Math.sin(a) * 13);
  }
  const perim = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: 0x39ff6a }), lightPts.length / 3);
  for (let i = 0; i < lightPts.length / 3; i++) {
    m4.makeTranslation(lightPts[i * 3] as number, lightPts[i * 3 + 1] as number, lightPts[i * 3 + 2] as number);
    perim.setMatrixAt(i, m4);
  }
  group.add(perim);

  const baseLight = new THREE.PointLight(0x9fd8ff, 40, 45, 1.6);
  baseLight.position.set(base.x, 12, base.z);
  group.add(baseLight);

  return {
    group,
    ground,
    update(st, time, sweep) {
      uni.uTime.value = time;
      riverMat.uniforms.uTime = uni.uTime;
      dish.rotation.y = -sweep;
      tip.visible = Math.sin(time * 4) > 0;
      for (let i = 0; i < n * n; i++) {
        const init = st.city.initialFuel[i] as number;
        fireData[i * 4] = Math.round(Math.min(1, st.fire[i] as number) * 255);
        fireData[i * 4 + 1] = init > 0 ? Math.round(Math.min(1, 1 - (st.fuel[i] as number) / init) * 255) : 0;
        fireData[i * 4 + 2] = Math.round(Math.min(1, st.smoke[i] as number) * 255);
        fireData[i * 4 + 3] = 255;
      }
      fireTex.needsUpdate = true;
    },
  };
}
