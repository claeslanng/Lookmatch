import { labToSrgbGamut, srgbToLab } from './color';
import { buildLut } from './lut';
import { buildOptionsFrom } from './look';
import { computeStats, quantileAt } from './stats';
import { autoExposure, buildToneCurve, evalCurve } from './transfer/tone';
import { resamplePoints } from './transfer/sot';
import type { LabStats, LookAnalysis, LookParams, LutData, RegionMask, RegionModel, RegionModels } from './types';

/**
 * Smart regions. A colour grade alone can't reproduce a look that comes from lighting: in a
 * low-key studio portrait the backdrop is dark and the face is lit, while in a snapshot against
 * a white wall the wall is the brightest thing. With a person mask (from on-device segmentation)
 * the background, the person and their skin each get their own LUT, matched to the same region
 * of the reference, and the shader blends the three with the soft mask.
 */

/** Below this share of the image a region is too small to measure reliably. */
const MIN_COVERAGE = 0.03;
const MIN_PIXELS = 300;
/** How much darker / lighter (L*) the background may get than the person does. */
const MAX_DARKER = 22;
const MAX_LIGHTER = 6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Per-pixel person and skin weights (0..1) for the analysis grid, cropped like the image. */
export function maskFor(mask: RegionMask, w: number, h: number, crop: { x: number; y: number; width: number; height: number }) {
  const n = crop.width * crop.height;
  const person = new Float32Array(n);
  const skin = new Float32Array(n);
  for (let y = 0; y < crop.height; y++) {
    const my = Math.min(mask.height - 1, Math.floor(((crop.y + y + 0.5) / h) * mask.height));
    for (let x = 0; x < crop.width; x++) {
      const mx = Math.min(mask.width - 1, Math.floor(((crop.x + x + 0.5) / w) * mask.width));
      const j = my * mask.width + mx;
      person[y * crop.width + x] = mask.person[j] / 255;
      skin[y * crop.width + x] = mask.skin[j] / 255;
    }
  }
  return { person, skin };
}

/** Split packed Lab pixels into person / skin / background models (confident pixels only). */
export function regionModels(lab: Float32Array, m: { person: Float32Array; skin: Float32Array }): RegionModels | undefined {
  const n = lab.length / 3;
  const pick = (test: (i: number) => boolean): RegionModel | undefined => {
    let count = 0;
    for (let i = 0; i < n; i++) if (test(i)) count++;
    if (count < MIN_PIXELS || count / n < MIN_COVERAGE) return undefined;
    const sub = new Float32Array(count * 3);
    for (let i = 0, k = 0; i < n; i++) if (test(i)) { sub[k++] = lab[i * 3]; sub[k++] = lab[i * 3 + 1]; sub[k++] = lab[i * 3 + 2]; }
    return { stats: computeStats(sub), sample: resamplePoints(sub, Math.min(4096, count), 3), coverage: count / n };
  };
  const person = pick((i) => m.person[i] > 0.7);
  const background = pick((i) => m.person[i] < 0.3);
  if (!person || !background) return undefined;
  // Skin needs less coverage: a face can be small in a wide shot.
  const skinPx = (() => {
    let c = 0;
    for (let i = 0; i < n; i++) if (m.skin[i] > 0.7) c++;
    return c;
  })();
  const skin = skinPx >= 150 ? pickAny(lab, (i) => m.skin[i] > 0.7, skinPx, n) : undefined;
  return { person, background, ...(skin ? { skin } : {}) };
}

function pickAny(lab: Float32Array, test: (i: number) => boolean, count: number, n: number): RegionModel {
  const sub = new Float32Array(count * 3);
  for (let i = 0, k = 0; i < n; i++) if (test(i)) { sub[k++] = lab[i * 3]; sub[k++] = lab[i * 3 + 1]; sub[k++] = lab[i * 3 + 2]; }
  return { stats: computeStats(sub), sample: resamplePoints(sub, Math.min(4096, count), 3), coverage: count / n };
}

export interface RegionLuts {
  /** The person (skin included): the reference's overall grade, fitted to the person's tones. */
  person: LutData;
  background: LutData;
  /** Reserved for a separate skin grade; always null for now (see buildRegionLuts). */
  skin: LutData | null;
  exposure: { person: number; background: number };
}

/**
 * Build the region LUTs, or null when the reference or the photo has no person.
 *
 * The person gets the reference's overall grade, measured from the person's own pixels (with
 * skin protection). Matching person to person would copy *content*: the reference's blue jacket onto your black hoodie, or worse, their
 * skin tone onto yours. Clothes and skin belong to the person, not to the look.
 *
 * The background gets its own grade, matched to the reference's background, at the reference's
 * *lighting ratio*: if the backdrop there gets a tenth of the light falling on the subject's lit
 * parts, it does in your photo too. That turns a white wall into a dark studio backdrop, while a
 * night shot keeps its night.
 */
