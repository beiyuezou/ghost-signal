/** SOS signal markers (instanced rings + light pillars + labels), victims and the thermal reticle. */
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Lang } from '../config/settings';
import type { SosSignal, WorldState } from '../sim/types';
import { surfaceAlt } from '../sim/world/voxelGrid';
import { LAYER_HEAT, STATE_COLOR } from './util';

const MAX = 96;
const GLYPH: Record<string, string> = { DETECTED: '?', CONFIRMED: '✚', GHOST: '◌', RESOLVED: '✓', EXPIRED: '×' };

export interface Markers {
  group: THREE.Group;
  rings: THREE.InstancedMesh;
  ringIds: string[];
  update(s: WorldState, time: number, opts: { selected: string | null; reticle: THREE.Vector3 | null; reticleRadius: number; thermal: boolean; nv: boolean; lang: Lang }): void;
}

export function createMarkers(): Markers {
  const group = new THREE.Group();
  const ringGeo = new THREE.RingGeometry(0.9, 1, 72).rotateX(-Math.PI / 2);
  const aColor = new Float32Array(MAX * 3);
  const aAlpha = new Float32Array(MAX);
  const aSel = new Float32Array(MAX);
  ringGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColor, 3));
  ringGeo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(aAlpha, 1));
  ringGeo.setAttribute('aSel', new THREE.InstancedBufferAttribute(aSel, 1));
  const uni = { uTime: { value: 0 } };
  const ringMat = new THREE.ShaderMaterial({
    uniforms: uni,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aAlpha; attribute float aSel; varying vec3 vC; varying float vA; varying float vS; varying vec2 vL;
      void main(){ vC = aColor; vA = aAlpha; vS = aSel; vL = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vC; varying float vA; varying float vS; varying vec2 vL;
      void main(){
        float ang = atan(vL.y, vL.x);
        float dash = step(0.35, fract(ang * 6.0 / 3.14159 + uTime * 0.25));
        float a = vA * (0.55 + 0.45 * dash) * (1.0 + vS);
        gl_FragColor = vec4(vC * (1.2 + vS), a);
      }`,
  });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, MAX);
  rings.count = 0;
  rings.frustumCulled = false;
  rings.renderOrder = 6;
  group.add(rings);

  // pulse ring (expanding) shares attributes through a second instanced mesh
  const pulseGeo = new THREE.RingGeometry(0.97, 1, 48).rotateX(-Math.PI / 2);
  pulseGeo.setAttribute('aColor', ringGeo.getAttribute('aColor'));
  pulseGeo.setAttribute('aAlpha', ringGeo.getAttribute('aAlpha'));
  const pulse = new THREE.InstancedMesh(
    pulseGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aColor; attribute float aAlpha; varying vec3 vC; varying float vA; void main(){ vC = aColor; vA = aAlpha; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ gl_FragColor = vec4(vC, vA * 0.6); }`,
    }),
    MAX,
  );
  pulse.count = 0;
  pulse.frustumCulled = false;
  group.add(pulse);

  const beamGeo = new THREE.CylinderGeometry(0.35, 0.9, 1, 10, 1, true).translate(0, 0.5, 0);
  beamGeo.setAttribute('aColor', ringGeo.getAttribute('aColor'));
  beamGeo.setAttribute('aAlpha', ringGeo.getAttribute('aAlpha'));
  const beams = new THREE.InstancedMesh(
    beamGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aColor; attribute float aAlpha; varying vec3 vC; varying float vA; varying float vY; void main(){ vC = aColor; vA = aAlpha; vY = position.y; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vC; varying float vA; varying float vY; void main(){ gl_FragColor = vec4(vC, vA * 0.5 * pow(1.0 - vY, 1.6)); }`,
    }),
    MAX,
  );
  beams.count = 0;
  beams.frustumCulled = false;
  group.add(beams);

  // victims: visible beacons (confirmed) and heat proxies (thermal layer)
  const capsule = new THREE.CapsuleGeometry(0.4, 1.1, 4, 8).rotateZ(Math.PI / 2);
  const beacon = new THREE.InstancedMesh(capsule, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }), 256);
  beacon.count = 0;
  beacon.frustumCulled = false;
  group.add(beacon);
  const heatUni = { uReticle: { value: new THREE.Vector3() }, uRadius: { value: 40 }, uTime: uni.uTime };
  const heat = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1.6, 12, 8),
    new THREE.ShaderMaterial({
      uniforms: heatUni,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `uniform vec3 uReticle; uniform float uRadius; varying float vA; varying vec3 vN;
        void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position,1.0); float d = distance(w.xz, uReticle.xz); vA = smoothstep(uRadius, uRadius * 0.75, d); vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime; varying float vA; varying vec3 vN; void main(){ float r = 0.75 + 0.25 * sin(uTime * 3.0); gl_FragColor = vec4(vec3(vA * r * (0.5 + 0.5 * abs(vN.y))), 1.0); }`,
    }),
    256,
  );
  heat.layers.set(LAYER_HEAT);
  heat.count = 0;
  heat.frustumCulled = false;
  group.add(heat);

  // thermal reticle
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.96, 1, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffcf3a, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
  );
  reticle.visible = false;
  reticle.renderOrder = 7;
  group.add(reticle);

  const labels = new Map<string, { obj: CSS2DObject; el: HTMLDivElement; key: string }>();
  const ringIds: string[] = [];
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();

  const visibleSignal = (s: WorldState, sig: SosSignal) => {
    if (sig.firstSeen < 0) return false;
    if (sig.state === 'DETECTED' || sig.state === 'CONFIRMED') return true;
    return s.tick - (sig.lastSwept >= 0 ? Math.max(sig.lastSwept, sig.firstSeen) : sig.firstSeen) < 90;
  };

  return {
    group,
    rings,
    ringIds,
    update(s, time, opts) {
      uni.uTime.value = time;
      ringIds.length = 0;
      let k = 0;
      const seen = new Set<string>();
      for (const sig of s.signals) {
        if (!visibleSignal(s, sig) || k >= MAX) continue;
        const stale = Math.min(1, (s.tick - Math.max(sig.lastSwept, sig.firstSeen)) / 160);
        const fade = sig.state === 'DETECTED' || sig.state === 'CONFIRMED' ? 1 - stale * 0.55 : 0.5;
        const y = surfaceAlt(s.grid, sig.pos.x, sig.pos.z) + 0.4;
        const r = Math.max(4, sig.errorRadius);
        m4.makeScale(r, 1, r).setPosition(sig.pos.x, y, sig.pos.z);
        rings.setMatrixAt(k, m4);
        const p = (time * 0.6 + k * 0.37) % 1;
        m4.makeScale(r * (0.2 + p * 1.1), 1, r * (0.2 + p * 1.1)).setPosition(sig.pos.x, y + 0.1, sig.pos.z);
        pulse.setMatrixAt(k, m4);
        m4.makeScale(1, sig.state === 'CONFIRMED' ? 70 : 45, 1).setPosition(sig.pos.x, y, sig.pos.z);
        beams.setMatrixAt(k, m4);
        col.setHex(sig.suspectedGhost && sig.state === 'DETECTED' ? 0x7ff6ff : (STATE_COLOR[sig.state] ?? 0xffffff));
        aColor.set([col.r, col.g, col.b], k * 3);
        aAlpha[k] = fade * (sig.state === 'GHOST' ? 0.6 : 0.9) * (1 - p * 0.3);
        aSel[k] = opts.selected === sig.id ? 1 : 0;
        ringIds.push(sig.id);
        k++;
        seen.add(sig.id);
        // label
        let lab = labels.get(sig.id);
        if (!lab) {
          const el = document.createElement('div');
          el.className = 'gs-label gs-label-signal';
          const obj = new CSS2DObject(el);
          group.add(obj);
          lab = { obj, el, key: '' };
          labels.set(sig.id, lab);
        }
        lab.obj.position.set(sig.pos.x, y + (sig.state === 'CONFIRMED' ? 14 : 10), sig.pos.z);
        const pr = sig.priority?.score ?? 0;
        const key = `${sig.state}|${pr}|${sig.peopleEstimate}|${sig.suspectedGhost}|${opts.selected === sig.id}|${opts.lang}`;
        if (key !== lab.key) {
          lab.el.dataset.state = sig.suspectedGhost && sig.state === 'DETECTED' ? 'SUSPECT' : sig.state;
          lab.el.classList.toggle('sel', opts.selected === sig.id);
          const glyph = GLYPH[sig.state] ?? '·';
          const body = sig.state === 'DETECTED' || sig.state === 'CONFIRMED' ? `<b>P${pr}</b> ×${sig.peopleEstimate}` : sig.state === 'GHOST' ? (opts.lang === 'zh' ? '幽灵' : 'GHOST') : '';
          lab.el.innerHTML = `<span class="g">${glyph}</span><span>${sig.id}</span>${body ? `<span>${body}</span>` : ''}`;
          lab.key = key;
        }
        lab.obj.element.style.opacity = String(fade);
      }
      for (const [id, lab] of labels) {
        if (seen.has(id)) continue;
        group.remove(lab.obj);
        lab.el.remove();
        labels.delete(id);
      }
      rings.count = pulse.count = beams.count = k;
      rings.instanceMatrix.needsUpdate = pulse.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
      (ringGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (ringGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
      (ringGeo.getAttribute('aSel') as THREE.BufferAttribute).needsUpdate = true;

      // victims
      const confirmed = new Set(s.signals.filter((x) => x.state === 'CONFIRMED').map((x) => x.id));
      let b = 0;
      let h = 0;
      for (const v of s.victims) {
        if (v.state !== 'TRAPPED' && v.state !== 'SUPPLIED') continue;
        const appeared = s.signals.find((x) => x.id === v.signalId);
        if (!appeared || s.tick < appeared.appearAt) continue;
        m4.makeTranslation(v.pos.x, v.pos.y + 0.5, v.pos.z);
        if (h < 256) heat.setMatrixAt(h++, m4);
        if (confirmed.has(v.signalId) && b < 256) {
          beacon.setMatrixAt(b, m4);
          const blink = 0.6 + 0.4 * Math.sin(time * 4 + b);
          col.setHex(v.state === 'SUPPLIED' ? 0x7ff6ff : 0xff8a2a).multiplyScalar(opts.nv ? 1.6 : blink);
          beacon.setColorAt(b, col);
          b++;
        }
      }
      beacon.count = b;
      heat.count = h;
      beacon.instanceMatrix.needsUpdate = true;
      if (beacon.instanceColor) beacon.instanceColor.needsUpdate = true;
      heat.instanceMatrix.needsUpdate = true;

      if (opts.thermal && opts.reticle) {
        reticle.visible = true;
        reticle.position.set(opts.reticle.x, surfaceAlt(s.grid, opts.reticle.x, opts.reticle.z) + 0.6, opts.reticle.z);
        reticle.scale.setScalar(opts.reticleRadius);
        heatUni.uReticle.value.copy(opts.reticle);
        heatUni.uRadius.value = opts.reticleRadius;
      } else {
        reticle.visible = false;
        heatUni.uRadius.value = 0.001;
      }
    },
  };
}
