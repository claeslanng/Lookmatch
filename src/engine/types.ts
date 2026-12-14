export type Vec3 = [number, number, number];

/** Minimal image shape shared by the browser (ImageData) and Node tests. */
export interface RGBAImage {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** Number of tonal zones (by percentile of the image's own lightness). */
export const ZONES = 8;
/** Number of hue bands: red, orange, yellow, green, aqua, blue, purple, magenta. */
export const HUE_BANDS = 8;
export const HUE_BAND_NAMES = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;

/**
 * Statistics of an image in CIE Lab. Everything the transfer needs, so a LUT can be
 * rebuilt later (e.g. adaptive mode) without the original pixels.
 */
export interface LabStats {
  count: number;
  mean: Vec3;
  std: Vec3;
  /** L* at percentile i/256, i = 0..256. */
  lQuantiles: Float32Array;
  /** Mean a*, b* per tonal zone (zone = percentile bin of the image's own L*). Length ZONES*2. */
  zoneAB: Float32Array;
  /** Robust a*b* tint by absolute lightness (L* 0,10…100), ×2. Absent in older saved looks. */
  lumAB?: Float32Array;
  /** RMS chroma around the zone mean, per zone. Length ZONES. */
  zoneSpread: Float32Array;
  /** Overall RMS chroma around the zone means. */
  chromaSpread: number;
  /** Mean chroma per hue band (pixels with C* > 4). Length HUE_BANDS. */
  bandChroma: Float32Array;
  /** Share of pixels per hue band. Length HUE_BANDS. */
  bandWeight: Float32Array;
  /** Mean a*, b* of near-neutral pixels (C* < 12) – the white balance cast. */
  neutralAB: [number, number];
}

export interface PaletteColor {
  lab: Vec3;
  rgb: Vec3; // 0..255
  weight: number; // 0..1
}

export interface ToneAnalysis {
  histogramL: Float32Array; // 64 bins, normalised to max 1
  blackPoint: number; // L* at 0.5th percentile
  whitePoint: number; // L* at 99.5th percentile
  contrast: number; // 0..1 (std of L* / 30, clamped)
  curve: Float32Array; // 64 samples, reference tone vs the canonical prior, 0..1 in / out
  shadowLift: number; // 0..1
  highlightRolloff: number; // 0..1
}

export interface ZoneTint {
  hue: number; // degrees 0..360 (Lab hue angle)
  strength: number; // chroma of the zone mean, a*b* units
}

export interface GradeAnalysis {
  shadows: ZoneTint;
  midtones: ZoneTint;
  highlights: ZoneTint;
  whiteBalance: number; // + warm / - cool (mean b* of neutrals)
  tint: number; // + magenta / - green (mean a* of neutrals)
}

export interface SaturationAnalysis {
  overall: number; // 0..1+, mean chroma relative to the canonical prior (1 = typical)
  bands: number[]; // per HUE_BANDS, relative to overall (1 = average for this image)
}

export interface TextureAnalysis {
  grainAmount: number; // 0..1
  grainSize: number; // 0..1 (fine → coarse)
  vignette: number; // 0..1
  softness: number; // 0..1
  bloom: number; // 0..1
}

/** Statistics of one region of an image (the person, their skin, the background). */
export interface RegionModel {
  stats: LabStats;
  sample: Float32Array;
  /** Share of the image this region covers, 0..1. */
  coverage: number;
}

export interface RegionModels {
  person?: RegionModel;
  skin?: RegionModel;
  background?: RegionModel;
}

/**
 * Where the person is, from on-device segmentation: per-pixel weights 0..255, at any size
 * (resampled to the image being analysed). `skin` is face and body skin.
 */
export interface RegionMask {
  width: number;
  height: number;
  person: Uint8Array;
  skin: Uint8Array;
}

export interface LookAnalysis {
  palette: PaletteColor[];
  tone: ToneAnalysis;
  grade: GradeAnalysis;
  saturation: SaturationAnalysis;
  texture: TextureAnalysis;
  stats: LabStats;
  /** Up to 4096 Lab samples of the reference, used by sliced optimal transport. */
  sample: Float32Array;
  tags: string[];
  /** Per-region statistics when a person was found in the reference (Smart regions). */
  regions?: RegionModels;
}

export const LUT_SIZE = 33;

export interface LutData {
  size: number;
  /** size³ × 3 RGB values in 0..1. Red varies fastest (same order as .cube). */
  data: Float32Array;
}

export interface LookParams {
  /** 0–100, blend from original to full look. */
  intensity: number;
  color: number;
  tone: number;
  saturation: number;
  grain: number;
  vignette: number;
  bloom: number;
  /** Skin protection on/off and how strongly (0–100). */
  skinProtect: boolean;
  skinStrength: number;
  /** Adaptive (re-analyse my photo) vs portable LUT. */
  adaptive: boolean;
  /** Exposure match for adaptive mode: 'auto' or 0–100 (0 = keep my brightness, 100 = match reference). */
  exposureMatch: 'auto' | number;
  /** Smart regions: grade the person, their skin and the background each to their counterpart
   *  in the reference. Missing in looks saved before it existed, which means on. */
  regions?: boolean;
}

export const DEFAULT_PARAMS: LookParams = {
  intensity: 75,
  color: 100,
  tone: 100,
  saturation: 100,
  grain: 100,
  vignette: 100,
  bloom: 100,
  skinProtect: true,
  skinStrength: 70,
  adaptive: true,
  exposureMatch: 'auto',
  regions: true,
};

export interface Look {
  id: string;
  name: string;
  createdAt: number;
  order: number;
  source: 'reference' | 'cube' | 'builtin';
  thumbnail?: Blob;
  analysis?: LookAnalysis;
  /** Palette and tags for display when there is no full analysis (imported .cube). */
  summary?: { palette: PaletteColor[]; tags: string[] };
  /** Portable LUT, built against the canonical prior. Used for capture and .cube export. */
  lut: LutData;
  defaults: LookParams;
  /** The family of the built-in look it was saved from (else worked out from the analysis). */
  family?: 'classic' | 'warm' | 'moody' | 'night' | 'nature' | 'soft' | 'mono';
}
