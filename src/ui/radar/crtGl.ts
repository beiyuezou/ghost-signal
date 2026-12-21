/** Tiny WebGL pass for the radar: barrel distortion, scanlines, chroma fringe, flicker. */
export interface CrtGl {
  /** `plain` skips the CRT look (Seoul theme) and only masks the disc. */
  render(src: HTMLCanvasElement, time: number, reduceFlashing: boolean, plain?: boolean): void;
  dispose(): void;
}

const VS = `attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; uv.y = 1.0 - uv.y; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `precision mediump float; uniform sampler2D t; uniform float time; uniform float flick; uniform float res; uniform float plain; varying vec2 uv;
void main(){
  vec2 c = uv - 0.5; float d = dot(c, c);
  if (plain > 0.5) { gl_FragColor = length(c) > 0.5 ? vec4(0.0) : texture2D(t, uv); return; }
  vec2 u = 0.5 + c * (1.0 + 0.12 * d);
  if (length(c) > 0.5) { gl_FragColor = vec4(0.0); return; }
  vec3 col = vec3(texture2D(t, u + c * 0.004).r, texture2D(t, u).g, texture2D(t, u - c * 0.004).b);
  float scan = 0.82 + 0.18 * sin(u.y * res * 3.14159);
  float vig = smoothstep(0.52, 0.18, length(c));
  float f = 1.0 - flick * 0.05 * (0.5 + 0.5 * sin(time * 47.0));
  vec3 glow = vec3(0.02, 0.09, 0.04) * (1.0 - length(c) * 1.6);
  gl_FragColor = vec4((col * scan + glow) * mix(0.55, 1.08, vig) * f, 1.0);
}`;

export function createCrtGl(canvas: HTMLCanvasElement): CrtGl | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, alpha: true });
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type) as WebGLShader;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram() as WebGLProgram;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const loc = gl.getAttribLocation(prog, 'p');
  const uT = gl.getUniformLocation(prog, 'time');
  const uF = gl.getUniformLocation(prog, 'flick');
  const uR = gl.getUniformLocation(prog, 'res');
  const uP = gl.getUniformLocation(prog, 'plain');
  return {
    render(src, time, reduce, plain = false) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.uniform1f(uT, time);
      gl.uniform1f(uF, reduce ? 0 : 1);
      gl.uniform1f(uR, canvas.height / 2.2);
      gl.uniform1f(uP, plain ? 1 : 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      gl.deleteTexture(tex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
    },
  };
}
