import { describe, expect, it } from 'vitest';
import {
  analyzeReference, analyzeSource, applyLutRGBA, buildLut, computeStats, getPrior, identityLut, rgbaToLab, srgbToLab, sampleLut,
} from '../../src/engine';
import { dayPhoto, GRADES, nightPhoto, reference } from '../fixtures/images';

const day = () => analyzeSource(dayPhoto());

describe('LUT basics', () => {
  it('identity LUT leaves pixels unchanged', () => {
    const img = dayPhoto();
    const out = applyLutRGBA(identityLut(), img.data);
    let maxErr = 0;
    for (let i = 0; i < out.length; i++) maxErr = Math.max(maxErr, Math.abs(out[i] - img.data[i]));
    expect(maxErr).toBeLessThanOrEqual(1);
  });

  it('a source matched to itself gives (nearly) the identity', () => {
    const prior = getPrior();
    const { lut } = buildLut(prior, prior, { exposureMatch: 1, sot: 0.6 });
    const id = identityLut();
    let sum = 0, max = 0;
    for (let i = 0; i < lut.data.length; i++) {
      const d = Math.abs(lut.data[i] - id.data[i]);
      sum += d;
      max = Math.max(max, d);
    }
    expect(sum / lut.data.length).toBeLessThan(0.012);
    expect(max).toBeLessThan(0.08);
  });
});

describe('colour transfer', () => {
  for (const g of GRADES) {
    it(`moves my photo's Lab statistics to the "${g}" reference`, () => {
      const ref = analyzeReference(reference(g));
      const src = day();
      const before = src.stats;
      const { lut } = buildLut(src, ref, { exposureMatch: 1, sot: 0.6 });
      const after = computeStats(rgbaToLab(applyLutRGBA(lut, dayPhoto().data)));
      const r = ref.stats;
      // Means: within 2.5 L*, 3 a*/b*
      expect(Math.abs(after.mean[0] - r.mean[0])).toBeLessThan(2.5);
      expect(Math.abs(after.mean[1] - r.mean[1])).toBeLessThan(3);
      expect(Math.abs(after.mean[2] - r.mean[2])).toBeLessThan(3);
      // Lightness spread within 15%, chroma spread within 20% (or ≤1 for B&W)
      expect(Math.abs(after.std[0] - r.std[0]) / r.std[0]).toBeLessThan(0.15);
      if (r.chromaSpread > 2) expect(Math.abs(after.chromaSpread - r.chromaSpread) / r.chromaSpread).toBeLessThan(0.2);
      else expect(after.chromaSpread).toBeLessThan(1);
      // And it got closer than where it started.
      const dist = (s: typeof r) => Math.hypot(s.mean[0] - r.mean[0], s.mean[1] - r.mean[1], s.mean[2] - r.mean[2], s.std[0] - r.std[0]);
      expect(dist(after)).toBeLessThan(dist(before));
    });
  }

  it('B&W reference produces neutral output', () => {
    const ref = analyzeReference(reference('bw-contrast'));
    const { lut } = buildLut(day(), ref, { sot: 0.6 });
    const lab = rgbaToLab(applyLutRGBA(lut, dayPhoto().data));
    let maxC = 0;
    for (let i = 0; i < lab.length; i += 3) maxC = Math.max(maxC, Math.hypot(lab[i + 1], lab[i + 2]));
    expect(maxC).toBeLessThan(3);
  });

  for (const g of GRADES) {
    it(`"${g}" LUT is monotonic in lightness along the grey axis`, () => {
      const ref = analyzeReference(reference(g));
      for (const source of [getPrior(), day(), analyzeSource(nightPhoto())]) {
        const { lut } = buildLut(source, ref, { sot: 0.6 });
        let prev = -1;
        for (let i = 0; i <= 64; i++) {
          const v = i / 64;
          const o = sampleLut(lut, v, v, v);
          const L = srgbToLab(o[0], o[1], o[2])[0];
          // Allow 0.4 L*: about one 8-bit code value near white. Beyond a dark photo's own range
          // the curve is nearly flat, and interpolating tinted nodes there wiggles by ~0.3 L*.
          expect(L).toBeGreaterThanOrEqual(prev - 0.4);
          prev = L;
        }
      }
    });
  }

  it('never amplifies noise more than the slope limit (no steep LUT steps)', () => {
    for (const g of GRADES) {
      const ref = analyzeReference(reference(g));
      const { lut } = buildLut(analyzeSource(nightPhoto()), ref, { sot: 0.6 });
      const N = lut.size;
      let maxStep = 0;
      for (let i = 0; i < lut.data.length / 3; i++) {
        const r = i % N;
        if (r === N - 1) continue;
        for (let c = 0; c < 3; c++) maxStep = Math.max(maxStep, Math.abs(lut.data[(i + 1) * 3 + c] - lut.data[i * 3 + c]));
      }
      // One node is 1/32 ≈ 0.031 of input range; allow ~4× gain locally.
      expect(maxStep).toBeLessThan(0.13);
    }
  });
});

describe('adaptive mode (night photo, daytime reference)', () => {
  it('auto exposure keeps the night key but still applies the grade', () => {
    const ref = analyzeReference(reference('warm-film'));
    const night = analyzeSource(nightPhoto());
    const auto = buildLut(night, ref, { exposureMatch: 'auto' });
    const full = buildLut(night, ref, { exposureMatch: 1 });
    expect(auto.info.exposure).toBeLessThan(0.2);
    const sAuto = computeStats(rgbaToLab(applyLutRGBA(auto.lut, nightPhoto().data)));
    const sFull = computeStats(rgbaToLab(applyLutRGBA(full.lut, nightPhoto().data)));
    // Full exposure match turns night into day; auto stays dark.
    expect(sFull.mean[0]).toBeGreaterThan(40);
    expect(sAuto.mean[0]).toBeLessThan(night.stats.mean[0] + 15);
    // The reference's faded blacks still transfer (scaled down for the darker key).
    expect(sAuto.lQuantiles[1]).toBeGreaterThan(night.stats.lQuantiles[1] + 3);
    // And its warm/yellow-green cast: b* moves towards the reference.
    expect(sAuto.mean[2]).toBeGreaterThan(night.stats.mean[2] + 4);
  });
});

describe('performance', () => {
  it('builds a LUT fast enough for interactive use', () => {
    const ref = analyzeReference(reference('cool-cinematic'));
    const src = day();
    const fast = buildLut(src, ref, { sot: 0 });
    const high = buildLut(src, ref, { sot: 0.6 });
    console.log(`LUT build: fast ${fast.info.ms.toFixed(0)} ms, high quality ${high.info.ms.toFixed(0)} ms (Node, this machine)`);
    expect(fast.info.ms).toBeLessThan(1000);
    expect(high.info.ms).toBeLessThan(2500);
  });
});
