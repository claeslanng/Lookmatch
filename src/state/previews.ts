import { useEffect } from 'react';
import { create } from 'zustand';
import { defaultParamsFor } from '../engine/look';
import type { Look, LookAnalysis, LookParams, LutData } from '../engine/types';
import { decodeImage, pixelsOf } from '../io/decode';
import { fetchBlob, SAMPLE_REFS } from '../samples';
import { loadPresetAnalysis, presetLut, PRESETS } from '../presets';
import { engine } from '../workers/engineClient';
import { useFavourites } from './favourites';
import { activePhoto, useStore, type Photo } from './store';

/**
 * Live look previews: every look in the picker shown on *your* photo, so you can see what each one
 * does before tapping it. Small tiles, colour grade only (grain, vignette and glow are left out),
 * built in the worker for the active photo, a few looks per round trip: the look on screen and your
 * favourites first, the film samples (which need decoding) last. The tiles of the last few photos
 * are kept, so going back to a photo shows its previews at once.
 */

const TILE_EDGE = 128;
/** Sharper tiles for the Looks tab's gallery, made only while that tab is open. */
const HQ_EDGE = 480;
const BATCH = 6;
const KEEP_PHOTOS = 4;

interface PreviewState {
  /** Which photo (and whether its statistics were ready) the tiles were made for. */
  key: string | null;
  /** Look or sample id → data URL of its tile. */
  urls: Record<string, string>;
  /** Look or sample id → the version of the look its tile shows (a changed look is redrawn). */
  versions: Record<string, string>;
  /** Strength guard: looks that barely change your photo ('subtle') or wash it out ('strong'). */
  notes: Record<string, 'subtle' | 'strong'>;
}

export const usePreviews = create<PreviewState>(() => ({ key: null, urls: {}, versions: {}, notes: {} }));

/** The preview tile for a look or sample on the active photo, once it's ready. */
export const useLookPreview = (id: string) => usePreviews((s) => s.urls[id]);
/** The sharper gallery version (Looks tab), falling back to the small tile until it's made. */
export const usePreviewsHQ = create<Pick<PreviewState, 'key' | 'urls' | 'versions'>>(() => ({ key: null, urls: {}, versions: {} }));
export const useLookPreviewHQ = (id: string) => {
  const hq = usePreviewsHQ((s) => s.urls[id]);
  const small = useLookPreview(id);
  return hq ?? small;
};
export const useLookNote = (id: string) => usePreviews((s) => s.notes[id]);

// Sample analyses are made once per session (the samples never change).
const sampleAnalyses = new Map<string, Promise<LookAnalysis>>();
function sampleAnalysis(url: string): Promise<LookAnalysis> {
  let p = sampleAnalyses.get(url);
  if (!p) {
    p = (async () => {
      const bmp = await decodeImage(await fetchBlob(url));
      const px = pixelsOf(bmp, 512);
      bmp.close?.();
      return engine().analyzeReference({ data: px.data, width: px.width, height: px.height });
    })();
    p.catch(() => sampleAnalyses.delete(url));
    sampleAnalyses.set(url, p);
  }
  return p;
}

const presetAnalyses = new Map<string, Promise<LookAnalysis>>();
function presetAnalysis(id: string): Promise<LookAnalysis> {
  let p = presetAnalyses.get(id);
  if (!p) {
    p = loadPresetAnalysis(PRESETS.find((x) => x.id === id)!);
    p.catch(() => presetAnalyses.delete(id));
    presetAnalyses.set(id, p);
  }
  return p;
}

type Item = { id: string; version: string; analysis?: () => Promise<LookAnalysis | undefined>; look?: Look; lut?: () => LutData; params: () => Promise<LookParams> };

function itemsFor(looks: Look[]): Item[] {
  const saved: Item[] = looks.map((l) => ({ id: l.id, version: lookVersion(l), look: l, params: async () => l.defaults }));
  const samples: Item[] = SAMPLE_REFS.map((s) => ({
    id: s.id,
    version: 'sample',
    analysis: () => sampleAnalysis(s.url),
    params: async () => defaultParamsFor(await sampleAnalysis(s.url)),
  }));
  const presets: Item[] = PRESETS.map((p): Item =>
    p.recipe
      ? { id: `preset-${p.id}`, version: 'preset', lut: () => presetLut(p), params: async () => ({ ...defaultParamsFor(undefined), adaptive: false }) }
      : { id: `preset-${p.id}`, version: 'preset', analysis: () => presetAnalysis(p.id), params: async () => defaultParamsFor(await presetAnalysis(p.id)) },
  );
  // The look on screen and your favourites first; then saved looks and presets; the samples last.
  const ref = useStore.getState().reference;
  const current = ref ? (ref.lookId ?? ref.id) : null;
  const favs = useFavourites.getState().keys;
  const rank = (i: Item) => (i.id === current ? 0 : favs.includes(i.id) ? 1 : 2);
  return [...saved, ...presets, ...samples].map((item, order) => ({ item, order })).sort((a, b) => rank(a.item) - rank(b.item) || a.order - b.order).map((x) => x.item);
}

