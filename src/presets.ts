import type { LookAnalysis } from './engine/types';

const base = import.meta.env.BASE_URL;

export type PresetCategory = 'portrait' | 'city';

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory;
  /** Photographer of the Unsplash photo the look was taken from. Only the look ships, not the photo. */
  credit: string;
}

/**
 * Built-in looks, extracted from Unsplash photos (Unsplash License). Each preset ships only the colour
 * analysis (public/presets/<id>.json) and a thumbnail of our own sample photo in that look (<id>.jpg).
 */
export const PRESETS: Preset[] = [
  { id: 'studio-cool', name: 'Studio Cool', category: 'portrait', credit: 'Jurica Koletić' },
  { id: 'soft-mono', name: 'Soft Mono', category: 'portrait', credit: 'Alex Sheldon' },
  { id: 'glam-studio', name: 'Glam Studio', category: 'portrait', credit: 'Behrouz Sasani' },
  { id: 'moody-teal', name: 'Moody Teal', category: 'portrait', credit: 'Bruce Dixon' },
  { id: 'forest-matte', name: 'Forest Matte', category: 'portrait', credit: 'Jakob Owens' },
  { id: 'warm-fade', name: 'Warm Fade', category: 'portrait', credit: 'Lance Reis' },
  { id: 'blue-street', name: 'Blue Street', category: 'portrait', credit: 'Toa Heftiba' },
  { id: 'cocoa-studio', name: 'Cocoa Studio', category: 'portrait', credit: 'Prince Akachi' },
  { id: 'neon-gel', name: 'Neon Gel', category: 'portrait', credit: 'Kimson Doan' },
  { id: 'gritty', name: 'Gritty', category: 'portrait', credit: 'Swapnil Dwivedi' },
  { id: 'mint-matte', name: 'Mint Matte', category: 'portrait', credit: 'Taylor' },
  { id: 'slate', name: 'Slate', category: 'portrait', credit: 'Mark Farias' },
  { id: 'blue-hour', name: 'Blue Hour', category: 'portrait', credit: 'See Plus' },
  { id: 'noir', name: 'Noir', category: 'portrait', credit: 'Alyona Grishina' },
  { id: 'rust', name: 'Rust', category: 'portrait', credit: 'Gabriel Silverio' },
  { id: 'clean-studio', name: 'Clean Studio', category: 'portrait', credit: 'Jessica Radanavong' },
  { id: 'soft-daylight', name: 'Soft Daylight', category: 'portrait', credit: 'Andrey Zvyagintsev' },
  { id: 'pastel-pink', name: 'Pastel Pink', category: 'portrait', credit: 'Jimmy Fermin' },
  { id: 'overcast', name: 'Overcast', category: 'portrait', credit: 'Philip Martin' },
  { id: 'cool-muted', name: 'Cool Muted', category: 'portrait', credit: 'Vitaly Gariev' },
  { id: 'wet-street', name: 'Wet Street', category: 'city', credit: 'Josh Hild' },
  { id: 'tokyo-teal', name: 'Tokyo Teal', category: 'city', credit: 'Jianwen Chen' },
  { id: 'night-teal', name: 'Night Teal', category: 'city', credit: 'Nihon Graphy' },
  { id: 'neon-pink', name: 'Neon Pink', category: 'city', credit: 'Jezael Melgoza' },
  { id: 'shinjuku-dusk', name: 'Shinjuku Dusk', category: 'city', credit: 'Kristijan Arsov' },
  { id: 'faded-maroon', name: 'Faded Maroon', category: 'city', credit: 'Lucian Alexe' },
  { id: 'hard-contrast', name: 'Hard Contrast', category: 'city', credit: 'Jan Jobczyk' },
  { id: 'street-mono', name: 'Street Mono', category: 'city', credit: 'Christophe Fleury' },
  { id: 'magenta-night', name: 'Magenta Night', category: 'city', credit: 'Elric Pxl' },
  { id: 'alley-glow', name: 'Alley Glow', category: 'city', credit: 'Josh Hild' },
  { id: 'grain-mono', name: 'Grain Mono', category: 'city', credit: 'Barney Goodman' },
  { id: 'fog-teal', name: 'Fog Teal', category: 'city', credit: 'Jake Leonard' },
  { id: 'city-fog', name: 'City Fog', category: 'city', credit: 'Lerone Pieters' },
  { id: 'muted-warm', name: 'Muted Warm', category: 'city', credit: 'Yulia Matvienko' },
  { id: 'snow-neon', name: 'Snow Neon', category: 'city', credit: 'Stephan Valentin' },
  { id: 'green-alley', name: 'Green Alley', category: 'city', credit: 'Thomas Le' },
  { id: 'chicago-warm', name: 'Chicago Warm', category: 'city', credit: 'Rihards Sergis' },
  { id: 'rain-glow', name: 'Rain Glow', category: 'city', credit: 'Josh Hild' },
  { id: 'nordic-neon', name: 'Nordic Neon', category: 'city', credit: 'Rolf Blicher Godfrey' },
  { id: 'harbour-dusk', name: 'Harbour Dusk', category: 'city', credit: 'Sam Wermut' },
  { id: 'golden-hour', name: 'Golden Hour', category: 'city', credit: 'Lerone Pieters' },
  { id: 'red-night', name: 'Red Night', category: 'city', credit: 'Marc-Olivier Jodoin' },
];

export const presetThumb = (p: Preset) => `${base}presets/${p.id}.jpg`;

/** Arrays are stored as base64 int16, scaled by 100. */
function decode(o: unknown): unknown {
  if (Array.isArray(o)) return o.map(decode);
  if (o && typeof o === 'object') {
    const rec = o as Record<string, unknown>;
    if (typeof rec.q === 'string' && Object.keys(rec).length === 1) {
      const bin = atob(rec.q);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ints = new Int16Array(bytes.buffer);
      const out = new Float32Array(ints.length);
      for (let i = 0; i < ints.length; i++) out[i] = ints[i] / 100;
      return out;
    }
    return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, decode(v)]));
  }
  return o;
}

export async function loadPresetAnalysis(p: Preset): Promise<LookAnalysis> {
  const r = await fetch(`${base}presets/${p.id}.json`);
  if (!r.ok) throw new Error(`Could not load the ${p.name} preset`);
  return decode(await r.json()) as LookAnalysis;
}
