/**
 * Renderer: owns the Three.js scene and post-processing. Reads immutable sim snapshots
 * and UI state only; it never mutates simulation state (design 5.1).
 */
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { Quality } from '../config/settings';
import type { RenderTarget } from '../game/controller';
import { sweepAngle } from '../sim/signals/radar';
import { SECTOR_SIZE, type Vec3, type WorldState } from '../sim/types';
import { sectorOf } from '../sim/world/sectors';
import { useStore } from '../state/store';
import { CameraRig } from './camera';
import { createCity, type CityMeshes } from './cityMesh';
import { createDrones, type DroneLayer } from './droneMesh';
import { createBursts, type FxBursts } from './fxBursts';
import { createGround, type GroundMeshes } from './ground';
import { createHazards, type HazardFx } from './hazardsFx';
import { createMarkers, type Markers } from './markers';
import { createCrtPass } from './post/crt';
import { createGlitchPass } from './post/glitch';
import { createNightVisionPass } from './post/nightVision';
import { createThermalPass } from './post/thermal';
import { createSky, MOON_DIR } from './sky';
import { Environment } from './environment';
import { resolveEnv, type EnvState } from './envModel';
import { createVegetation, type Vegetation } from './trees';
import { createUnitLayer, type UnitLayer } from './unitMesh';
import { surfaceAlt } from '../sim/world/voxelGrid';
import { disposeObject, LAYER_HEAT, LAYER_PICK } from './util';

export interface PickHandlers {
  drone(id: string): void;
  signal(id: string): void;
  ground(p: Vec3): void;
  hover(p: Vec3 | null): void;
}

export class Renderer implements RenderTarget {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private labels = new CSS2DRenderer();
  private rig!: CameraRig;
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private nv!: ShaderPass;
  private thermal!: ShaderPass;
  private glitchPass!: ShaderPass;
  private crt!: ShaderPass;
  private heatRT = new THREE.WebGLRenderTarget(640, 360);
  private sky = createSky();
  private env: Environment | null = null;
  private veg: Vegetation | null = null;
  private envSig = '';
  private world: THREE.Group | null = null;
  private city: CityMeshes | null = null;
  private ground: GroundMeshes | null = null;
  private hazards: HazardFx | null = null;
  private markers: Markers | null = null;
  private drones: DroneLayer | null = null;
  private units: UnitLayer | null = null;
  /** headlight of the piloted vehicle; always in the scene so materials never recompile */
  private headlight = new THREE.SpotLight(0xfff0d8, 0, 70, 0.62, 0.55, 1.1);
  private bursts: FxBursts | null = null;
  private cityRef: unknown = null;
  private time = 0;
  private glitchAmt = 0;
  private freeze = 0;
  private lastShake = -1;
  private quality: Quality = 'medium';
  private calls = 0;
  private raycaster = new THREE.Raycaster();
  private pointerDown: { x: number; y: number } | null = null;
  private lastHover = 0;
  private hoverPoint: THREE.Vector3 | null = null;
  private resizeObs: ResizeObserver;
  onFrameHook: ((camera: THREE.PerspectiveCamera, cur: WorldState) => void) | null = null;

