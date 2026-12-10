import { buildLut, type BuildOptions } from './lut';
import { getPrior } from './prior';
import { DEFAULT_PARAMS, type Look, type LookAnalysis, type LookParams, type LutData } from './types';

/** Options shared by portable and adaptive builds, derived from the user's params. */
export function buildOptionsFrom(params: LookParams, quality: 'fast' | 'high' = 'high'): BuildOptions {
  return {
    exposureMatch: params.exposureMatch === 'auto' ? 'auto' : params.exposureMatch / 100,
    skin: params.skinProtect ? params.skinStrength / 100 : 0,
    sot: quality === 'high' ? 0.6 : 0,
  };
}

/** Portable LUT: the reference look applied to the canonical "average photo". */
export function buildPortableLut(analysis: LookAnalysis, params: LookParams, quality: 'fast' | 'high' = 'high'): LutData {
  const prior = getPrior();
  // Portable LUTs always match exposure fully: the prior has no "own" brightness to preserve.
  const opts = { ...buildOptionsFrom(params, quality), exposureMatch: 1 };
  return buildLut(prior, { stats: analysis.stats, sample: analysis.sample }, opts).lut;
}

/** Adaptive LUT: rebuilt against the statistics of the photo being edited. */
export function buildAdaptiveLut(
  analysis: LookAnalysis, source: { stats: LookAnalysis['stats']; sample?: Float32Array }, params: LookParams, quality: 'fast' | 'high' = 'high',
) {
  return buildLut(source, { stats: analysis.stats, sample: analysis.sample }, buildOptionsFrom(params, quality));
}

export function defaultParamsFor(analysis?: LookAnalysis): LookParams {
  if (!analysis) return { ...DEFAULT_PARAMS, grain: 0, vignette: 0, bloom: 0 };
  const t = analysis.texture;
  return {
    ...DEFAULT_PARAMS,
    grain: Math.round(t.grainAmount * 100),
    vignette: Math.round(t.vignette * 100),
    // Glow is detected generously (any soft, bright photo reads as glowy), and at full strength
    // it washes a photo out: start at a third at most, and let people turn it up.
    bloom: Math.round(t.bloom * 35),
  };
}

export function createLook(analysis: LookAnalysis, name: string, extra: Partial<Look> = {}): Look {
  const defaults = defaultParamsFor(analysis);
  return {
    id: extra.id ?? cryptoId(),
    name,
    createdAt: Date.now(),
    order: 0,
    source: 'reference',
    analysis,
    lut: buildPortableLut(analysis, defaults),
    defaults,
    ...extra,
  };
}

function cryptoId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
