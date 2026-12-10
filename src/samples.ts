const base = import.meta.env.BASE_URL;

/** Bundled sample references (procedurally generated, see scripts/scene.ts). */
export const SAMPLE_REFS = [
  { id: 'sample-warm-film', name: 'Warm film', url: `${base}samples/ref-warm-film.jpg` },
  { id: 'sample-cool-cinematic', name: 'Cool cinematic', url: `${base}samples/ref-cool-cinematic.jpg` },
  { id: 'sample-faded-pastel', name: 'Faded pastel', url: `${base}samples/ref-faded-pastel.jpg` },
  { id: 'sample-bw-contrast', name: 'High-contrast B&W', url: `${base}samples/ref-bw-contrast.jpg` },
] as const;

export const SAMPLE_PHOTOS = [
  { name: 'photo-day.jpg', label: 'Day', url: `${base}samples/photo-day.jpg` },
  { name: 'photo-night.jpg', label: 'Night', url: `${base}samples/photo-night.jpg` },
] as const;

export async function fetchBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url}`);
  return r.blob();
}