  constructor(private container: HTMLElement, private picks: PickHandlers) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.15;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.domElement.className = 'gs-canvas';
    container.appendChild(this.gl.domElement);
    this.labels.domElement.className = 'gs-labels';
    container.appendChild(this.labels.domElement);
    this.scene.fog = new THREE.FogExp2(0x0a0b18, 0.0018);
    this.scene.background = new THREE.Color(0x020308);
    this.scene.add(this.sky.mesh, this.sky.moon);
    this.scene.add(this.headlight, this.headlight.target);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    const el = this.gl.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointermove', this.onMove);
  }

  setWorld(s: WorldState): void {
    if (this.world) {
      this.scene.remove(this.world);
      disposeObject(this.world);
    }
    const W = s.city.size * SECTOR_SIZE;
    this.world = new THREE.Group();
    this.city = createCity(s);
    this.ground = createGround(s);
    this.hazards = createHazards(s);
    this.markers = createMarkers();
    this.drones = createDrones();
    this.units = createUnitLayer();
    this.bursts = createBursts();
    this.veg = createVegetation(s);
    this.world.add(this.ground.group, this.veg.group, this.city.group, this.hazards.group, this.markers.group, this.drones.group, this.units.group, this.bursts.group);
    this.scene.add(this.world);
    this.cityRef = s.city;
    this.rig?.dispose();
    this.rig = new CameraRig(this.gl.domElement, W);
    this.rig.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const baseV = new THREE.Vector3(s.city.base.x, 0, s.city.base.z);
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('cam') === 'hero') this.rig.heroShot(baseV);
    else this.rig.startIntro(baseV);
    this.env?.dispose();
    this.env = new Environment(this.gl, this.scene, W);
    this.envSig = '';
    this.buildComposer();
    this.applyQuality(useStore.getState().settings.quality, true);
    this.resize();
  }

  private buildComposer(): void {
    this.composer?.dispose();
    // multisampled HDR target: post-processing otherwise loses the canvas MSAA (jagged edges)
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.quality === 'low' ? 0 : 4 });
    this.composer = new EffectComposer(this.gl, rt);
    this.composer.addPass(new RenderPass(this.scene, this.rig.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.45, 0.5, 0.95);
    this.composer.addPass(this.bloom);
    this.nv = createNightVisionPass();
    this.thermal = createThermalPass(this.heatRT.texture);
    this.glitchPass = createGlitchPass();
    this.crt = createCrtPass();
    this.composer.addPass(this.nv);
    this.composer.addPass(this.thermal);
    this.composer.addPass(this.glitchPass);
    this.composer.addPass(this.crt);
    this.composer.addPass(new OutputPass());
  }

  applyQuality(q: Quality, force = false): void {
    if (q === this.quality && !force) return;
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.gl.setPixelRatio(q === 'low' ? 1 : q === 'medium' ? Math.min(dpr, 1.5) : Math.min(dpr, 2));
    const shadows = q !== 'low';
    if (this.gl.shadowMap.enabled !== shadows) {
      this.gl.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    }
    this.envSig = '';
    this.hazards?.setLightCount(q === 'low' ? 2 : q === 'medium' ? 5 : 8);
    if (this.bloom) this.bloom.enabled = q !== 'low';
    if (this.composer && force === false) this.buildComposer();
    this.resize();
  }

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.gl.setSize(w, h, false);
    this.labels.setSize(w, h);
    this.rig?.resize(w, h);
    this.composer?.setSize(w, h);
    const pr = this.gl.getPixelRatio();
    this.heatRT.setSize(Math.floor((w * pr) / 2), Math.floor((h * pr) / 2));
    if (this.crt) this.crt.uniforms.uRes!.value = [w, h];
    if (this.thermal) this.thermal.uniforms.uTexel!.value = [2 / (w * pr), 2 / (h * pr)];
  }

  glitch(intensity: number): void {
    const st = useStore.getState().settings;
    if (st.reduceFlashing || st.fxIntensity <= 0) return;
    this.glitchAmt = Math.max(this.glitchAmt, intensity * st.fxIntensity);
    if (intensity >= 0.85 && st.fxIntensity > 0.5) this.freeze = 3;
  }

  rescueFx(p: Vec3): void {
    this.bursts?.spawn('rescue', p);
  }
  ghostFx(p: Vec3): void {
    this.bursts?.spawn('ghost', p);
  }
  dustFx(p: Vec3): void {
    this.bursts?.spawn('dust', p);
  }
  scanFx(p: Vec3, r: number): void {
    this.bursts?.spawn('scan', { x: p.x, y: 0.5, z: p.z }, r);
  }

  focus(p: { x: number; z: number }): void {
    this.rig?.focus(p);
  }

  get camera(): THREE.PerspectiveCamera {
    return this.rig.camera;
  }

  drawCalls(): number {
    return this.calls;
  }

  frame(prev: WorldState, cur: WorldState, alpha: number, dtMs: number): void {
    if (!this.world || cur.city !== this.cityRef) this.setWorld(cur);
    const dt = dtMs / 1000;
    this.time += dt;
    const st = useStore.getState();
    const set = st.settings;
    if (set.quality !== this.quality) this.applyQuality(set.quality);
    const flash = !set.reduceFlashing;
    this.city?.setFlash(flash);
    this.hazards?.setFlash(flash);
    this.rig.reducedMotion = set.reduceFlashing || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = this.rig.controls.target;
    this.city?.update(cur, dt, this.time);
    this.ground?.update(cur, this.time, sweepAngle(cur.tick) + (alpha * Math.PI * 2) / 40);
    this.hazards?.update(cur, this.time, target);
    const thermalOn = st.viewMode === 'thermal';
    const reticle = thermalOn ? (this.hoverPoint ?? target.clone()) : null;
    let radius = 40;
    if (reticle) {
      const smoke = cur.smoke[sectorOf(cur.city.size, reticle)] as number;
      if (smoke > 0.4) radius = 20;
    }
    this.markers?.update(cur, this.time, { selected: st.selected?.kind === 'signal' ? st.selected.id : null, reticle, reticleRadius: radius, thermal: thermalOn, nv: st.viewMode === 'nv', lang: set.lang });
    this.drones?.update(prev, cur, alpha, this.time, dt, { selected: st.selected?.kind === 'drone' ? st.selected.id : null, reduceFlashing: set.reduceFlashing, nv: st.viewMode === 'nv' });
    this.bursts?.update(dt);
    if (cur.lastShake.tick !== this.lastShake && cur.tick - cur.lastShake.tick < 10 && cur.lastShake.tick >= 0) {
      this.lastShake = cur.lastShake.tick;
      this.rig.shake(cur.lastShake.magnitude * 2.5);
    }
    this.units?.update(prev, cur, alpha, this.time, dt, { piloted: cur.pilot.target?.kind === 'unit' ? cur.pilot.target.id : null, reduceFlashing: set.reduceFlashing, lang: set.lang });
    const pose = this.pilotPose(prev, cur, alpha);
    if (pose && st.chaseCam) {
      this.rig.chase(pose.pos, pose.yaw, pose.dist, pose.height, dt, (x, z) => surfaceAlt(cur.grid, x, z));
    } else {
      this.rig.endChase();
      if (st.following) {
        const p = this.drones?.position(st.following);
        if (p) this.rig.follow(p, dt);
      }
    }
    this.rig.update(dt);
    this.updateHeadlight(pose);
    const cam = this.rig.camera;
    this.applyEnv(cur, set.timeOfDay, set.season);
    this.env?.update(this.time, target, cur.wind);
    this.veg?.update(this.time);
    this.sky.update(this.time);
    this.sky.mesh.position.copy(cam.position);
    this.sky.moon.position.copy(cam.position).addScaledVector(MOON_DIR, 1500);
    this.sky.moon.lookAt(cam.position);

    // post chain
    this.glitchAmt = Math.max(0, this.glitchAmt - dt * 1.4);
    this.nv.enabled = st.viewMode === 'nv';
    this.thermal.enabled = thermalOn;
    this.nv.uniforms.uTime!.value = this.time;
    this.nv.uniforms.uNoise!.value = flash ? 1 : 0.35;
    this.glitchPass.enabled = this.quality !== 'low' && this.glitchAmt > 0.001;
    this.glitchPass.uniforms.uAmt!.value = this.glitchAmt;
    this.glitchPass.uniforms.uTime!.value = this.time;
    this.crt.enabled = this.quality !== 'low' && set.crtOverlay;
    this.crt.uniforms.uTime!.value = this.time;
    this.crt.uniforms.uFlicker!.value = flash ? 1 : 0;
    if (this.freeze > 0 && flash) {
      this.freeze--;
      this.labels.render(this.scene, cam);
      return;
    }
    this.gl.info.autoReset = false;
    this.gl.info.reset();
    if (thermalOn) {
      const bg = this.scene.background;
      const fog = this.scene.fog;
      this.scene.background = new THREE.Color(0x000000);
      this.scene.fog = null;
      cam.layers.set(LAYER_HEAT);
      this.gl.setRenderTarget(this.heatRT);
      this.gl.clear();
      this.gl.render(this.scene, cam);
      this.gl.setRenderTarget(null);
      cam.layers.set(0);
      this.scene.background = bg;
      this.scene.fog = fog;
    }
    const usePost = this.quality !== 'low' || this.nv.enabled || this.thermal.enabled;
    if (usePost) this.composer.render(dt);
    else this.gl.render(this.scene, cam);
    this.calls = this.gl.info.render.calls;
    this.labels.render(this.scene, cam);
    this.onFrameHook?.(cam, cur);
  }

  /** Resolve time of day + season (visual only) and push it into every layer when it changes. */
  private applyEnv(cur: WorldState, time: Parameters<typeof resolveEnv>[0], season: Parameters<typeof resolveEnv>[1]): void {
    if (!this.env) return;
    const cfg = cur.config;
    const clockHour = cfg.durationTicks > 0 ? (cur.tick / cfg.durationTicks) * 6 : (cur.tick / 1200) % 24;
    const e = resolveEnv(time, season, clockHour);
    const sig = `${time}|${season}|${Math.round(e.hour * 30)}|${this.quality}`;
    if (sig === this.envSig) return;
    this.envSig = sig;
    this.env.apply(e, this.quality !== 'low');
    this.sky.setNight(1 - e.day);
    this.city?.setEnv(e);
    this.ground?.setEnv(e, this.env.sunDir);
    this.veg?.setEnv(e);
    if (this.bloom) this.bloom.strength = e.palette.bloom;
  }

  /** Interpolated pose of whatever the player is piloting, plus chase-camera distances for it. */
  private pilotPose(prev: WorldState, cur: WorldState, alpha: number): { pos: THREE.Vector3; yaw: number; dist: number; height: number; drone: boolean } | null {
    const t = cur.pilot.target;
    if (!t) return null;
    if (t.kind === 'unit') {
      const p = this.units?.pose(t.id);
      const u = cur.units.find((x) => x.id === t.id);
      if (!p || !u) return null;
      const cam = u.kind === 'WALKER' ? [6.5, 2.8] : u.kind === 'BIKE' ? [8, 3.2] : [12, 4.6];
      return { pos: p.pos, yaw: p.yaw, dist: cam[0] as number, height: cam[1] as number, drone: false };
    }
    const pos = this.drones?.position(t.id);
    const d1 = cur.drones.find((x) => x.id === t.id);
    if (!pos || !d1) return null;
    const d0 = prev.drones.find((x) => x.id === t.id) ?? d1;
    const h1 = d1.heading ?? { x: 0, z: 1 };
    const h0 = d0.heading ?? h1;
    const yaw = Math.atan2(h0.x + (h1.x - h0.x) * alpha, h0.z + (h1.z - h0.z) * alpha);
    return { pos, yaw, dist: 16, height: 6, drone: true };
  }

  private updateHeadlight(pose: { pos: THREE.Vector3; yaw: number; drone: boolean } | null): void {
    const night = 1 - (this.env?.current?.day ?? 0);
    const l = this.headlight;
    if (!pose || night < 0.25) {
      l.intensity = 0;
      return;
    }
    const fx = Math.sin(pose.yaw);
    const fz = Math.cos(pose.yaw);
    if (pose.drone) {
      l.position.set(pose.pos.x + fx, pose.pos.y - 0.5, pose.pos.z + fz);
      l.target.position.set(pose.pos.x + fx * 10, 0, pose.pos.z + fz * 10);
    } else {
      l.position.set(pose.pos.x + fx * 1.2, pose.pos.y + 1.4, pose.pos.z + fz * 1.2);
      l.target.position.set(pose.pos.x + fx * 16, pose.pos.y, pose.pos.z + fz * 16);
    }
    l.target.updateMatrixWorld();
    l.intensity = 120 * night;
  }

  /** Current environment (for UI / tests). */
  get environment(): EnvState | null {
    return this.env?.current ?? null;
  }

  // ---- picking
  private ndc(e: PointerEvent): THREE.Vector2 {
    const r = this.gl.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private groundAt(v: THREE.Vector2): THREE.Vector3 | null {
    this.raycaster.setFromCamera(v, this.rig.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit) ? hit : null;
  }

  private onDown = (e: PointerEvent): void => {
    this.pointerDown = { x: e.clientX, y: e.clientY };
  };

  private onMove = (e: PointerEvent): void => {
    if (useStore.getState().viewMode !== 'thermal') {
      this.hoverPoint = null;
      return;
    }
    const now = performance.now();
    if (now - this.lastHover < 30) return;
    this.lastHover = now;
    this.hoverPoint = this.groundAt(this.ndc(e));
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.pointerDown || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - this.pointerDown.x, e.clientY - this.pointerDown.y);
    this.pointerDown = null;
    if (moved > 6 || !this.rig) return;
    const v = this.ndc(e);
    const thermalOn = useStore.getState().viewMode === 'thermal';
    if (!thermalOn) {
      this.raycaster.setFromCamera(v, this.rig.camera);
      this.raycaster.layers.set(LAYER_PICK);
      const dHit = this.drones ? this.raycaster.intersectObjects(this.drones.picks, false)[0] : undefined;
      if (dHit) {
        this.picks.drone(String(dHit.object.userData.droneId));
        return;
      }
      this.raycaster.layers.set(0);
    }
    const g = this.groundAt(v);
    if (g) this.picks.ground({ x: g.x, y: 0, z: g.z });
  };

  dispose(): void {
    this.resizeObs.disconnect();
    const el = this.gl.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointermove', this.onMove);
    if (this.world) disposeObject(this.world);
    this.rig?.dispose();
    this.composer?.dispose();
    this.heatRT.dispose();
    this.env?.dispose();
    this.gl.dispose();
    el.remove();
    this.labels.domElement.remove();
  }
}
