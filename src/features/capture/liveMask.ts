import type { RegionMask } from '../../engine/types';
import type { Renderer } from '../../gl/Renderer';
import { maskTexture, personCoverage, segmentVideo } from '../../seg/segmenter';

/**
 * Live person mask for Smart regions in Capture. Segments the camera frame on a budget (every
 * frame when it's cheap, less often when it isn't), smooths it over time so edges don't shimmer,
 * and hands it to the renderer. Off (and costing nothing) unless the current look uses regions.
 */
export class LiveMask {
  /** The latest smoothed mask, or null before the first result / when off. */
  current: RegionMask | null = null;
  /** Share of the frame that is a person (0 when none / off). */
  coverage = 0;
  enabled = false;
  failed = false;
  private busy = false;
  private skip = 0;
  private every = 1;
  private lastTs = 0;
  private acc: { person: Float32Array; skin: Float32Array; w: number; h: number } | null = null;

  constructor(private renderer: Renderer) {}

  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) this.clear();
  }

  clear() {
    this.current = null;
    this.acc = null;
    this.coverage = 0;
    this.renderer.setMask(null);
  }

  /** Call from the frame loop. Never blocks the loop: a running segmentation is skipped over. */
  frame(video: HTMLVideoElement, now: number) {
    if (!this.enabled || this.failed || this.busy || !video.videoWidth) return;
    if (this.skip-- > 0) return;
    this.skip = this.every - 1;
    // MediaPipe needs strictly increasing timestamps.
    const ts = Math.max(this.lastTs + 1, Math.round(now));
    this.lastTs = ts;
    this.busy = true;
    const t0 = performance.now();
    segmentVideo(video, ts)
      .then((m) => {
        const dt = performance.now() - t0;
        // Keep segmentation to roughly a third of a 30 fps frame budget.
        this.every = Math.min(8, Math.max(1, Math.round(dt / 12)));
        if (!this.enabled) return;
        if (m) this.accumulate(m);
      })
      .catch(() => {
        this.failed = true;
        this.clear();
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private accumulate(m: RegionMask) {
    const n = m.width * m.height;
    if (!this.acc || this.acc.w !== m.width || this.acc.h !== m.height) {
      this.acc = { person: Float32Array.from(m.person), skin: Float32Array.from(m.skin), w: m.width, h: m.height };
    } else {
      // Exponential smoothing: steady edges, but a person walking in shows up within a few frames.
      const k = 0.55;
      for (let i = 0; i < n; i++) {
        this.acc.person[i] += (m.person[i] - this.acc.person[i]) * k;
        this.acc.skin[i] += (m.skin[i] - this.acc.skin[i]) * k;
      }
    }
    const person = new Uint8Array(n), skin = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      // Same edge tightening as stills: half-wall pixels are graded as wall (no bright halo).
      const t = Math.min(1, Math.max(0, (this.acc.person[i] / 255 - 0.45) / 0.45));
      const p = t * t * (3 - 2 * t);
      person[i] = Math.round(p * 255);
      skin[i] = Math.round(Math.min(p * 255, this.acc.skin[i]));
    }
    this.current = { width: m.width, height: m.height, person, skin };
    this.coverage = personCoverage(this.current);
    this.renderer.setMask(maskTexture(this.current));
  }
}
