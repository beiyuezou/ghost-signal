/** Short-lived effects: rescue light pillar + sparks, ghost wisps, collapse dust, thermal scan wave. */
import * as THREE from 'three';
import type { Vec3 } from '../sim/types';
import { hash01 } from './util';

type Kind = 'rescue' | 'ghost' | 'dust' | 'scan';

interface Burst {
  points: THREE.Points;
  mat: THREE.ShaderMaterial;
  extra: THREE.Mesh;
  age: number;
  life: number;
  kind: Kind;
  active: boolean;
  radius: number;
}

const N = 90;
const POOL = 14;

export interface FxBursts {
  group: THREE.Group;
  spawn(kind: Kind, pos: Vec3, radius?: number): void;
  update(dt: number): void;
}

export function createBursts(): FxBursts {
  const group = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  const vel = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = hash01(i * 3.3) * Math.PI * 2;
    const r = 0.3 + hash01(i * 5.1) * 0.7;
    vel[i * 3] = Math.cos(a) * r;
    vel[i * 3 + 1] = 0.4 + hash01(i * 7.9);
    vel[i * 3 + 2] = Math.sin(a) * r;
    seed[i] = hash01(i * 11.1);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const pool: Burst[] = [];
  for (let i = 0; i < POOL; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uAge: { value: 0 },
        uLife: { value: 1 },
        uOrigin: { value: new THREE.Vector3() },
        uColor: { value: new THREE.Color() },
        uSpeed: { value: 10 },
        uGrav: { value: 0 },
        uSize: { value: 3 },
        uSwirl: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aVel; attribute float aSeed; uniform float uAge; uniform float uLife; uniform vec3 uOrigin;
        uniform float uSpeed; uniform float uGrav; uniform float uSize; uniform float uSwirl; varying float vK;
        void main(){
          float k = clamp(uAge / uLife, 0.0, 1.0); vK = k;
          float t = uAge * (0.6 + aSeed * 0.8);
          vec3 v = aVel * uSpeed;
          float sw = uSwirl * t * (1.0 + aSeed);
          vec3 p = uOrigin + vec3(v.x * t * cos(sw) - v.z * t * sin(sw), v.y * t - 0.5 * uGrav * t * t, v.x * t * sin(sw) + v.z * t * cos(sw));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = uSize * (1.0 - k * 0.6) * (300.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 uColor; varying float vK; void main(){ float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(uColor, a * (1.0 - vK)); }`,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.visible = false;
    const extra = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    extra.visible = false;
    extra.frustumCulled = false;
    group.add(points, extra);
    pool.push({ points, mat, extra, age: 0, life: 1, kind: 'rescue', active: false, radius: 0 });
  }

  return {
    group,
    spawn(kind, pos, radius = 40) {
      const b = pool.find((x) => !x.active) ?? pool.reduce((a, x) => (x.age / x.life > a.age / a.life ? x : a));
      b.active = true;
      b.kind = kind;
      b.age = 0;
      b.radius = radius;
      const u = b.mat.uniforms;
      (u.uOrigin!.value as THREE.Vector3).set(pos.x, pos.y + 1, pos.z);
      const em = b.extra.material as THREE.MeshBasicMaterial;
      b.extra.position.set(pos.x, pos.y, pos.z);
      if (kind === 'rescue') {
        b.life = 2.6;
        (u.uColor!.value as THREE.Color).setHex(0x9dffb8);
        u.uSpeed!.value = 9;
        u.uGrav!.value = -2;
        u.uSize!.value = 2.6;
        u.uSwirl!.value = 1.2;
        em.color.setHex(0x39ff6a);
      } else if (kind === 'ghost') {
        b.life = 3.2;
        (u.uColor!.value as THREE.Color).setHex(0x7ff6ff);
        u.uSpeed!.value = 4;
        u.uGrav!.value = -1.5;
        u.uSize!.value = 5;
        u.uSwirl!.value = 2.5;
        em.color.setHex(0x7ff6ff);
      } else if (kind === 'dust') {
        b.life = 3.5;
        (u.uColor!.value as THREE.Color).setHex(0x6a5f55);
        u.uSpeed!.value = 14;
        u.uGrav!.value = 3;
        u.uSize!.value = 9;
        u.uSwirl!.value = 0;
        em.color.setHex(0xffb000);
      } else {
        b.life = 1.4;
        (u.uColor!.value as THREE.Color).setHex(0xffcf3a);
        u.uSpeed!.value = 0;
        u.uSize!.value = 0.01;
        em.color.setHex(0xffcf3a);
      }
      u.uLife!.value = b.life;
      b.points.visible = kind !== 'scan';
      b.extra.visible = true;
    },
    update(dt) {
      for (const b of pool) {
        if (!b.active) continue;
        b.age += dt;
        const k = b.age / b.life;
        b.mat.uniforms.uAge!.value = b.age;
        const em = b.extra.material as THREE.MeshBasicMaterial;
        if (b.kind === 'rescue') {
          b.extra.scale.set(1.5 + k * 1.5, 80 * Math.min(1, k * 4), 1.5 + k * 1.5);
          em.opacity = 0.45 * (1 - k);
        } else if (b.kind === 'ghost') {
          b.extra.scale.set(3 + k * 8, 30 * k, 3 + k * 8);
          em.opacity = 0.2 * (1 - k);
        } else if (b.kind === 'dust') {
          b.extra.scale.set(2 + k * 18, 1.5, 2 + k * 18);
          em.opacity = 0.25 * (1 - k);
        } else {
          b.extra.scale.set(b.radius * Math.min(1, k * 1.3), 3, b.radius * Math.min(1, k * 1.3));
          em.opacity = 0.5 * (1 - k);
        }
        if (k >= 1) {
          b.active = false;
          b.points.visible = false;
          b.extra.visible = false;
        }
      }
    },
  };
}
