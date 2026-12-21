/** Procedural drones (body, rotors, nav lights, search beam, labels), flowing route lines (R7.1, R7.2). */
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Drone, DroneKind, WorldState } from '../sim/types';
import { KIND_COLOR, KIND_GLYPH, LAYER_HEAT, LAYER_PICK, lerpV } from './util';

const MAX_PATH = 200;

interface DroneView {
  root: THREE.Group;
  body: THREE.Group;
  rotors: THREE.Mesh;
  strobe: THREE.Mesh;
  beam: THREE.Mesh;
  ring: THREE.Mesh;
  winch: THREE.Line;
  label: CSS2DObject;
  labelEl: HTMLDivElement;
  labelKey: string;
  pick: THREE.Mesh;
  line: THREE.Line;
  lineGeo: THREE.BufferGeometry;
  linePos: Float32Array;
  lineDist: Float32Array;
  yaw: number;
  last: THREE.Vector3;
}

function rotorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grd.addColorStop(0, 'rgba(200,220,255,0.0)');
  grd.addColorStop(0.7, 'rgba(200,220,255,0.18)');
  grd.addColorStop(1, 'rgba(200,220,255,0.0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(220,235,255,0.55)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(6, 32);
  g.lineTo(58, 32);
  g.stroke();
  return new THREE.CanvasTexture(c);
}

function bodyGeometry(kind: DroneKind): THREE.BufferGeometry {
  if (kind === 'SCOUT') return new THREE.OctahedronGeometry(1.1, 0).scale(1, 0.45, 1.4);
  if (kind === 'COURIER') return mergeGeometries([new THREE.BoxGeometry(1.9, 0.8, 1.9), new THREE.BoxGeometry(1.2, 0.7, 1.2).translate(0, -0.7, 0)]);
  return new THREE.CylinderGeometry(1.6, 1.6, 0.9, 6);
}

export interface DroneLayer {
  group: THREE.Group;
  picks: THREE.Mesh[];
  update(prev: WorldState, cur: WorldState, alpha: number, time: number, dt: number, opts: { selected: string | null; reduceFlashing: boolean; nv: boolean }): void;
  position(id: string): THREE.Vector3 | null;
}

