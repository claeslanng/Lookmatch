/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import {
  analyzeReference, analyzeSource, applyLutRGBA, buildAdaptiveLut, buildPortableLut, buildRegionLuts,
  type LookAnalysis, type LookParams, type LutData, type RegionMask, type RegionModels, type RGBAImage,
} from '../engine';

/** Everything heavy runs here, so the UI thread never blocks. */
const api = {
  analyzeReference(img: RGBAImage, mask?: RegionMask): LookAnalysis {
    return analyzeReference(img, mask);
  },
  analyzeSource(img: RGBAImage, mask?: RegionMask) {
    return analyzeSource(img, 384, mask);
  },
  /** Smart regions: person, background and skin LUTs, or null without a person in both. */
  buildRegions(analysis: LookAnalysis, source: { stats: LookAnalysis['stats']; sample?: Float32Array; regions?: RegionModels }, params: LookParams, quality: 'fast' | 'high' = 'high') {
    const r = buildRegionLuts(analysis, source, params, quality);
    if (!r) return null;
    const bufs = [r.person.data.buffer, r.background.data.buffer, ...(r.skin ? [r.skin.data.buffer] : [])];
    return Comlink.transfer(r, bufs);
  },
  buildPortable(analysis: LookAnalysis, params: LookParams, quality: 'fast' | 'high' = 'high'): LutData {
    const lut = buildPortableLut(analysis, params, quality);
    return Comlink.transfer(lut, [lut.data.buffer]);
  },
  buildAdaptive(
    analysis: LookAnalysis, source: { stats: LookAnalysis['stats']; sample?: Float32Array }, params: LookParams, quality: 'fast' | 'high' = 'high',
  ) {
    const res = buildAdaptiveLut(analysis, source, params, quality);
    return Comlink.transfer(res, [res.lut.data.buffer]);
  },
  /**
   * A small preview of one look on one photo (colour grade only), for the look picker.
   * Uses the adaptive build when the look has an analysis and the photo's statistics are ready.
   */
  previewTile(
    look: { analysis?: LookAnalysis; lut?: LutData },
    source: { stats: LookAnalysis['stats']; sample?: Float32Array } | null,
    params: LookParams,
    img: RGBAImage,
  ): Uint8ClampedArray {
    let lut: LutData | undefined = look.lut;
    if (look.analysis) {
      lut = params.adaptive && source ? buildAdaptiveLut(look.analysis, source, params, 'fast').lut : buildPortableLut(look.analysis, params, 'fast');
    }
    if (!lut) throw new Error('Look has no analysis or LUT');
    const out = applyLutRGBA(lut, img.data, params.intensity / 100);
    return Comlink.transfer(out, [out.buffer]);
  },
};

export type EngineApi = typeof api;
Comlink.expose(api);
