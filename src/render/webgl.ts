import { FIELD_H, FIELD_W, MAX_ORGANISMS, WORLD_H, WORLD_W, World } from '../sim/world';

const FIELD_VS = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
out vec2 vNdc;
void main() {
  vNdc = POS[gl_VertexID];
  gl_Position = vec4(vNdc, 0.0, 1.0);
}`;

const FIELD_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 outColor;

uniform sampler2D uField;
uniform vec2 uCam;
uniform float uZoom;
uniform vec2 uViewport;
uniform vec2 uWorld;
uniform float uTime;

void main() {
  vec2 screenPx = vNdc * 0.5 * uViewport;
  vec2 worldPos = uCam + screenPx / uZoom;

  // Outside world bounds: dark NERV border vignette
  if (worldPos.x < 0.0 || worldPos.x > uWorld.x || worldPos.y < 0.0 || worldPos.y > uWorld.y) {
    float borderDist = max(
      max(-worldPos.x, worldPos.x - uWorld.x),
      max(-worldPos.y, worldPos.y - uWorld.y)
    );
    float edge = smoothstep(3.0, 0.0, borderDist);
    vec3 bg = vec3(0.015, 0.02, 0.03) + vec3(0.95, 0.42, 0.05) * edge * 0.55;
    outColor = vec4(bg, 1.0);
    return;
  }

  vec2 uv = worldPos / uWorld;
  vec4 chem = texture(uField, uv);
  float nut = chem.r;
  float pher = chem.g;
  float tox = chem.b;

  // Deep obsidian base
  vec3 col = vec3(0.02, 0.028, 0.042);

  // Nutrients: bioluminescent deep emerald-teal
  col += vec3(0.03, 0.28, 0.19) * pow(nut, 1.15);
  col += vec3(0.02, 0.14, 0.08) * smoothstep(0.45, 0.95, nut);

  // Pheromones: electric cyan trails
  col += vec3(0.04, 0.48, 0.68) * pow(pher, 0.95);

  // Toxins: NERV warning crimson-magenta
  col += vec3(0.62, 0.06, 0.18) * pow(tox, 0.9);

  // Subtle tactical coordinate grid (64-unit major, 16-unit minor)
  vec2 gMajor = abs(fract(worldPos / 64.0 - 0.5) - 0.5) / fwidth(worldPos / 64.0);
  float majorLine = 1.0 - min(min(gMajor.x, gMajor.y), 1.0);
  col += vec3(0.95, 0.45, 0.08) * majorLine * 0.075;

  // Subtle scanline micro-texture
  float scan = sin(gl_FragCoord.y * 1.5 + uTime * 1.5) * 0.012;
  col += scan;

  outColor = vec4(col, 1.0);
}`;

const ORG_VS = `#version 300 es
precision highp float;

// Per-vertex quad (-1..1)
layout(location = 0) in vec2 aQuad;
// Per-instance attributes
layout(location = 1) in vec2 aPos;
layout(location = 2) in float aHeading;
layout(location = 3) in float aSize;
layout(location = 4) in float aHue;
layout(location = 5) in float aPulse;
layout(location = 6) in float aSelected;

uniform vec2 uCam;
uniform float uZoom;
uniform vec2 uViewport;

out vec2 vLocal;
out float vHue;
out float vPulse;
out float vSelected;

void main() {
  float c = cos(aHeading);
  float s = sin(aHeading);
  mat2 rot = mat2(c, s, -s, c);

  float radius = aSize * (1.0 + aSelected * 1.35 + aPulse * 0.25);
  vec2 worldOffset = rot * (aQuad * radius);
  vec2 worldPos = aPos + worldOffset;
  vec2 ndc = ((worldPos - uCam) * uZoom) / (uViewport * 0.5);

  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocal = aQuad;
  vHue = aHue;
  vPulse = aPulse;
  vSelected = aSelected;
}`;

const ORG_FS = `#version 300 es
precision highp float;

in vec2 vLocal;
in float vHue;
in float vPulse;
in float vSelected;
out vec4 outColor;

vec3 hsl2rgb(float h, float s, float l) {
  vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
}

void main() {
  vec2 p = vLocal;
  float r = length(p);

  // Directional organic chevron / teardrop body pointing along +X
  float bodyDist = length(vec2(p.x * 0.82 - 0.08, p.y * (1.28 + max(0.0, p.x) * 0.45)));
  float core = smoothstep(0.42, 0.16, bodyDist);
  float halo = exp(-r * r * 5.2) * (0.58 + vPulse * 0.55);

  vec3 baseCol = hsl2rgb(vHue / 360.0, 0.92, 0.56);
  vec3 hotCore = mix(baseCol, vec3(1.0, 0.98, 0.92), 0.72);
  vec3 col = baseCol * halo + hotCore * core;

  // Selection tactical reticle ring
  float alpha = clamp(halo + core, 0.0, 1.0);
  if (vSelected > 0.5) {
    float ring = smoothstep(0.07, 0.01, abs(r - 0.82));
    float ticks = (abs(p.x) < 0.06 || abs(p.y) < 0.06) && r > 0.65 && r < 0.98 ? 1.0 : 0.0;
    float reticle = max(ring, ticks);
    col = mix(col, vec3(1.0, 0.62, 0.12), reticle);
    alpha = max(alpha, reticle * 0.95);
  }

  if (alpha < 0.02) discard;
  outColor = vec4(col, alpha);
}`;

const INSTANCE_FLOATS = 7;

