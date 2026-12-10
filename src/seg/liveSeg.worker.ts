/// <reference lib="webworker" />
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import type { RegionMask } from '../engine/types';
import { personCoverage, refine, toMask } from './maskMath';

/**
 * Live person segmentation for Capture, off the UI thread. The camera frame arrives already
 * shrunk to about model size, so inference, the mask conversion and the copy back are all small,
 * and nothing here can stall the preview.
 *
 * MediaPipe loads its WebAssembly glue with importScripts(), which module workers don't have.
 * A synchronous fetch + global eval does the same thing.
 */

declare const self: DedicatedWorkerGlobalScope & { importScripts: (...urls: string[]) => void };
self.importScripts = (...urls: string[]) => {
  for (const url of urls) {
    const x = new XMLHttpRequest();
    x.open('GET', url, false);
    x.send();
    if (x.status !== 200) throw new Error(`Couldn't load ${url} (${x.status})`);
    (0, eval)(x.responseText);
  }
};

type Init = { type: 'init'; wasm: string; model: string; cpuOnly?: boolean; mode?: 'VIDEO' | 'IMAGE' };
type Frame = { type: 'frame'; data: ArrayBuffer; width: number; height: number; ts: number };
/** Still image (reference or photo): segmented, then edge-refined, all off the UI thread. */
type Still = { type: 'image'; id: number; data: ArrayBuffer; width: number; height: number };
export type LiveSegReply =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | { type: 'mask'; width: number; height: number; person: ArrayBuffer; skin: ArrayBuffer; ms: number }
  | { type: 'none'; ms: number }
  | { type: 'error'; message: string }
  | { type: 'image'; id: number; mask: { width: number; height: number; person: ArrayBuffer; skin: ArrayBuffer } | null; error?: string };

let seg: Promise<ImageSegmenter> | null = null;
const BG = 0, BODY_SKIN = 2, FACE_SKIN = 3;

async function load(wasm: string, model: string, cpuOnly = false, mode: 'VIDEO' | 'IMAGE' = 'VIDEO') {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(wasm);
  const make = (delegate: 'GPU' | 'CPU') =>
    ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model, delegate },
      // Passing our own canvas turns the GPU path on in browsers MediaPipe doesn't sniff as
      // OffscreenCanvas-capable (Chrome and other apps on iPhone report as "CriOS", not Safari 17).
      ...(delegate === 'GPU' && typeof OffscreenCanvas !== 'undefined' ? { canvas: new OffscreenCanvas(1, 1) } : {}),
      runningMode: mode,
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
  try {
    if (cpuOnly) throw new Error('CPU requested');
    const s = await make('GPU');
    post({ type: 'ready', delegate: 'GPU' });
    return s;
  } catch {
    const s = await make('CPU');
    post({ type: 'ready', delegate: 'CPU' });
    return s;
  }
}

function post(m: LiveSegReply, transfer: Transferable[] = []) {
  self.postMessage(m, transfer);
}

self.onmessage = async (e: MessageEvent<Init | Frame | Still>) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      seg ??= load(msg.wasm, msg.model, msg.cpuOnly, msg.mode);
      await seg;
      return;
    }
    if (!seg) throw new Error('Not initialised');
    const s = await seg;
    if (msg.type === 'image') {
      try {
        const img = new ImageData(new Uint8ClampedArray(msg.data), msg.width, msg.height);
        const res = s.segment(img);
        let out: RegionMask | null = null;
        try {
          const conf = res.confidenceMasks;
          if (conf?.length) {
            const raw = toMask(conf);
            if (personCoverage(raw) >= 0.02) out = refine(raw, img.data, msg.width, msg.height);
          }
        } finally {
          res.close();
        }
        const m = out && { width: out.width, height: out.height, person: out.person.buffer as ArrayBuffer, skin: out.skin.buffer as ArrayBuffer };
        post({ type: 'image', id: msg.id, mask: m }, m ? [m.person, m.skin] : []);
      } catch (err) {
        post({ type: 'image', id: msg.id, mask: null, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    const t0 = performance.now();
    const img = new ImageData(new Uint8ClampedArray(msg.data), msg.width, msg.height);
    const res = s.segmentForVideo(img, msg.ts);
    try {
      const conf = res.confidenceMasks;
      if (!conf?.length) return post({ type: 'none', ms: performance.now() - t0 });
      const w = conf[0].width, h = conf[0].height, n = w * h;
      const bg = conf[BG].getAsFloat32Array();
      const body = conf[BODY_SKIN].getAsFloat32Array();
      const face = conf[FACE_SKIN].getAsFloat32Array();
      const person = new Uint8Array(n), skin = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        person[i] = Math.round(Math.min(1, Math.max(0, 1 - bg[i])) * 255);
        skin[i] = Math.round(Math.min(1, body[i] + face[i]) * 255);
      }
      post({ type: 'mask', width: w, height: h, person: person.buffer, skin: skin.buffer, ms: performance.now() - t0 }, [person.buffer, skin.buffer]);
    } finally {
      res.close();
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
