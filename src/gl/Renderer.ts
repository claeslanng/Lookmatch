import type { LutData } from '../engine/types';
import { BLUR_FS, BRIGHT_FS, FINISH_FS, GRADE_FS, QUAD_VS } from './shaders';

export interface RenderParams {
  /** All 0..1. */
  intensity: number;
  color: number;
  tone: number;
  saturation: number;
  grain: number;
  grainSize: number;
  vignette: number;
  bloom: number;
  bypass: boolean;
  /** x position 0..1 of the before/after split, or null for off. */
  split: number | null;
  /** Grain seed; change per frame for animated grain on video. */
  seed: number;
  /** The picture inside any letterbox/pillarbox bars (top-down 0..1: x, y, w, h). Bars are left
   *  untouched and the vignette fits the picture. Default: the whole image. */
  content?: [number, number, number, number];
}

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program { prog: WebGLProgram; u: Uniforms }
interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

export type SourceInput = TexImageSource;

/** Mask texture data: two bytes per pixel (person, skin), top-down rows. */
export interface RegionMaskTexture { width: number; height: number; data: Uint8Array }

const BLOOM_EDGE = 384;

/**
 * WebGL2 renderer shared by the still preview, full-resolution export and the live camera.
 * Pipeline: GRADE (LUT + fine-tune) → [BLOOM chain at low res] → FINISH (bloom, vignette,
 * grain, A/B and split) → canvas or tile framebuffer.
 */
