import type { RegionMask } from '../engine/types';

/** Pure mask maths, shared by the UI thread and the segmentation worker. */

/** Class indices of the multiclass model. */
const BG = 0, BODY_SKIN = 2, FACE_SKIN = 3;

export function toMask(conf: { getAsFloat32Array(): Float32Array; width: number; height: number }[]): RegionMask {
  const w = conf[0].width, h = conf[0].height, n = w * h;
  const bg = conf[BG].getAsFloat32Array();
  const body = conf[BODY_SKIN].getAsFloat32Array();
  const face = conf[FACE_SKIN].getAsFloat32Array();
  const person = new Uint8Array(n), skin = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    person[i] = Math.round(Math.min(1, Math.max(0, 1 - bg[i])) * 255);
    skin[i] = Math.round(Math.min(1, body[i] + face[i]) * 255);
  }
  return { width: w, height: h, person, skin };
}

/** Share of the image that is confidently a person. */
export function personCoverage(m: RegionMask): number {
  let c = 0;
  for (let i = 0; i < m.person.length; i++) if (m.person[i] > 178) c++;
  return c / m.person.length;
}

// ---------------- Edge refinement ----------------

/**
 * Resample the mask to the guide's size and run a guided filter (He et al.) with the image's
 * luminance as guide: the mask's edges snap to the photo's edges, while flat areas stay smooth.
 */
export function refine(m: RegionMask, guide: Uint8ClampedArray | ArrayLike<number>, w: number, h: number): RegionMask {
  const n = w * h;
  const I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (0.299 * guide[i * 4] + 0.587 * guide[i * 4 + 1] + 0.114 * guide[i * 4 + 2]) / 255;
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  const up = (src: Uint8Array) => {
    const out = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const fy = ((y + 0.5) / h) * m.height - 0.5;
      const y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(m.height - 1, y0 + 1), ty = Math.min(1, Math.max(0, fy - y0));
      for (let x = 0; x < w; x++) {
        const fx = ((x + 0.5) / w) * m.width - 0.5;
        const x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(m.width - 1, x0 + 1), tx = Math.min(1, Math.max(0, fx - x0));
        const a = src[y0 * m.width + x0] * (1 - tx) + src[y0 * m.width + x1] * tx;
        const b = src[y1 * m.width + x0] * (1 - tx) + src[y1 * m.width + x1] * tx;
        out[y * w + x] = (a * (1 - ty) + b * ty) / 255;
      }
    }
    return out;
  };
  const person = guided(I, up(m.person), w, h, r, 1e-3);
  const skin = guided(I, up(m.skin), w, h, Math.max(2, r >> 1), 1e-3);
  const P = new Uint8Array(n), S = new Uint8Array(n);
  // Tighten the edge a little: a pixel that is half wall, half shoulder is graded as wall. A light
  // halo of the old background around the person is far more visible than a slightly darker edge.
  const tight = (v: number) => {
    const t = Math.min(1, Math.max(0, (v - 0.45) / 0.45));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < n; i++) {
    person[i] = tight(person[i]);
    P[i] = Math.round(person[i] * 255);
    // Skin can only be where the person is.
    S[i] = Math.round(Math.min(person[i], Math.min(1, Math.max(0, skin[i]))) * 255);
  }
  return { width: w, height: h, person: P, skin: S };
}

function guided(I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h;
  const Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = box(I, w, h, r), mp = box(p, w, h, r), mIp = box(Ip, w, h, r), mII = box(II, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const cov = mIp[i] - mI[i] * mp[i];
    const v = mII[i] - mI[i] * mI[i];
    a[i] = cov / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = box(a, w, h, r), mb = box(b, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

/** Mean over a (2r+1)² window, with integral images. */
function box(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const W = w + 1;
  const S = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x];
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}
