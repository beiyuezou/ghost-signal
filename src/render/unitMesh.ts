/**
 * Player-driven ground units (R23): a rescuer on foot, a bicycle and a rescue car. Built from a few
 * primitives merged per material (vertex colours), so each unit costs only a handful of draw calls.
 * Models face +z; yaw = atan2(heading.x, heading.z).
 */
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Unit, UnitKind, WorldState } from '../sim/types';
import { lerpV } from './util';

export const UNIT_GLYPH: Record<UnitKind, string> = { WALKER: '●', BIKE: '◇', CAR: '■' };

type Part = [THREE.BufferGeometry, number, [number, number, number], [number, number, number]?];

/** Merge primitives into one geometry with a per-vertex colour. */
function build(parts: Part[]): THREE.BufferGeometry {
  const geos = parts.map(([g, color, [x, y, z], rot]) => {
    const geo = g.index ? g.toNonIndexed() : g.clone();
    if (rot) geo.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
    geo.translate(x, y, z);
    const c = new THREE.Color(color);
    const n = geo.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.deleteAttribute('uv');
    return geo;
  });
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged as THREE.BufferGeometry;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r: number, h: number, seg = 10) => new THREE.CylinderGeometry(r, r, h, seg);
const sph = (r: number) => new THREE.SphereGeometry(r, 10, 8);

const HIVIS = 0xff7a1a;
const STRIPE = 0xf4f7c8;
const SKIN = 0xd9a27c;
const DARK = 0x23262d;
const HELMET = 0xf2f2ea;

interface View {
  root: THREE.Group;
  /** parts animated per frame: legs or wheels */
  anim: THREE.Object3D[];
  lights: THREE.Mesh;
  bar?: THREE.Mesh;
  label: CSS2DObject;
  labelEl: HTMLDivElement;
  labelKey: string;
  phase: number;
}

const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05 });
const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 });
const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

function walker(): Omit<View, 'label' | 'labelEl' | 'labelKey' | 'phase'> {
  const root = new THREE.Group();
  const body = new THREE.Mesh(
    build([
      [box(0.46, 0.62, 0.28), HIVIS, [0, 1.22, 0]],
      [box(0.48, 0.08, 0.3), STRIPE, [0, 1.12, 0]],
      [box(0.48, 0.08, 0.3), STRIPE, [0, 1.34, 0]],
      [box(0.36, 0.3, 0.2), 0x3c4a5c, [0, 1.25, -0.22]], // backpack
      [sph(0.15), SKIN, [0, 1.68, 0]],
      [new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), HELMET, [0, 1.72, 0]],
      [box(0.12, 0.5, 0.12), HIVIS, [-0.3, 1.2, 0], [0, 0, 0.12]],
      [box(0.12, 0.5, 0.12), HIVIS, [0.3, 1.2, 0], [0, 0, -0.12]],
    ]),
    bodyMat,
  );
  body.castShadow = true;
  root.add(body);
  const legGeo = build([[box(0.16, 0.86, 0.18), DARK, [0, -0.43, 0]]]);
  const legs = [-0.12, 0.12].map((x) => {
    const leg = new THREE.Mesh(legGeo, bodyMat);
    leg.position.set(x, 0.9, 0);
    leg.castShadow = true;
    root.add(leg);
    return leg;
  });
  const lights = new THREE.Mesh(build([[sph(0.05), 0xfff4c8, [0, 1.76, 0.16]]]), lampMat);
  root.add(lights);
  return { root, anim: legs, lights };
}

