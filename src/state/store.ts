import { create } from 'zustand';
import { DEFAULT_PARAMS, type LookAnalysis, type LookParams, type LutData } from '../engine/types';

export interface Reference {
  id: string;
  name: string;
  /** Object URL of a display-size version. */
  url: string;
  analysis: LookAnalysis;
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
  source: { stats: LookAnalysis['stats']; sample: Float32Array } | null;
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
  sheet: 'finetune' | 'reference' | 'export' | null;
  toast: { id: number; text: string } | null;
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
  lutBusy: false,
  exposureUsed: null,
  bypass: false,
  holding: false,
  split: null,
  exporting: null,
  exportFormat: 'jpeg',
  sheet: null,
  toast: null,
}));

export const set = useStore.setState;
export const get = useStore.getState;

export function activePhoto(s: AppState = get()): Photo | null {
  return s.photos.find((p) => p.id === s.activeId) ?? null;
}

let toastId = 0;
export function toast(text: string) {
  const id = ++toastId;
  set({ toast: { id, text } });
  setTimeout(() => {
    if (get().toast?.id === id) set({ toast: null });
  }, 3200);
}

export function setParams(patch: Partial<LookParams>) {
  set((s) => ({ params: { ...s.params, ...patch } }));
}
