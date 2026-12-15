// GLSL ES 3.00 shaders. The maths in GRADE_FS and the vignette in FINISH_FS are mirrored on
// the CPU by src/engine/render-reference.ts (used to verify exports): keep them in sync.

export const QUAD_VS = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const COLOR_FNS = /* glsl */ `
vec3 toLinear(vec3 c) {
  // mix() evaluates both sides: keep pow's base non-negative, or a LUT value below -0.055 (adaptive
  // and imported LUTs can dip below 0 in the shadows) gives NaN, which shows as black specks.
  return mix(c / 12.92, pow(max((c + 0.055) / 1.055, 0.0), vec3(2.4)), step(0.04045, c));
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float cbrt(float x) { return sign(x) * pow(abs(x), 1.0 / 3.0); }
vec3 toOklab(vec3 c) {
  float l = cbrt(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b);
  float m = cbrt(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b);
  float s = cbrt(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
vec3 fromOklab(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}`;

/**
 * Pass 1: LUT + fine-tune split. The LUT result and the original are compared in OKLab:
 * Tone mixes lightness, Color mixes hue, Saturation mixes chroma; Intensity blends the lot.
 */
export const GRADE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform sampler3D uLut;     // the whole picture, or the person when Smart regions are on
uniform sampler3D uLutBg;   // Smart regions: background
uniform sampler3D uLutSkin; // Smart regions: skin
uniform sampler2D uMask;    // Smart regions: r = person, g = skin (top-down, whole image)
uniform sampler3D uLutPrev;   // live camera cross-fade: the LUTs being faded from
uniform sampler3D uLutBgPrev;
uniform float uFade;          // 1: no fade; else weight of the new LUTs
uniform float uRegions;     // 1: blend the region LUTs by the mask
uniform float uHasSkin;
uniform float uLutSize;
uniform vec4 uRect;      // source sub-rectangle (tiles): xy offset, zw size, in 0..1
uniform float uIntensity;
uniform float uColor;
uniform float uTone;
uniform float uSat;
uniform float uDenoise;  // live camera: low-light noise reduction, 0 = off
uniform vec2 uTexel;     // one source pixel, in 0..1
${COLOR_FNS}
vec3 srcAt(vec2 uv) { return texture(uSrc, vec2(uv.x, 1.0 - uv.y)).rgb; }

// Low-light clean-up for camera frames, before the look stretches the shadows. Webcams and
// phone video in a dim room carry blotchy colour noise a few pixels wide, and a look that pulls
// hues apart (teal shadows, warm skin) turns it into red and blue mottling. Colour is averaged
// with neighbours of similar lightness out to ~8 px (edges stay put, and the eye barely sees
// colour detail anyway); lightness gets a lighter touch in the shadows only. Preview and shot
// share this pass, so they still match.
vec3 cleanShadows(vec2 uv, vec3 c) {
  const vec3 W = vec3(0.2126, 0.7152, 0.0722);
  float y = dot(c, W);
  float dark = 1.0 - smoothstep(0.05, 0.55, y);
  float cAmt = uDenoise * mix(0.55, 1.0, dark);
  float yAmt = uDenoise * 0.5 * dark;
  float sigma = 0.03 + 0.08 * y;
  float ySum = y, wSum = 1.0;
  vec3 cSum = c - y;
  for (int ring = 0; ring < 2; ring++) {
    float r = ring == 0 ? 2.5 : 6.5;
    float rw = ring == 0 ? 1.0 : 0.7;
    for (int k = 0; k < 6; k++) {
      float a = float(k) * 1.047198 + float(ring) * 0.523599;
      vec3 s = srcAt(uv + vec2(cos(a), sin(a)) * r * uTexel);
      float ys = dot(s, W);
      float dy = (ys - y) / sigma;
      float w = exp(-0.5 * dy * dy) * rw;
      ySum += ys * w;
      cSum += (s - ys) * w;
      wSum += w;
    }
  }
  float yOut = mix(y, ySum / wSum, yAmt);
  vec3 cOut = mix(c - y, cSum / wSum, cAmt);
  return clamp(yOut + cOut, 0.0, 1.0);
}