function bike(): Omit<View, 'label' | 'labelEl' | 'labelKey' | 'phase'> {
  const root = new THREE.Group();
  const frame = new THREE.Mesh(
    build([
      [box(0.06, 0.06, 0.95), 0xe03a3a, [0, 0.62, 0]],
      [box(0.06, 0.5, 0.06), 0xe03a3a, [0, 0.5, -0.18], [0.35, 0, 0]],
      [box(0.06, 0.55, 0.06), 0xe03a3a, [0, 0.62, 0.42], [-0.3, 0, 0]],
      [box(0.5, 0.04, 0.04), DARK, [0, 0.95, 0.5]], // handlebar
      [box(0.18, 0.06, 0.26), DARK, [0, 0.9, -0.28]], // saddle
      [box(0.34, 0.2, 0.26), 0xf4f4f4, [0, 0.72, -0.66]], // medicine box
      [box(0.08, 0.16, 0.27), 0xe03a3a, [0, 0.72, -0.66]],
      // rider
      [box(0.42, 0.58, 0.26), HIVIS, [0, 1.3, -0.08], [0.45, 0, 0]],
      [box(0.44, 0.07, 0.28), STRIPE, [0, 1.22, -0.06], [0.45, 0, 0]],
      [sph(0.14), SKIN, [0, 1.68, 0.12]],
      [new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), HELMET, [0, 1.72, 0.12]],
      [box(0.1, 0.55, 0.1), HIVIS, [-0.2, 1.22, 0.3], [-0.9, 0, 0]],
      [box(0.1, 0.55, 0.1), HIVIS, [0.2, 1.22, 0.3], [-0.9, 0, 0]],
      [box(0.13, 0.75, 0.14), DARK, [-0.14, 0.62, -0.18], [0.3, 0, 0]],
      [box(0.13, 0.75, 0.14), DARK, [0.14, 0.62, -0.18], [-0.3, 0, 0]],
    ]),
    bodyMat,
  );
  frame.castShadow = true;
  root.add(frame);
  const wheelGeo = build([
    [new THREE.TorusGeometry(0.33, 0.045, 6, 18), 0x15171b, [0, 0, 0], [0, Math.PI / 2, 0]],
    [box(0.03, 0.62, 0.03), 0x9aa3ad, [0, 0, 0]],
    [box(0.03, 0.03, 0.62), 0x9aa3ad, [0, 0, 0]],
  ]);
  const wheels = [0.52, -0.5].map((z) => {
    const w = new THREE.Mesh(wheelGeo, bodyMat);
    w.position.set(0, 0.36, z);
    w.castShadow = true;
    root.add(w);
    return w;
  });
  const lights = new THREE.Mesh(build([[box(0.1, 0.08, 0.06), 0xfff4c8, [0, 0.86, 0.62]], [box(0.08, 0.05, 0.03), 0xff2a2a, [0, 0.78, -0.82]]]), lampMat);
  root.add(lights);
  return { root, anim: wheels, lights };
}

function car(): Omit<View, 'label' | 'labelEl' | 'labelKey' | 'phase'> {
  const root = new THREE.Group();
  const shell = new THREE.Mesh(
    build([
      [box(1.9, 0.72, 4.3), 0xf2f3f5, [0, 0.72, 0]],
      [box(1.92, 0.2, 4.32), 0xd8282e, [0, 0.78, 0]], // red stripe
      [box(1.7, 0.66, 2.3), 0xf2f3f5, [0, 1.4, -0.35]],
      [box(1.94, 0.12, 4.36), 0x2a2d33, [0, 0.36, 0]], // skirt
      [box(0.6, 0.5, 0.02), 0xd8282e, [0, 1.4, -1.51]], // cross on the tailgate
      [box(0.2, 0.5, 0.03), 0xf2f3f5, [0, 1.4, -1.52]],
      [box(0.5, 0.2, 0.03), 0xf2f3f5, [0, 1.4, -1.52]],
    ]),
    paintMat,
  );
  shell.castShadow = true;
  shell.receiveShadow = true;
  root.add(shell);
  const glass = new THREE.Mesh(
    build([
      [box(1.72, 0.5, 0.05), 0x22303e, [0, 1.42, 0.82], [-0.35, 0, 0]],
      [box(1.74, 0.42, 1.9), 0x22303e, [0, 1.44, -0.4]],
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.9 }),
  );
  root.add(glass);
  const wheelGeo = build([
    [cyl(0.4, 0.3, 14), 0x16181c, [0, 0, 0], [0, 0, Math.PI / 2]],
    [cyl(0.22, 0.32, 10), 0xa0a7b0, [0, 0, 0], [0, 0, Math.PI / 2]],
  ]);
  const wheels: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-0.85, 1.35],
    [0.85, 1.35],
    [-0.85, -1.35],
    [0.85, -1.35],
  ] as const) {
    const w = new THREE.Mesh(wheelGeo, bodyMat);
    w.position.set(x, 0.4, z);
    w.castShadow = true;
    root.add(w);
    wheels.push(w);
  }
  const lights = new THREE.Mesh(
    build([
      [box(0.36, 0.14, 0.04), 0xfff4d6, [-0.66, 0.86, 2.16]],
      [box(0.36, 0.14, 0.04), 0xfff4d6, [0.66, 0.86, 2.16]],
      [box(0.3, 0.14, 0.04), 0xff2020, [-0.7, 0.9, -2.16]],
      [box(0.3, 0.14, 0.04), 0xff2020, [0.7, 0.9, -2.16]],
    ]),
    lampMat,
  );
  root.add(lights);
  // roof light bar: red / blue halves, flashed by swapping colours
  const barGeo = build([
    [box(0.6, 0.14, 0.3), 0xff2a2a, [-0.32, 1.82, -0.1]],
    [box(0.6, 0.14, 0.3), 0x2a6bff, [0.32, 1.82, -0.1]],
  ]);
  const bar = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true }));
  root.add(bar);
  return { root, anim: wheels, lights, bar };
}

