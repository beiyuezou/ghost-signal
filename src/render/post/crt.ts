/** CRT screen: barrel distortion, chromatic offset, scanlines, vignette, subtle flicker (R9.1 global option). */
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { PASS_VERT } from './common';

export function createCrtPass(): ShaderPass {
  return new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: [1280, 720] }, uK: { value: 0.035 }, uFlicker: { value: 1 }, uScan: { value: 0.22 } },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uK; uniform float uFlicker; uniform float uScan; varying vec2 vUv;
      void main(){
        vec2 cc = vUv - 0.5; float d = dot(cc, cc);
        vec2 uv = 0.5 + cc * (1.0 + uK * d);
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec2 off = cc * 0.0012;
        vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
        float scan = 1.0 - uScan * (0.5 + 0.5 * sin(uv.y * uRes.y * 3.14159));
        float vig = smoothstep(0.82, 0.25, length(cc * vec2(1.1, 1.0)));
        float fl = 1.0 - uFlicker * 0.025 * (0.5 + 0.5 * sin(uTime * 55.0));
        gl_FragColor = vec4(c * scan * mix(0.55, 1.0, vig) * fl, 1.0);
      }`,
  });
}