/** Fetch every preset's analysis at once (small JSON files), instead of one by one between tiles. */
function prefetchPresets() {
  for (const p of PRESETS) if (!p.recipe) void presetAnalysis(p.id).catch(() => {});
}

/** Tiles of recent photos, so switching back is instant. */
const recent = new Map<string, Pick<PreviewState, 'urls' | 'versions' | 'notes'>>();
function remember(key: string, s: Pick<PreviewState, 'urls' | 'versions' | 'notes'>) {
  recent.delete(key);
  recent.set(key, s);
  while (recent.size > KEEP_PHOTOS) recent.delete(recent.keys().next().value!);
}

let generation = 0;
let hqGeneration = 0;
/** The small tiles go first; the sharper gallery waits for them. */
let smallDone: Promise<void> = Promise.resolve();

/** Previews share the worker with the on-screen look: let that go first, then make one tile at a time. */
function whenIdle(): Promise<void> {
  const busy = () => { const s = useStore.getState(); return s.lutBusy || s.referenceBusy || s.photoBusy || !!s.exporting; };
  return new Promise((resolve) => {
    const tick = () => (busy() ? setTimeout(tick, 120) : setTimeout(resolve, 30));
    tick();
  });
}
const lookVersion = (l: Look) => `${l.analysis ? 'a' : 'c'}:${l.analysis?.regions ? 'r' : ''}:${JSON.stringify(l.defaults)}`;
const looksSig = (looks: Look[]) => looks.map((l) => `${l.id}=${lookVersion(l)}`).join(',');

/** Mean luma and its spread (0–255) of an RGBA tile. */
function tileStats(d: Uint8ClampedArray) {
  let s = 0, s2 = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    s += y;
    s2 += y * y;
  }
  const mean = s / n;
  return { mean, sd: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}

/**
 * How a look treats this photo: 'subtle' when the tile barely differs from the photo, 'strong' when it
 * lifts and flattens it so much that the photo looks washed out at the usual strength.
 */
function judge(a: { mean: number; sd: number }, b: { mean: number; sd: number }, before: Uint8ClampedArray, after: Uint8ClampedArray): 'subtle' | 'strong' | null {
  let diff = 0;
  for (let i = 0; i < before.length; i++) if (i % 4 !== 3) diff += Math.abs(before[i] - after[i]);
  diff /= (before.length / 4) * 3;
  if (diff < 4) return 'subtle';
  if (b.mean - a.mean > 28 && b.sd < a.sd * 0.75) return 'strong';
  return null;
}

function toDataUrl(data: Uint8ClampedArray, width: number, height: number): string {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}

async function build(photo: Photo, looks: Look[], key: string) {
  const run = buildSmall(photo, looks, key);
  smallDone = run.then(() => undefined, () => undefined);
  return run;
}

async function buildSmall(photo: Photo, looks: Look[], key: string) {
  const gen = ++generation;
  const stale = () => gen !== generation;
  prefetchPresets();
  const px = pixelsOf(photo.preview, TILE_EDGE);
  const source = photo.source ? { stats: photo.source.stats, sample: photo.source.sample } : null;
  const prev = usePreviews.getState();
  const kept = prev.key === key ? prev : recent.get(key);
  usePreviews.setState({ key, urls: kept?.urls ?? {}, versions: kept?.versions ?? {}, notes: kept?.notes ?? {} });
  const before = tileStats(px.data);
  const todo = itemsFor(looks).filter((item) => !(kept?.urls[item.id] && kept.versions[item.id] === item.version));
  for (let i = 0; i < todo.length; i += BATCH) {
    if (stale()) return;
    await whenIdle();
    if (stale()) return;
    const batch = todo.slice(i, i + BATCH);
    try {
      const jobs = await Promise.all(
        batch.map(async (item) => {
          try {
            const analysis = item.look ? item.look.analysis : await item.analysis?.();
            const params = await item.params();
            return { item, job: { ...(analysis ? { analysis } : { lut: item.look?.lut ?? item.lut?.() }), params: { ...params, intensity: params.intensity || 75 } } };
          } catch (e) {
            console.warn('Look preview:', item.id, e);
            return null;
          }
        }),
      );
      const ready = jobs.filter((j): j is NonNullable<typeof j> => !!j);
      if (stale() || !ready.length) continue;
      // Copy: the worker takes ownership of what it's sent.
      const img = { data: new Uint8ClampedArray(px.data), width: px.width, height: px.height };
      const outs = await engine().previewTiles(ready.map((r) => r.job), source, img);
      if (stale()) return;
      usePreviews.setState((s) => {
        if (s.key !== key) return s;
        const urls = { ...s.urls }, versions = { ...s.versions }, notes = { ...s.notes };
        ready.forEach(({ item }, k) => {
          const out = outs[k];
          if (!out) return;
          urls[item.id] = toDataUrl(out, px.width, px.height);
          versions[item.id] = item.version;
          const note = judge(before, tileStats(out), px.data, out);
          if (note) notes[item.id] = note;
          else delete notes[item.id];
        });
        remember(key, { urls, versions, notes });
        return { urls, versions, notes };
      });
    } catch (e) {
      console.warn('Look previews:', e);
    }
  }
}

