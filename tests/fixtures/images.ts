import { makeReference, renderScene, type GradeName } from '../../scripts/scene';
import type { RGBAImage } from '../../src/engine/types';

export const W = 384;
export const H = 256;
const cache = new Map<string, RGBAImage>();

function cached(key: string, make: () => Uint8ClampedArray): RGBAImage {
  let img = cache.get(key);
  if (!img) {
    img = { data: make(), width: W, height: H };
    cache.set(key, img);
  }
  return img;
}

export const reference = (g: GradeName) => cached(`ref:${g}`, () => makeReference(g, W, H));
export const dayPhoto = () => cached('day', () => renderScene(W, H, { seed: 3 }));
export const nightPhoto = () => cached('night', () => renderScene(W, H, { seed: 3, night: true }));
export const GRADES: GradeName[] = ['warm-film', 'cool-cinematic', 'faded-pastel', 'bw-contrast'];