export class WorldRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;

  private fieldProg: WebGLProgram | null = null;
  private orgProg: WebGLProgram | null = null;
  private fieldVao: WebGLVertexArrayObject | null = null;
  private orgVao: WebGLVertexArrayObject | null = null;
  private fieldTex: WebGLTexture | null = null;
  private instanceBuf: WebGLBuffer | null = null;
  private instanceData = new Float32Array(MAX_ORGANISMS * INSTANCE_FLOATS);

  // Camera in world coordinates
  public camX = WORLD_W * 0.5;
  public camY = WORLD_H * 0.5;
  public zoom = 0.85;
  public selectedId = -1;

  private startTime = performance.now();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (this.gl) {
      this.initWebGL(this.gl);
    } else {
      this.ctx2d = canvas.getContext('2d');
    }
  }

  public isWebGL(): boolean {
    return this.gl !== null;
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader compile error: ${info}`);
    }
    return sh;
  }

  private linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Program link error: ${info}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  private initWebGL(gl: WebGL2RenderingContext): void {
    this.fieldProg = this.linkProgram(gl, FIELD_VS, FIELD_FS);
    this.orgProg = this.linkProgram(gl, ORG_VS, ORG_FS);

    this.fieldVao = gl.createVertexArray();

    // Chemical field RGBA texture
    this.fieldTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FIELD_W, FIELD_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    // Organism instanced VAO
    this.orgVao = gl.createVertexArray();
    gl.bindVertexArray(this.orgVao);

    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.instanceBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);

    const stride = INSTANCE_FLOATS * 4;
    // aPos (vec2)
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);
    // aHeading (float)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 8);
    gl.vertexAttribDivisor(2, 1);
    // aSize (float)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 12);
    gl.vertexAttribDivisor(3, 1);
    // aHue (float)
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(4, 1);
    // aPulse (float)
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 20);
    gl.vertexAttribDivisor(5, 1);
    // aSelected (float)
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, stride, 24);
    gl.vertexAttribDivisor(6, 1);

    gl.bindVertexArray(null);
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  public fitWorld(): void {
    this.resize();
    const minDim = Math.min(this.canvas.width, this.canvas.height);
    this.camX = WORLD_W * 0.5;
    this.camY = WORLD_H * 0.5;
    this.zoom = Math.max(0.35, (minDim * 0.92) / WORLD_W);
  }

  public screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = this.canvas.width / Math.max(1, rect.width);
    const sx = (clientX - rect.left) * dpr;
    const sy = (clientY - rect.top) * dpr;
    const ndcX = (sx / this.canvas.width) * 2 - 1;
    const ndcY = 1 - (sy / this.canvas.height) * 2;
    const wx = this.camX + (ndcX * 0.5 * this.canvas.width) / this.zoom;
    const wy = this.camY + (ndcY * 0.5 * this.canvas.height) / this.zoom;
    return { x: wx, y: wy };
  }

  public render(world: World): void {
    this.resize();
    if (this.gl) {
      this.renderWebGL(this.gl, world);
    } else if (this.ctx2d) {
      this.render2D(this.ctx2d, world);
    }
  }

  private renderWebGL(gl: WebGL2RenderingContext, world: World): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);

    // Pass 1: Chemical Fields + Tactical Grid
    gl.disable(gl.BLEND);
    gl.useProgram(this.fieldProg);
    gl.bindVertexArray(this.fieldVao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RGBA, gl.UNSIGNED_BYTE, world.fieldRGBA);

    gl.uniform1i(gl.getUniformLocation(this.fieldProg!, 'uField'), 0);
    gl.uniform2f(gl.getUniformLocation(this.fieldProg!, 'uCam'), this.camX, this.camY);
    gl.uniform1f(gl.getUniformLocation(this.fieldProg!, 'uZoom'), this.zoom);
    gl.uniform2f(gl.getUniformLocation(this.fieldProg!, 'uViewport'), w, h);
    gl.uniform2f(gl.getUniformLocation(this.fieldProg!, 'uWorld'), WORLD_W, WORLD_H);
    gl.uniform1f(gl.getUniformLocation(this.fieldProg!, 'uTime'), (performance.now() - this.startTime) * 0.001);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pack alive organisms
    let count = 0;
    const data = this.instanceData;
    const DEG2RAD = Math.PI / 180;
    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!world.alive[id]) continue;
      const o = count * INSTANCE_FLOATS;
      data[o] = world.x[id];
      data[o + 1] = world.y[id];
      data[o + 2] = world.heading[id] * DEG2RAD;
      data[o + 3] = 4.6 + Math.min(4.4, world.energy[id] * 0.02);
      data[o + 4] = world.hue[id];
      data[o + 5] = world.pulse[id];
      data[o + 6] = id === this.selectedId ? 1.0 : 0.0;
      count++;
    }

    if (count === 0) return;

    // Pass 2: Instanced Organisms
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.orgProg);
    gl.bindVertexArray(this.orgVao);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * INSTANCE_FLOATS));

    gl.uniform2f(gl.getUniformLocation(this.orgProg!, 'uCam'), this.camX, this.camY);
    gl.uniform1f(gl.getUniformLocation(this.orgProg!, 'uZoom'), this.zoom);
    gl.uniform2f(gl.getUniformLocation(this.orgProg!, 'uViewport'), w, h);

    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindVertexArray(null);
  }

  private render2D(ctx: CanvasRenderingContext2D, world: World): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.fillStyle = '#05070b';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(this.zoom, -this.zoom);
    ctx.translate(-this.camX, -this.camY);

    ctx.strokeStyle = 'rgba(255, 118, 20, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);

    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!world.alive[id]) continue;
      ctx.fillStyle = `hsl(${world.hue[id]}, 92%, 58%)`;
      const r = 3.2 + Math.min(3.5, world.energy[id] * 0.015);
      ctx.beginPath();
      ctx.arc(world.x[id], world.y[id], r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
