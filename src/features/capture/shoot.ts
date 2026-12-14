import type { LutData, RegionMask } from '../../engine/types';
import { maskTexture, segmentImage } from '../../seg/segmenter';
import { wantsRegions } from './liveLut';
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
async function grabStill(video: HTMLVideoElement, track: MediaStreamTrack | null): Promise<{ bmp: ImageBitmap; source: 'photo' | 'frame'; blob?: Blob }> {
  const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture;
  if (IC && track && track.readyState === 'live') {
    try {
      const blob = await withTimeout(new IC(track).takePhoto(), 4000);
      const bmp = await decodeImage(blob);
      // Some drivers return a different crop/orientation; only use it if it matches the preview's shape.
      const ar = bmp.width / bmp.height, var_ = video.videoWidth / video.videoHeight;
      if (Math.abs(ar - var_) < 0.02 && bmp.width >= video.videoWidth) return { bmp, source: 'photo', blob };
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

/** Smart regions for a still: the background LUT and the person mask (or null for whole-frame). */
export interface ShotRegions { background: LutData; mask: RegionMask }

/** Render a still through the renderer with a LUT, and encode it (plus the original if asked). */
async function finish(renderer: Renderer, lut: LutData, params: RenderParams, bmp: ImageBitmap, origBlob: Blob | null, saveOriginal: boolean, source: Shot['source'], regions: ShotRegions | null = null): Promise<Shot> {
  const look = get().reference?.name ?? 'look';
  let w = bmp.width, h = bmp.height;
  if (Math.max(w, h) > renderer.maxTextureSize) {
    ({ w, h } = fitSize(w, h, renderer.maxTextureSize));
    bmp = await resizeBitmap(bmp, renderer.maxTextureSize);
  }
  const shown = renderer.currentLut;
  const shownRegions = renderer.currentRegions;
  const shownMask = renderer.currentMask;
  renderer.setLut(lut);
  renderer.setRegions(regions ? { background: regions.background, skin: null } : null);
  renderer.setMask(regions ? maskTexture(regions.mask) : null);
  let pixels: Uint8ClampedArray;
  try {
    pixels = await renderer.renderFull(bmp, w, h, { ...params, bypass: false, split: null, content: [0, 0, 1, 1] });
  } finally {
    if (shown) renderer.setLut(shown);
    renderer.setRegions(shownRegions);
    renderer.setMask(shownMask);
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

/** A small preview URL for the last-shot thumbnail. */
async function thumbOf(src: Blob | ImageBitmap): Promise<string> {
  const thumb = await createImageBitmap(src, { resizeWidth: 160, resizeQuality: 'medium' }).catch(() => null);
  if (!thumb) return '';
  const c = document.createElement('canvas');
  c.width = thumb.width;
  c.height = thumb.height;
  c.getContext('2d')!.drawImage(thumb, 0, 0);
  thumb.close();
  return c.toDataURL('image/jpeg', 0.8);
}

/**
 * Intensity 0 (or B showing the original): save exactly what the camera gave, with no renderer,
 * LUT, grain, vignette or glow in the path. A full-res photo is saved byte for byte; a video
 * frame is encoded once, untouched.
 */
export async function shootOriginal(video: HTMLVideoElement, track: MediaStreamTrack | null): Promise<Shot> {
  const { bmp, source, blob } = await grabStill(video, track);
  const w = bmp.width, h = bmp.height;
  let out = blob ?? null;
  if (!out) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
    c.width = c.height = 0;
    if (!out) throw new Error('Could not encode the photo');
  }
  const thumbUrl = await thumbOf(bmp);
  bmp.close();
  const ext = out.type === 'image/png' ? 'png' : 'jpg';
  return { files: [{ blob: out, name: `lookmatch-${stamp()}-original.${ext}` }], thumbUrl, width: w, height: h, source };
}

/** Intensity 0 with a photo from the camera app: hand back the file unchanged. */
export async function nativeOriginal(file: File): Promise<Shot> {
  const bmp = await decodeImage(file);
  const w = bmp.width, h = bmp.height;
  const thumbUrl = await thumbOf(bmp);
  bmp.close();
  return { files: [{ blob: file, name: file.name || `lookmatch-${stamp()}-original.jpg` }], thumbUrl, width: w, height: h, source: 'native' };
}

/** Live shot: the camera frame (or full-res photo where supported) with the LUT you're seeing. */
export async function shootLive(renderer: Renderer, video: HTMLVideoElement, track: MediaStreamTrack | null, lut: LutData, params: RenderParams, saveOriginal: boolean, regions: ShotRegions | null = null): Promise<Shot> {
  const { bmp, source } = await grabStill(video, track);
  return finish(renderer, lut, params, bmp, null, saveOriginal, source, regions);
}

/**
 * Hi-res shot: a photo from the phone's own camera app (full resolution, Night mode, etc.),
 * graded with a LUT adapted to that photo.
 */
export async function gradeNativePhoto(renderer: Renderer, file: File, fallbackLut: LutData, params: RenderParams, saveOriginal: boolean): Promise<Shot> {
  const bmp = await decodeImage(file);
  const s = get();
  let lut = fallbackLut;
  let regions: ShotRegions | null = null;
  const analysis = s.reference?.analysis;
  if (analysis) {
    // Smart regions: find the person in this photo, at still-image quality (edge-refined).
    const mask = wantsRegions(analysis, s.params) ? await segmentImage(bmp).catch(() => null) : null;
    if (s.params.adaptive) {
      const c = document.createElement('canvas');
      const k = 384 / Math.max(bmp.width, bmp.height);
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      const px = ctx.getImageData(0, 0, c.width, c.height);
      const source = await engine().analyzeSource({ data: px.data, width: c.width, height: c.height }, mask ?? undefined);
      const r = mask && source.regions ? await engine().buildRegions(analysis, source, s.params, 'high') : null;
      if (r && mask) {
        lut = r.person;
        regions = { background: r.background, mask };
      } else {
        lut = (await engine().buildAdaptive(analysis, source, s.params, 'high')).lut;
      }
    } else {
      lut = await buildPortableFor(analysis, s.params);
    }
  }
  return finish(renderer, lut, params, bmp, file, saveOriginal, 'native', regions);
}
