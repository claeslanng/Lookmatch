import { create } from 'zustand';
import { DEFAULT_PARAMS, type Look, type LookAnalysis, type LookParams, type LutData, type PaletteColor, type RegionMask, type RegionModels } from '../engine/types';

/** Smart regions progress for one image: looking for a person, found one, none, or it failed. */
export type RegionState = 'finding' | 'found' | 'none' | 'error';

export interface Reference {
  id: string;
  name: string;
  /** Object URL of a display-size version. */
  url: string;
  blob: Blob;
  /** Full analysis (references and Looks saved from them). Enables adaptive rebuilds. */
  analysis?: LookAnalysis;
  /** Imported .cube: the LUT is used as-is (no adaptive mode, no skin rebuild). */
  fixedLut?: LutData;
  palette: PaletteColor[];
  tags: string[];
  grainSize: number;
  /** Set when this reference is a saved Look. */
  lookId?: string;
  regionState?: RegionState;
}

export interface Photo {
  id: string;
  name: string;
  file: Blob;
  thumbUrl: string;
  width: number;
  height: number;
  /** Downscaled bitmap for the live preview (≤ 2048 px). */
  preview: ImageBitmap;
  /** Lab statistics for adaptive mode; null until analysed. */
  source: { stats: LookAnalysis['stats']; sample: Float32Array; regions?: RegionModels } | null;
  /** Person/skin mask (refined, preview size) when Smart regions found a person. */
  mask?: RegionMask;
  regionState?: RegionState;
  /** The picture inside any bars, top-down 0..1 (x, y, w, h); bars are left as they are. */
  content: [number, number, number, number];
}

export type Mode = 'match' | 'capture' | 'library';

export interface AppState {
  mode: Mode;
  reference: Reference | null;
  referenceBusy: boolean;
  photos: Photo[];
  activeId: string | null;
  photoBusy: boolean;
  params: LookParams;
  /** LUT currently on screen (adaptive for the active photo, or portable). */
  lut: LutData | null;
  /** Smart regions: background and skin LUTs for the active photo (lut is then the person's). */
  regionLuts: { background: LutData; skin: LutData | null } | null;
  lutBusy: boolean;
  exposureUsed: number | null;
  /** A/B: true shows the original. */
  bypass: boolean;
  /** Press-and-hold / space peek at the original. */
  holding: boolean;
  /** Split position 0..1, or null when split view is off. */
  split: number | null;
  exporting: { done: number; total: number } | null;
  exportFormat: 'jpeg' | 'png';
  /** Which mobile sheet is open. */
  sheet: 'finetune' | 'reference' | 'export' | 'photos' | null;
  toast: { id: number; text: string; action?: { label: string; run: () => void } } | null;
  /** Saved Looks, in library order. */
  looks: Look[];
  looksLoaded: boolean;
}

export const useStore = create<AppState>(() => ({
  mode: 'match',
  reference: null,
  referenceBusy: false,
  photos: [],
  activeId: null,
  photoBusy: false,
  params: { ...DEFAULT_PARAMS },
  lut: null,
  regionLuts: null,
  lutBusy: false,
  exposureUsed: null,
  bypass: false,
  holding: false,
  split: null,
  exporting: null,
  exportFormat: 'jpeg',
  sheet: null,
  toast: null,
  looks: [],
  looksLoaded: false,
}));

export const set = useStore.setState;
export const get = useStore.getState;

export function activePhoto(s: AppState = get()): Photo | null {
  return s.photos.find((p) => p.id === s.activeId) ?? null;
}

let toastId = 0;
export function toast(text: string, action?: { label: string; run: () => void }) {
  const id = ++toastId;
  set({ toast: { id, text, action } });
  setTimeout(() => {
    if (get().toast?.id === id) set({ toast: null });
  }, action ? 5000 : 3200);
}

export function setParams(patch: Partial<LookParams>) {
  set((s) => ({ params: { ...s.params, ...patch } }));
}
