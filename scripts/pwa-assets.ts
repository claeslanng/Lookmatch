/**
 * iOS launch screens: one PNG per device size (iOS picks by media query; there's no manifest
 * equivalent). Portrait only, since the app opens in portrait on phones. Shared by
 * make-icons.ts (generates them) and vite.config.ts (adds the <link> tags).
 */
export const SPLASH = [
  // css width, css height, device pixel ratio — covers iPhone SE through iPhone 16 Pro Max, plus common iPads
  [375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [360, 780, 3],
  [390, 844, 3], [428, 926, 3], [393, 852, 3], [430, 932, 3], [402, 874, 3], [440, 956, 3],
  [744, 1133, 2], [820, 1180, 2], [834, 1194, 2], [1024, 1366, 2],
] as const;

export const splashName = (w: number, h: number, d: number) => `splash/launch-${w * d}x${h * d}.png`;

export function splashLinks(base = '/'): string {
  return SPLASH.map(([w, h, d]) =>
    `<link rel="apple-touch-startup-image" media="screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: portrait)" href="${base}${splashName(w, h, d)}" />`,
  ).join('\n    ');
}
