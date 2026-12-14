import type { FamilyId } from './engine/families';

const base = import.meta.env.BASE_URL;

/** Bundled sample references: real Unsplash photos (see public/samples/CREDITS.md), at least one per look family. */
export const SAMPLE_REFS: readonly { id: string; name: string; url: string; family: FamilyId }[] = [
  { id: 'sample-warm-film', name: 'Warm film', url: `${base}samples/ref-warm-film.jpg`, family: 'warm' },
  { id: 'sample-cool-cinematic', name: 'Cool cinematic', url: `${base}samples/ref-cool-cinematic.jpg`, family: 'moody' },
  { id: 'sample-faded-pastel', name: 'Faded pastel', url: `${base}samples/ref-faded-pastel.jpg`, family: 'soft' },
  { id: 'sample-bw-contrast', name: 'High-contrast B&W', url: `${base}samples/ref-bw-contrast.jpg`, family: 'mono' },
  { id: 'sample-ember', name: 'Ember', url: `${base}samples/ref-ember.jpg`, family: 'warm' },
  { id: 'sample-evergreen', name: 'Evergreen', url: `${base}samples/ref-evergreen.jpg`, family: 'nature' },
  { id: 'sample-teal-night', name: 'Teal night', url: `${base}samples/ref-teal-night.jpg`, family: 'moody' },
  { id: 'sample-bright-airy', name: 'Bright & airy', url: `${base}samples/ref-bright-airy.jpg`, family: 'soft' },
];

/**
 * Sample "my photos", all real and unedited (Unsplash License, see public/samples/CREDITS.md):
 * a neutral portrait and city shot, plus a daylight and a night portrait.
 */
export const SAMPLE_PHOTOS = [
  { name: 'photo-portrait.jpg', label: 'Portrait', url: `${base}samples/photo-portrait.jpg` },
  { name: 'photo-city.jpg', label: 'City', url: `${base}samples/photo-city.jpg` },
  { name: 'photo-day.jpg', label: 'Day', url: `${base}samples/photo-day.jpg` },
  { name: 'photo-night.jpg', label: 'Night', url: `${base}samples/photo-night.jpg` },
] as const;

export async function fetchBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url}`);
  return r.blob();
}
