/**
 * Ground: asphalt roads with lane markings, sidewalks and crosswalks, seasonal grass and parks,
 * scorch / fire glow from the sim, a reflective river (frozen edges in winter), and the command
 * base with pads, perimeter lights and radar mast.
 */
import * as THREE from 'three';
import { SECTOR_SIZE, SectorKind, type WorldState } from '../sim/types';
import { lerpColor, type EnvState } from './envModel';
import { hash01 } from './util';

export interface GroundMeshes {
  group: THREE.Group;
  ground: THREE.Mesh;
  update(s: WorldState, time: number, sweep: number): void;
  setEnv(e: EnvState, sunDir: THREE.Vector3): void;
}

const PX = 64; // texels per sector
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function drawGround(s: WorldState, c: HTMLCanvasElement, env: EnvState): void {
  const n = s.city.size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const kinds = s.city.sectorKinds;
  const kindAt = (x: number, z: number) => (x < 0 || z < 0 || x >= n || z >= n ? SectorKind.PARK : kinds[z * n + x]);
  const isRoad = (x: number, z: number) => kindAt(x, z) === SectorKind.ROAD;
  const snow = env.snow > 0.5;
  const grass = env.palette.grass;
  const asphalt = snow ? '#c9ced6' : '#33363b';
  const walk = snow ? '#e7ebf0' : '#9d9a92';
  const lot = snow ? '#eef1f5' : '#77746c';
  // grass outside the city and inside parks
  g.fillStyle = hex(grass);
  g.fillRect(0, 0, c.width, c.height);
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const k = kinds[z * n + x];
      const X = x * PX;
      const Z = z * PX;
      if (k === SectorKind.ROAD) {
        g.fillStyle = asphalt;
        g.fillRect(X, Z, PX, PX);
        // asphalt grain
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `rgba(${snow ? '255,255,255' : '0,0,0'},${0.05 + hash01(x * 31 + z * 17 + i) * 0.08})`;
          g.fillRect(X + hash01(i * 3 + x) * PX, Z + hash01(i * 7 + z) * PX, 2, 2);
        }
        const h = isRoad(x - 1, z) || isRoad(x + 1, z);
        const v = isRoad(x, z - 1) || isRoad(x, z + 1);
        const cross = h && v;
        g.fillStyle = snow ? 'rgba(120,120,120,0.35)' : 'rgba(240,235,220,0.85)';
        if (!cross) {
          for (let i = 0; i < 4; i++) {
            if (h) g.fillRect(X + i * 16 + 4, Z + PX / 2 - 1, 8, 2);
            else g.fillRect(X + PX / 2 - 1, Z + i * 16 + 4, 2, 8);
          }
        } else {
          // zebra crossings on each side of the intersection
          for (let i = 0; i < 6; i++) {
            g.fillRect(X + 10 + i * 8, Z + 2, 4, 9);
            g.fillRect(X + 10 + i * 8, Z + PX - 11, 4, 9);
            g.fillRect(X + 2, Z + 10 + i * 8, 9, 4);
            g.fillRect(X + PX - 11, Z + 10 + i * 8, 9, 4);
          }
        }
        if (snow) {
          // tyre tracks through the snow
          g.fillStyle = 'rgba(70,72,78,0.45)';
          if (h || cross) {
            g.fillRect(X, Z + 20, PX, 3);
            g.fillRect(X, Z + 41, PX, 3);
          }
          if (v || cross) {
            g.fillRect(X + 20, Z, 3, PX);
            g.fillRect(X + 41, Z, 3, PX);
          }
        }
      } else if (k === SectorKind.PARK) {
        for (let i = 0; i < 90; i++) {
          const t = hash01(x * 91 + z * 7 + i);
          g.fillStyle = hex(lerpColor(grass, t > 0.5 ? 0xffffff : 0x000000, snow ? 0.04 : 0.06 + t * 0.06));
          g.fillRect(X + hash01(i * 3 + x) * PX, Z + hash01(i * 5 + z) * PX, 4, 4);
        }
        // curving gravel path
        g.strokeStyle = snow ? 'rgba(230,234,240,1)' : 'rgba(190,175,140,0.9)';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(X, Z + PX * (0.3 + hash01(x + z * 3) * 0.4));
        g.quadraticCurveTo(X + PX / 2, Z + PX * hash01(x * 5 + z), X + PX, Z + PX * (0.3 + hash01(x * 2 + z) * 0.4));
        g.stroke();
      } else if (k === SectorKind.RIVER) {
        g.fillStyle = snow ? '#dfe6ee' : '#4c5a3c';
        g.fillRect(X, Z, PX, PX);
      } else if (k === SectorKind.BASE) {
        g.fillStyle = snow ? '#dfe3e8' : '#8b8d90';
        g.fillRect(X, Z, PX, PX);
        g.strokeStyle = 'rgba(255,200,40,0.8)';
        g.lineWidth = 2;
        g.strokeRect(X + 3, Z + 3, PX - 6, PX - 6);
      } else {
        // city block: sidewalk ring, then lot
        g.fillStyle = walk;
        g.fillRect(X, Z, PX, PX);
        g.fillStyle = lot;
        g.fillRect(X + 5, Z + 5, PX - 10, PX - 10);
        g.fillStyle = 'rgba(0,0,0,0.12)';
        for (let i = 0; i <= PX; i += 8) {
          g.fillRect(X + i, Z, 1, 5);
          g.fillRect(X + i, Z + PX - 5, 1, 5);
        }
        // courtyard green between buildings
        if (!snow) {
          g.fillStyle = hex(lerpColor(grass, 0x000000, 0.15));
          g.fillRect(X + 26, Z + 26, 12, 12);
        }
      }
    }
}

