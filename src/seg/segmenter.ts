import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import type { RegionMask } from '../engine/types';
import type { RegionMaskTexture } from '../gl/Renderer';
import { personCoverage, refine, toMask } from './maskMath';

export { personCoverage };

/**
 * On-device person segmentation (MediaPipe "selfie multiclass": background, hair, body skin,
 * face skin, clothes, other). The runtime (~11 MB) and model (~16 MB) are fetched the first time
 * Smart regions are used, then cached by the service worker for offline use.
 */

const base = import.meta.env.BASE_URL;
export const MODEL = `${base}models/selfie_multiclass_256x256.tflite`;
export const WASM = `${base}mediapipe`;

type Mode = 'IMAGE' | 'VIDEO';
const instances: Partial<Record<Mode, Promise<ImageSegmenter>>> = {};

function load(mode: Mode): Promise<ImageSegmenter> {
  instances[mode] ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const make = (delegate: 'GPU' | 'CPU') =>
      ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: mode,
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    try {
      return await make('GPU');
    } catch {
      return await make('CPU');
    }
  })();
  instances[mode]!.catch(() => delete instances[mode]);
  return instances[mode]!;
}

/** Start downloading the model in the background (e.g. when a reference is chosen). */
export function preloadSegmenter(mode: Mode = 'IMAGE') {
  void load(mode).catch(() => undefined);
}

/**
 * Segment a still image. The result is refined against the image's own edges (guided filter),
 * so hair and shoulders get a clean outline instead of the model's soft 256-px blur.
 * Returns null when no person is found.
 */
export async function segmentImage(src: ImageBitmap | HTMLCanvasElement, edge = 768): Promise<RegionMask | null> {
  const k = Math.min(1, edge / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  c.width = c.height = 0;
  // In a worker: the model, the inference and the edge refinement would otherwise block the
  // page for a second or more on a phone, right when a new reference or photo comes in.
  const viaWorker = await imageWorker()?.segment(px).catch(() => undefined);
  if (viaWorker !== undefined) return viaWorker;
  const seg = await load('IMAGE');
  const res = seg.segment(px);
  try {
    const conf = res.confidenceMasks;
    if (!conf?.length) return null;
    const raw = toMask(conf);
    if (personCoverage(raw) < 0.02) return null;
    return refine(raw, px.data, w, h);
  } finally {
    res.close();
  }
}

type ImageReply = { type: string; id?: number; mask?: { width: number; height: number; person: ArrayBuffer; skin: ArrayBuffer } | null; error?: string };
let imgWorker: { segment(px: ImageData): Promise<RegionMask | null> } | null | undefined;

/** One worker for still images, started on first use; null where workers can't run MediaPipe. */
function imageWorker() {
  if (imgWorker !== undefined) return imgWorker;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || new URLSearchParams(location.search).get('seg') === 'main') return (imgWorker = null);
  try {
    const w = new Worker(new URL('./liveSeg.worker.ts', import.meta.url), { type: 'module', name: 'lookmatch-seg-image' });
    let next = 1;
    const waiting = new Map<number, { ok: (m: RegionMask | null) => void; fail: (e: Error) => void }>();
    let broken: Error | null = null;
    const failAll = (e: Error) => {
      broken = e;
      imgWorker = null; // later calls segment on the UI thread
      for (const p of waiting.values()) p.fail(e);
      waiting.clear();
      w.terminate();
    };
    w.onerror = () => failAll(new Error('segmentation worker failed'));
    w.onmessage = (e: MessageEvent<ImageReply>) => {
      const m = e.data;
      if (m.type === 'error') return failAll(new Error(m.error ?? 'segmentation worker failed'));
      if (m.type !== 'image' || m.id === undefined) return;
      const p = waiting.get(m.id);
      waiting.delete(m.id);
      if (!p) return;
      if (m.error) p.fail(new Error(m.error));
      else p.ok(m.mask ? { width: m.mask.width, height: m.mask.height, person: new Uint8Array(m.mask.person), skin: new Uint8Array(m.mask.skin) } : null);
    };
    w.postMessage({ type: 'init', wasm: new URL(WASM, location.href).href, model: new URL(MODEL, location.href).href, cpuOnly: true, mode: 'IMAGE' });
    imgWorker = {
      segment(px: ImageData) {
        if (broken) return Promise.reject(broken);
        const id = next++;
        return new Promise<RegionMask | null>((ok, fail) => {
          waiting.set(id, { ok, fail });
          // A copy: the original stays usable if the worker fails and this thread takes over.
          const data = px.data.slice().buffer;
          w.postMessage({ type: 'image', id, data, width: px.width, height: px.height }, [data]);
        });
      },
    };
  } catch {
    imgWorker = null;
  }
  return imgWorker;
}

/** Segment the current video frame (live camera). Cheap: no refinement, model resolution. */
export async function segmentVideo(video: HTMLVideoElement | HTMLCanvasElement, timestamp: number): Promise<RegionMask | null> {
  const seg = await load('VIDEO');
  const res = seg.segmentForVideo(video, timestamp);
  try {
    const conf = res.confidenceMasks;
    return conf?.length ? toMask(conf) : null;
  } finally {
    res.close();
  }
}

/** Pack a mask for the renderer (person, skin interleaved). */
export function maskTexture(m: RegionMask): RegionMaskTexture {
  const data = new Uint8Array(m.width * m.height * 2);
  for (let i = 0; i < m.person.length; i++) {
    data[i * 2] = m.person[i];
    data[i * 2 + 1] = m.skin[i];
  }
  return { width: m.width, height: m.height, data };
}