void main() {
  // GL space (y up). Source textures are stored top-down, so flip y when sampling them.
  vec2 uv = uRect.xy + vUv * uRect.zw;
  vec3 src = srcAt(uv);
  if (uDenoise > 0.0) src = cleanShadows(uv, src);
  float sc = (uLutSize - 1.0) / uLutSize;
  float off = 0.5 / uLutSize;
  vec3 coord = src * sc + off;
  vec3 lut = texture(uLut, coord).rgb;
  if (uFade < 1.0) lut = mix(texture(uLutPrev, coord).rgb, lut, uFade);
  if (uRegions > 0.5) {
    vec2 m = texture(uMask, vec2(uv.x, 1.0 - uv.y)).rg;
    vec3 person = uHasSkin > 0.5 ? mix(lut, texture(uLutSkin, coord).rgb, m.g) : lut;
    vec3 bg = texture(uLutBg, coord).rgb;
    if (uFade < 1.0) bg = mix(texture(uLutBgPrev, coord).rgb, bg, uFade);
    lut = mix(bg, person, m.r);
  }
  vec3 a = toOklab(toLinear(src));
  vec3 b = toOklab(toLinear(lut));
  float L = mix(a.x, b.x, uTone);
  float ca = length(a.yz);
  float cb = length(b.yz);
  float ha = atan(a.z, a.y);
  float hb = atan(b.z, b.y);
  float d = hb - ha;
  d -= 6.28318530718 * floor((d + 3.14159265359) / 6.28318530718);
  float h = ca < 1e-4 ? hb : (cb < 1e-4 ? ha : ha + uColor * d);
  float C = mix(ca, cb, uSat);
  vec3 graded = toSrgb(fromOklab(vec3(L, C * cos(h), C * sin(h))));
  outColor = vec4(mix(src, graded, uIntensity), 1.0);
}`;

/** Bloom bright-pass (on a small graded image). */
export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  outColor = vec4(c * smoothstep(0.62, 1.0, l), 1.0);
}`;

/** Separable 9-tap gaussian. */
export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uStep;
void main() {
  vec3 s = texture(uTex, vUv).rgb * 0.2270270270;
  s += texture(uTex, vUv + uStep * 1.3846153846).rgb * 0.3162162162;
  s += texture(uTex, vUv - uStep * 1.3846153846).rgb * 0.3162162162;
  s += texture(uTex, vUv + uStep * 3.2307692308).rgb * 0.0702702703;
  s += texture(uTex, vUv - uStep * 3.2307692308).rgb * 0.0702702703;
  outColor = vec4(s, 1.0);
}`;

/**
 * Pass 3: bloom (screen blend), vignette, grain, and the before/after views.
 * All positions are in *global* image coordinates so a tiled export matches the preview.
 */
export const FINISH_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uGraded;  // covers exactly this tile
uniform sampler2D uOrig;    // whole source image (stored top-down)
uniform sampler2D uBloom;   // whole image, low resolution
uniform vec4 uRect;         // this tile within the image, 0..1
uniform vec2 uFull;         // full image size in px
uniform float uVignette;
uniform float uGrain;
uniform float uGrainSize;
uniform float uBloomAmt;
uniform float uSeed;
uniform float uBypass;
uniform float uSplit;       // < 0: off; else x position (0..1) left of which the original shows
uniform vec4 uContent;      // the picture inside any bars, top-down 0..1: x, y, w, h. Bars stay untouched.

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423) + uSeed);
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  vec2 g = uRect.xy + vUv * uRect.zw;
  vec3 orig = texture(uOrig, vec2(g.x, 1.0 - g.y)).rgb;
  vec3 c = texture(uGraded, vUv).rgb;

  vec3 bl = texture(uBloom, g).rgb * uBloomAmt;
  c = 1.0 - (1.0 - c) * (1.0 - bl);

  vec2 gt = vec2(g.x, 1.0 - g.y);
  vec2 q = (gt - uContent.xy) / uContent.zw;  // 0..1 across the picture
  bool inBars = any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)));
  vec2 p = (q - 0.5) * 2.0;
  float d2 = dot(p, p) * 0.5;
  c *= 1.0 - uVignette * 0.6 * pow(d2, 1.25);

  if (uGrain > 0.0) {
    vec2 px = g * uFull;
    float cell = max(1.0, min(uFull.x, uFull.y) * (0.0006 + 0.0024 * uGrainSize));
    float n = vnoise(px / cell) + vnoise(px / cell * 2.03 + 17.0) * 0.5 - 0.75;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float w = 0.35 + 2.6 * l * (1.0 - l);
    c += n * uGrain * 0.11 * w;
  }

  // Dither to break up banding in smooth dark gradients when stored as 8 bits.
  vec2 dp = g * uFull;
  c += (fract(52.9829189 * fract(dot(dp, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;

  c = clamp(c, 0.0, 1.0);
  if (inBars || uBypass > 0.5 || (uSplit >= 0.0 && g.x < uSplit)) c = orig;
  outColor = vec4(c, 1.0);
}`;
