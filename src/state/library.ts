import { applyLutRGBA } from '../engine/lut';
import { parseCube, serializeCube } from '../engine/cube';
import { defaultParamsFor } from '../engine/look';
import type { Look, LookParams } from '../engine/types';
import { decodeImage, pixelsOf, thumbnailBlob } from '../io/decode';
import { looksDb, requestPersistence } from '../io/db';
import { deliver } from '../io/export';
import { fetchBlob, SAMPLE_PHOTOS } from '../samples';
import { engine } from '../workers/engineClient';
import { applyLook, invalidateLuts, refreshLut } from './actions';
import { builtInFamily } from './catalog';
import { get, set, toast } from './store';

let uid = 0;
const newId = () => `look-${Date.now().toString(36)}-${(++uid).toString(36)}`;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function loadLooks() {
  try {
    set({ looks: await looksDb.all(), looksLoaded: true });
  } catch (e) {
    set({ looksLoaded: true });
    toast(`Couldn't open saved looks: ${errorText(e)}`);
  }
}

function setLooks(looks: Look[]) {
  set({ looks: [...looks].sort((a, b) => a.order - b.order) });
}

/** The current reference's settings differ from what its saved Look stores. */
export function isDirty(): boolean {
  const s = get();
  const look = s.reference?.lookId ? s.looks.find((l) => l.id === s.reference!.lookId) : undefined;
  if (!look) return false;
  const a = look.defaults as unknown as Record<string, unknown>;
  const b = s.params as unknown as Record<string, unknown>;
  return Object.keys(b).some((k) => a[k] !== b[k]);
}

/**
 * Save the current reference as a Look (or update it if it already is one).
 * The portable LUT is built with the current skin settings, for capture and .cube export.
 */
export async function saveCurrentLook(name?: string): Promise<Look | null> {
  const s = get();
  const ref = s.reference;
  if (!ref) return null;
  try {
    const params: LookParams = { ...s.params };
    const existing = ref.lookId ? s.looks.find((l) => l.id === ref.lookId) : undefined;
    const lut = ref.analysis ? await engine().buildPortable(ref.analysis, params, 'high') : ref.fixedLut!;
    const thumbnail = existing?.thumbnail ?? (await thumbnailBlob(await decodeImage(ref.blob), 640));
    const look: Look = existing
      ? { ...existing, name: name?.trim() || existing.name, defaults: params, lut }
      : {
          id: newId(),
          name: name?.trim() || ref.name,
          createdAt: Date.now(),
          order: Math.max(-1, ...s.looks.map((l) => l.order)) + 1,
          source: ref.analysis ? 'reference' : 'cube',
          thumbnail,
          analysis: ref.analysis,
          summary: ref.analysis ? undefined : { palette: ref.palette, tags: ref.tags },
          lut,
          defaults: params,
          ...(builtInFamily(ref.id) ? { family: builtInFamily(ref.id) } : {}),
        };
    await looksDb.put(look);
    void requestPersistence();
    setLooks([...get().looks.filter((l) => l.id !== look.id), look]);
    set((st) => ({ reference: st.reference ? { ...st.reference, lookId: look.id, name: look.name, id: look.id } : null }));
    invalidateLuts();
    toast(existing ? `Updated “${look.name}”` : `Saved “${look.name}” to your looks`);
    return look;
  } catch (e) {
    toast(`Couldn't save: ${errorText(e)}`);
    return null;
  }
}

export async function renameLook(id: string, name: string) {
  const look = get().looks.find((l) => l.id === id);
  const n = name.trim();
  if (!look || !n || n === look.name) return;
  const updated = { ...look, name: n };
  await looksDb.put(updated);
  setLooks(get().looks.map((l) => (l.id === id ? updated : l)));
  set((s) => (s.reference?.lookId === id ? { reference: { ...s.reference, name: n } } : {}));
}

export async function deleteLook(id: string) {
  const look = get().looks.find((l) => l.id === id);
  if (!look) return;
  await looksDb.delete(id);
  setLooks(get().looks.filter((l) => l.id !== id));
  set((s) => (s.reference?.lookId === id ? { reference: { ...s.reference, lookId: undefined } } : {}));
  toast(`Deleted “${look.name}”`, {
    label: 'Undo',
    run: async () => {
      await looksDb.put(look);
      setLooks([...get().looks, look]);
      set((s) => (s.reference?.id === id ? { reference: { ...s.reference, lookId: id } } : {}));
    },
  });
}

/** Persist a new order (ids in their new order). */
export async function reorderLooks(ids: string[]) {
  const byId = new Map(get().looks.map((l) => [l.id, l]));
  const looks = ids.map((id, i) => ({ ...byId.get(id)!, order: i }));
  setLooks(looks);
  await looksDb.putMany(looks);
}

/** Preview image for an imported LUT: the bundled day sample through the LUT. */
async function lutPreview(lut: Look['lut']) {
  const bmp = await decodeImage(await fetchBlob(SAMPLE_PHOTOS[0].url));
  const px = pixelsOf(bmp, 640);
  const graded = applyLutRGBA(lut, px.data);
  const c = document.createElement('canvas');
  c.width = px.width;
  c.height = px.height;
  c.getContext('2d')!.putImageData(new ImageData(graded as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0);
  const thumbnail = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.85));
  // Palette and tags describe the LUT's effect on that sample.
  const a = await engine().analyzeReference({ data: graded, width: px.width, height: px.height });
  return { thumbnail, summary: { palette: a.palette, tags: a.tags } };
}

export async function importCubes(files: File[]) {
  let first: Look | null = null;
  for (const f of files) {
    try {
      const { lut, title } = parseCube(await f.text());
      const { thumbnail, summary } = await lutPreview(lut);
      const look: Look = {
        id: newId(),
        name: title || f.name.replace(/\.cube$/i, ''),
        createdAt: Date.now(),
        order: Math.max(-1, ...get().looks.map((l) => l.order)) + 1,
        source: 'cube',
        thumbnail,
        summary,
        lut,
        defaults: { ...defaultParamsFor(undefined), adaptive: false },
      };
      await looksDb.put(look);
      setLooks([...get().looks, look]);
      first ??= look;
    } catch (e) {
      toast(`${f.name}: ${errorText(e)}`);
    }
  }
  if (first) {
    toast(files.length > 1 ? `Imported ${files.length} LUTs` : `Imported “${first.name}”`);
    void requestPersistence();
  }
  return first;
}

export async function exportCube(look: Look) {
  const name = `${look.name.replace(/[^\w\- ]+/g, '').trim() || 'look'}.cube`;
  const blob = new Blob([serializeCube(look.lut, look.name)], { type: 'application/octet-stream' });
  if (location.search.includes('e2e')) (window as unknown as { __lastCube?: { name: string; text: string } }).__lastCube = { name, text: await blob.text() };
  await deliver([{ blob, name }]);
}

export function openLook(look: Look) {
  applyLook(look);
  set({ mode: 'match' });
  void refreshLut(0);
}
