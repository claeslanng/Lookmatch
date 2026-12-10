import { hueDeg, rgbaToLab } from './color';
import { getPrior } from './prior';
import { extractPalette } from './palette';
import { computeStats, downsampleRGBA, percentileOf, quantileAt } from './stats';
import { vibeTags } from './tags';
import { analyzeTexture, lumaPlane } from './texture';
import { cropRGBA, detectContent } from './borders';
import { regionModels, maskFor } from './regions';
import { resamplePoints } from './transfer/sot';
import {
  HUE_BANDS, ZONES,
  type GradeAnalysis, type LabStats, type LookAnalysis, type RegionMask, type RegionModels, type RGBAImage, type SaturationAnalysis, type ToneAnalysis, type ZoneTint,
} from './types';

export const ANALYSIS_EDGE = 512;

/** Statistics + sample of an image, for use as a transfer *source* (adaptive mode). */
export function analyzeSource(img: RGBAImage, maxEdge = 384, mask?: RegionMask): { stats: LabStats; sample: Float32Array; regions?: RegionModels } {
  const { small, lab, regions } = prepare(img, maxEdge, mask);
  void small;
  return { stats: computeStats(lab), sample: resamplePoints(lab, Math.min(4096, lab.length / 3), 3), regions };
}

/** Downsample, drop any framing (bars, borders), convert to Lab, and split into regions if masked. */
function prepare(img: RGBAImage, maxEdge: number, mask?: RegionMask) {
  const down = downsampleRGBA(img.data, img.width, img.height, maxEdge);
  const rect = detectContent(down);
  const usable = rect.width >= down.width * 0.3 && rect.height >= down.height * 0.3;
  const r = usable ? rect : { x: 0, y: 0, width: down.width, height: down.height };
  const small = cropRGBA(down, r);
  const lab = rgbaToLab(small.data);
  const regions = mask ? regionModels(lab, maskFor(mask, down.width, down.height, r)) : undefined;
  return { small, lab, regions };
}

/** Full reference analysis → LookAnalysis. */
export function analyzeReference(img: RGBAImage, mask?: RegionMask): LookAnalysis {
  const { small, lab, regions } = prepare(img, ANALYSIS_EDGE, mask);
  const stats = computeStats(lab);
  const sample = resamplePoints(lab, Math.min(4096, lab.length / 3), 3);
  const palette = extractPalette(lab, 6);
  const tone = analyzeTone(lab, stats);
  const grade = analyzeGrade(stats);
  const saturation = analyzeSaturation(lab, stats);
  const texture = analyzeTexture(lumaPlane(small.data, small.width, small.height), small.width, small.height);
  const tags = vibeTags(tone, grade, saturation, texture);
  return { palette, tone, grade, saturation, texture, stats, sample, tags, ...(regions ? { regions } : {}) };
}

function analyzeTone(lab: Float32Array, stats: LabStats): ToneAnalysis {
  const hist = new Float32Array(64);
  for (let i = 0; i < lab.length; i += 3) hist[Math.min(63, Math.max(0, Math.floor((lab[i] / 100) * 64)))]++;
  const mx = Math.max(...hist);
  for (let i = 0; i < 64; i++) hist[i] /= mx || 1;
  const blackPoint = quantileAt(stats, 0.005);
  const whitePoint = quantileAt(stats, 0.995);
  const prior = getPrior().stats;
  const curve = new Float32Array(64);
  for (let i = 0; i < 64; i++) curve[i] = quantileAt(stats, percentileOf(prior, (i / 63) * 100)) / 100;
  return {
    histogramL: hist,
    blackPoint,
    whitePoint,
    contrast: Math.min(1, stats.std[0] / 30),
    curve,
    shadowLift: Math.min(1, Math.max(0, (blackPoint - 4) / 20)),
    highlightRolloff: Math.min(1, Math.max(0, (98 - whitePoint) / 20)),
  };
}

function zoneTint(stats: LabStats, from: number, to: number): ZoneTint {
  let a = 0, b = 0;
  for (let z = from; z < to; z++) { a += stats.zoneAB[z * 2]; b += stats.zoneAB[z * 2 + 1]; }
  a /= to - from; b /= to - from;
  return { hue: hueDeg(a, b), strength: Math.hypot(a, b) };
}

function analyzeGrade(stats: LabStats): GradeAnalysis {
  const third = Math.round(ZONES / 3);
  return {
    shadows: zoneTint(stats, 0, third),
    midtones: zoneTint(stats, third, ZONES - third),
    highlights: zoneTint(stats, ZONES - third, ZONES),
    whiteBalance: stats.neutralAB[1],
    tint: stats.neutralAB[0],
  };
}

let priorChroma = 0;
function meanChroma(lab: Float32Array): number {
  let s = 0;
  for (let i = 0; i < lab.length; i += 3) s += Math.hypot(lab[i + 1], lab[i + 2]);
  return s / (lab.length / 3);
}

function analyzeSaturation(lab: Float32Array, stats: LabStats): SaturationAnalysis {
  if (!priorChroma) priorChroma = meanChroma(getPrior().sample);
  const mc = meanChroma(lab);
  const bands: number[] = [];
  for (let k = 0; k < HUE_BANDS; k++) bands.push(stats.bandWeight[k] > 0.004 && mc > 1 ? stats.bandChroma[k] / mc : 0);
  return { overall: mc / priorChroma, bands };
}
