/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import {
  analyzeReference, analyzeSource, buildAdaptiveLut, buildPortableLut,
  type LookAnalysis, type LookParams, type LutData, type RGBAImage,
} from '../engine';

/** Everything heavy runs here, so the UI thread never blocks. */
const api = {
  analyzeReference(img: RGBAImage): LookAnalysis {
    return analyzeReference(img);
  },
  analyzeSource(img: RGBAImage) {
    return analyzeSource(img);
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
};

export type EngineApi = typeof api;
Comlink.expose(api);