/** Sharper tiles for the gallery: same looks, bigger image, no strength notes. */
async function buildHQ(photo: Photo, looks: Look[], key: string) {
  const gen = ++hqGeneration;
  const stale = () => gen !== hqGeneration;
  await smallDone;
  if (stale()) return;
  const px = pixelsOf(photo.preview, HQ_EDGE);
  const source = photo.source ? { stats: photo.source.stats, sample: photo.source.sample } : null;
  const prev = usePreviewsHQ.getState();
  const kept = prev.key === key ? prev : null;
  usePreviewsHQ.setState({ key, urls: kept?.urls ?? {}, versions: kept?.versions ?? {} });
  const todo = itemsFor(looks).filter((item) => !(kept?.urls[item.id] && kept.versions[item.id] === item.version));
  const step = 3;
  for (let i = 0; i < todo.length; i += step) {
    if (stale()) return;
    await whenIdle();
    if (stale()) return;
    const batch = todo.slice(i, i + step);
    try {
      const jobs = (await Promise.all(batch.map(async (item) => {
        try {
          const analysis = item.look ? item.look.analysis : await item.analysis?.();
          const params = await item.params();
          return { item, job: { ...(analysis ? { analysis } : { lut: item.look?.lut ?? item.lut?.() }), params: { ...params, intensity: params.intensity || 75 } } };
        } catch {
          return null;
        }
      }))).filter((j): j is NonNullable<typeof j> => !!j);
      if (stale() || !jobs.length) continue;
      const img = { data: new Uint8ClampedArray(px.data), width: px.width, height: px.height };
      const outs = await engine().previewTiles(jobs.map((r) => r.job), source, img);
      if (stale()) return;
      usePreviewsHQ.setState((s) => {
        if (s.key !== key) return s;
        const urls = { ...s.urls }, versions = { ...s.versions };
        jobs.forEach(({ item }, k) => {
          const out = outs[k];
          if (!out) return;
          urls[item.id] = toDataUrl(out, px.width, px.height);
          versions[item.id] = item.version;
        });
        return { urls, versions };
      });
    } catch (e) {
      console.warn('Gallery previews:', e);
    }
  }
}

/** Make the sharper gallery tiles while the Looks tab is open. Mount it in that tab. */
export function useGalleryPreviewsSync() {
  const photo = useStore((s) => activePhoto(s));
  const hasSource = !!photo?.source;
  const looks = useStore((s) => s.looks);
  const sig = looksSig(looks);
  useEffect(() => {
    if (!photo) {
      hqGeneration++;
      usePreviewsHQ.setState({ key: null, urls: {}, versions: {} });
      return;
    }
    void buildHQ(photo, looks, `${photo.id}|${hasSource ? 'adaptive' : 'portable'}`);
    return () => { hqGeneration++; };
  }, [photo?.id, hasSource, sig]);
}

/** Keep the preview tiles in step with the active photo and the saved looks. Mount once where the picker is. */
export function useLookPreviewsSync() {
  const photo = useStore((s) => activePhoto(s));
  const hasSource = !!photo?.source;
  const looks = useStore((s) => s.looks);
  const sig = looksSig(looks);
  useEffect(() => {
    if (!photo) {
      generation++;
      usePreviews.setState({ key: null, urls: {}, versions: {}, notes: {} });
      return;
    }
    // Rebuild everything when the photo changes or its statistics arrive; otherwise only new or changed looks.
    void build(photo, looks, `${photo.id}|${hasSource ? 'adaptive' : 'portable'}`);
  }, [photo?.id, hasSource, sig]);
}
