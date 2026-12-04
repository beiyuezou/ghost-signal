/** Fire & smoke particles, dynamic fire lights, no-fly columns (R2, R7.1, design 5.10). */
import * as THREE from 'three';
import { SECTOR_SIZE, VOXEL, type WorldState } from '../sim/types';
import { sectorSolidTop } from '../sim/world/sectors';
import { hash01, LAYER_HEAT } from './util';

const FIRE_PER = 22;
const SMOKE_PER = 5;

export interface HazardFx {
  group: THREE.Group;
  update(s: WorldState, time: number, camTarget: THREE.Vector3): void;
  setLightCount(n: number): void;
  setFlash(on: boolean): void;
}

export function createHazards(s: WorldState): HazardFx {
  const group = new THREE.Group();
  const n = s.city.size;
  const N = n * n;
  const tops = new Float32Array(N);
  const refreshTops = () => {
    for (let i = 0; i < N; i++) tops[i] = sectorSolidTop(s, i) * VOXEL;
  };
  refreshTops();

  // ---- fire particles
  const fCount = N * FIRE_PER;
  const fBase = new Float32Array(fCount * 3);
  const fSeed = new Float32Array(fCount);
  const fInt = new Float32Array(fCount);
  for (let i = 0; i < N; i++) {
    const cx = (i % n) * SECTOR_SIZE;
    const cz = Math.floor(i / n) * SECTOR_SIZE;
    for (let k = 0; k < FIRE_PER; k++) {
      const j = i * FIRE_PER + k;
      fBase[j * 3] = cx + 1 + hash01(j * 3.1) * 8;
      fBase[j * 3 + 1] = 0;
      fBase[j * 3 + 2] = cz + 1 + hash01(j * 7.7) * 8;
      fSeed[j] = hash01(j * 1.37);
    }
  }
  const fGeo = new THREE.BufferGeometry();
  const baseAttr = new THREE.BufferAttribute(fBase, 3);
  const intAttr = new THREE.BufferAttribute(fInt, 1);
  fGeo.setAttribute('position', baseAttr);
  fGeo.setAttribute('aSeed', new THREE.BufferAttribute(fSeed, 1));
  fGeo.setAttribute('aInt', intAttr);
  fGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(n * 5, 30, n * 5), n * 10);
  const fireUni = { uTime: { value: 0 }, uScale: { value: 1 }, uHeat: { value: 0 } };
  const fireVert = /* glsl */ `
    attribute float aSeed; attribute float aInt; uniform float uTime; uniform float uScale;
    varying float vT; varying float vI; varying float vSeed;
    void main() {
      vI = aInt; vSeed = aSeed;
      float speed = 0.35 + aSeed * 0.5;
      float t = fract(uTime * speed + aSeed * 7.0);
      vT = t;
      float ember = step(0.88, aSeed);
      vec3 p = position;
      float hgt = (6.0 + 14.0 * aInt) * (1.0 + ember * 1.8);
      p.x += sin(aSeed * 40.0 + t * 6.0) * (1.2 + t * 2.0);
      p.z += cos(aSeed * 31.0 + t * 5.0) * (1.2 + t * 2.0);
      p.y += t * hgt;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float size = mix(5.5, 0.8, ember) * (1.0 - t * 0.7) * (0.4 + aInt);
      gl_PointSize = aInt < 0.01 ? 0.0 : size * uScale * (300.0 / -mv.z);
      gl_Position = projectionMatrix * mv;
    }`;
  const fireMat = new THREE.ShaderMaterial({
    uniforms: fireUni,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: fireVert,
    fragmentShader: /* glsl */ `
      varying float vT; varying float vI; varying float vSeed;
      void main() {
        if (vI < 0.01) discard;
        vec2 c = gl_PointCoord - 0.5; float r = length(c);
        float a = smoothstep(0.5, 0.0, r);
        vec3 hot = vec3(1.0, 0.92, 0.6); vec3 mid = vec3(1.0, 0.45, 0.08); vec3 cool = vec3(0.45, 0.06, 0.02);
        vec3 col = mix(hot, mid, smoothstep(0.0, 0.35, vT)); col = mix(col, cool, smoothstep(0.35, 0.9, vT));
        gl_FragColor = vec4(col * 1.4, a * (1.0 - vT) * min(1.0, vI * 1.6));
      }`,
  });
  const fire = new THREE.Points(fGeo, fireMat);
  fire.frustumCulled = false;
  group.add(fire);
  // heat-layer twin (white mask) for thermal imaging
  const heatMat = new THREE.ShaderMaterial({
    uniforms: fireUni,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: fireVert,
    fragmentShader: `varying float vT; varying float vI; void main(){ if (vI < 0.01) discard; float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vec3(a * (1.0 - vT) * vI), 1.0); }`,
  });
  const fireHeat = new THREE.Points(fGeo, heatMat);
  fireHeat.frustumCulled = false;
  fireHeat.layers.set(LAYER_HEAT);
  group.add(fireHeat);

  // ---- smoke
  const sCount = N * SMOKE_PER;
  const sBase = new Float32Array(sCount * 3);
  const sSeed = new Float32Array(sCount);
  const sVal = new Float32Array(sCount);
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < SMOKE_PER; k++) {
      const j = i * SMOKE_PER + k;
      sBase[j * 3] = (i % n) * SECTOR_SIZE + 5 + (hash01(j * 2.3) - 0.5) * 8;
      sBase[j * 3 + 2] = Math.floor(i / n) * SECTOR_SIZE + 5 + (hash01(j * 4.1) - 0.5) * 8;
      sSeed[j] = hash01(j * 9.1);
    }
  }
  const sGeo = new THREE.BufferGeometry();
  const sBaseAttr = new THREE.BufferAttribute(sBase, 3);
  const sValAttr = new THREE.BufferAttribute(sVal, 1);
  sGeo.setAttribute('position', sBaseAttr);
  sGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 1));
  sGeo.setAttribute('aSmoke', sValAttr);
  const smokeUni = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) }, uScale: { value: 1 } };
  const smoke = new THREE.Points(
    sGeo,
    new THREE.ShaderMaterial({
      uniforms: smokeUni,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aSeed; attribute float aSmoke; uniform float uTime; uniform vec2 uWind; uniform float uScale;
        varying float vT; varying float vS; varying float vSeed;
        void main(){
          vS = aSmoke; vSeed = aSeed;
          float t = fract(uTime * (0.03 + aSeed * 0.03) + aSeed * 3.0); vT = t;
          vec3 p = position; p.y += 6.0 + t * 55.0; p.xz += uWind * t * 40.0 + vec2(sin(aSeed * 20.0 + t * 3.0), cos(aSeed * 17.0 + t * 2.0)) * 4.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = aSmoke < 0.03 ? 0.0 : (18.0 + 30.0 * t) * uScale * (300.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vT; varying float vS; varying float vSeed;
        void main(){
          if (vS < 0.03) discard;
          vec2 c = gl_PointCoord - 0.5; float r = length(c);
          float n = sin(c.x * 9.0 + vSeed * 30.0) * sin(c.y * 7.0 + vSeed * 20.0) * 0.15;
          float a = smoothstep(0.5, 0.1, r + n) * smoothstep(0.0, 0.15, vT) * (1.0 - vT) * vS * 0.42;
          vec3 col = mix(vec3(0.32, 0.14, 0.06), vec3(0.08, 0.08, 0.09), smoothstep(0.0, 0.35, vT));
          gl_FragColor = vec4(col, a);
        }`,
    }),
  );
  smoke.frustumCulled = false;
  smoke.renderOrder = 5;
  group.add(smoke);

  // ---- no-fly columns (instanced translucent striped boxes)
  const nfGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const nfKind = new Float32Array(N);
  nfGeo.setAttribute('aKind', new THREE.InstancedBufferAttribute(nfKind, 1));
  const nfUni = { uTime: { value: 0 }, uFlash: { value: 1 } };
  const noFly = new THREE.InstancedMesh(
    nfGeo,
    new THREE.ShaderMaterial({
      uniforms: nfUni,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aKind; varying float vK; varying vec3 vW; varying vec3 vN;
        void main(){ vK = aKind; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uFlash; varying float vK; varying vec3 vW; varying vec3 vN;
        void main(){
          float stripe = step(0.5, fract((vW.x + vW.y + vW.z) * 0.18 - uTime * 0.4));
          vec3 col = vK > 1.5 ? vec3(1.0, 0.62, 0.0) : vec3(1.0, 0.23, 0.19);
          float edge = abs(vN.y) > 0.5 ? 0.55 : 0.0;
          float pulse = vK > 1.5 ? mix(1.0, 0.55 + 0.45 * sin(uTime * 8.0), uFlash) : 1.0;
          gl_FragColor = vec4(col, (0.02 + stripe * 0.03 + edge * 0.08) * pulse);
        }`,
    }),
    N,
  );
  noFly.count = 0;
  noFly.frustumCulled = false;
  noFly.renderOrder = 4;
  group.add(noFly);

  // ---- fire lights
  const lights: THREE.PointLight[] = [];
  for (let i = 0; i < 8; i++) {
    const l = new THREE.PointLight(0xff6a1a, 0, 90, 1.4);
    lights.push(l);
    group.add(l);
  }
  let lightCount = 6;
  let lastNoFly = -1;
  let lastSolid = -1;
  const m4 = new THREE.Matrix4();

  return {
    group,
    setLightCount: (c) => {
      lightCount = Math.max(0, Math.min(8, c));
    },
    setFlash: (on) => {
      nfUni.uFlash.value = on ? 1 : 0;
    },
    update(st, time, camTarget) {
      fireUni.uTime.value = time;
      smokeUni.uTime.value = time;
      nfUni.uTime.value = time;
      smokeUni.uWind.value.set(Math.cos(st.wind.dir) * st.wind.speed * 0.15, Math.sin(st.wind.dir) * st.wind.speed * 0.15);
      if (st.grid.solidVersion !== lastSolid) {
        s = st;
        refreshTops();
        for (let i = 0; i < N; i++) for (let k = 0; k < FIRE_PER; k++) fBase[(i * FIRE_PER + k) * 3 + 1] = (tops[i] as number) + 0.2;
        for (let i = 0; i < N; i++) for (let k = 0; k < SMOKE_PER; k++) sBase[(i * SMOKE_PER + k) * 3 + 1] = tops[i] as number;
        baseAttr.needsUpdate = true;
        sBaseAttr.needsUpdate = true;
        lastSolid = st.grid.solidVersion;
      }
      for (let i = 0; i < N; i++) {
        const f = st.fire[i] as number;
        for (let k = 0; k < FIRE_PER; k++) fInt[i * FIRE_PER + k] = k < Math.ceil(f * FIRE_PER) ? f : 0;
        const sm = st.smoke[i] as number;
        for (let k = 0; k < SMOKE_PER; k++) sVal[i * SMOKE_PER + k] = sm;
      }
      intAttr.needsUpdate = true;
      sValAttr.needsUpdate = true;

      if (st.grid.noFlyVersion !== lastNoFly) {
        let c = 0;
        const collapse = new Set(st.hazards.filter((h) => h.kind === 'COLLAPSE').map((h) => h.sector));
        for (let i = 0; i < N; i++) {
          const top = st.grid.noFlyTop[i] as number;
          if (top <= 0) continue;
          m4.makeScale(SECTOR_SIZE, top * VOXEL, SECTOR_SIZE).setPosition((i % n) * SECTOR_SIZE + 5, 0, Math.floor(i / n) * SECTOR_SIZE + 5);
          noFly.setMatrixAt(c, m4);
          nfKind[c] = collapse.has(i) ? 2 : 1;
          c++;
        }
        noFly.count = c;
        noFly.instanceMatrix.needsUpdate = true;
        (nfGeo.getAttribute('aKind') as THREE.InstancedBufferAttribute).needsUpdate = true;
        lastNoFly = st.grid.noFlyVersion;
      }

      // assign lights to the most relevant fires (intensity / distance to view target)
      const cand: { i: number; w: number }[] = [];
      for (let i = 0; i < N; i++) {
        const f = st.fire[i] as number;
        if (f < 0.2) continue;
        const x = (i % n) * SECTOR_SIZE + 5;
        const z = Math.floor(i / n) * SECTOR_SIZE + 5;
        const d = Math.hypot(x - camTarget.x, z - camTarget.z);
        cand.push({ i, w: f / (1 + d / 60) });
      }
      cand.sort((a, b) => b.w - a.w);
      lights.forEach((l, k) => {
        const c = cand[k];
        if (!c || k >= lightCount) {
          l.intensity = 0;
          l.visible = false;
          return;
        }
        l.visible = true;
        const x = (c.i % n) * SECTOR_SIZE + 5;
        const z = Math.floor(c.i / n) * SECTOR_SIZE + 5;
        l.position.set(x, (tops[c.i] as number) + 6, z);
        const flick = 0.8 + 0.2 * Math.sin(time * 11 + c.i) * Math.sin(time * 7.3 + c.i * 2);
        l.intensity = 260 * (st.fire[c.i] as number) * flick;
      });
    },
  };
}
