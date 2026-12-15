import type { Look, LookParams, LutData } from '../engine/types';
import type { RenderParams } from '../gl/Renderer';
import { decodeImage, fitSize, pixelsOf, resizeBitmap, thumbnailBlob } from '../io/decode';
import { deliver, encodePixels, exportName, type ExportFormat } from '../io/export';
import { fetchBlob } from '../samples';
import { loadPresetAnalysis, presetLut, presetThumb, type Preset } from '../presets';
import { engine } from '../workers/engineClient';
import { getRenderer } from './rendererRegistry';
import { activePhoto, get, set, toast, type Photo } from './store';
import { defaultParamsFor } from '../engine/look';
import { detectContent } from '../engine/borders';
import { maskTexture, segmentImage } from '../seg/segmenter';

const PREVIEW_EDGE = 2048;
let uid = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++uid).toString(36)}`;

function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

// ---------------- Reference ----------------

export async function setReference(file: Blob, name: string, id = newId('ref')) {
  set({ referenceBusy: true });
  try {
    const bmp = await decodeImage(file);
    const display = await resizeBitmap(bmp, 1024);
    const pixels = pixelsOf(bmp, 512);
    const analysis = await engine().analyzeReference({ data: pixels.data, width: pixels.width, height: pixels.height });
    const blob = await thumbnailBlob(display, 1024);
    const url = URL.createObjectURL(blob);
    releaseReference();
    const intensity = get().params.intensity;
    lutCache.clear();
    const keep = get().params;
    set({
      reference: {
        id, name: name.replace(/\.[^.]+$/, ''), url, blob, analysis,
        palette: analysis.palette, tags: analysis.tags, grainSize: analysis.texture.grainSize,
      },
      params: { ...defaultParamsFor(analysis), intensity, skinProtect: keep.skinProtect, skinStrength: keep.skinStrength, regions: keep.regions },
    });
    if (display !== bmp) bmp.close?.();
    void refreshLut();
    // Smart regions: find the person in the background; the plain look is already showing.
    void addReferenceRegions(id, display).finally(() => display.close?.());
  } catch (e) {
    toast(`Couldn't read that image: ${errorText(e)}`);
  } finally {
    set({ referenceBusy: false });
  }
}

export async function setReferenceFromUrl(url: string, name: string, id?: string) {
  set({ referenceBusy: true });
  try {
    await setReference(await fetchBlob(url), name, id);
  } catch (e) {
    set({ referenceBusy: false });
    toast(errorText(e));
  }
}

/** Use a built-in preset as the reference. Its analysis (with regions) is precomputed. */
export async function applyPreset(p: Preset) {
  set({ referenceBusy: true });
  try {
    if (p.recipe) {
      const blob = await fetchBlob(presetThumb(p));
      releaseReference();
      lutCache.clear();
      const keep = get().params;
      set({
        reference: { id: `preset-${p.id}`, name: p.name, url: URL.createObjectURL(blob), blob, fixedLut: presetLut(p), palette: [], tags: [], grainSize: 0.3, regionState: 'none' },
        params: { ...defaultParamsFor(undefined), adaptive: false, intensity: keep.intensity, skinProtect: keep.skinProtect, skinStrength: keep.skinStrength, regions: keep.regions },
      });
      void refreshLut();
      return;
    }
    const [analysis, blob] = await Promise.all([loadPresetAnalysis(p), fetchBlob(presetThumb(p))]);
    releaseReference();
    lutCache.clear();
    const keep = get().params;
    set({
      reference: {
        id: `preset-${p.id}`, name: p.name, url: URL.createObjectURL(blob), blob, analysis,
        palette: analysis.palette, tags: analysis.tags, grainSize: analysis.texture.grainSize,
        regionState: analysis.regions ? 'found' : 'none',
      },
      params: { ...defaultParamsFor(analysis), intensity: keep.intensity, skinProtect: keep.skinProtect, skinStrength: keep.skinStrength, regions: keep.regions },
    });
    void refreshLut();
  } catch (e) {
    toast(errorText(e));
  } finally {
    set({ referenceBusy: false });
  }
}

/**
 * Match the rest of a set to one of its own photos: the active photo becomes the reference, so a
 * shoot edited (or lit) one way can be carried across the others for a consistent set.
 */
export async function matchToActivePhoto() {
  const photo = activePhoto();
  if (!photo) return;
  await setReference(photo.file, photo.name, `photo-ref-${photo.id}`);
  if (get().reference?.id === `photo-ref-${photo.id}`) toast('The other photos now match this one');
}

