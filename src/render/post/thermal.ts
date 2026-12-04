/** Thermal imaging: heat-layer mask mapped to an ironbow palette over a cold structural base (R10.2). */
import type * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { PASS_VERT } from './common';

export function createThermalPass(heat: THREE.Texture): ShaderPass {
  const p = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, tHeat: { value: null }, uTexel: { value: [1 / 1280, 1 / 720] } },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform sampler2D tHeat; uniform vec2 uTexel; varying vec2 vUv;
      vec3 ironbow(float v){
        vec3 a = vec3(0.02, 0.0, 0.08), b = vec3(0.32, 0.0, 0.55), c = vec3(0.92, 0.12, 0.12), d = vec3(1.0, 0.72, 0.0), e = vec3(1.0, 1.0, 0.92);
        if (v < 0.25) return mix(a, b, v / 0.25);
        if (v < 0.5) return mix(b, c, (v - 0.25) / 0.25);
        if (v < 0.75) return mix(c, d, (v - 0.5) / 0.25);
        return mix(d, e, (v - 0.75) / 0.25);
      }
      void main(){
        vec3 sc = texture2D(tDiffuse, vUv).rgb;
        float base = dot(sc, vec3(0.3, 0.59, 0.11));
        float h = texture2D(tHeat, vUv).r * 0.4;
        h += texture2D(tHeat, vUv + vec2(uTexel.x * 2.0, 0.0)).r * 0.15;
        h += texture2D(tHeat, vUv - vec2(uTexel.x * 2.0, 0.0)).r * 0.15;
        h += texture2D(tHeat, vUv + vec2(0.0, uTexel.y * 2.0)).r * 0.15;
        h += texture2D(tHeat, vUv - vec2(0.0, uTexel.y * 2.0)).r * 0.15;
        float v = clamp(min(base * 1.6, 0.22) + h * 1.15, 0.0, 1.0);
        gl_FragColor = vec4(ironbow(v), 1.0);
      }`,
  });
  // ShaderPass clones uniforms and cannot clone render-target textures: bind after construction
  p.uniforms.tHeat!.value = heat;
  p.enabled = false;
  return p;
}