/** Street lamps along road edges (emissive map). In the blackout about half run on emergency power. */
function drawLamps(s: WorldState, c: HTMLCanvasElement): void {
  const n = s.city.size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  const kinds = s.city.sectorKinds;
  const isRoad = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n && kinds[z * n + x] === SectorKind.ROAD;
  const pool = (x: number, y: number, r: number, a: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`);
    gr.addColorStop(0.25, `rgba(255,255,255,${a * 0.55})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      if (!isRoad(x, z)) continue;
      const h = isRoad(x - 1, z) || isRoad(x + 1, z);
      const v = isRoad(x, z - 1) || isRoad(x, z + 1);
      if (h && v) continue;
      for (let i = 0; i < 4; i++) {
        for (let side = 0; side < 2; side++) {
          const r = hash01(x * 131 + z * 71 + i * 7 + side * 3);
          if (r > 0.5) continue;
          const t = i * 16 + 8;
          const e = side === 0 ? 7 : PX - 7;
          const a = 0.55 + r * 0.8;
          if (h) pool(x * PX + t, z * PX + e, 12, a);
          else pool(x * PX + e, z * PX + t, 12, a);
        }
      }
    }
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
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n * PX;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const uni = { uFire: { value: fireTex }, uTime: { value: 0 }, uWorld: { value: W }, uOutside: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() } };
  const lampCanvas = document.createElement('canvas');
  lampCanvas.width = lampCanvas.height = n * PX;
  drawLamps(s, lampCanvas);
  const lampTex = new THREE.CanvasTexture(lampCanvas);
  lampTex.colorSpace = THREE.SRGBColorSpace;
  lampTex.wrapS = lampTex.wrapT = THREE.ClampToEdgeWrapping;
  // refs/night: sodium lamps trace the street grid in warm orange lines
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0, emissive: 0xff9a3c, emissiveMap: lampTex, emissiveIntensity: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGW = (modelMatrix * vec4(transformed,1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uFire; uniform float uTime; uniform float uWorld; uniform vec3 uOutside; uniform vec3 uHaze; varying vec2 vGW;\nfloat gh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 uvw = vGW / uWorld;
        float outside = step(1.0, max(max(-uvw.x, uvw.x - 1.0), max(-uvw.y, uvw.y - 1.0)) + 1.0);
        float nz = gh(floor(vGW * 0.05)) * 0.1;
        // refs: far land fades into the sky colour (aerial perspective), no hard horizon edge
        float far = smoothstep(0.0, 0.3, max(max(-uvw.x, uvw.x - 1.0), max(-uvw.y, uvw.y - 1.0)));
        vec3 fields = uOutside * (0.88 + nz) * mix(1.0, 0.8, far);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(fields, uHaze, far), outside);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= 1.0 - outside;
        // the fire texture is clamped: without this mask an edge fire smears across the countryside
        vec4 fs = texture2D(uFire, vGW / uWorld) * (1.0 - outside);
        diffuseColor.rgb *= 1.0 - fs.g * 0.75;
        float fl = 0.75 + 0.25 * sin(uTime * 7.0 + vGW.x * 0.3) * sin(uTime * 5.3 + vGW.y * 0.27);
        totalEmissiveRadiance += vec3(1.0, 0.35, 0.06) * fs.r * fs.r * 1.1 * fl;`,
      );
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 7000, W + 7000, 1, 1).rotateX(-Math.PI / 2).translate(W / 2, 0, W / 2), mat);
  const uv = ground.geometry.getAttribute('uv') as THREE.BufferAttribute;
  const p = ground.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / W, 1 - p.getZ(i) / W);
  ground.receiveShadow = true;
  group.add(ground);

  // river: fresnel sky reflection + sun glint from procedural ripples; ice rim in winter
  const quads: number[] = [];
  s.city.sectorKinds.forEach((k, i) => {
    if (k !== SectorKind.RIVER) return;
    const x = (i % n) * SECTOR_SIZE;
    const z = Math.floor(i / n) * SECTOR_SIZE;
    quads.push(x, 0.2, z, x + 10, 0.2, z, x + 10, 0.2, z + 10, x, 0.2, z, x + 10, 0.2, z + 10, x, 0.2, z + 10);
  });
  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
  const riverUni = {
    uTime: uni.uTime,
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uSky: { value: new THREE.Color(0.5, 0.7, 0.9) },
    uDeep: { value: new THREE.Color(0.03, 0.08, 0.1) },
    uIce: { value: 0 },
    uNight: { value: 0 },
  };
  const riverMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: riverUni,
    vertexShader: `varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uDeep; uniform float uIce; uniform float uNight; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main(){
        vec2 p = vW.xz;
        vec3 nrm = normalize(vec3(
          0.18 * sin(p.x * 0.6 + uTime * 1.1) + 0.1 * sin((p.x + p.y) * 1.7 + uTime * 2.3) + 0.06 * sin(p.y * 3.1 - uTime * 3.0),
          1.0,
          0.18 * sin(p.y * 0.5 - uTime * 0.9) + 0.1 * sin((p.x - p.y) * 1.9 - uTime * 1.7) + 0.06 * sin(p.x * 2.7 + uTime * 2.6)));
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(nrm, v), 0.0), 5.0);
        vec3 r = reflect(-v, nrm);
        float spec = pow(max(dot(r, normalize(uSun)), 0.0), 220.0) * step(0.0, uSun.y);
        vec3 col = mix(uDeep, uSky, fres) + uSunCol * spec * 4.0;
        col += vec3(0.6, 0.7, 1.0) * pow(max(dot(r, normalize(vec3(-0.55, 0.42, -0.72))), 0.0), 400.0) * uNight * 1.5;
        float ice = uIce * smoothstep(0.35, 0.9, h(floor(p * 0.6)) * 0.6 + abs(sin(p.x * 0.05 + p.y * 0.03)) * 0.6);
        col = mix(col, vec3(0.86, 0.92, 0.97) * mix(1.0, 0.35, uNight), ice);
        gl_FragColor = vec4(col, 0.97);
      }`,
  });
  group.add(new THREE.Mesh(rGeo, riverMat));

  // base: pads with H, perimeter lights, radar mast
  const padTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#2a2e34';
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffd23a';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(64, 64, 54, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#f2f2f2';
    g.font = 'bold 64px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('H', 64, 68);
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  })();
  const m4 = new THREE.Matrix4();
  const pads = new THREE.InstancedMesh(new THREE.CircleGeometry(1.7, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: padTex, transparent: true, roughness: 0.7 }), s.city.pads.length);
  s.city.pads.forEach((pp, i) => {
    m4.makeTranslation(pp.x, 0.08, pp.z);
    pads.setMatrixAt(i, m4);
  });
  pads.receiveShadow = true;
  group.add(pads);

  const dish = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.35, metalness: 0.8 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.45, 9, 12).translate(0, 4.5, 0), metal);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.8).translate(2.2, 9.2, 0), metal);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  tip.position.set(0, 9.6, 0);
  mast.castShadow = arm.castShadow = true;
  dish.add(mast, arm, tip);
  const base = s.city.base;
  dish.position.set(base.x + 7, 0, base.z - 7);
  group.add(dish);

  const perimN = 24;
  const perim = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2fbf5a }), perimN); // small runway lights: they bloom into blobs at street level
  for (let i = 0; i < perimN; i++) {
    const a = (i / perimN) * Math.PI * 2;
    m4.makeTranslation(base.x + Math.cos(a) * 13, 0.6, base.z + Math.sin(a) * 13);
    perim.setMatrixAt(i, m4);
  }
  group.add(perim);

  const baseLight = new THREE.PointLight(0x9fd8ff, 40, 45, 1.6);
  baseLight.position.set(base.x, 12, base.z);
  group.add(baseLight);

  let lastSeason = '';
  return {
    group,
    ground,
    setEnv(env, sunDir) {
      const k = `${env.season}|${Math.round(env.day * 4)}`;
      if (k !== lastSeason) {
        drawGround(s, canvas, env);
        tex.needsUpdate = true;
        lastSeason = k;
      }
      uni.uOutside.value.setHex(env.palette.grass).convertSRGBToLinear();
      uni.uHaze.value.setHex(env.palette.fog).convertSRGBToLinear().multiplyScalar(0.8 + 0.2 * env.day);
      riverUni.uSun.value.copy(sunDir);
      riverUni.uSunCol.value.setHex(env.palette.sunColor).multiplyScalar(Math.min(1, env.palette.sunIntensity / 2));
      riverUni.uSky.value.setHex(lerpColor(0x0c1426, lerpColor(env.palette.fog, 0x7fa8d8, 0.5), env.day));
      riverUni.uDeep.value.setHex(lerpColor(0x02060a, 0x0d2a33, env.day));
      riverUni.uIce.value = env.palette.ice;
      riverUni.uNight.value = 1 - env.day;
      baseLight.intensity = 40 * (1 - env.day * 0.8);
      mat.emissiveIntensity = 1.5 * env.palette.windowGlow * (1 - env.day) ** 1.5;
    },
    update(st, time, sweep) {
      uni.uTime.value = time;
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