const MAKERS: Record<UnitKind, typeof walker> = { WALKER: walker, BIKE: bike, CAR: car };
const WHEEL_R: Record<UnitKind, number> = { WALKER: 1, BIKE: 0.36, CAR: 0.4 };

export interface UnitLayer {
  group: THREE.Group;
  update(prev: WorldState, cur: WorldState, alpha: number, time: number, dt: number, opts: { piloted: string | null; reduceFlashing: boolean; lang: 'zh' | 'en' }): void;
  /** interpolated position and yaw of a unit (for the chase camera / headlight) */
  pose(id: string): { pos: THREE.Vector3; yaw: number } | null;
}

export const UNIT_NAME: Record<'zh' | 'en', Record<UnitKind, string>> = {
  zh: { WALKER: '步行', BIKE: '自行车', CAR: '救援车' },
  en: { WALKER: 'On foot', BIKE: 'Bike', CAR: 'Car' },
};

export function createUnitLayer(): UnitLayer {
  const group = new THREE.Group();
  group.name = 'units';
  const views = new Map<string, View>();
  const yaws = new Map<string, number>();

  const make = (u: Unit): View => {
    const base = MAKERS[u.kind]();
    const labelEl = document.createElement('div');
    labelEl.className = 'gs-label gs-label-unit';
    labelEl.dataset.kind = u.kind;
    const label = new CSS2DObject(labelEl);
    label.position.set(0, u.kind === 'CAR' ? 3 : 2.5, 0);
    base.root.add(label);
    group.add(base.root);
    return { ...base, label, labelEl, labelKey: '', phase: 0 };
  };

  const tmp = new THREE.Vector3();
  return {
    group,
    pose(id) {
      const v = views.get(id);
      return v ? { pos: v.root.position, yaw: yaws.get(id) ?? 0 } : null;
    },
    update(prev, cur, alpha, time, dt, opts) {
      const prevById = new Map(prev.units.map((u) => [u.id, u]));
      for (const u of cur.units) {
        let v = views.get(u.id);
        if (!v) {
          v = make(u);
          views.set(u.id, v);
        }
        const p0 = prevById.get(u.id) ?? u;
        lerpV(p0.pos, u.pos, alpha, tmp);
        v.root.position.copy(tmp);
        const hx = p0.heading.x + (u.heading.x - p0.heading.x) * alpha;
        const hz = p0.heading.z + (u.heading.z - p0.heading.z) * alpha;
        const yaw = Math.atan2(hx, hz);
        yaws.set(u.id, yaw);
        const down = u.state === 'DOWN';
        v.root.rotation.set(down && u.kind === 'WALKER' ? -Math.PI / 2 : 0, yaw, down && u.kind === 'BIKE' ? Math.PI / 2.4 : 0);
        const speed = p0.speed + (u.speed - p0.speed) * alpha;
        if (u.kind === 'WALKER') {
          v.phase += dt * speed * 3.2;
          const swing = Math.sin(v.phase) * Math.min(0.7, Math.abs(speed) * 0.25);
          (v.anim[0] as THREE.Object3D).rotation.x = swing;
          (v.anim[1] as THREE.Object3D).rotation.x = -swing;
        } else {
          for (const w of v.anim) w.rotation.x += (dt * speed) / WHEEL_R[u.kind];
        }
        if (v.bar) {
          const m = v.bar.material as THREE.MeshBasicMaterial;
          const active = opts.piloted === u.id || Math.abs(u.speed) > 0.1;
          m.opacity = !active ? 0.25 : opts.reduceFlashing ? 0.8 : Math.sin(time * 14) > 0 ? 1 : 0.35;
          v.bar.scale.x = opts.reduceFlashing || !active ? 1 : Math.sin(time * 14) > 0 ? 1 : -1;
        }
        const atHome = Math.abs(u.pos.x - u.home.x) < 0.5 && Math.abs(u.pos.z - u.home.z) < 0.5;
        const key = `${u.state}|${Math.round(u.health)}|${u.kits}|${u.carrying.length}|${opts.piloted === u.id}|${opts.lang}`;
        if (key !== v.labelKey) {
          v.labelKey = key;
          v.labelEl.classList.toggle('sel', opts.piloted === u.id);
          v.labelEl.classList.toggle('fault', down);
          const extra = down ? (opts.lang === 'zh' ? '休整' : 'resting') : u.carrying.length ? `+${u.carrying.length}` : `${Math.round(u.health)}%`;
          v.labelEl.innerHTML = `<span class="g">${UNIT_GLYPH[u.kind]}</span><span>${UNIT_NAME[opts.lang][u.kind]} ${u.id}</span><span class="bat">${extra}</span>`;
        }
        v.label.visible = opts.piloted === u.id || !atHome || down;
      }
    },
  };
}
