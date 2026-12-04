/** Fault glitch: RGB split, horizontal tearing blocks, noise lines; intensity from settings (R11.2, R11.4). */
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { HASH, PASS_VERT } from './common';

export function createGlitchPass(): ShaderPass {
  const p = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uAmt: { value: 0 }, uTime: { value: 0 } },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uAmt; uniform float uTime; varying vec2 vUv;
      ${HASH}
      void main(){
        vec2 uv = vUv;
        float frame = floor(uTime * 24.0);
        float block = floor(uv.y * 28.0);
        float r = hash(vec2(block, frame));
        uv.x += (r > 0.82 ? (r - 0.82) * 0.6 : 0.0) * uAmt * (hash(vec2(frame, block * 3.0)) - 0.5) * 2.0;
        float split = 0.014 * uAmt;
        vec3 c = vec3(texture2D(tDiffuse, uv + vec2(split, 0.0)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - vec2(split, 0.0)).b);
        float line = step(0.988, hash(vec2(floor(vUv.y * 240.0), frame)));
        c += vec3(line * uAmt * hash(vUv * 300.0 + frame) * 0.6);
        c *= 1.0 - 0.25 * uAmt * step(0.9, hash(vec2(frame, 7.0)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  p.enabled = false;
  return p;
}