export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private vao!: WebGLVertexArrayObject;
  private grade!: Program;
  private finish!: Program;
  private bright!: Program;
  private blur!: Program;
  private lutTex: WebGLTexture | null = null;
  private lutBgTex: WebGLTexture | null = null;
  private lutSkinTex: WebGLTexture | null = null;
  /** Live cross-fade: the previous LUTs stay on the GPU and the shader mixes (no per-frame uploads). */
  private lutPrevTex: WebGLTexture | null = null;
  private lutBgPrevTex: WebGLTexture | null = null;
  private fade = 1;
  private bgFromWhole = false;
  private maskTex: WebGLTexture | null = null;
  private regions: { background: LutData; skin: LutData | null } | null = null;
  private mask: RegionMaskTexture | null = null;
  private lutSize = 33;
  private srcTex: WebGLTexture | null = null;
  private srcW = 0;
  private srcH = 0;
  private srcAlloc: [number, number] = [0, 0];
  private gradedT: Target | null = null;
  private bloomA: Target | null = null;
  private bloomB: Target | null = null;
  private bloomSmall: Target | null = null;
  private bloomDirty = true;
  private lastLut: LutData | null = null;
  private lastSource: { src: SourceInput; w: number; h: number } | null = null;
  readonly maxTextureSize: number;
  lost = false;
  /** Low-light noise reduction (0..1) applied before the look; the live camera turns it on. */
  denoise = 0;
  /** The LUT currently uploaded. */
  get currentLut(): LutData | null {
    return this.lastLut;
  }
  onRestored?: () => void;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 is not available on this device.');
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.init();
    if ('addEventListener' in canvas) {
      (canvas as HTMLCanvasElement).addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.lost = true;
      });
      (canvas as HTMLCanvasElement).addEventListener('webglcontextrestored', () => {
        this.lost = false;
        this.init();
        if (this.lastLut) this.setLut(this.lastLut);
        if (this.regions) this.setRegions(this.regions);
        if (this.mask) this.setMask(this.mask);
        if (this.lastSource) this.setSource(this.lastSource.src, this.lastSource.w, this.lastSource.h);
        this.onRestored?.();
      });
    }
  }

  private init() {
    const gl = this.gl;
    this.lutTex = null;
    this.lutBgTex = this.lutSkinTex = this.maskTex = null;
    this.lutPrevTex = this.lutBgPrevTex = null;
    this.fade = 1;
    this.srcTex = null;
    this.srcAlloc = [0, 0];
    this.gradedT = this.bloomA = this.bloomB = this.bloomSmall = null;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.grade = this.program(GRADE_FS, ['uSrc', 'uLut', 'uLutBg', 'uLutSkin', 'uMask', 'uRegions', 'uHasSkin', 'uLutSize', 'uRect', 'uIntensity', 'uColor', 'uTone', 'uSat', 'uLutPrev', 'uLutBgPrev', 'uFade', 'uDenoise', 'uTexel']);
    this.finish = this.program(FINISH_FS, ['uGraded', 'uOrig', 'uBloom', 'uRect', 'uFull', 'uVignette', 'uGrain', 'uGrainSize', 'uBloomAmt', 'uSeed', 'uBypass', 'uSplit', 'uContent']);
    this.bright = this.program(BRIGHT_FS, ['uTex']);
    this.blur = this.program(BLUR_FS, ['uTex', 'uStep']);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.bloomDirty = true;
  }

  private program(fs: string, uniforms: string[]): Program {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, QUAD_VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(prog));
    const u: Uniforms = {};
    for (const n of uniforms) u[n] = gl.getUniformLocation(prog, n);
    return { prog, u };
  }

  private texture2D(w: number, h: number, filter: number = this.gl.LINEAR): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (w > 0) gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    return t;
  }

  private target(old: Target | null, w: number, h: number): Target {
    if (old && old.w === w && old.h === h) return old;
    const gl = this.gl;
    if (old) {
      gl.deleteFramebuffer(old.fb);
      gl.deleteTexture(old.tex);
    }
    const tex = this.texture2D(w, h);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  private upload3D(tex: WebGLTexture | null, lut: LutData): WebGLTexture {
    const gl = this.gl;
    if (!tex) {
      tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, lut.size, lut.size, lut.size, 0, gl.RGB, gl.FLOAT, lut.data);
    return tex;
  }

  /** Upload a 33³ (or any size) LUT as a filterable half-float 3D texture. With Smart regions
   *  this is the person's LUT. */
  setLut(lut: LutData) {
    this.fade = 1;
    this.lastLut = lut;
    this.lutTex = this.upload3D(this.lutTex, lut);
    this.lutSize = lut.size;
    this.bloomDirty = true;
  }

  /** Smart regions: the background and skin LUTs (same size as the main one), or null for off. */
  setRegions(r: { background: LutData; skin: LutData | null } | null) {
    this.regions = r;
    if (r) {
      this.lutBgTex = this.upload3D(this.lutBgTex, r.background);
      if (r.skin) this.lutSkinTex = this.upload3D(this.lutSkinTex, r.skin);
    }
    this.bloomDirty = true;
  }

  /**
   * Start a cross-fade to new LUTs (live camera): the current ones become the "from" textures and
   * the new ones are uploaded once. Drive it with `fadeMix` (0 → 1). `bg` null = whole-frame look.
   * The background fades from the old background, or from the old whole-frame LUT when Smart
   * regions are just switching on.
   */
  fadeTo(lut: LutData, bg: LutData | null) {
    const hadRegions = !!this.regions && !!this.lutBgTex;
    [this.lutPrevTex, this.lutTex] = [this.lutTex, this.lutPrevTex];
    this.lastLut = lut;
    this.lutTex = this.upload3D(this.lutTex, lut);
    this.lutSize = lut.size;
    if (bg) {
      if (hadRegions) [this.lutBgPrevTex, this.lutBgTex] = [this.lutBgTex, this.lutBgPrevTex];
      this.lutBgTex = this.upload3D(this.lutBgTex, bg);
    }
    this.regions = bg ? { background: bg, skin: null } : null;
    this.bgFromWhole = !!bg && !hadRegions;
    this.fade = 0;
    this.bloomDirty = true;
  }

  /** Cross-fade position, 0 (old LUTs) to 1 (new). */
  set fadeMix(t: number) {
    this.fade = Math.min(1, Math.max(0, t));
    this.bloomDirty = true;
  }

  get currentRegions() {
    return this.regions;
  }

  /** The person/skin mask for the current source (two bytes per pixel: person, skin), or null. */
  setMask(m: RegionMaskTexture | null) {
    const gl = this.gl;
    this.mask = m;
    if (m) {
      if (!this.maskTex) {
        this.maskTex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, m.width, m.height, 0, gl.RG, gl.UNSIGNED_BYTE, m.data);
    }
    this.bloomDirty = true;
  }

  get currentMask() {
    return this.mask;
  }

  /** Set the image being graded (a downscaled preview bitmap, a video element, …). */
  setSource(src: SourceInput, w: number, h: number) {
    const gl = this.gl;
    this.lastSource = { src, w, h };
    if (!this.srcTex) this.srcTex = this.texture2D(0, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    // Stored top-down for every source type: ImageBitmap uploads ignore UNPACK_FLIP_Y_WEBGL
    // (video honours it), so the shaders flip y when sampling instead.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (this.srcAlloc[0] === w && this.srcAlloc[1] === h) {
      // Same size (every live video frame): update in place instead of reallocating.
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      this.srcAlloc = [w, h];
    }
    this.srcW = w;
    this.srcH = h;
    this.bloomDirty = true;
  }

  /** Mark bloom for rebuilding (call when fine-tune params that affect the graded image change). */
  invalidate() {
    this.bloomDirty = true;
  }

  private draw() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private runGrade(p: RenderParams, rect: [number, number, number, number], target: Target) {
    const gl = this.gl;
    const g = this.grade;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, target.w, target.h);
    gl.useProgram(g.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    const regions = !!(this.regions && this.mask && this.maskTex && this.lutBgTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, regions ? this.lutBgTex : null);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, regions && this.regions!.skin ? this.lutSkinTex : null);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, regions ? this.maskTex : null);
    const fading = this.fade < 1 && !!this.lutPrevTex;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_3D, fading ? this.lutPrevTex : null);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_3D, fading && regions ? (this.bgFromWhole || !this.lutBgPrevTex ? this.lutPrevTex : this.lutBgPrevTex) : null);
    gl.uniform1i(g.u.uSrc, 0);
    gl.uniform1i(g.u.uLut, 1);
    gl.uniform1i(g.u.uLutBg, 2);
    gl.uniform1i(g.u.uLutSkin, 3);
    gl.uniform1i(g.u.uMask, 4);
    gl.uniform1i(g.u.uLutPrev, 5);
    gl.uniform1i(g.u.uLutBgPrev, 6);
    gl.uniform1f(g.u.uFade, fading ? this.fade : 1);
    gl.uniform1f(g.u.uRegions, regions ? 1 : 0);
    gl.uniform1f(g.u.uHasSkin, regions && this.regions!.skin ? 1 : 0);
    gl.uniform1f(g.u.uLutSize, this.lutSize);
    gl.uniform4f(g.u.uRect, rect[0], rect[1], rect[2], rect[3]);
    gl.uniform1f(g.u.uIntensity, p.intensity);
    gl.uniform1f(g.u.uColor, p.color);
    gl.uniform1f(g.u.uTone, p.tone);
    gl.uniform1f(g.u.uSat, p.saturation);
    gl.uniform1f(g.u.uDenoise, this.denoise);
    gl.uniform2f(g.u.uTexel, 1 / Math.max(1, this.srcW), 1 / Math.max(1, this.srcH));
    this.draw();
  }

  /** Low-resolution bloom of the whole graded image (shared by preview and every export tile). */
  private buildBloom(p: RenderParams) {
    const gl = this.gl;
    const s = Math.min(1, BLOOM_EDGE / Math.max(this.srcW, this.srcH));
    const w = Math.max(8, Math.round(this.srcW * s));
    const h = Math.max(8, Math.round(this.srcH * s));
    this.bloomSmall = this.target(this.bloomSmall, w, h);
    this.bloomA = this.target(this.bloomA, w, h);
    this.bloomB = this.target(this.bloomB, w, h);
    this.runGrade(p, [0, 0, 1, 1], this.bloomSmall);
    const pass = (prog: Program, from: Target, to: Target, step?: [number, number]) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      gl.useProgram(prog.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform1i(prog.u.uTex, 0);
      if (step) gl.uniform2f(prog.u.uStep, step[0], step[1]);
      this.draw();
    };
    pass(this.bright, this.bloomSmall, this.bloomA);
    for (let i = 0; i < 2; i++) {
      const r = 1 + i * 1.5;
      pass(this.blur, this.bloomA, this.bloomB, [r / w, 0]);
      pass(this.blur, this.bloomB, this.bloomA, [0, r / h]);
    }
    this.bloomDirty = false;
  }

  private runFinish(p: RenderParams, rect: [number, number, number, number], graded: Target, fb: WebGLFramebuffer | null, w: number, h: number) {
    const gl = this.gl;
    const f = this.finish;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    gl.useProgram(f.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, graded.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA!.tex);
    gl.uniform1i(f.u.uGraded, 0);
    gl.uniform1i(f.u.uOrig, 1);
    gl.uniform1i(f.u.uBloom, 2);
    gl.uniform4f(f.u.uRect, rect[0], rect[1], rect[2], rect[3]);
    gl.uniform2f(f.u.uFull, this.srcW, this.srcH);
    gl.uniform1f(f.u.uVignette, p.vignette * p.intensity);
    gl.uniform1f(f.u.uGrain, p.grain * p.intensity);
    gl.uniform1f(f.u.uGrainSize, p.grainSize);
    gl.uniform1f(f.u.uBloomAmt, p.bloom * p.intensity);
    gl.uniform1f(f.u.uSeed, p.seed);
    gl.uniform1f(f.u.uBypass, p.bypass ? 1 : 0);
    gl.uniform1f(f.u.uSplit, p.split ?? -1);
    const ct = p.content ?? [0, 0, 1, 1];
    gl.uniform4f(f.u.uContent, ct[0], ct[1], ct[2], ct[3]);
    this.draw();
  }

  /** Render the current source to the canvas at the canvas's size. */
  render(p: RenderParams) {
    if (this.lost || !this.srcTex || !this.lutTex) return;
    const c = this.canvas;
    const w = c.width;
    const h = c.height;
    this.gradedT = this.target(this.gradedT, w, h);
    if (!this.bloomA || (p.bloom > 0 && this.bloomDirty)) this.buildBloom(p);
    this.runGrade(p, [0, 0, 1, 1], this.gradedT);
    this.runFinish(p, [0, 0, 1, 1], this.gradedT, null, w, h);
  }

  /**
   * Render `src` (full resolution) in tiles and return top-down RGBA pixels.
   * The current preview source is restored afterwards.
   */
  async renderFull(
    src: SourceInput, w: number, h: number, p: RenderParams, tile = 2048, onProgress?: (f: number) => void,
  ): Promise<Uint8ClampedArray> {
    const gl = this.gl;
    const prev = this.lastSource;
    this.setSource(src, w, h);
    const params = { ...p, bypass: false, split: null };
    this.buildBloom(params);
    const out = new Uint8ClampedArray(w * h * 4);
    const buf = new Uint8Array(tile * tile * 4);
    const nx = Math.ceil(w / tile);
    const ny = Math.ceil(h / tile);
    let done = 0;
    let tileT: Target | null = null;
    let outT: Target | null = null;
    for (let ty = 0; ty < ny; ty++) {
      for (let tx = 0; tx < nx; tx++) {
        const x0 = tx * tile;
        const y0 = ty * tile; // top-down image rows
        const tw = Math.min(tile, w - x0);
        const th = Math.min(tile, h - y0);
        // Tile rectangles are in GL space (y up); the shaders flip when sampling the source.
        const rect: [number, number, number, number] = [x0 / w, (h - y0 - th) / h, tw / w, th / h];
        tileT = this.target(tileT, tw, th);
        outT = this.target(outT, tw, th);
        this.runGrade(params, rect, tileT);
        this.runFinish(params, rect, tileT, outT.fb, tw, th);
        gl.bindFramebuffer(gl.FRAMEBUFFER, outT.fb);
        gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        for (let r = 0; r < th; r++) {
          const srcRow = (th - 1 - r) * tw * 4;
          out.set(buf.subarray(srcRow, srcRow + tw * 4), ((y0 + r) * w + x0) * 4);
        }
        onProgress?.(++done / (nx * ny));
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    for (const t of [tileT, outT]) {
      if (t) {
        gl.deleteFramebuffer(t.fb);
        gl.deleteTexture(t.tex);
      }
    }
    if (prev) this.setSource(prev.src, prev.w, prev.h);
    return out;
  }
}
