/** Green night vision: gain, phosphor tint, film grain, vignette (R10.2). */
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { HASH, PASS_VERT } from './common';

export function createNightVisionPass(): ShaderPass {
  const p = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uNoise: { value: 1 } },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uTime; uniform float uNoise; varying vec2 vUv;
      ${HASH}
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.3, 0.59, 0.11));
        l = pow(clamp(l * 5.5, 0.0, 1.6), 0.75);
        float n = (hash(vUv * vec2(1280.0, 720.0) + fract(uTime * 7.0) * 100.0) - 0.5) * 0.22 * uNoise;
        vec3 g = vec3(0.12, 1.0, 0.32) * (l + n) + vec3(0.01, 0.06, 0.02);
        float vig = smoothstep(0.95, 0.35, length((vUv - 0.5) * vec2(1.25, 1.0)));
        gl_FragColor = vec4(g * vig, 1.0);
      }`,
  });
  p.enabled = false;
  return p;
}
