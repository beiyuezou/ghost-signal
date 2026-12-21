/**
 * Scene environment: Preetham physical sky with clouds (three/examples Sky), PMREM reflections
 * baked from that sky, sun + moon + hemisphere lights, fog, and seasonal weather particles
 * (snow, spring petals, autumn leaves, summer fireflies). Visual only.
 */
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { envKey, type EnvState, type Weather } from './envModel';
import { MOON_DIR } from './sky';

const WEATHER_N = 2600;
const WEATHER_MODE: Record<Weather, number> = { none: 0, snow: 1, petals: 2, leaves: 3, fireflies: 4 };

export class Environment {
  readonly sky = new Sky();
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly moon = new THREE.DirectionalLight(0xa9bcff, 0.8);
  readonly hemi = new THREE.HemisphereLight(0x9ec3ff, 0x4a4030, 1.2);
  readonly weather: THREE.Points;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene = new THREE.Scene();
  private envSky = new Sky();
  private lastKey = '';
  private weatherUni = {
    uTime: { value: 0 },
    uMode: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uScale: { value: 1 },
    uWind: { value: new THREE.Vector2(1, 0) },
    uNight: { value: 0 },
  };
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  current: EnvState | null = null;

  constructor(private gl: THREE.WebGLRenderer, private scene: THREE.Scene, worldSize: number) {
    this.pmrem = new THREE.PMREMGenerator(gl);
    this.sky.scale.setScalar(4000);
    this.sky.frustumCulled = false;
    this.envSky.scale.setScalar(4000);
    this.envScene.add(this.envSky);
    this.envSky.material.uniforms.showSunDisc!.value = 0;
    const c = new THREE.Vector3(worldSize / 2, 0, worldSize / 2);
    this.sun.target.position.copy(c);
    this.moon.target.position.copy(c);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -worldSize * 0.75;
    sc.right = sc.top = worldSize * 0.75;
    sc.near = 10;
    sc.far = 1600;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = 3;
    this.moon.shadow.camera.copy(sc);
    this.moon.shadow.mapSize.set(1024, 1024);
    this.moon.shadow.bias = -0.0008;
    this.weather = this.makeWeather();
    scene.add(this.sky, this.sun, this.sun.target, this.moon, this.moon.target, this.hemi, this.weather);
  }

