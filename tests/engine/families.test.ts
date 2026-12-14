import { describe, expect, it } from 'vitest';
import { analyzeReference } from '../../src/engine/analyze';
import { lookFamily, type FamilyId } from '../../src/engine/families';
import type { GradeName } from '../../scripts/scene';
import { reference } from '../fixtures/images';

const EXPECTED: Record<GradeName, FamilyId> = {
  'warm-film': 'warm',
  ember: 'warm',
  'cool-cinematic': 'moody',
  'teal-night': 'night',
  evergreen: 'nature',
  'faded-pastel': 'soft',
  'bright-airy': 'soft',
  'bw-contrast': 'mono',
};

describe('look families', () => {
  for (const [grade, family] of Object.entries(EXPECTED) as [GradeName, FamilyId][]) {
    it(`${grade} → ${family}`, () => {
      expect(lookFamily(analyzeReference(reference(grade)))).toBe(family);
    });
  }
});
