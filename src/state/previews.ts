import { useEffect } from 'react';
import { create } from 'zustand';
import { defaultParamsFor } from '../engine/look';
import type { Look, LookAnalysis, LookParams } from '../engine/types';
import { decodeImage, pixelsOf } from '../io/decode';
import { fetchBlob, SAMPLE_REFS } from '../samples';
import { loadPresetAnalysis, PRESETS } from '../presets';
import { engine } from '../workers/engineClient';
import { activePhoto, useStore, type Photo } from './store';

/**
 * Live look previews: every look in the picker shown on *your* photo, so you can see what each one
 * does before tapping it. Small tiles, colour grade only (grain, vignette and glow are left out),
 * built in the worker for the active photo, one look at a time.
 */

const TILE_EDGE = 160;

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

type Item = { id: string; version: string; analysis?: () => Promise<LookAnalysis | undefined>; look?: Look; params: () => Promise<LookParams> };

function itemsFor(looks: Look[]): Item[] {
  const saved: Item[] = looks.map((l) => ({ id: l.id, version: lookVersion(l), look: l, params: async () => l.defaults }));
  const samples: Item[] = SAMPLE_REFS.map((s) => ({
    id: s.id,
    version: 'sample',
    analysis: () => sampleAnalysis(s.url),
    params: async () => defaultParamsFor(await sampleAnalysis(s.url)),
  }));
  const presets: Item[] = PRESETS.map((p) => ({
    id: `preset-${p.id}`,
    version: 'preset',
    analysis: () => presetAnalysis(p.id),
    params: async () => defaultParamsFor(await presetAnalysis(p.id)),
  }));
  return [...saved, ...presets, ...samples];
}

let generation = 0;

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
  const gen = ++generation;
  const stale = () => gen !== generation;
  const px = pixelsOf(photo.preview, TILE_EDGE);
  const source = photo.source ? { stats: photo.source.stats, sample: photo.source.sample } : null;
  const prev = usePreviews.getState();
  const same = prev.key === key;
  usePreviews.setState({ key, urls: same ? prev.urls : {}, versions: same ? prev.versions : {}, notes: same ? prev.notes : {} });
  const before = tileStats(px.data);
  for (const item of itemsFor(looks)) {
    if (stale()) return;
    if (same && prev.urls[item.id] && prev.versions[item.id] === item.version) continue;
    await whenIdle();
    if (stale()) return;
    try {
      const analysis = item.look ? item.look.analysis : await item.analysis?.();
      const params = await item.params();
      const look = analysis ? { analysis } : { lut: item.look?.lut };
      // Copy: the worker takes ownership of what it's sent.
      const img = { data: new Uint8ClampedArray(px.data), width: px.width, height: px.height };
      const out = await engine().previewTile(look, source, { ...params, intensity: params.intensity || 75 }, img);
      if (stale()) return;
      const url = toDataUrl(out, px.width, px.height);
      const note = judge(before, tileStats(out), px.data, out);
      usePreviews.setState((s) => {
        if (s.key !== key) return s;
        const notes = { ...s.notes };
        if (note) notes[item.id] = note;
        else delete notes[item.id];
        return { urls: { ...s.urls, [item.id]: url }, versions: { ...s.versions, [item.id]: item.version }, notes };
      });
    } catch (e) {
      console.warn('Look preview:', item.id, e);
    }
  }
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