  private makeWeather(): THREE.Points {
    const pos = new Float32Array(WEATHER_N * 3);
    const seed = new Float32Array(WEATHER_N);
    for (let i = 0; i < WEATHER_N; i++) {
      pos[i * 3] = Math.random() * 2 - 1;
      pos[i * 3 + 1] = Math.random();
      pos[i * 3 + 2] = Math.random() * 2 - 1;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.weatherUni,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform float uTime; uniform float uMode; uniform vec3 uCenter; uniform float uScale; uniform vec2 uWind;
        varying float vSeed; varying float vMode; varying float vSpin;
        void main(){
          vSeed = aSeed; vMode = uMode;
          float R = uMode > 3.5 ? 140.0 : 190.0;
          float H = uMode > 3.5 ? 40.0 : 150.0;
          float fall = uMode < 1.5 ? 6.0 : uMode < 2.5 ? 2.6 : uMode < 3.5 ? 3.4 : 0.0;
          vec3 p = position;
          float t = uTime * (0.7 + aSeed * 0.6);
          p.y = fract(p.y - t * fall / H);
          vec3 w = vec3(p.x * R, p.y * H + 2.0, p.z * R);
          float sway = uMode < 1.5 ? 1.2 : 3.5;
          w.x += sin(t * 1.3 + aSeed * 40.0) * sway + uWind.x * (1.0 - p.y) * 12.0;
          w.z += cos(t * 1.1 + aSeed * 33.0) * sway + uWind.y * (1.0 - p.y) * 12.0;
          if (uMode > 3.5) w.y = 3.0 + aSeed * 30.0 + sin(t * 0.7 + aSeed * 9.0) * 3.0;
          // wrap the volume around the camera target
          vec3 c = uCenter;
          w.xz = c.xz + mod(w.xz - c.xz + R, 2.0 * R) - R;
          vSpin = t * (2.0 + aSeed * 3.0);
          vec4 mv = modelViewMatrix * vec4(w, 1.0);
          float size = uMode < 1.5 ? 1.1 + aSeed * 1.2 : uMode < 3.5 ? 1.6 + aSeed * 1.4 : 1.3;
          gl_PointSize = uMode < 0.5 ? 0.0 : min(size * uScale * (220.0 / -mv.z), 8.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uNight; varying float vSeed; varying float vMode; varying float vSpin;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float cs = cos(vSpin), sn = sin(vSpin);
          vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
          float a; vec3 col;
          if (vMode < 1.5) { a = smoothstep(0.5, 0.15, length(c)); col = vec3(1.0); }
          else if (vMode < 2.5) { a = smoothstep(0.5, 0.3, length(r * vec2(1.0, 1.9))); col = mix(vec3(0.96, 0.45, 0.62), vec3(1.0, 0.70, 0.80), vSeed); }
          else if (vMode < 3.5) { a = smoothstep(0.5, 0.32, length(r * vec2(1.0, 2.3))); col = mix(vec3(0.86, 0.36, 0.12), vec3(0.95, 0.68, 0.2), vSeed); }
          else {
            float blink = pow(0.5 + 0.5 * sin(uTime * (1.5 + vSeed * 2.0) + vSeed * 30.0), 3.0);
            a = smoothstep(0.5, 0.0, length(c)) * blink * uNight; col = vec3(0.75, 1.0, 0.35) * 2.0;
          }
          if (a < 0.02) discard;
          gl_FragColor = vec4(col * mix(1.0, 0.45, uNight * step(vMode, 3.5)), a * 0.9);
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 8;
    return pts;
  }

  /** Apply a resolved environment; heavy work (env map) is cached per season / quarter hour. */
  apply(env: EnvState, shadows: boolean, fireflyBlend = false): void {
    this.current = env;
    const p = env.palette;
    const el = THREE.MathUtils.degToRad(Math.max(env.sunElevation, -5));
    this.sunDir.set(Math.cos(el) * Math.cos(env.sunAzimuth), Math.sin(el), Math.cos(el) * Math.sin(env.sunAzimuth)).normalize();
    for (const s of [this.sky, this.envSky]) {
      const u = s.material.uniforms;
      u.sunPosition!.value.copy(this.sunDir);
      u.turbidity!.value = (env.season === 'winter' ? 2.2 : env.season === 'summer' ? 3.2 : 2.8) + env.golden * 2;
      u.rayleigh!.value = 1.2 + env.golden * 1.6;
      u.mieCoefficient!.value = 0.004 + env.golden * 0.004;
      u.mieDirectionalG!.value = 0.86;
      if (u.cloudCoverage) u.cloudCoverage.value = env.cloudCoverage;
      if (u.cloudDensity) u.cloudDensity.value = 0.45;
    }
    this.sky.visible = env.day > 0.02;
    const center = this.sun.target.position;
    this.sun.position.copy(center).addScaledVector(this.sunDir, 700);
    this.sun.color.setHex(p.sunColor);
    this.sun.intensity = p.sunIntensity;
    this.sun.visible = p.sunIntensity > 0.01;
    this.moon.position.copy(center).addScaledVector(MOON_DIR, 700);
    this.moon.intensity = p.moonIntensity;
    this.moon.visible = p.moonIntensity > 0.01;
    // one shadow caster at a time: the sun by day, the moon at night
    this.sun.castShadow = shadows && env.day >= 0.35;
    this.moon.castShadow = shadows && env.day < 0.35;
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.color.setHex(p.fog);
      fog.density = p.fogDensity;
    }
    this.scene.background = new THREE.Color(p.fog).multiplyScalar(env.day > 0.02 ? 1 : 0.4);
    this.gl.toneMappingExposure = p.exposure;
    this.weatherUni.uMode.value = WEATHER_MODE[fireflyBlend ? 'fireflies' : env.weather];
    this.weatherUni.uNight.value = 1 - env.day;

    const key = envKey(env);
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.envRT?.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 4000);
      this.scene.environment = this.envRT.texture;
    }
    this.scene.environmentIntensity = p.envIntensity;
  }

  update(time: number, target: THREE.Vector3, wind: { dir: number; speed: number }): void {
    this.weatherUni.uTime.value = time;
    this.weatherUni.uCenter.value.copy(target);
    this.weatherUni.uWind.value.set(Math.cos(wind.dir) * wind.speed * 0.2, Math.sin(wind.dir) * wind.speed * 0.2);
  }

  setPixelScale(s: number): void {
    this.weatherUni.uScale.value = s;
  }

  dispose(): void {
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.sky.material.dispose();
    this.envSky.material.dispose();
    this.weather.geometry.dispose();
    (this.weather.material as THREE.Material).dispose();
    this.scene.remove(this.sky, this.sun, this.sun.target, this.moon, this.moon.target, this.hemi, this.weather);
  }
}