function releaseReference() {
  const old = get().reference;
  if (old) URL.revokeObjectURL(old.url);
}

/** Use a saved Look (or imported .cube) as the current reference, with its saved settings. */
export function applyLook(look: Look) {
  releaseReference();
  lutCache.clear();
  const blob = look.thumbnail ?? new Blob();
  set({
    reference: {
      id: look.id,
      name: look.name,
      url: URL.createObjectURL(blob),
      blob,
      analysis: look.analysis,
      fixedLut: look.analysis ? undefined : look.lut,
      palette: look.analysis?.palette ?? look.summary?.palette ?? [],
      tags: look.analysis?.tags ?? look.summary?.tags ?? [],
      grainSize: look.analysis?.texture.grainSize ?? 0.3,
      lookId: look.id,
    },
    params: { ...look.defaults, adaptive: look.analysis ? look.defaults.adaptive : false, regions: look.defaults.regions ?? true },
  });
  void refreshLut(0);
  // Looks saved before Smart regions: find the person in the saved reference image.
  if (look.analysis && !look.analysis.regions && look.thumbnail) {
    void decodeImage(look.thumbnail).then((bmp) => addReferenceRegions(look.id, bmp)).catch(() => undefined);
  }
}

const regionsOn = () => get().params.regions !== false;

/** Find the person in the reference and add per-region statistics to its analysis. */
async function addReferenceRegions(id: string, img: ImageBitmap) {
  const current = () => get().reference?.id === id;
  if (!regionsOn() || !get().reference?.analysis) return;
  const mark = (regionState: 'finding' | 'found' | 'none' | 'error') => {
    if (current()) set((s) => ({ reference: s.reference && { ...s.reference, regionState } }));
  };
  mark('finding');
  try {
    const mask = await segmentImage(img);
    if (!current()) return;
    if (!mask) return mark('none');
    const px = pixelsOf(img, 512);
    const withRegions = await engine().analyzeReference({ data: px.data, width: px.width, height: px.height }, mask);
    if (!current() || !withRegions.regions) return mark(withRegions.regions ? 'found' : 'none');
    lutCache.clear();
    set((s) => ({ reference: s.reference && { ...s.reference, analysis: { ...s.reference.analysis!, regions: withRegions.regions }, regionState: 'found' } }));
    void refreshLut(0);
  } catch (e) {
    console.warn('Smart regions (reference):', e);
    mark('error');
  }
}