export function createDrones(): DroneLayer {
  const group = new THREE.Group();
  const views = new Map<string, DroneView>();
  const rotorTex = rotorTexture();
  const armGeo = mergeGeometries([
    new THREE.BoxGeometry(4.2, 0.14, 0.18).rotateY(Math.PI / 4),
    new THREE.BoxGeometry(4.2, 0.14, 0.18).rotateY(-Math.PI / 4),
  ]);
  const rotorGeo = mergeGeometries(
    [
      [1.5, 1.5],
      [-1.5, 1.5],
      [1.5, -1.5],
      [-1.5, -1.5],
    ].map(([x, z]) => new THREE.CircleGeometry(0.95, 20).rotateX(-Math.PI / 2).translate(x as number, 0.18, z as number)),
  );
  const picks: THREE.Mesh[] = [];
  const pickGeo = new THREE.SphereGeometry(4.5, 8, 6);
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  const heatGeo = new THREE.SphereGeometry(1.4, 8, 6);
  const heatMat = new THREE.MeshBasicMaterial({ color: 0x9a9a9a });

  const make = (d: Drone): DroneView => {
    const color = KIND_COLOR[d.kind] ?? 0xffffff;
    const root = new THREE.Group();
    const body = new THREE.Group();
    const hull = new THREE.Mesh(bodyGeometry(d.kind), new THREE.MeshLambertMaterial({ color: 0x20252c, emissive: color, emissiveIntensity: 0.18 }));
    const arms = new THREE.Mesh(armGeo, new THREE.MeshLambertMaterial({ color: 0x15181c }));
    const rotorMat = new THREE.MeshBasicMaterial({ map: rotorTex.clone(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    rotorMat.map!.center.set(0.5, 0.5);
    rotorMat.map!.needsUpdate = true;
    const rotors = new THREE.Mesh(rotorGeo, rotorMat);
    const port = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    port.position.set(-1.6, 0, 1.6);
    const star = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), new THREE.MeshBasicMaterial({ color: 0x2aff5a }));
    star.position.set(1.6, 0, 1.6);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    strobe.position.set(0, 0.5, 0);
    body.add(hull, arms, rotors, port, star, strobe);
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(7, 26, 20, 1, true).translate(0, -13, 0),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(color) } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: `varying float vY; void main(){ vY = -position.y / 26.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 uColor; varying float vY; void main(){ gl_FragColor = vec4(uColor, 0.16 * pow(1.0 - vY, 2.0)); }`,
      }),
    );
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb000, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ring.visible = false;
    const winchGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -10, 0)]);
    const winch = new THREE.Line(winchGeo, new THREE.LineBasicMaterial({ color: 0xc38bff, transparent: true, opacity: 0.8 }));
    winch.visible = false;
    const heatProxy = new THREE.Mesh(heatGeo, heatMat);
    heatProxy.layers.set(LAYER_HEAT);
    root.add(body, beam, ring, winch, heatProxy);
    const pick = new THREE.Mesh(pickGeo, pickMat);
    pick.layers.set(LAYER_PICK);
    pick.userData.droneId = d.id;
    root.add(pick);
    picks.push(pick);
    const labelEl = document.createElement('div');
    labelEl.className = 'gs-label gs-label-drone';
    labelEl.dataset.kind = d.kind;
    labelEl.style.setProperty('--c', `#${color.toString(16).padStart(6, '0')}`);
    const label = new CSS2DObject(labelEl);
    label.position.set(0, 4.5, 0);
    root.add(label);
    group.add(root);

    const linePos = new Float32Array(MAX_PATH * 3);
    const lineDist = new Float32Array(MAX_PATH);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    lineGeo.setAttribute('aDist', new THREE.BufferAttribute(lineDist, 1));
    lineGeo.setDrawRange(0, 0);
    const line = new THREE.Line(
      lineGeo,
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uSel: { value: 0 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute float aDist; varying float vD; void main(){ vD = aDist; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uSel; varying float vD;
          void main(){ float dash = step(0.5, fract((vD - uTime * 9.0) / 5.0)); gl_FragColor = vec4(uColor, (0.35 + 0.5 * dash) * (0.6 + uSel * 0.4)); }`,
      }),
    );
    line.frustumCulled = false;
    group.add(line);
    return { root, body, rotors, strobe, beam, ring, winch, label, labelEl, labelKey: '', pick, line, lineGeo, linePos, lineDist, yaw: 0, last: new THREE.Vector3(d.pos.x, d.pos.y, d.pos.z) };
  };

  const tmp = new THREE.Vector3();
  const curve = new THREE.CatmullRomCurve3([], false, 'centripetal');

  return {
    group,
    picks,
    position: (id) => views.get(id)?.root.position ?? null,
    update(prev, cur, alpha, time, dt, opts) {
      const prevById = new Map(prev.drones.map((d) => [d.id, d]));
      for (const d of cur.drones) {
        let v = views.get(d.id);
        if (!v) {
          v = make(d);
          views.set(d.id, v);
        }
        const p0 = prevById.get(d.id) ?? d;
        lerpV(p0.pos, d.pos, alpha, tmp);
        if (d.fault?.kind === 'GPS_DRIFT') tmp.add(new THREE.Vector3(Math.sin(time * 13) * 0.8, 0, Math.cos(time * 11) * 0.8));
        const lost = d.state === 'LOST';
        v.root.position.copy(tmp);
        const mv = tmp.clone().sub(v.last);
        if (d.state === 'MANUAL' && d.heading) v.yaw = Math.atan2(d.heading.x, d.heading.z);
        else if (mv.x * mv.x + mv.z * mv.z > 1e-4) v.yaw = Math.atan2(mv.x, mv.z);
        v.last.copy(tmp);
        const airborne = d.state === 'EN_ROUTE' || d.state === 'ON_TASK' || d.state === 'RETURNING' || d.state === 'FAULT' || d.state === 'MANUAL';
        v.body.rotation.set(lost ? 1.2 : airborne ? 0.12 : 0, v.yaw, lost ? 0.6 : 0);
        const map = (v.rotors.material as THREE.MeshBasicMaterial).map as THREE.Texture;
        if (!lost) map.rotation += dt * (airborne ? 40 : 6);
        v.rotors.visible = !lost;
        const strobeOn = opts.reduceFlashing ? true : Math.sin(time * 9 + d.idx) > 0.85;
        // parked drones keep their strobes off: the chase camera passes right by the pads
        v.strobe.visible = !lost && airborne && strobeOn;
        v.beam.visible = (d.state === 'EN_ROUTE' || d.state === 'ON_TASK' || d.state === 'MANUAL') && !lost;
        (v.beam.material as THREE.ShaderMaterial).uniforms.uColor!.value.setHex(d.state === 'ON_TASK' ? 0xffffff : (KIND_COLOR[d.kind] ?? 0xffffff));
        v.ring.visible = d.state === 'FAULT' || !!d.fault || opts.selected === d.id;
        (v.ring.material as THREE.MeshBasicMaterial).color.setHex(d.fault ? 0xffb000 : 0x39ff6a);
        (v.ring.material as THREE.MeshBasicMaterial).opacity = d.fault && !opts.reduceFlashing ? 0.5 + 0.5 * Math.sin(time * 8) : 0.8;
        // lifter winch during extraction
        const m = d.missionId ? cur.missions.find((x) => x.id === d.missionId) : undefined;
        if (d.kind === 'LIFTER' && d.state === 'ON_TASK' && m?.type === 'EXTRACT') {
          const sig = cur.signals.find((x) => x.id === m.targetSignalId);
          const vic = cur.victims.find((x) => x.signalId === sig?.id && (x.state === 'TRAPPED' || x.state === 'SUPPLIED'));
          const depth = vic ? Math.max(1, tmp.y - vic.pos.y) : 4;
          const pos = v.winch.geometry.getAttribute('position') as THREE.BufferAttribute;
          pos.setXYZ(1, 0, -depth * (0.6 + 0.4 * Math.sin(time * 1.5) ** 2), 0);
          pos.needsUpdate = true;
          v.winch.visible = true;
        } else v.winch.visible = false;
        // label
        const key = `${d.state}|${Math.round(d.battery)}|${d.fault?.kind ?? ''}|${opts.selected === d.id}`;
        if (key !== v.labelKey) {
          v.labelEl.dataset.state = d.state;
          v.labelEl.classList.toggle('sel', opts.selected === d.id);
          v.labelEl.classList.toggle('fault', !!d.fault);
          v.labelEl.innerHTML = `<span class="g">${KIND_GLYPH[d.kind]}</span><span>${d.id}</span><span class="bat">${Math.round(d.battery)}%</span>${d.fault ? '<span class="warn">⚠</span>' : ''}`;
          v.labelKey = key;
        }
        // route line (rebuild when the path or progress changes)
        const lm = v.line.material as THREE.ShaderMaterial;
        lm.uniforms.uTime!.value = time;
        lm.uniforms.uSel!.value = opts.selected === d.id ? 1 : 0;
        if (d.path && d.pathIdx < d.path.length && !lost) {
          const pts = [tmp.clone(), ...d.path.slice(d.pathIdx).map((p) => new THREE.Vector3(p.x, p.y, p.z))];
          let samples: THREE.Vector3[];
          if (pts.length >= 3) {
            curve.points = pts;
            samples = curve.getPoints(Math.min(MAX_PATH - 1, pts.length * 10));
          } else samples = pts;
          let dist = 0;
          const count = Math.min(MAX_PATH, samples.length);
          for (let i = 0; i < count; i++) {
            const sp = samples[i] as THREE.Vector3;
            if (i > 0) dist += sp.distanceTo(samples[i - 1] as THREE.Vector3);
            v.linePos[i * 3] = sp.x;
            v.linePos[i * 3 + 1] = sp.y;
            v.linePos[i * 3 + 2] = sp.z;
            v.lineDist[i] = dist;
          }
          v.lineGeo.setDrawRange(0, count);
          (v.lineGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
          (v.lineGeo.getAttribute('aDist') as THREE.BufferAttribute).needsUpdate = true;
          v.line.visible = true;
        } else v.line.visible = false;
        v.label.visible = !(d.state === 'IDLE' || d.state === 'CHARGING') || opts.selected === d.id;
        v.labelEl.style.opacity = lost ? '0.5' : '1';
        if (opts.nv) (v.strobe.material as THREE.MeshBasicMaterial).color.setHex(0xffffff);
      }
    },
  };
}
