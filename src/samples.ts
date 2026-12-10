const base = import.meta.env.BASE_URL;

/** Bundled sample references (procedurally generated, see scripts/scene.ts). */
export const SAMPLE_REFS = [
  { id: 'sample-warm-film', name: 'Warm film', url: `${base}samples/ref-warm-film.jpg` },
  { id: 'sample-cool-cinematic', name: 'Cool cinematic', url: `${base}samples/ref-cool-cinematic.jpg` },
  { id: 'sample-faded-pastel', name: 'Faded pastel', url: `${base}samples/ref-faded-pastel.jpg` },
  { id: 'sample-bw-contrast', name: 'High-contrast B&W', url: `${base}samples/ref-bw-contrast.jpg` },
] as const;

/**
 * Sample "my photo" images: unedited shots, so the look being tried is the only grade on them.
 * Both are from Unsplash (Unsplash License): portrait by Ivan Aviles, city by Jason Zhao.
 */
export const SAMPLE_PHOTOS = [
  { name: 'photo-portrait.jpg', label: 'Portrait', url: `${base}samples/photo-portrait.jpg` },
  { name: 'photo-city.jpg', label: 'City', url: `${base}samples/photo-city.jpg` },
] as const;

export async function fetchBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url}`);
  return r.blob();
}