/** Find the person in a photo: mask for the shader, per-region statistics for the LUTs. */
async function addPhotoRegions(id: string) {
  const photo = get().photos.find((p) => p.id === id);
  if (!photo || !regionsOn() || photo.mask || photo.regionState === 'finding') return;
  const update = (patch: Partial<Photo>) => set((s) => ({ photos: s.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  update({ regionState: 'finding' });
  try {
    const mask = await segmentImage(photo.preview);
    if (!mask) return update({ regionState: 'none' });
    const px = pixelsOf(photo.preview, 384);
    const source = await engine().analyzeSource({ data: px.data, width: px.width, height: px.height }, mask);
    update({ mask, source, regionState: source.regions ? 'found' : 'none' });
    if (get().activeId === id) void refreshLut(0);
  } catch (e) {
    console.warn('Smart regions (photo):', e);
    update({ regionState: 'error' });
  }
}

/** Called when Smart regions is switched on: find people that weren't looked for yet. */
export function ensureRegions() {
  const s = get();
  const ref = s.reference;
  if (ref?.analysis && !ref.analysis.regions && ref.regionState !== 'finding' && ref.regionState !== 'none') {
    void decodeImage(ref.blob).then((bmp) => addReferenceRegions(ref.id, bmp)).catch(() => undefined);
  }
  for (const p of s.photos) if (!p.mask && p.regionState !== 'none') void addPhotoRegions(p.id);
}

// ---------------- Photos ----------------

export async function addPhotos(files: (Blob & { name?: string })[]) {
  if (!files.length) return;
  set({ photoBusy: true });
  let firstId: string | null = null;
  for (const file of files) {
    try {
      const bmp = await decodeImage(file);
      const preview = await resizeBitmap(bmp, PREVIEW_EDGE);
      const thumbUrl = URL.createObjectURL(await thumbnailBlob(preview, 240));
      const photo: Photo = {
        id: newId('photo'),
        name: file.name ?? 'photo.jpg',
        file,
        thumbUrl,
        width: bmp.width,
        height: bmp.height,
        preview,
        source: null,
        content: contentRect(pixelsOf(preview, 512)),
      };
      if (preview !== bmp) bmp.close?.();
      firstId ??= photo.id;
      set((s) => ({ photos: [...s.photos, photo], activeId: s.activeId ?? photo.id }));
      // Statistics for adaptive mode, in the worker.
      const px = pixelsOf(preview, 384);
      engine()
        .analyzeSource({ data: px.data, width: px.width, height: px.height })
        .then((source) => {
          // Don't overwrite a region-aware analysis that finished first.
          set((s) => ({ photos: s.photos.map((p) => (p.id === photo.id && !p.source?.regions ? { ...p, source } : p)) }));
          if (get().activeId === photo.id) void refreshLut();
        });
      void addPhotoRegions(photo.id);
    } catch (e) {
      toast(`Couldn't open ${file.name ?? 'image'}: ${errorText(e)}`);
    }
  }
  if (firstId) set({ activeId: firstId });
  set({ photoBusy: false });
  void refreshLut();
}

export async function addPhotoFromUrl(url: string, name: string) {
  try {
    const blob = await fetchBlob(url);
    await addPhotos([Object.assign(blob, { name }) as Blob & { name: string }]);
  } catch (e) {
    toast(errorText(e));
  }
}

export function selectPhoto(id: string) {
  set({ activeId: id });
  void refreshLut();
}

export function removePhoto(id: string) {
  const s = get();
  const p = s.photos.find((x) => x.id === id);
  if (!p) return;
  URL.revokeObjectURL(p.thumbUrl);
  p.preview.close?.();
  const photos = s.photos.filter((x) => x.id !== id);
  set({ photos, activeId: s.activeId === id ? (photos[0]?.id ?? null) : s.activeId });
  void refreshLut();
}

// ---------------- LUT ----------------

/** Params that change the LUT itself (everything else is a shader uniform). */
function lutKey(params: LookParams, photo: Photo | null): string {
  const adaptive = params.adaptive && !!photo?.source;
  const ref = get().reference;
  const regions = adaptive && params.regions !== false && !!ref?.analysis?.regions && !!photo?.source?.regions && !!photo.mask;
  return [adaptive ? photo!.id : 'portable', params.skinProtect ? params.skinStrength : 0, adaptive ? params.exposureMatch : '', regions ? 'R' : ''].join('|');
}

type BuiltLut = { lut: LutData; exposure: number | null; regions: { background: LutData; skin: LutData | null } | null };
const lutCache = new Map<string, BuiltLut>();
let lutSeq = 0;

async function lutFor(params: LookParams, photo: Photo | null): Promise<BuiltLut> {
  const ref = get().reference;
  if (!ref) throw new Error('No reference');
  if (!ref.analysis) return { lut: ref.fixedLut!, exposure: null, regions: null };
  const key = lutKey(params, photo);
  const hit = lutCache.get(key);
  if (hit) return hit;
  let res: BuiltLut | null = null;
  if (key.endsWith('|R') && photo?.source) {
    const r = await engine().buildRegions(ref.analysis, photo.source, params, 'high');
    if (r) res = { lut: r.person, exposure: r.exposure.person, regions: { background: r.background, skin: r.skin } };
  }
  if (!res) {
    if (params.adaptive && photo?.source) {
      const r = await engine().buildAdaptive(ref.analysis, photo.source, params, 'high');
      res = { lut: r.lut, exposure: r.info.exposure, regions: null };
    } else {
      res = { lut: await engine().buildPortable(ref.analysis, params, 'high'), exposure: null, regions: null };
    }
  }
  if (lutCache.size > 24) lutCache.delete(lutCache.keys().next().value!);
  lutCache.set(key, res);
  return res;
}

let lutTimer: ReturnType<typeof setTimeout> | undefined;
/** Rebuild the on-screen LUT (debounced; stale results are dropped). */
export function refreshLut(delay = 60): Promise<void> {
  clearTimeout(lutTimer);
  return new Promise((resolve) => {
    lutTimer = setTimeout(async () => {
      const s = get();
      if (!s.reference) return resolve();
      const seq = ++lutSeq;
      set({ lutBusy: true });
      try {
        const { lut, exposure, regions } = await lutFor(s.params, activePhoto(s));
        if (seq === lutSeq) set({ lut, regionLuts: regions, exposureUsed: exposure });
      } catch (e) {
        toast(`Couldn't build the look: ${errorText(e)}`);
      } finally {
        if (seq === lutSeq) set({ lutBusy: false });
        resolve();
      }
    }, delay);
  });
}

// ---------------- Rendering & export ----------------

export function renderParams(params: LookParams, opts: Partial<RenderParams> = {}): RenderParams {
  const s = get();
  return {
    intensity: params.intensity / 100,
    color: params.color / 100,
    tone: params.tone / 100,
    saturation: params.saturation / 100,
    grain: params.grain / 100,
    grainSize: s.reference?.grainSize ?? 0.3,
    vignette: params.vignette / 100,
    bloom: params.bloom / 100,
    bypass: s.bypass || s.holding,
    split: s.split,
    seed: 0.37,
    content: activePhoto(s)?.content,
    ...opts,
  };
}

async function renderPhotoFull(photo: Photo, format: ExportFormat): Promise<{ blob: Blob; name: string; note?: string }> {
  const renderer = getRenderer();
  if (!renderer) throw new Error('Renderer not ready');
  const s = get();
  const { lut, regions } = await lutFor(s.params, photo);
  let bmp = await decodeImage(photo.file);
  let note: string | undefined;
  const max = renderer.maxTextureSize;
  if (Math.max(bmp.width, bmp.height) > max) {
    const { w, h } = fitSize(bmp.width, bmp.height, max);
    note = `Exported at ${w}×${h} (this device's GPU limit).`;
    bmp = await resizeBitmap(bmp, max);
  }
  const current = { lut: renderer.currentLut, regions: renderer.currentRegions, mask: renderer.currentMask };
  renderer.setLut(lut);
  renderer.setRegions(regions);
  renderer.setMask(regions && photo.mask ? maskTexture(photo.mask) : null);
  try {
    const px = await renderer.renderFull(bmp, bmp.width, bmp.height, renderParams(s.params, { bypass: false, split: null, content: photo.content }));
    const enc = await encodePixels(px, bmp.width, bmp.height, format);
    return { blob: enc.blob, name: exportName(photo.name, s.reference?.name ?? 'look', format), note: note ?? enc.note };
  } finally {
    if (current.lut) renderer.setLut(current.lut);
    renderer.setRegions(current.regions);
    renderer.setMask(current.mask);
    bmp.close?.();
  }
}

export async function exportPhotos(which: 'active' | 'all', format: ExportFormat = 'jpeg') {
  const s = get();
  if (!s.reference || s.exporting) return;
  const list = which === 'all' ? s.photos : [activePhoto(s)].filter((p): p is Photo => !!p);
  if (!list.length) return;
  set({ exporting: { done: 0, total: list.length } });
  const out: { blob: Blob; name: string }[] = [];
  try {
    for (const p of list) {
      const r = await renderPhotoFull(p, format);
      if (r.note) toast(r.note);
      out.push(r);
      set({ exporting: { done: out.length, total: list.length } });
    }
    const result = await deliver(out, { zipName: `lookmatch-${s.reference.name}.zip` });
    if (result === 'downloaded') toast(out.length > 1 ? `Saved ${out.length} photos` : 'Saved');
    if (location.search.includes('e2e')) (window as unknown as { __lastExport?: typeof out }).__lastExport = out;
  } catch (e) {
    toast(`Export failed: ${errorText(e)}`);
  } finally {
    set({ exporting: null });
  }
}

export function resetParams() {
  const s = get();
  const look = s.reference?.lookId ? s.looks.find((l) => l.id === s.reference!.lookId) : undefined;
  set({ params: look ? { ...look.defaults } : { ...defaultParamsFor(s.reference?.analysis), intensity: 75, adaptive: !!s.reference?.analysis } });
  void refreshLut();
}

/** Clear the LUT cache (e.g. after a Look is updated). */
export function invalidateLuts() {
  lutCache.clear();
}


/** Where the picture sits inside any bars, as fractions of the image. */
function contentRect(px: { data: Uint8ClampedArray; width: number; height: number }): [number, number, number, number] {
  const r = detectContent(px);
  if (r.width < px.width * 0.3 || r.height < px.height * 0.3) return [0, 0, 1, 1];
  return [r.x / px.width, r.y / px.height, r.width / px.width, r.height / px.height];
}
