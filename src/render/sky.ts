/** Halloween night sky: gradient dome, twinkling stars, drifting clouds, full moon with halo. */
import * as THREE from 'three';

export const MOON_DIR = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();

export function createSky(): { mesh: THREE.Mesh; moon: THREE.Mesh; update: (t: number) => void; setNight: (n: number) => void } {
  const geo = new THREE.SphereGeometry(1800, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    transparent: true,
    uniforms: { uTime: { value: 0 }, uMoon: { value: MOON_DIR.clone() }, uNight: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uMoon; uniform float uNight; varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 zenith = vec3(0.008, 0.012, 0.03);
        vec3 horizon = vec3(0.05, 0.035, 0.09);
        vec3 glow = vec3(0.32, 0.12, 0.04); // distant fires on the horizon
        vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
        col += glow * exp(-max(h, 0.0) * 22.0) * 0.3;
        // stars
        vec3 sp = d * 420.0;
        float st = hash(floor(sp));
        float tw = 0.6 + 0.4 * sin(uTime * (1.5 + st * 4.0) + st * 50.0);
        col += vec3(0.85, 0.9, 1.0) * step(0.9975, st) * tw * smoothstep(0.0, 0.25, h);
        // moon halo
        float md = max(dot(d, normalize(uMoon)), 0.0);
        col += vec3(0.55, 0.6, 0.85) * pow(md, 90.0) * 0.6 + vec3(0.25, 0.22, 0.35) * pow(md, 8.0) * 0.18;
        // clouds drifting across the moon
        float c = fbm(vec3(d.xz / max(d.y + 0.25, 0.05) * 1.6 + vec2(uTime * 0.008, 0.0), uTime * 0.01));
        float cl = smoothstep(0.52, 0.82, c) * smoothstep(-0.05, 0.3, h);
        vec3 cloudCol = mix(vec3(0.02, 0.02, 0.04), vec3(0.22, 0.2, 0.3), pow(md, 6.0));
        col = mix(col, cloudCol, cl * 0.85);
        gl_FragColor = vec4(col, uNight);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  const moonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uNight: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uNight;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p);
        float disc = smoothstep(0.62, 0.6, r);
        float maria = n2(p * 3.0) * 0.5 + n2(p * 7.0) * 0.3 + n2(p * 15.0) * 0.2;
        vec3 c = mix(vec3(0.98, 0.94, 0.86), vec3(0.62, 0.6, 0.62), smoothstep(0.45, 0.75, maria));
        c *= 0.85 + 0.15 * (1.0 - r);
        float halo = exp(-max(r - 0.6, 0.0) * 9.0) * 0.45;
        gl_FragColor = vec4(c * disc + vec3(1.0, 0.85, 0.65) * halo * (1.0 - disc), max(disc, halo) * uNight);
      }`,
  });
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), moonMat);
  moon.renderOrder = -9;
  return {
    mesh,
    moon,
    update: (t: number) => {
      (mat.uniforms.uTime as THREE.IUniform<number>).value = t;
    },
    setNight: (v: number) => {
      (mat.uniforms.uNight as THREE.IUniform<number>).value = v;
      (moonMat.uniforms.uNight as THREE.IUniform<number>).value = v;
      mesh.visible = v > 0.01;
      moon.visible = v > 0.01;
    },
  };
}
