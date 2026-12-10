import { describe, expect, it } from 'vitest';
import { analyzeReference, buildPortableLut, defaultParamsFor, identityLut, parseCube, resampleLut, sampleLut, serializeCube } from '../../src/engine';
import { reference } from '../fixtures/images';

describe('.cube import / export', () => {
  const lut = buildPortableLut(analyzeReference(reference('cool-cinematic')), defaultParamsFor());

  it('round-trips losslessly (to 6 decimals)', () => {
    const text = serializeCube(lut, 'Cool "test"');
    expect(text).toContain('LUT_3D_SIZE 33');
    const { lut: back, title } = parseCube(text);
    expect(title).toBe("Cool 'test'");
    expect(back.size).toBe(33);
    for (let i = 0; i < lut.data.length; i++) expect(Math.abs(back.data[i] - lut.data[i])).toBeLessThan(1e-6);
  });

  it('resamples other sizes to 33 and keeps the mapping', () => {
    const small = resampleLut(lut, 17);
    const { lut: back } = parseCube(serializeCube(small));
    expect(back.size).toBe(33);
    for (const c of [[0.2, 0.4, 0.6], [0.9, 0.1, 0.3], [0.5, 0.5, 0.5]]) {
      const a = sampleLut(lut, c[0], c[1], c[2]);
      const b = sampleLut(back, c[0], c[1], c[2]);
      for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.02);
    }
  });

  it('handles comments, CRLF and DOMAIN lines', () => {
    const id = identityLut(2);
    const body = ['# comment', 'TITLE "x"', 'LUT_3D_SIZE 2', 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1'];
    for (let i = 0; i < id.data.length; i += 3) body.push(`${id.data[i]} ${id.data[i + 1]} ${id.data[i + 2]}`);
    const { lut: back } = parseCube(body.join('\r\n'), null);
    expect(back.size).toBe(2);
    expect(Array.from(back.data)).toEqual(Array.from(id.data));
  });

  it('rejects broken files', () => {
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n')).toThrow(/Expected 8/);
    expect(() => parseCube('0 0 0\n')).toThrow(/LUT_3D_SIZE/);
    expect(() => parseCube('LUT_1D_SIZE 4\n')).toThrow(/1D/);
  });
});
