import type { LutData } from '../../engine/types';
import type { Renderer, RenderParams } from '../../gl/Renderer';
import { decodeImage, fitSize, resizeBitmap } from '../../io/decode';
import { encodePixels, exportName } from '../../io/export';
import { engine } from '../../workers/engineClient';
import { get } from '../../state/store';
import { buildPortableFor } from './lookFor';

export interface Shot {
  files: { blob: Blob; name: string }[];
  /** Small preview URL for the last-shot thumbnail. */
  thumbUrl: string;
  width: number;
  height: number;
  source: 'photo' | 'frame' | 'native';
}

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/**
 * Grab the best still the browser offers: ImageCapture.takePhoto (full sensor resolution, on
 * Chrome for Android and desktop) or else the current video frame (iOS).
 */
async function grabStill(video: HTMLVideoElement, track: MediaStreamTrack | null): Promise<{ bmp: ImageBitmap; source: 'photo' | 'frame' }> {
  const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture;
  if (IC && track && track.readyState === 'live') {
    try {
      const blob = await withTimeout(new IC(track).takePhoto(), 4000);
      const bmp = await decodeImage(blob);
      // Some drivers return a different crop/orientation; only use it if it matches the preview's shape.
      const ar = bmp.width / bmp.height, var_ = video.videoWidth / video.videoHeight;
      if (Math.abs(ar - var_) < 0.02 && bmp.width >= video.videoWidth) return { bmp, source: 'photo' };
      bmp.close();
    } catch {
      // fall back to the video frame
    }
  }
  return { bmp: await createImageBitmap(video), source: 'frame' };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

/** Render a still through the renderer with a LUT, and encode it (plus the original if asked). */
async function finish(renderer: Renderer, lut: LutData, params: RenderParams, bmp: ImageBitmap, origBlob: Blob | null, saveOriginal: boolean, source: Shot['source']): Promise<Shot> {
  const look = get().reference?.name ?? 'look';
  let w = bmp.width, h = bmp.height;
  if (Math.max(w, h) > renderer.maxTextureSize) {
    ({ w, h } = fitSize(w, h, renderer.maxTextureSize));
    bmp = await resizeBitmap(bmp, renderer.maxTextureSize);
  }
  const shown = renderer.currentLut;
  renderer.setLut(lut);
  let pixels: Uint8ClampedArray;
  try {
    pixels = await renderer.renderFull(bmp, w, h, { ...params, bypass: false, split: null, content: [0, 0, 1, 1] });
  } finally {
    if (shown) renderer.setLut(shown);
  }
  const base = `lookmatch-${stamp()}`;
  const graded = await encodePixels(pixels, w, h, 'jpeg', 0.95);
  const files = [{ blob: graded.blob, name: exportName(`${base}.jpg`, look, 'jpeg') }];
  if (saveOriginal) {
    let ob = origBlob;
    if (!ob) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      ob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
      c.width = c.height = 0;
    }
    if (ob) files.push({ blob: ob, name: `${base}-original.jpg` });
  }
  const thumb = await createImageBitmap(graded.blob, { resizeWidth: 160, resizeQuality: 'medium' }).catch(() => null);
  let thumbUrl = '';
  if (thumb) {
    const c = document.createElement('canvas');
    c.width = thumb.width;
    c.height = thumb.height;
    c.getContext('2d')!.drawImage(thumb, 0, 0);
    thumbUrl = c.toDataURL('image/jpeg', 0.8);
    thumb.close();
  }
  bmp.close?.();
  return { files, thumbUrl, width: w, height: h, source };
}

/** Live shot: the camera frame (or full-res photo where supported) with the LUT you're seeing. */
export async function shootLive(renderer: Renderer, video: HTMLVideoElement, track: MediaStreamTrack | null, lut: LutData, params: RenderParams, saveOriginal: boolean): Promise<Shot> {
  const { bmp, source } = await grabStill(video, track);
  return finish(renderer, lut, params, bmp, null, saveOriginal, source);
}

/**
 * Hi-res shot: a photo from the phone's own camera app (full resolution, Night mode, etc.),
 * graded with a LUT adapted to that photo.
 */
export async function gradeNativePhoto(renderer: Renderer, file: File, fallbackLut: LutData, params: RenderParams, saveOriginal: boolean): Promise<Shot> {
  const bmp = await decodeImage(file);
  const s = get();
  let lut = fallbackLut;
  const analysis = s.reference?.analysis;
  if (analysis) {
    if (s.params.adaptive) {
      const c = document.createElement('canvas');
      const k = 384 / Math.max(bmp.width, bmp.height);
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      const px = ctx.getImageData(0, 0, c.width, c.height);
      const source = await engine().analyzeSource({ data: px.data, width: c.width, height: c.height });
      lut = (await engine().buildAdaptive(analysis, source, s.params, 'high')).lut;
    } else {
      lut = await buildPortableFor(analysis, s.params);
    }
  }
  return finish(renderer, lut, params, bmp, file, saveOriginal, 'native');
}
