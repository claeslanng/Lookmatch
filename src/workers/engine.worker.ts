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
   * Small previews of several looks on one photo (colour grade only), for the look picker: one round
   * trip per batch, so the picker fills quickly. Uses the adaptive build when the look has an analysis
   * and the photo's statistics are ready. A look that fails gives null.
   */
  previewTiles(
    jobs: { analysis?: LookAnalysis; lut?: LutData; params: LookParams }[],
    source: { stats: LookAnalysis['stats']; sample?: Float32Array } | null,
    img: RGBAImage,
  ): (Uint8ClampedArray | null)[] {
    const out = jobs.map((job) => {
      try {
        let lut: LutData | undefined = job.lut;
        if (job.analysis) {
          lut = job.params.adaptive && source ? buildAdaptiveLut(job.analysis, source, job.params, 'fast').lut : buildPortableLut(job.analysis, job.params, 'fast');
        }
        return lut ? applyLutRGBA(lut, img.data, job.params.intensity / 100) : null;
      } catch {
        return null;
      }
    });
    return Comlink.transfer(out, out.filter((o): o is Uint8ClampedArray => !!o).map((o) => o.buffer));
  },
};

export type EngineApi = typeof api;
Comlink.expose(api);
