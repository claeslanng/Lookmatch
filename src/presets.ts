import type { FamilyId } from './engine/families';
import { buildRecipeLut, type Recipe } from './engine/recipe';
import type { LookAnalysis, LutData } from './engine/types';
import { RECIPES } from './recipes';

const base = import.meta.env.BASE_URL;

export type PresetCategory = 'portrait' | 'city' | 'classic';

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory;
  /** Look family, for the picker's filter chips (assigned by hand; the automatic classifier misreads several of them). */
  family: FamilyId;
  /** Photographer of the Unsplash photo the look was taken from. Only the look ships, not the photo. Classics have none: they're our own grades. */
  credit?: string;
  /** A fixed grade written as a recipe (src/recipes.ts), used as a LUT as-is instead of matched to your photo. */
  recipe?: Recipe;
}

const subtle = (id: string, name: string): Preset => ({ id, name, family: 'classic', category: 'classic', recipe: RECIPES[id] });

/**
 * Built-in looks, extracted from Unsplash photos (Unsplash License), plus the Classics, our own grades. Each preset ships only the colour
 * analysis (public/presets/<id>.json) and a thumbnail of our own sample photo in that look (<id>.jpg).
 */
export const PRESETS: Preset[] = [
  { id: 'studio-cool', name: 'Studio Cool', family: 'moody', category: 'portrait', credit: 'Jurica Koletić' },
  { id: 'soft-mono', name: 'Soft Mono', family: 'mono', category: 'portrait', credit: 'Alex Sheldon' },
  { id: 'glam-studio', name: 'Glam Studio', family: 'warm', category: 'portrait', credit: 'Behrouz Sasani' },
  { id: 'moody-teal', name: 'Moody Teal', family: 'moody', category: 'portrait', credit: 'Bruce Dixon' },
  { id: 'forest-matte', name: 'Forest Matte', family: 'nature', category: 'portrait', credit: 'Jakob Owens' },
  { id: 'warm-fade', name: 'Warm Fade', family: 'warm', category: 'portrait', credit: 'Lance Reis' },
  { id: 'blue-street', name: 'Blue Street', family: 'moody', category: 'portrait', credit: 'Toa Heftiba' },
  { id: 'cocoa-studio', name: 'Cocoa Studio', family: 'warm', category: 'portrait', credit: 'Prince Akachi' },
  { id: 'neon-gel', name: 'Neon Gel', family: 'night', category: 'portrait', credit: 'Kimson Doan' },
  { id: 'gritty', name: 'Gritty', family: 'warm', category: 'portrait', credit: 'Swapnil Dwivedi' },
  { id: 'mint-matte', name: 'Mint Matte', family: 'nature', category: 'portrait', credit: 'Taylor' },
  { id: 'slate', name: 'Slate', family: 'moody', category: 'portrait', credit: 'Mark Farias' },
  { id: 'blue-hour', name: 'Blue Hour', family: 'moody', category: 'portrait', credit: 'See Plus' },
  { id: 'noir', name: 'Noir', family: 'mono', category: 'portrait', credit: 'Alyona Grishina' },
  { id: 'rust', name: 'Rust', family: 'warm', category: 'portrait', credit: 'Gabriel Silverio' },
  { id: 'clean-studio', name: 'Clean Studio', family: 'soft', category: 'portrait', credit: 'Jessica Radanavong' },
  { id: 'soft-daylight', name: 'Soft Daylight', family: 'soft', category: 'portrait', credit: 'Andrey Zvyagintsev' },
  { id: 'pastel-pink', name: 'Pastel Pink', family: 'soft', category: 'portrait', credit: 'Jimmy Fermin' },
  { id: 'overcast', name: 'Overcast', family: 'soft', category: 'portrait', credit: 'Philip Martin' },
  { id: 'cool-muted', name: 'Cool Muted', family: 'moody', category: 'portrait', credit: 'Vitaly Gariev' },
  { id: 'wet-street', name: 'Wet Street', family: 'night', category: 'city', credit: 'Josh Hild' },
  { id: 'tokyo-teal', name: 'Tokyo Teal', family: 'night', category: 'city', credit: 'Jianwen Chen' },
  { id: 'night-teal', name: 'Night Teal', family: 'night', category: 'city', credit: 'Nihon Graphy' },
  { id: 'neon-pink', name: 'Neon Pink', family: 'night', category: 'city', credit: 'Jezael Melgoza' },
  { id: 'shinjuku-dusk', name: 'Shinjuku Dusk', family: 'night', category: 'city', credit: 'Kristijan Arsov' },
  { id: 'faded-maroon', name: 'Faded Maroon', family: 'warm', category: 'city', credit: 'Lucian Alexe' },
  { id: 'hard-contrast', name: 'Hard Contrast', family: 'moody', category: 'city', credit: 'Jan Jobczyk' },
  { id: 'street-mono', name: 'Street Mono', family: 'mono', category: 'city', credit: 'Christophe Fleury' },
  { id: 'magenta-night', name: 'Magenta Night', family: 'night', category: 'city', credit: 'Elric Pxl' },
  { id: 'alley-glow', name: 'Alley Glow', family: 'night', category: 'city', credit: 'Josh Hild' },
  { id: 'grain-mono', name: 'Grain Mono', family: 'mono', category: 'city', credit: 'Barney Goodman' },
  { id: 'fog-teal', name: 'Fog Teal', family: 'moody', category: 'city', credit: 'Jake Leonard' },
  { id: 'city-fog', name: 'City Fog', family: 'soft', category: 'city', credit: 'Lerone Pieters' },
  { id: 'muted-warm', name: 'Muted Warm', family: 'warm', category: 'city', credit: 'Yulia Matvienko' },
  { id: 'snow-neon', name: 'Snow Neon', family: 'night', category: 'city', credit: 'Stephan Valentin' },
  { id: 'green-alley', name: 'Green Alley', family: 'nature', category: 'city', credit: 'Thomas Le' },
  { id: 'chicago-warm', name: 'Chicago Warm', family: 'warm', category: 'city', credit: 'Rihards Sergis' },
  { id: 'rain-glow', name: 'Rain Glow', family: 'night', category: 'city', credit: 'Josh Hild' },
  { id: 'nordic-neon', name: 'Nordic Neon', family: 'night', category: 'city', credit: 'Rolf Blicher Godfrey' },
  { id: 'harbour-dusk', name: 'Harbour Dusk', family: 'soft', category: 'city', credit: 'Sam Wermut' },
  { id: 'golden-hour', name: 'Golden Hour', family: 'warm', category: 'city', credit: 'Lerone Pieters' },
  { id: 'red-night', name: 'Red Night', family: 'night', category: 'city', credit: 'Marc-Olivier Jodoin' },
  // Subtle looks: soft film grades on the recipe behind the Subtle Classic LUT (src/recipes.ts). Fixed
  // grades, so a dark webcam frame is never stretched to match a reference: kind to low-light noise.
  subtle('quiet-teal', 'Quiet Teal'),
  subtle('low-light', 'Low Light'),
  subtle('warm-matte', 'Warm Matte'),
  subtle('soft-gold', 'Soft Gold'),
  subtle('fern-fade', 'Fern Fade'),
  subtle('rose-fade', 'Rose Fade'),
  subtle('cold-morning', 'Cold Morning'),
  subtle('quiet-mono', 'Quiet Mono'),
  // Classics: well-known grading styles, graded by hand on our own sample photos (scripts/make-classics.ts).
  { id: 'orange-teal', name: 'Orange & Teal', family: 'classic', category: 'classic' },
  { id: 'muted-cinematic', name: 'Muted Cinematic', family: 'classic', category: 'classic' },
  { id: 'bleach-bypass', name: 'Bleach Bypass', family: 'classic', category: 'classic' },
  { id: 'golden-film', name: 'Golden Film', family: 'classic', category: 'classic' },
  { id: 'emerald-film', name: 'Emerald Film', family: 'classic', category: 'classic' },
  { id: 'matte-film', name: 'Matte Film', family: 'classic', category: 'classic' },
  { id: 'cross-process', name: 'Cross Process', family: 'classic', category: 'classic' },
  // Outdoor and adventure styles: moody greens, golden grass, cool mountain air, teal stage light.
  { id: 'pine-shadow', name: 'Pine Shadow', family: 'classic', category: 'classic' },
  { id: 'highland', name: 'Highland', family: 'classic', category: 'classic' },
  { id: 'golden-ridge', name: 'Golden Ridge', family: 'classic', category: 'classic' },
  { id: 'stage-teal', name: 'Stage Teal', family: 'classic', category: 'classic' },
  { id: 'high-key-mono', name: 'High-Key Mono', family: 'classic', category: 'classic' },
  { id: 'storm-blue', name: 'Storm Blue', family: 'classic', category: 'classic' },
  { id: 'autumn-ember', name: 'Autumn Ember', family: 'classic', category: 'classic' },
  { id: 'sunset-glow', name: 'Sunset Glow', family: 'classic', category: 'classic' },
  { id: 'dark-contrast', name: 'Dark Contrast', family: 'classic', category: 'classic' },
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

const recipeLuts = new Map<string, LutData>();
/** The LUT of a recipe preset, built on first use (a few milliseconds). */
export function presetLut(p: Preset): LutData {
  if (!p.recipe) throw new Error(`${p.name} is not a recipe look`);
  let lut = recipeLuts.get(p.id);
  if (!lut) recipeLuts.set(p.id, (lut = buildRecipeLut(p.recipe)));
  return lut;
}

export async function loadPresetAnalysis(p: Preset): Promise<LookAnalysis> {
  const r = await fetch(`${base}presets/${p.id}.json`);
  if (!r.ok) throw new Error(`Could not load the ${p.name} preset`);
  return decode(await r.json()) as LookAnalysis;
}
