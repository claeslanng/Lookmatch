import { useMemo } from 'react';
import { FAMILIES, familyLabel, lookFamily, type FamilyId } from '../engine/families';
import type { Look } from '../engine/types';
import { PRESETS, presetThumb, type Preset } from '../presets';
import { SAMPLE_REFS } from '../samples';
import { applyLook, applyPreset, setReferenceFromUrl } from './actions';
import { useFavourites } from './favourites';
import { usePreviews } from './previews';
import { get, setParams, useStore } from './store';

/**
 * Every look the app offers, in one list: your saved looks, the built-in portrait and city presets and
 * the film-style test images. The picker, the camera and the Looks tab all show this same list, so a
 * look is never in one place and missing from another.
 */
export type Section = 'saved' | 'portrait' | 'city' | 'classic' | 'film';

export const SECTIONS: { id: Section; label: string }[] = [
  { id: 'saved', label: 'Your looks' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'city', label: 'City' },
  { id: 'classic', label: 'Classics' },
  { id: 'film', label: 'Film & mood' },
];

export interface CatalogItem {
  /** Preview id, and the reference id it sets: the look id, `preset-<id>` or the sample id. */
  key: string;
  name: string;
  section: Section;
  family: FamilyId | null;
  /** A picture of the look on our own sample photo (built-in looks), shown until the preview on your photo is ready. */
  thumb?: string;
  look?: Look;
  preset?: Preset;
  sample?: (typeof SAMPLE_REFS)[number];
  /** Credit line, for the built-in looks taken from Unsplash photos. */
  title: string;
}

/** A saved look's family (imported .cube files have no analysis, so none). */
export function familyOfLook(look: Look): FamilyId | null {
  // Looks saved before the family was stored: a built-in look's name still finds its family.
  const named = BUILT_IN.find((i) => i.name.toLowerCase() === look.name.trim().toLowerCase())?.family;
  return look.family ?? named ?? (look.analysis ? lookFamily(look.analysis) : null);
}

/**
 * Groups for listing looks: your saved looks, then one per family (Warm, Cool & moody, Nature, Soft &
 * bright, Black & white), so similar looks sit together everywhere.
 */
export type Group = 'saved' | FamilyId;
export const GROUPS: { id: Group; label: string }[] = [{ id: 'saved', label: 'Your looks' }, ...FAMILIES];
export const groupOf = (i: CatalogItem): Group => (i.section === 'saved' ? 'saved' : (i.family ?? 'soft'));
export const groupLabel = (g: Group) => (g === 'saved' ? 'Your looks' : familyLabel(g));
const familyRank = (f: FamilyId | null) => (f ? FAMILIES.findIndex((x) => x.id === f) : FAMILIES.length);

/** Every built-in look, sorted by family (presets before the film samples within one). */
export const BUILT_IN: CatalogItem[] = [
  ...PRESETS.map((p): CatalogItem => ({
    key: `preset-${p.id}`, name: p.name, section: p.category, family: p.family, thumb: presetThumb(p), preset: p,
    title: p.credit ? `${p.name} · look from a photo by ${p.credit} on Unsplash` : `${p.name} · a classic grading style`,
  })),
  ...SAMPLE_REFS.map((s): CatalogItem => ({ key: s.id, name: s.name, section: 'film', family: s.family, thumb: s.url, sample: s, title: s.name })),
]
  .map((item, order) => ({ item, order }))
  .sort((a, b) => familyRank(a.item.family) - familyRank(b.item.family) || a.order - b.order)
  .map((x) => x.item);

/** The family of a built-in look by its key (`preset-<id>` or a sample id), for saving it. */
export const builtInFamily = (key: string) => BUILT_IN.find((i) => i.key === key)?.family ?? undefined;

export function savedItems(looks: Look[]): CatalogItem[] {
  return looks.map((l) => ({ key: l.id, name: l.name, section: 'saved', family: familyOfLook(l), look: l, title: l.name }));
}

/** Your favourites first (most recently starred first), then saved looks, then the built-in ones. */
export function useCatalog(): CatalogItem[] {
  const looks = useStore((s) => s.looks);
  const favs = useFavourites((s) => s.keys);
  return useMemo(() => {
    const all = [...savedItems(looks), ...BUILT_IN];
    const starred = favs.map((k) => all.find((i) => i.key === k)).filter((i): i is CatalogItem => !!i);
    return [...starred, ...all.filter((i) => !favs.includes(i.key))];
  }, [looks, favs]);
}

/** Is this item the look on screen? */
export function isCurrent(item: CatalogItem, ref: { id: string; lookId?: string } | null | undefined): boolean {
  if (!ref) return false;
  return item.look ? ref.lookId === item.look.id : ref.id === item.key;
}

const LAST = 'lookmatch.last-look';
const DEFAULT_LOOK = 'preset-warm-fade';
/** Strength a look starts at, and the gentler start for looks that would wash a photo out. */
const START_STRENGTH = 75;
const GENTLE_STRENGTH = 55;
let dimmed = false;

/** Put a look on screen. Remembers it, so the next photo starts with the look you used last. */
export async function applyItem(item: CatalogItem) {
  if (get().referenceBusy) return;
  navigator.vibrate?.(8); // a light tick where the browser supports it
  if (item.look) applyLook(item.look);
  else if (item.preset) await applyPreset(item.preset);
  else if (item.sample) await setReferenceFromUrl(item.sample.url, item.sample.name, item.sample.id);
  try {
    localStorage.setItem(LAST, item.key);
  } catch {
    /* private mode */
  }
  guardStrength(item.key);
}

/**
 * Strength guard: a look whose preview on your photo washes it out starts at a gentler strength.
 * Saved looks keep the strength they were saved with.
 */
function guardStrength(key: string) {
  if (get().reference?.lookId) {
    dimmed = false;
    return;
  }
  const note = usePreviews.getState().notes[key];
  const intensity = get().params.intensity;
  if (note === 'strong' && intensity > GENTLE_STRENGTH) {
    setParams({ intensity: GENTLE_STRENGTH });
    dimmed = true;
  } else if (note !== 'strong' && dimmed && intensity === GENTLE_STRENGTH) {
    setParams({ intensity: START_STRENGTH });
    dimmed = false;
  }
}

/** The look a new photo starts with: the one you used last, else a gentle built-in one. */
export function defaultItem(looks: Look[]): CatalogItem {
  let key: string | null = null;
  try {
    key = localStorage.getItem(LAST);
  } catch {
    /* private mode */
  }
  const all = [...savedItems(looks), ...BUILT_IN];
  return all.find((i) => i.key === key) ?? all.find((i) => i.key === DEFAULT_LOOK)!;
}
