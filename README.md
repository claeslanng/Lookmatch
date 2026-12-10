# Lookmatch

Match any image aesthetic to your own photos and live camera. Everything runs on the device.

> **Status:** stages 1–2 of 5 are done: the analysis and LUT engine, and **Match mode**. Next come
> the Looks library, Capture mode, then the PWA and polish. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173, also reachable from a phone on the same Wi-Fi
```

Match mode: pick a reference and one or more photos (or tap a sample), then adjust:

- **Intensity** (0–100, default 75), plus **Fine-tune**: Color, Tone/Contrast, Saturation, Grain, Vignette, Glow
- **Adapt to my photo** (on by default), with automatic **exposure match** (or a manual 0–100)
- **Protect skin tones**: on/off, plus a strength slider
- **A/B** toggle (look ⇄ original), **press and hold** for a quick peek, **split view** (drag to compare)
- **Export** at full resolution (JPEG/PNG). On a phone this opens the share sheet, so “Save Image” puts it in Photos.
  With several photos you can export them all (a zip on desktop).
- Desktop shortcuts: hold <kbd>Space</kbd> for the original, <kbd>B</kbd> A/B, <kbd>S</kbd> split,
  <kbd>1</kbd>–<kbd>4</kbd> sample looks, <kbd>E</kbd> export. Drop images on the left half of the window
  for the reference, or on the right half for your photos.

![Match mode on desktop](docs/images/stage2-desktop.jpg)
![Match mode on iPhone, and the fine-tune sheet](docs/images/stage2-iphone.jpg)

## Development

```bash
npm test           # engine unit tests (Vitest, runs in Node)
npm run test:e2e   # end-to-end tests (Playwright; desktop and iPhone viewports)
npm run typecheck
npm run samples    # regenerate the sample images in public/samples
npx tsx scripts/preview-transfer.ts out.jpg   # contact sheet of the engine's output
```

![Engine output: references (top), day photo matched (middle), night photo matched with auto exposure (bottom)](docs/images/stage1-transfer.jpg)

*Top: the four sample references. Middle: a neutral day photo matched to each. Bottom: a night photo
matched with automatic exposure, so it keeps its night key but takes on the grade. LUT only; grain,
vignette and bloom are separate shader passes that arrive in stage 2.*

A full README (deploying to Vercel or Netlify, installing on iPhone) comes with stage 5.
