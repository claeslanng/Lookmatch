# How Lookmatch works

The design of the colour engine, the renderer and the app around them. Back to the [README](../README.md).
Sections marked *Updated* reflect decisions made after the first review.

![Engine output: references (top), day photo matched (middle), night photo matched with auto exposure (bottom)](images/stage1-transfer.jpg)

*Top: the four sample references. Middle: a neutral day photo matched to each. Bottom: a night photo
matched with automatic exposure, so it keeps its night key but takes on the grade. LUT only; grain,
vignette and glow are separate shader passes on top.*

---

## 1. Key decisions

| Area | Choice | Why |
|---|---|---|
| GPU | **Raw WebGL2** with a small wrapper (~300 lines), not regl | regl targets WebGL1 and has no 3D textures. WebGL2 has `TEXTURE_3D` with hardware trilinear filtering, and `RGBA16F` textures are filterable in core WebGL2, so the 33³ LUT avoids 8-bit banding. |
| State | **zustand** | Tiny, no boilerplate, and works outside React (the render loop reads it without re-rendering). |
| Workers | **Comlink** + module workers | Typed async calls; heavy buffers sent as transferables. |
| Storage | **idb** (IndexedDB) | Looks stored with thumbnail blobs and LUT `Float32Array`s. |
| Tests | **Vitest** (engine, in Node) + **Playwright** (UI, iPhone 15 and desktop viewports, fake camera) | The engine is pure TS on typed arrays, so it runs in Node without a browser. |
| HEIC | Native decode first (Safari decodes HEIC itself). Elsewhere, lazy-load `heic2any` only when a HEIC file arrives. | Keeps the main bundle small. |
| Color space | Analysis and transfer in **CIE Lab (D65)**, as the brief asks. The live shader's fine-tune split uses **OKLab** (cheaper, perceptually uniform enough for the separation). | |

---

## 2. Portable vs adaptive LUTs, and exposure matching (*Updated*)

A colour transfer maps *source stats → reference stats*, so strictly it depends on **my** photo too. A live feed and a `.cube` file have no single "my photo", so each Look has two kinds of LUT:

1. **Portable LUT**: built against a *canonical source* (a synthetic "average well-exposed photo", `src/engine/prior.ts`). Stored with the Look; used for `.cube` export, thumbnails, and as the instant first frame in Capture mode.
2. **Adaptive LUT** (**on by default**): rebuilt in the worker against the statistics of *my* photo (≈ 60–150 ms). In Capture mode a 160 px frame is analysed about once a second; the LUT is rebuilt only when the scene's lightness or colour cast has changed noticeably, and cross-fades in over 700 ms (250 ms when you switch looks).

**No day/night switch.** Exposure matching is *continuous and automatic* instead:

- The tone curve takes the reference's **shape** (black point, fade, contrast, highlight roll-off) by histogram matching, then sets the overall **key** (brightness) somewhere between *my* photo's key and the reference's, using a gamma inside the reference's black/white points.
- How far it goes is `exposure = exp(-(ΔL*/22)²)`, where ΔL* is the difference in mean lightness. Similar scenes match fully. A night shot against a daytime reference keeps ~0–5% of the reference's brightness but still gets its fade, roll-off and colour grade.
- The black-point lift is scaled by the key ratio too (minimum 25%), so a faded daylight look doesn't wash a night shot out to grey.
- Colour is matched **per tonal zone of the image's own percentiles**, so the reference's "highlights" tint lands on my photo's highlights (street lights at night) rather than on whatever is at the same absolute lightness.
- An **Exposure match** control (Auto, or 0–100) in Fine-tune overrides it when you want the night shot turned into day, or the opposite.

A manual day/night switch would be a coarse version of the same thing and would be wrong for dusk, interiors, snow and so on. The automatic version is tested in `tests/engine/lut.test.ts` ("adaptive mode").

An imported `.cube` file becomes a Look with only a portable LUT (no adaptive mode, no palette).

## 3. The Look data model

The source of truth is `src/engine/types.ts`; the sketch below is the original plan. Since then, `LookParams` has gained `skinStrength`, `exposureMatch` and `bloom`, and `LookAnalysis` has gained `sample`.