export function buildRegionLuts(
  analysis: LookAnalysis,
  source: { stats: LabStats; sample?: Float32Array; regions?: RegionModels },
  params: LookParams,
  quality: 'fast' | 'high' = 'high',
): RegionLuts | null {
  const R = analysis.regions, S = source.regions;
  if (!R?.person || !R.background || !S?.person || !S.background) return null;
  const base = buildOptionsFrom(params, quality);

  // The person's grade, measured from your person's own pixels (not the wall's):
  // - tone from the reference *person*: black point, highlights, contrast. Only part of their
  //   brightness distribution is taken (at most half), because that is mostly their clothes: a
  //   light jacket there mustn't lift your black hoodie;
  // - colour from the reference's overall grade: its casts and saturation, not one jacket's blue.
  //   Optimal transport is off here: it matches colour *distributions*, which is exactly what
  //   would paint your hoodie in the reference's jacket colour.
  const eP = base.exposureMatch === 'auto' || base.exposureMatch === undefined
    ? Math.min(0.5, autoExposure(S.person.stats, R.person.stats))
    : base.exposureMatch;
  const skinMatch = R.skin && S.skin
    ? { src: [S.skin.stats.mean[1], S.skin.stats.mean[2]] as [number, number], ref: [R.skin.stats.mean[1], R.skin.stats.mean[2]] as [number, number] }
    : undefined;
  const whole = buildLut(S.person, { stats: analysis.stats, sample: analysis.sample }, { ...base, sot: 0, exposureMatch: eP, toneRef: R.person.stats, skinMatch });
  const curve = buildToneCurve(S.person.stats, R.person.stats, { exposureMatch: eP });

  // Light on the subject: the lit parts of the person (90th percentile of lightness), which are
  // far less dependent on clothing than the person's average.
  const Y = (l: number) => ((Math.max(0, l) + 16) / 116) ** 3;
  const Linv = (y: number) => 116 * Math.cbrt(y) - 16;
  const refLit = quantileAt(R.person.stats, 0.9);
  const outLit = evalCurve(curve, quantileAt(S.person.stats, 0.9));
  const ratio = Y(R.background.stats.mean[0]) / Math.max(1e-4, Y(refLit));
  // A background is never lifted far past its own brightness: a night street matched to a sunset
  // portrait (sky much brighter than the face) would otherwise be relit to daylight, a beige haze
  // around a person who stays dark. Dark scenes keep their darkness; darkening is left free.
  const sBg = S.background.stats.mean[0];
  const maxBg = sBg + Math.max(6, sBg * 0.6);
  // And the background never parts far from the person: relit by more than a few steps of
  // lightness either way, the person reads as cut out and pasted onto it (a sky crushed to night
  // around a sunlit face, or a backdrop washed to white around a darkened one).
  const sP = S.person.stats.mean[0];
  const dP = evalCurve(curve, sP) - sP;
  const targetBg = clamp(
    Math.min(97, maxBg, Math.max(3, Linv(Y(outLit) * ratio))),
    sBg + dP - MAX_DARKER, sBg + dP + MAX_LIGHTER,
  );
  const dBg = R.background.stats.mean[0] - S.background.stats.mean[0];
  const eB = Math.abs(dBg) < 1 ? 1 : Math.min(1, Math.max(0, (targetBg - S.background.stats.mean[0]) / dBg));

  const background = buildLut(S.background, R.background, { ...base, exposureMatch: eB, skin: 0 }).lut;
  keepNearPerson(background, (l) => evalCurve(curve, l));
  return { person: whole.lut, background, skin: null, exposure: { person: whole.info.exposure, background: eB } };
}

/**
 * The background's tones never part far from what the same tone becomes on the person: a backdrop's
 * own curve (its black and white points, its contrast) can crush a sky to near-black around a sunlit
 * face, or wash a wall to white around a darkened one. Each LUT entry's lightness is held within
 * MAX_DARKER below / MAX_LIGHTER above the person's curve at that input; its colour is kept.
 */
function keepNearPerson(lut: LutData, person: (l: number) => number) {
  const { size, data } = lut;
  const lab: [number, number, number] = [0, 0, 0], inLab: [number, number, number] = [0, 0, 0], rgb: [number, number, number] = [0, 0, 0];
  const d = size - 1;
  for (let b = 0, i = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++, i += 3) {
    srgbToLab(r / d, g / d, b / d, inLab);
    const ref = person(inLab[0]);
    srgbToLab(data[i], data[i + 1], data[i + 2], lab);
    const L = clamp(lab[0], ref - MAX_DARKER, ref + MAX_LIGHTER);
    if (Math.abs(L - lab[0]) < 0.05) continue;
    labToSrgbGamut(L, lab[1], lab[2], rgb);
    data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2];
  }
}
