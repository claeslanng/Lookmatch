import type { LookAnalysis, LookParams, LutData, RegionMask } from '../../engine/types';
import { identityLut } from '../../engine/lut';
import type { Renderer } from '../../gl/Renderer';
import { engine } from '../../workers/engineClient';

type SourceStats = Awaited<ReturnType<ReturnType<typeof engine>['analyzeSource']>>;

/** Smart regions need a person filling at least this much of the frame. */
const MIN_PERSON = 0.03;

/**
 * The live camera's LUT. Adaptive looks are rebuilt from the camera's own statistics about once
 * a second (only when the scene has really changed) and cross-faded, so walking from a window to
 * a dark corner re-balances smoothly instead of popping.
 */
export class LiveLut {
  /** The LUT the camera is heading to; shots use this one so they match what you see. */
  target: LutData = identityLut(33);
  /** Smart regions: the background LUT the camera is heading to (null = whole-frame look). */
  bgTarget: LutData | null = null;
  private shown: Float32Array = this.target.data.slice();
  private from: Float32Array | null = null;
  private bgShown: Float32Array | null = null;
  private bgFrom: Float32Array | null = null;
  private hadPerson = false;
  private fadeStart = 0;
  private fadeMs = 0;
  private lastStats: SourceStats | null = null;
  private key = '';
  private busy = false;
  private seq = 0;
  private probe = document.createElement('canvas');

  constructor(private renderer: Renderer) {
    renderer.setLut(this.target);
  }

  /** Jump (or fade) to a LUT, and to a background LUT for Smart regions (null = off). */
  set(lut: LutData, fadeMs = 0, bg: LutData | null = null) {
    const fade = fadeMs > 0 && lut.data.length === this.shown.length;
    this.target = lut;
    this.bgTarget = bg;
    if (!bg) {
      this.bgShown = this.bgFrom = null;
      this.renderer.setRegions(null);
    } else {
      // Fade the background from wherever it currently is (the whole-frame look, when regions
      // are just switching on), so the backdrop darkens smoothly instead of popping.
      const start = this.bgShown ?? this.shown;
      this.bgFrom = fade && start.length === bg.data.length ? start.slice() : null;
      this.bgShown = this.bgFrom ? this.bgFrom.slice() : bg.data.slice();
      this.renderer.setRegions({ background: { size: bg.size, data: this.bgShown }, skin: null });
    }
    if (!fade) {
      this.shown = lut.data.slice();
      this.from = null;
      this.renderer.setLut(lut);
      return;
    }
    this.from = this.shown.slice();
    this.fadeStart = performance.now();
    this.fadeMs = fadeMs;
  }

  /** Advance a cross-fade; call once per frame. */
  tick(now: number) {
    if (!this.from && !this.bgFrom) return;
    const t = Math.min(1, (now - this.fadeStart) / this.fadeMs);
    const k = t * t * (3 - 2 * t);
    if (this.from) {
      const a = this.from, b = this.target.data, out = this.shown;
      for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * k;
      this.renderer.setLut({ size: this.target.size, data: out });
    }
    if (this.bgFrom && this.bgTarget && this.bgShown) {
      const a = this.bgFrom, b = this.bgTarget.data, out = this.bgShown;
      for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * k;
      this.renderer.setRegions({ background: { size: this.bgTarget.size, data: out }, skin: null });
    }
    if (t >= 1) this.from = this.bgFrom = null;
  }

  /**
   * Bring the LUT up to date for the current look and the camera's view. Call regularly; it
   * does nothing while a build is running or when nothing relevant changed.
   */
  async update(video: HTMLVideoElement, look: { analysis?: LookAnalysis; fixedLut?: LutData; id: string } | null, params: LookParams, mask: RegionMask | null = null) {
    if (this.busy) return;
    const lookKey = look ? [look.id, params.adaptive, params.skinProtect ? params.skinStrength : 0, params.exposureMatch, params.regions !== false].join('|') : 'none';
    const lookChanged = lookKey !== this.key;
    if (!look) {
      if (lookChanged) this.set(identityLut(33), 250);
      this.key = lookKey;
      return;
    }
    if (look.fixedLut || !look.analysis) {
      if (lookChanged && look.fixedLut) this.set(look.fixedLut, 250);
      this.key = lookKey;
      return;
    }
    const seq = ++this.seq;
    this.busy = true;
    try {
      if (!params.adaptive) {
        if (!lookChanged) return;
        const lut = await engine().buildPortable(look.analysis, params, 'fast');
        if (seq === this.seq) this.set(lut, 250);
      } else {
        const useRegions = wantsRegions(look.analysis, params) && !!mask;
        const stats = await this.measure(video, useRegions ? mask : null);
        if (!stats) return;
        const hasPerson = !!stats.regions;
        const personChanged = hasPerson !== this.hadPerson;
        if (!lookChanged && !personChanged && this.lastStats && !sceneChanged(this.lastStats, stats)) return;
        const fade = lookChanged ? 250 : 700;
        const regions = hasPerson ? await engine().buildRegions(look.analysis, stats, params, 'fast') : null;
        if (seq !== this.seq) return;
        if (regions) {
          this.set(regions.person, fade, regions.background);
        } else {
          const res = await engine().buildAdaptive(look.analysis, stats, params, 'fast');
          if (seq !== this.seq) return;
          this.set(res.lut, fade);
        }
        this.lastStats = stats;
        this.hadPerson = !!regions;
      }
      this.key = lookKey;
    } catch {
      // A failed rebuild keeps the current LUT; the next update tries again.
    } finally {
      this.busy = false;
    }
  }

  /** Force a rebuild on the next update (e.g. after switching cameras). */
  reset() {
    this.lastStats = null;
    this.hadPerson = false;
    this.key = '';
    this.seq++;
  }

  private async measure(video: HTMLVideoElement, mask: RegionMask | null): Promise<SourceStats | null> {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    const s = 160 / Math.max(w, h);
    const c = this.probe;
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round(h * s));
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height);
    const usable = mask && personShare(mask) >= MIN_PERSON ? mask : undefined;
    return engine().analyzeSource({ data: px.data, width: c.width, height: c.height }, usable);
  }
}

/** Does this look + these settings ask for Smart regions? */
export function wantsRegions(analysis: LookAnalysis | undefined, params: LookParams): boolean {
  return !!analysis?.regions && params.adaptive && params.regions !== false;
}

function personShare(m: RegionMask) {
  let c = 0;
  for (let i = 0; i < m.person.length; i++) if (m.person[i] > 178) c++;
  return c / m.person.length;
}

/** Has the scene changed enough to rebuild? (Lightness and colour cast, in Lab units.) */
function sceneChanged(a: SourceStats, b: SourceStats) {
  const m = a.stats.mean, n = b.stats.mean;
  const d = Math.abs(m[0] - n[0]) + 0.6 * (Math.abs(m[1] - n[1]) + Math.abs(m[2] - n[2])) + 0.5 * Math.abs(a.stats.std[0] - b.stats.std[0]);
  return d > 2.5;
}
