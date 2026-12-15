import type { Recipe } from './engine/recipe';

/**
 * The "Subtle" looks: soft film grades built on the recipe behind the Subtle Classic .cube, which holds
 * up unusually well on dark, noisy webcam and phone shots. What that recipe does (measured from the LUT):
 *
 *  - Black is lifted to a tinted floor (OKLab L ≈ 0.18) and everything below about L 0.3 is squeezed into
 *    a narrow, nearly flat band. A dark room becomes one smooth colour, so its noise has nowhere to show.
 *  - Through the face tones the curve is steeper than the original, so faces separate from the room;
 *    white rolls off to about L 0.93, so foreheads and lamps never clip.
 *  - Shadows and lower mids lean teal, highlights lean cream.
 *  - Skin hues get richer (chroma up to 1.2–1.5×), reds and yellows swing towards orange, greens and blues
 *    are darkened, purples and magentas almost vanish. Skin ends up the brightest warm thing in the frame.
 *  - Muted colours keep their colour, loud ones are compressed (a soft knee), so nothing turns neon.
 *
 * Each look below keeps that structure and moves the dials: how high and how flat the floor is, what
 * colour the shadows and highlights take, and how far the hues are pulled.
 */

/** The shape of the Subtle tone curve, OKLab L in → out, normalised to 0..1 (flat floor, steeper faces). */
const SHAPE: [number, number][] = [
  [0, 0], [0.175, 0.037], [0.25, 0.08], [0.315, 0.123], [0.378, 0.181], [0.44, 0.249], [0.5, 0.331], [0.556, 0.425],
  [0.612, 0.516], [0.667, 0.592], [0.72, 0.662], [0.773, 0.726], [0.825, 0.788], [0.876, 0.848], [0.926, 0.905], [1, 1],
];

/**
 * Tone curve: black and white levels (OKLab L), and how much of the flat-floor shape to use
 * (0 = a straight line between the levels, 1 = the Subtle shape, above 1 = flatter still).
 */
function tone(black: number, white: number, floor = 1): [number, number][] {
  return SHAPE.map(([x, y]) => {
    const v = Math.min(1, Math.max(0, x + (y - x) * floor));
    return [x, +(black + (white - black) * v).toFixed(4)];
  });
}

type AB = [number, number];
/** Colour cast by output lightness: shadows (and the floor), lower mids, upper mids, highlights. */
function tint(shadow: AB, lowMid: AB, highMid: AB, highlight: AB): [number, number, number][] {
  return [[0.2, ...shadow], [0.3, ...shadow], [0.43, ...lowMid], [0.6, ...highMid], [0.75, ...highMid], [0.9, ...highlight]];
}

/** The Subtle hue moves: [centre°, half-width°, hue shift°, chroma ×, L shift], OKLab hue. */
const SUBTLE_HUES: [number, number, number, number, number][] = [
  [0, 30, 18, 0.8, 0.02], // reds → orange
  [30, 30, 1, 1.2, -0.02], // skin: richer
  [60, 30, -18, 1.5, -0.04], // light skin, sand: richer, towards orange
  [90, 30, -43, 1.0, -0.04], // yellows → orange
  [120, 30, -34, 1.1, -0.05], // yellow-greens → olive
  [150, 30, -9, 0.9, -0.16], // greens: darker
  [180, 30, 12, 1.05, -0.07], // cyans: darker
  [210, 30, 7, 1.1, -0.09], // blues → cyan, darker
  [240, 30, -15, 1.1, -0.07],
  [270, 30, -29, 0.75, -0.03], // purples: faded
  [300, 30, -53, 0.3, 0.03], // magentas: almost gone
  [330, 30, 20, 0.45, 0.04], // pinks → red, faded
];

/** The Subtle hue moves at another strength (0 = none, 1 = as measured). */
function hues(strength: number, extra: [number, number, number, number, number][] = []): Recipe['hues'] {
  const scaled = SUBTLE_HUES.map(([c, w, dh, cs, dl]): [number, number, number, number, number] => [c, w, dh * strength, 1 + (cs - 1) * strength, dl * strength]);
  return [...scaled, ...extra];
}

export const RECIPES: Record<string, Recipe> = {
  // Closest to Subtle Classic: teal floor, cream highlights, warm skin; a touch gentler in the mids.
  'quiet-teal': {
    tone: tone(0.18, 0.93),
    tint: tint([-0.018, -0.01], [-0.022, 0.004], [-0.012, 0.008], [0.002, 0.012]),
    hues: hues(1),
    chroma: { scale: 1.15, knee: 0.2 },
  },
  // For very dark rooms and webcams: a higher, flatter floor and quieter colour in the shadows.
  'low-light': {
    tone: tone(0.22, 0.92, 1.25),
    tint: tint([-0.02, -0.012], [-0.018, 0.0], [-0.006, 0.01], [0.004, 0.014]),
    hues: hues(1.1),
    chroma: { scale: 1.05, knee: 0.16 },
  },
  // Warm brown floor, golden skin, greens turned olive: a cosy, faded print.
  'warm-matte': {
    tone: tone(0.19, 0.93),
    tint: tint([0.008, 0.016], [0.006, 0.02], [0.004, 0.018], [0.004, 0.02]),
    hues: hues(0.9, [[140, 40, -20, 0.8, -0.04]]),
    chroma: { scale: 1.1, knee: 0.18 },
  },
  // Cool floor, honey mids and highlights: golden-hour skin on a calm background.
  'soft-gold': {
    tone: tone(0.16, 0.94, 0.85),
    tint: tint([-0.012, -0.012], [0.004, 0.018], [0.008, 0.03], [0.006, 0.024]),
    hues: hues(1),
    chroma: { scale: 1.15, knee: 0.2 },
  },
  // Green-teal floor, soft pastel skin, reds held back: a quiet, slightly cold film stock.
  'fern-fade': {
    tone: tone(0.19, 0.93),
    tint: tint([-0.024, 0.006], [-0.02, 0.012], [-0.008, 0.008], [0.0, 0.01]),
    hues: hues(0.8, [[10, 35, 6, 0.85, 0.01], [140, 40, 8, 0.85, -0.02]]),
    chroma: { scale: 1.0, knee: 0.17 },
  },
  // Plum floor, peach highlights: soft and romantic without turning pink.
  'rose-fade': {
    tone: tone(0.19, 0.93, 0.9),
    tint: tint([0.016, -0.012], [0.012, -0.002], [0.008, 0.008], [0.008, 0.014]),
    hues: hues(0.8),
    chroma: { scale: 1.05, knee: 0.18 },
  },
  // Blue-grey floor, neutral highlights, natural skin: a cold, quiet morning.
  'cold-morning': {
    tone: tone(0.18, 0.94, 0.9),
    tint: tint([-0.01, -0.024], [-0.008, -0.016], [-0.004, -0.006], [0.0, 0.0]),
    hues: hues(0.7, [[30, 40, 0, 0.9, 0.0]]),
    chroma: { scale: 0.9, knee: 0.15 },
  },
  // Black and white on the same curve, with a faint teal floor and cream highlights.
  'quiet-mono': {
    tone: tone(0.17, 0.94, 1.1),
    tint: tint([-0.008, -0.006], [-0.004, -0.002], [0.002, 0.004], [0.004, 0.01]),
    hues: [[30, 60, 0, 1, 0.04], [210, 60, 0, 1, -0.06]], // skin a little lighter, blues a little darker, as a red filter would
    chroma: { scale: 1, knee: 0.2 },
    mono: true,
  },
};
