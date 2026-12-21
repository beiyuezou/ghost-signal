/** Orbit camera with follow, focus animation, intro fly-in, aftershock shake (R7.2, 5.9) and a chase cam for piloting (R23). */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private focusFrom: THREE.Vector3 | null = null;
  private focusTo: THREE.Vector3 | null = null;
  private focusT = 0;
  private shakeMag = 0;
  private shakeT = 0;
  private world: number;
  private intro = 0;
  private introFrom = new THREE.Vector3();
  private introTo = new THREE.Vector3();
  reducedMotion = false;
  /** chase camera state (piloting) */
  private chasing = false;
  private chaseLook = new THREE.Vector3();
  private chaseZoom = 1;
  private dom: HTMLElement;

  constructor(dom: HTMLElement, worldSize: number) {
    this.dom = dom;
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    this.world = worldSize;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 4000);
    this.controls = new OrbitControls(this.camera, dom);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.minDistance = 25;
    c.maxDistance = worldSize * 1.7;
    c.maxPolarAngle = 1.38;
    c.screenSpacePanning = false;
    c.zoomSpeed = 1.1;
    c.listenToKeyEvents = () => undefined;
    c.target.set(worldSize / 2, 0, worldSize / 2);
    this.camera.position.set(worldSize * 0.5 + worldSize * 0.45, worldSize * 0.55, worldSize * 0.5 + worldSize * 0.62);
  }

  startIntro(base: THREE.Vector3): void {
    this.introTo.copy(this.camera.position);
    this.controls.target.set(base.x, 0, base.z);
    if (this.reducedMotion) {
      this.camera.position.set(base.x + this.world * 0.42, this.world * 0.5, base.z + this.world * 0.55);
      return;
    }
    this.introTo.set(base.x + this.world * 0.42, this.world * 0.5, base.z + this.world * 0.55);
    this.introFrom.set(base.x - this.world * 1.2, this.world * 1.6, base.z - this.world * 0.9);
    this.camera.position.copy(this.introFrom);
    this.intro = 0.0001;
  }

  /** `?cam=hero`: low drone shot from the base across the rooftops, for screenshots and recordings. */
  heroShot(base: THREE.Vector3): void {
    this.intro = 0;
    // look from the base toward the far side of the city (diagonal when the base sits near the centre)
    const c = this.world / 2;
    let dx = c - base.x;
    let dz = c - base.z;
    if (Math.hypot(dx, dz) < this.world * 0.15) {
      dx = -0.8;
      dz = -0.6;
    }
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    this.controls.target.set(base.x + ux * this.world * 0.35, 12, base.z + uz * this.world * 0.35);
    this.camera.position.set(base.x - ux * 40, 78, base.z - uz * 40);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  focus(p: { x: number; y?: number; z: number }, distance = 130): void {
    this.focusFrom = this.controls.target.clone();
    this.focusTo = new THREE.Vector3(p.x, 0, p.z);
    this.focusT = 0;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.desiredDist = distance;
    this.desiredDir = dir;
  }

  private desiredDist = 0;
  private desiredDir: THREE.Vector3 | null = null;

  shake(magnitude: number): void {
    if (this.reducedMotion) return;
    this.shakeMag = magnitude;
    this.shakeT = 1.6;
  }

  /** Move target (and camera with it) to follow a point. */
  follow(p: THREE.Vector3, dt: number): void {
    const k = 1 - Math.exp(-dt * 4);
    const delta = new THREE.Vector3(p.x, Math.max(0, p.y - 20), p.z).sub(this.controls.target).multiplyScalar(k);
    this.controls.target.add(delta);
    this.camera.position.add(delta);
    const off = this.camera.position.clone().sub(this.controls.target);
    const dist = off.length();
    if (dist < 70) this.camera.position.copy(this.controls.target).addScaledVector(off.normalize(), dist + (70 - dist) * k);
  }

  private onWheel = (e: WheelEvent): void => {
    if (this.chasing) this.chaseZoom = Math.min(2.5, Math.max(0.5, this.chaseZoom * (e.deltaY > 0 ? 1.1 : 0.9)));
  };

  get isChasing(): boolean {
    return this.chasing;
  }

  /**
   * Third-person camera behind a piloted vehicle. `floor(x, z)` is the rooftop / rubble height there,
   * so the camera rides over buildings instead of clipping into them.
   */
  chase(p: THREE.Vector3, yaw: number, dist: number, height: number, dt: number, floor: (x: number, z: number) => number): void {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const d = dist * this.chaseZoom;
    const want = new THREE.Vector3(p.x - fx * d, p.y + height * this.chaseZoom, p.z - fz * d);
    // ride above whatever is between the vehicle and the camera
    for (const t of [1, 0.66, 0.33]) {
      const top = floor(p.x - fx * d * t, p.z - fz * d * t) + 1.5;
      if (want.y < top) want.y = top;
    }
    const look = new THREE.Vector3(p.x + fx * d * 0.6, p.y + height * 0.3, p.z + fz * d * 0.6);
    if (!this.chasing) {
      this.chasing = true;
      this.controls.enabled = false;
      this.intro = 0;
      this.focusTo = null;
      this.chaseLook.copy(this.controls.target);
    }
    const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 5);
    this.camera.position.lerp(want, k);
    this.chaseLook.lerp(look, this.reducedMotion ? 1 : 1 - Math.exp(-dt * 8));
    this.controls.target.copy(this.chaseLook);
    this.camera.lookAt(this.chaseLook);
  }

  /** Back to the orbit camera, looking at where the vehicle is. */
  endChase(): void {
    if (!this.chasing) return;
    this.chasing = false;
    this.controls.enabled = true;
    this.controls.target.set(this.chaseLook.x, 0, this.chaseLook.z);
    const off = this.camera.position.clone().sub(this.controls.target);
    if (off.length() < 60) this.camera.position.copy(this.controls.target).addScaledVector(off.normalize(), 60);
  }

  private shakeOff = new THREE.Vector3();

  update(dt: number): void {
    this.camera.position.sub(this.shakeOff);
    this.shakeOff.set(0, 0, 0);
    if (this.chasing) {
      this.applyShake(dt);
      return;
    }
    if (this.intro > 0) {
      this.intro = Math.min(1, this.intro + dt / 3.2);
      const e = 1 - Math.pow(1 - this.intro, 3);
      this.camera.position.lerpVectors(this.introFrom, this.introTo, e);
      if (this.intro >= 1) this.intro = 0;
    }
    if (this.focusTo && this.focusFrom) {
      this.focusT = Math.min(1, this.focusT + dt / 0.7);
      const e = 1 - Math.pow(1 - this.focusT, 3);
      const before = this.controls.target.clone();
      this.controls.target.lerpVectors(this.focusFrom, this.focusTo, e);
      this.camera.position.add(this.controls.target.clone().sub(before));
      if (this.desiredDir) {
        const cur = this.camera.position.distanceTo(this.controls.target);
        const d = cur + (this.desiredDist - cur) * Math.min(1, dt * 4);
        this.camera.position.copy(this.controls.target).addScaledVector(this.camera.position.clone().sub(this.controls.target).normalize(), d);
      }
      if (this.focusT >= 1) {
        this.focusTo = null;
        this.desiredDir = null;
      }
    }
    // keep target inside the city
    const t = this.controls.target;
    const cx = Math.min(this.world + 20, Math.max(-20, t.x));
    const cz = Math.min(this.world + 20, Math.max(-20, t.z));
    if (cx !== t.x || cz !== t.z) {
      this.camera.position.x += cx - t.x;
      this.camera.position.z += cz - t.z;
      t.x = cx;
      t.z = cz;
    }
    this.controls.update();
    this.applyShake(dt);
  }

  private applyShake(dt: number): void {
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const m = this.shakeMag * Math.max(0, this.shakeT / 1.6) * 1.8;
      this.shakeOff.set((Math.random() - 0.5) * m, (Math.random() - 0.5) * m * 0.6, (Math.random() - 0.5) * m);
      this.camera.position.add(this.shakeOff);
    }
  }

  dispose(): void {
    this.dom.removeEventListener('wheel', this.onWheel);
    this.controls.dispose();
  }
}