```ts
// src/engine/types.ts
export interface Look {
  id: string;               // uuid
  name: string;
  createdAt: number;
  order: number;            // for library reordering
  source: 'reference' | 'cube' | 'builtin';
  thumbnail?: Blob;         // 256px JPEG of the reference (or test chart for .cube)
  analysis?: LookAnalysis;  // absent for imported .cube
  lut: LutData;             // portable LUT (see §2)
  defaults: LookParams;     // the starting slider values
}

export interface LookAnalysis {
  palette: { lab: Vec3; rgb: Vec3; weight: number }[];   // ~6, k-means in Lab
  tone: {
    histogramL: Float32Array;      // 256 bins
    blackPoint: number;            // L at 0.5th percentile (0..100)
    whitePoint: number;            // L at 99.5th percentile
    contrast: number;              // std dev of L, normalised
    curve: Float32Array;           // 64-sample tone curve vs the canonical source
    shadowLift: number;            // 0..1, how far the darkest tones are lifted (matte)
    highlightRolloff: number;      // 0..1, how much the top end is compressed
  };
  grade: {
    shadows: { hue: number; strength: number };     // mean a*b* of the bottom third of L
    midtones: { hue: number; strength: number };
    highlights: { hue: number; strength: number };
    whiteBalance: number;          // warm(+)/cool(-) from mean b* of near-neutral pixels
    tint: number;                  // magenta(+)/green(-) from mean a* of near-neutrals
  };
  saturation: {
    overall: number;               // mean chroma, normalised
    bands: number[];               // 8 hue bands: red, orange, yellow, green, aqua, blue, purple, magenta
  };
  texture: {
    grainAmount: number;           // high-pass residual energy in flat regions
    grainSize: number;             // from the residual's autocorrelation falloff
    vignette: number;              // radial luminance falloff fit
    softness: number;              // inverse of edge sharpness (Laplacian variance)
    bloom: number;                 // halo energy around highlight clusters
  };
  stats: LabStats;                 // mean/std per channel + per-channel CDFs (for adaptive rebuilds)
  tags: string[];                  // "warm", "faded", "film", "low contrast", ...
}

export interface LutData {
  size: 33;
  data: Float32Array;              // size³ × 3, RGB 0..1, R fastest (same order as .cube)
  skinProtected: boolean;
}

export interface LookParams {     // all 0..100
  intensity: number;              // default 75
  color: number; tone: number; saturation: number;
  grain: number; vignette: number;
  skinProtect: boolean;
  adaptive: boolean;
}
```

