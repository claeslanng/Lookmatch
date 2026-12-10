import type { RegionMask } from '../../engine/types';
import type { Renderer } from '../../gl/Renderer';
import { MODEL, WASM, maskTexture, personCoverage, segmentVideo } from '../../seg/segmenter';
import type { LiveSegReply } from '../../seg/liveSeg.worker';

/** Long edge of the frame handed to the model (it works at 256×256 internally). */
const EDGE = 256;

/**
 * Live person mask for Smart regions in Capture. Segmentation runs in a worker on a small copy
 * of the camera frame, one frame in flight at a time, so the preview never waits for it. The
 * mask is smoothed over time where it's steady (no edge shimmer) but follows movement right
 * away. Off (and costing nothing) unless the current look uses regions, and paused while the
 * look isn't visible (Intensity 0, or the original showing).
 */
export class LiveMask {
  /** The latest smoothed mask, or null before the first result / when off. */
  current: RegionMask | null = null;
  /** Share of the frame that is a person (0 when none / off). */
  coverage = 0;
  enabled = false;
  failed = false;
  /** Last segmentation time in ms (for tests and diagnostics). */
  lastMs = 0;
  private busy = false;
  private lastTs = 0;
  private lastStart = 0;
  private acc: { person: Float32Array; skin: Float32Array; w: number; h: number } | null = null;
  private worker: Worker | null = null;
  private useWorker = new URLSearchParams(location.search).get('seg') !== 'main' && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
  private probe = document.createElement('canvas');
  private gen = 0;
  private ready = false;

  constructor(private renderer: Renderer) {}

  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) this.startWorker();
    else this.clear();
  }

  clear() {
    this.gen++;
    this.current = null;
    this.acc = null;
    this.coverage = 0;
    this.renderer.setMask(null);
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }

  /** Load the model in the worker now, so the first live frame doesn't wait for a 27 MB download. */
  private startWorker() {
    if (!this.useWorker || this.worker) return;
    try {
      const w = new Worker(new URL('../../seg/liveSeg.worker.ts', import.meta.url), { type: 'module', name: 'lookmatch-liveseg' });
      w.onmessage = (e: MessageEvent<LiveSegReply>) => this.onReply(e.data);
      w.onerror = () => this.fallBack();
      w.postMessage({ type: 'init', wasm: new URL(WASM, location.href).href, model: new URL(MODEL, location.href).href,
        // CPU by default: the GPU delegate shares the GPU with the live preview, and reading its
        // masks back stalls the preview's own drawing (measured: 20 fps on CPU vs 2 on GPU).
        // ?seg=gpu tries the GPU, for comparing on a device.
        cpuOnly: new URLSearchParams(location.search).get('seg') !== 'gpu' });
      this.worker = w;
    } catch {
      this.fallBack();
    }
  }

  /** The worker couldn't run here: segment on this thread instead (still on a small frame). */
  private fallBack() {
    this.worker?.terminate();
    this.worker = null;
    this.useWorker = false;
    this.busy = false;
  }

  private onReply(m: LiveSegReply) {
    if (m.type === 'ready') {
      this.ready = true;
      return;
    }
    if (m.type === 'image') return;
    if (m.type === 'error') {
      // Before the first mask, the worker itself is the problem: try this thread instead.
      if (!this.current) this.fallBack();
      this.busy = false;
      return;
    }
    this.busy = false;
    this.lastMs = m.ms;
    if (m.type === 'mask' && this.enabled) {
      this.accumulate({ width: m.width, height: m.height, person: new Uint8Array(m.person), skin: new Uint8Array(m.skin) });
    }
  }

  /**
   * Call from the frame loop. Never blocks the loop: while a segmentation is running, frames go
   * by without one. `visible` false (the look isn't showing) pauses it and keeps the last mask.
   */
  frame(video: HTMLVideoElement, now: number, visible = true) {
    if (!this.enabled || this.failed || !visible || !video.videoWidth) return;
    // The worker is still loading the model: keep the preview going without a mask meanwhile.
    if (this.worker && !this.ready) return;
    // A reply lost to a crashed worker shouldn't wedge segmentation for good.
    if (this.busy && now - this.lastStart < 2000) return;
    // About 15 a second is plenty for a silhouette, and each one copies a frame off the GPU.
    if (now - this.lastStart < 60) return;
    // MediaPipe needs strictly increasing timestamps.
    const ts = Math.max(this.lastTs + 1, Math.round(now));
    this.lastTs = ts;
    this.lastStart = now;
    const k = EDGE / Math.max(video.videoWidth, video.videoHeight);
    const w = Math.max(1, Math.round(video.videoWidth * k)), h = Math.max(1, Math.round(video.videoHeight * k));
    const c = this.probe;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(video, 0, 0, w, h);
    this.busy = true;

    if (this.worker) {
      const px = ctx.getImageData(0, 0, w, h);
      this.worker.postMessage({ type: 'frame', data: px.data.buffer, width: w, height: h, ts }, [px.data.buffer]);
      return;
    }
    const gen = this.gen;
    const t0 = performance.now();
    segmentVideo(c, ts)
      .then((m) => {
        this.lastMs = performance.now() - t0;
        if (!this.enabled || gen !== this.gen) return;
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
      // Smoothing that follows motion: a pixel that barely changed is blended (steady edges, no
      // shimmer), a pixel that clearly changed (you moved) takes the new value at once, so the
      // silhouette doesn't trail behind you.
      const P = this.acc.person, S = this.acc.skin;
      for (let i = 0; i < n; i++) {
        const dp = m.person[i] - P[i];
        const kp = Math.min(1, 0.5 + Math.abs(dp) / 96);
        P[i] += dp * kp;
        const ds = m.skin[i] - S[i];
        S[i] += ds * Math.min(1, 0.5 + Math.abs(ds) / 96);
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