Grain, vignette and bloom stay as **parameters** (from `texture`), not baked into the LUT, so they work on stills and video alike and stay out of the `.cube` (a LUT can't express them).

---

## 4. The analysis and LUT engine (`src/engine`, pure TS, runs in a worker)

Input: an `ImageData` downscaled to a 512px long edge (analysis) plus the full-res source on the GPU (rendering).

1. **Colour conversion**: sRGB → linear → XYZ → Lab, vectorised over `Float32Array`.
2. **Palette**: k-means++ in Lab, k=6, on about 20k sampled pixels, 12 iterations. Swatches sorted by weight; near-duplicates (ΔE < 8) merged.
3. **Tone**: 256-bin L histogram, 0.5/99.5 percentiles, shadow lift = black point compared with the canonical prior, roll-off from the slope of the top 10% of the CDF.
4. **Grade**: split pixels into L thirds (with soft weights) and take the mean a*/b* of each → hue angle + strength. White balance and tint from pixels with chroma < 12.
5. **Saturation**: chroma by hue band, relative to the prior.
6. **Texture**: grain from the median-absolute-deviation of a high-pass on low-gradient patches; vignette from a fit of L against normalised radius `a + b·r²`; softness from Laplacian variance; bloom from the luminance gradient around clipped regions.
7. **Tags**: a rule table, e.g. `mean b* > 6 → warm`, `blackPoint > 8 && contrast < 0.18 → faded`, `grain > t && shadowLift > t → film`, `chroma < 4 → b&w`, a teal-shadow/orange-highlight pair → `teal & orange`. At most 5 tags, sorted by how strongly each rule fires.

**LUT build** (`buildLut(source, ref, opts)` in `src/engine/lut.ts`), evaluated at each of the 35,937 grid nodes (*Updated* to what was built):

1. **Tone (L\*)**: histogram matching (source percentile → reference quantile), reshaped for exposure (§2), blended 80/20 with a Reinhard mean/σ mapping, then **slope-limited** to 0.15–3× and smoothed. Shadows can never be stretched more than 3×, so noise isn't amplified.
2. **Colour (a\*b\*)**: zone-conditioned transfer (8 tonal zones by the image's own percentiles). Each zone's mean a\*b\* is replaced by the reference's, which carries split toning. The spread around the mean is scaled by the chroma σ-ratio (Reinhard), modulated per hue band ("muted greens, rich reds"). The boost rolls off for colours already beyond the source's typical chroma, and *added* chroma is capped near white.
3. **Sliced optimal transport** (quality "high", default): 24 iterations on 4096-point samples, refining **a\*b\* only**, since lightness is owned by step 1. The point corrections are splatted into the grid with normalised convolution and fade out where the source has no data. Build time is ~145 ms in Node vs ~65 ms without, so it's on by default.
4. **Gamut mapping**: out-of-gamut colours move towards a mid-grey anchor (L\* 40–65) keeping hue. Constant-L\* chroma reduction made hard steps at the yellow and cyan cusps.
5. **Smoothing**: a 3D Gaussian (σ = 0.8 nodes) on the RGB *displacement* field.
6. **Skin protection** (toggle + strength 0–100, default on at 70), applied **after** smoothing so neighbours can't bleed into it. Inputs in the skin wedge (Lab hue ≈ 20–75°, C\* 8–55, L\* 20–92, soft edges) may move at most **±8° of hue** and **0.8–1.25× chroma** at full strength. The strength slider blends from that limit to unprotected, and the toggle turns it off entirely for references that need more. Skin may still desaturate as much as the whole look does, so a B&W look stays B&W.

Build target: < 80 ms in a worker for Reinhard + histogram matching on an iPhone 12-class device.

---

## 5. Shader pipeline (`src/gl`)

The same `Renderer` class drives the still preview, full-res export and the live camera; only the input texture's source differs (`ImageBitmap` or `HTMLVideoElement`).

```
 input tex (sRGB) ─┐
                   ▼
 Pass 1  GRADE     sample 3D LUT (RGBA16F, trilinear, half-texel scale/offset)
                   → convert orig and lut to OKLab, then:
                     L  = mix(orig.L,  lut.L,  tone)
                     h  = hue slerp(orig, lut, color)
                     C  = mix(orig.C,  lut.C,  saturation)
                   → mix(orig, graded, intensity)
                   ▼
 Pass 2  BLOOM     (only when bloom > 0) bright-pass → ½-res → 2× separable blur → add
                   ▼
 Pass 3  FINISH    vignette (radial, aspect-correct) + grain (hash noise, luminance-weighted,
                   size in units of the image's short edge so preview == export; animated per
                   frame in Capture, fixed seed in stills) + split-view / hold-for-before
                   ▼
              canvas (preview) or FBO → readPixels (export)
```

- **Before/after and A/B** (*Updated*): a `split` uniform (0..1 x-position) and a `bypass` flag in Pass 3; nothing earlier is re-rendered, so switching is instant, including on live video. Three ways to use it:
  - **A/B toggle button**: tap to latch between *Look* (A) and *Original* (B). It sits in the corner of both modes; `B` on the keyboard.
  - **Press and hold** the image to peek at the original (space on desktop).
  - **Split view**: drag to compare.

  In Capture mode the shutter saves what the A/B toggle shows. An "Also save original" setting saves both.
- **Preview vs export**: the preview renders at the canvas's device-pixel size, capped at 2048px. Export renders at full resolution in **2048×2048 tiles** through an FBO; `readPixels` assembles them into an `OffscreenCanvas`, which is encoded with `convertToBlob` (JPEG q=0.95 or PNG). The tiles avoid iOS GPU memory limits. iOS also caps canvas area at about 16.7 MP; above that the JPEG is encoded in JavaScript (`jpeg-js`, loaded only when needed). Images larger than the GPU's maximum texture are scaled down to it, with a notice.
- **Live camera**: the video frame is uploaded in place (`texSubImage2D`) once per `requestVideoFrameCallback`, falling back to `requestAnimationFrame`. At 1080p preview, the three passes cost ≈ 3 texture reads per pixel plus the optional half-res bloom, comfortably within 30 fps on an A14 or newer.

---

## 6. File layout

```
lookmatch/
├── index.html
├── vite.config.ts                # React, PWA plugin, worker format 'es'
├── tailwind.config.ts
├── public/
│   ├── icons/                    # 192/512/maskable + apple-touch-icon 180
│   ├── splash/                   # apple-touch-startup-image per iPhone size (generated)
│   └── samples/                  # 4 reference images + CREDITS.md
├── scripts/
│   ├── make-samples.ts           # grades the CC0 source photos into the 4 sample looks
│   └── make-icons.ts             # icons and splash screens from one SVG
├── src/
│   ├── main.tsx, App.tsx         # shell: mode tabs, routing (Match | Capture | Library)
│   ├── engine/                   # pure TS, no DOM; unit-tested in Node
│   │   ├── types.ts
│   │   ├── color.ts              # sRGB↔linear↔XYZ↔Lab, OKLab
│   │   ├── stats.ts              # moments, histograms, CDFs, percentiles
│   │   ├── palette.ts            # k-means++ in Lab
│   │   ├── analyze.ts            # → LookAnalysis
│   │   ├── texture.ts            # grain/vignette/softness/bloom estimators
│   │   ├── tags.ts               # rule-based vibe tags
│   │   ├── transfer/
│   │   │   ├── reinhard.ts
│   │   │   ├── histmatch.ts
│   │   │   └── sot.ts
│   │   ├── lut.ts                # buildLut, smoothing, skin protection, CPU apply (tests, fallback)
│   │   ├── prior.ts              # canonical source statistics (constant)
│   │   └── cube.ts               # .cube parse/serialise (with DOMAIN_MIN/MAX, LUT_3D_SIZE resampling)
│   ├── workers/
│   │   ├── engine.worker.ts      # Comlink-exposed: analyse, buildLut, buildAdaptive
│   │   └── engineClient.ts       # singleton proxy, transferables
│   ├── gl/
│   │   ├── context.ts            # WebGL2 setup, context-loss handling
│   │   ├── program.ts, texture.ts, fbo.ts
│   │   ├── shaders/grade.frag, bloom.frag, finish.frag, quad.vert
│   │   └── Renderer.ts           # setLut, setSource, setParams, render, exportFullRes
│   ├── io/
│   │   ├── decode.ts             # File → ImageBitmap (EXIF orientation, HEIC fallback)
│   │   ├── export.ts             # Blob → download | navigator.share (iOS)
│   │   └── db.ts                 # idb: looks store, settings store
│   ├── state/store.ts            # zustand: current look, params, mode, library cache
│   ├── features/
│   │   ├── match/                # MatchView, DropZone, ReferencePanel (swatches, tags), BatchSheet
│   │   ├── capture/              # CaptureView (+ carousel, grid), camera.ts (iOS quirks), liveLut.ts, shoot.ts
│   │   ├── library/              # LibraryView, LookCard, rename/delete/drag reorder, .cube import/export
│   │   └── controls/             # IntensitySlider, FineTuneDrawer, CompareSplit, HoldToCompare
│   ├── ui/                       # Button, Sheet, Slider (large touch targets), Toast, ValueBubble
│   └── hooks/useKeyboard.ts      # space = hold for before, 1–9 = switch Looks
├── tests/
│   ├── engine/*.test.ts          # Vitest
│   ├── fixtures/                 # small test images (sample refs at 256px + synthetic charts)
│   └── e2e/*.spec.ts             # Playwright: desktop + iPhone 15, fake camera stream
└── README.md
```

---

## 7. iOS specifics

- **Camera**: `<video playsinline muted autoplay>`, kept in the document but invisible (Safari can stop updating a detached video); `getUserMedia` called from a tap ("Start camera") the first time, automatically afterwards; `facingMode` switching stops the old track first (iOS allows only one active camera). Re-acquire on `visibilitychange`. The front camera is mirrored in the preview, never in the saved photo.
- **Shutter resolution and Chrome** (*Updated*). On iPhone every browser, Chrome included, runs on Apple's WebKit engine with the same camera API, so Chrome gives no extra resolution there. The live stream is capped at the camera track's maximum (about 4032×3024, sometimes 1920×1080), and Safari has no `ImageCapture.takePhoto()`. So the shutter has two paths:
  - **Live shot** (default): grabs the current frame at full track resolution, with the Look exactly as previewed.
  - **Hi-res shot**: opens the **native iPhone camera** (`<input type="file" accept="image/*" capture="environment">`). It returns the full-resolution still the Camera app produces (12 or 24 MP, HEIC or JPEG), and the Look is applied to it on export. You lose the live graded preview for that one shot, but get the camera's full sensor pipeline (night mode, Deep Fusion).
  - The live shot never uses `ImageCapture.takePhoto()`, even where Chrome offers it. Many cameras take that still through a separate pipeline (its own exposure, white balance, tone curve and sometimes crop), while the live LUT is tuned to the video's statistics, so the saved photo drifted from the preview: darker, a different cast, crushed and noisy shadows in low light. The shutter renders the video frame on screen with the renderer's live state (LUT and mid-fade mix), so the shot is what you saw. For full resolution, use the Hi-res shot.
  - Beyond that, a native wrapper (Capacitor + AVFoundation) could reuse this codebase and reach 48 MP / ProRAW. It's out of scope for now.
- **Tap to focus**: feature-detected through `track.getCapabilities()` (`focusMode`, `pointsOfInterest`). iOS Safari currently exposes neither, so the control hides itself there; it works on Android Chrome.
- **Installing**: on iPhone, "Add to Home Screen" works from Safari and (since iOS 16.4) from Chrome's share menu too. The installed app runs in WebKit either way.
- **Saving**: `navigator.share({ files: [jpeg] })`, so "Save Image" goes to Photos; desktop falls back to a download.
- **PWA**: `display: standalone`, `viewport-fit=cover`, `env(safe-area-inset-*)` padding, `apple-mobile-web-app-status-bar-style: black-translucent`, generated `apple-touch-startup-image` links per device size, Workbox precache of all app assets, the HEIC decoder and the samples (fully offline, ≈3 MB). Updates wait for the user ("A new version is ready · Reload"), never reloading mid-edit. An Install button appears where the browser offers `beforeinstallprompt`; on iPhone, a dismissible card on the Looks tab explains Add to Home Screen. `vercel.json` / `netlify.toml` keep `sw.js`, the manifest and `index.html` uncached.
- **WebGL context loss** (iOS does this when the app is backgrounded): restore listener rebuilds textures from the cached `ImageBitmap` and LUT.

---

## 8. Sample references

*Updated:* the eight sample references are **real Unsplash photos** whose own colour already shows each look: warm film, cool cinematic, faded pastel, high-contrast B&W, ember, evergreen, teal night and bright & airy (credited in `public/samples/CREDITS.md`). They sit in one look picker together with the 42 presets and your saved looks, each previewed on your photo and filtered by family (Warm, Cool & moody, Nature, Soft & bright, Black & white; presets carry a hand-assigned family). `scripts/scene.ts` still renders a synthetic landscape and its graded versions; the e2e tests use that neutral scene as a fixture (`npm run samples`). The two "my photo" samples are real, unedited photos from Unsplash (free licence, credited in `public/samples/CREDITS.md`): a daylight portrait (face and skin, blue sky, grass, a white building, a colourful jacket) and a night portrait (street-lit skin, deep shadows, coloured city lights).

The tests use the same generator at 384×256, so they're deterministic and the ground-truth grades are known. Real photos can replace the bundled samples at any time (drop JPEGs in `public/samples`), and the vibe-tag thresholds should be re-checked on real photos.

---

## 9. Build stages and how each is verified

| # | Stage | Done when |
|---|---|---|
| 1 | **Engine**: colour, stats, palette, analysis, tags, Reinhard + histogram matching (+ SOT benchmark), LUT smoothing, skin protection, `.cube` I/O | Vitest passes. Tests include: identity LUT round-trips exactly; transfer moves the source's Lab mean/std within tolerance of the reference's; the B&W reference produces chroma ≈ 0; skin-tone patches shift < 8° hue with protection on; `.cube` parse→serialise is lossless; the LUT is monotonic in L; each sample image gets its expected tags. |
| 2 | **Match mode**: decode, renderer, sliders, fine-tune, compare, full-res export, share, batch | Playwright loads samples on desktop and iPhone viewports, moves sliders, exports; the exported pixels are checked against the CPU reference implementation (mean ΔE < 1.5). Screenshots reviewed. |
| 3 | **Looks library**: save/rename/delete/reorder, `.cube` export/import, keyboard 1–9 | An e2e test saves a Look, reloads the page, and it persists; an exported `.cube` is re-imported and produces identical renders. |
| 4 | **Capture mode** | Chromium with `--use-fake-device-for-media-stream`: the graded live preview renders, FPS is logged, shutter produces a graded JPEG, camera switching doesn't throw. (Real iPhone testing is up to you, since I can't run a phone here.) |
| 5 | **PWA and polish**: manifest, icons, splash, offline, animations, README | Manifest, icons and every launch screen load; an offline reload works (Playwright); README covers local run, Vercel/Netlify deploy and installing on iPhone. |

I'll keep the project in a local git repo with one commit per stage. There's no GitHub remote in this session, so tell me if you want it pushed somewhere.

---

## 10. Choices made (*Updated* after review)

1. **Adaptive by default with automatic, continuous exposure matching** instead of a day/night switch (§2). There's a manual Exposure-match override, and the portable LUT is used for `.cube` export.
2. **Fine-tune sliders split the LUT result in OKLab** (tone = lightness, color = hue, saturation = chroma) in the shader, rather than building separate LUTs. That makes them instant, including on live video.
3. **Raw WebGL2 instead of regl** (3D textures).
4. **Capture**: a live shot at the track's maximum, plus a "Hi-res shot" through the native iPhone camera; `ImageCapture` full-res on Android and desktop Chrome (§7).
6. **A/B toggle** in both modes (§5), and a **skin-protection toggle plus strength** slider (§4).
5. Sample images: real Unsplash photos (§8); only the e2e fixtures are generated.

## 11. Framing (added after testing real photos)

Film stills, screenshots and Instagram posts often come with bars or frames that aren't part of the
look. `src/engine/borders.ts` finds the picture inside them before any analysis: rows/columns that are
almost all one colour, from both opposite sides as a matching pair (so a night sky or plain wall along
one edge is never cut), with lines carrying a logo or subtitles crossed. Your own photos are analysed
the same way, and the FINISH shader leaves pixels outside the picture untouched and fits the vignette
to the picture (`uContent`).

## 12. Smart regions (added after testing real portraits)

A single LUT maps equal colours to equal colours, so it can't make a bright wall dark while keeping a
face lit. Smart regions add on-device person segmentation (MediaPipe `selfie_multiclass_256x256`,
GPU delegate with CPU fallback; wasm runtime and model served from our own origin and cached by the
service worker on first use).

- **Analysis:** reference and photo are segmented; `regionModels` keeps stats for person and background
  (each needs ≥3% coverage). Still masks are refined with a guided filter and tightened at the edge so
  no halo of the old background remains.
- **Person LUT:** tone from the reference *person* (exposure match capped at 0.5, so it isn't darkened
  to their skin), colour from the reference's overall grade. Colour tint is read per absolute
  lightness with saturated pixels down-weighted, and capped around the reference's neutral cast, so
  a reference's blue jacket can't tint a black T-shirt (`stats.lumAB`, `transfer/chroma.ts`).
- **Background LUT:** brought to the reference's backdrop-to-subject luminance ratio, relative to the
  graded person.
- **Shader:** GRADE mixes the person and background LUTs by the RG8 mask (`uMask`, `uLutBg`).
- **Capture:** off. Live segmentation (a `LiveMask` that segmented video frames on a time budget and
  smoothed the mask over time) lagged a moving subject and left a slow halo around them, so Capture
  forces `regions: false` for the live look and the HD photo alike, and uses the single adaptive LUT.
- Without a person in both images, or with *Smart regions* off, everything falls back to the single
  adaptive LUT.

## Subtle looks (recipe LUTs)

Eight built-in looks (Quiet Teal, Low Light, Warm Matte, Soft Gold, Fern Fade, Rose Fade, Cold Morning, Quiet
Mono) aren't taken from a photo. Each is a short recipe in `src/recipes.ts`, built into a LUT by
`src/engine/recipe.ts` and used as-is, like an imported `.cube`: no adaptive matching, so a dark webcam frame
is never stretched towards a reference's brightness. The recipe is the one measured from the Subtle Classic
LUT, in OKLab: a lifted, tinted black with the darkest tones squeezed into a near-flat floor (hides
low-light noise), a steeper curve through face tones and a soft white, a teal-to-cream cast by lightness, hue
moves that make skin richer and fade purples, and a soft chroma knee. Thumbnails: `npx tsx scripts/make-recipes.ts`.
