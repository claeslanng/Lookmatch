# Lookmatch

Match any image aesthetic to your own photos and live camera. Everything runs on the device.

> **Status:** stages 1–4 of 5 are done: the analysis and LUT engine, **Match mode**, the **Looks library**
> and **Capture mode**. Next come the PWA and polish. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173, also reachable from a phone on the same Wi-Fi
npm run dev:https  # the same over HTTPS: needed for the camera when you open it from a phone
```

**Testing the camera on a phone.** Browsers only allow the camera on `https://` (or on `localhost`), so
from a phone use `npm run dev:https` and open the `https://…` Network address it prints. The certificate is
self-signed, so the browser warns once: on iPhone tap **Show Details › visit this website**. Or deploy it
(Vercel and Netlify serve HTTPS) and open that address.

Framing doesn't count as part of a look: black letterbox/pillarbox bars, white frames and flat margins
around a reference are ignored when it's analysed, and bars in your own photos are left as they are.

Match mode: pick a reference and one or more photos (or tap a sample), then adjust:

- **Intensity** (0–100, default 75), plus **Fine-tune**: Color, Tone/Contrast, Saturation, Grain, Vignette, Glow
- **Adapt to my photo** (on by default), with automatic **exposure match** (or a manual 0–100)
- **Protect skin tones**: on/off, plus a strength slider
- **A/B** toggle (look ⇄ original), **press and hold** for a quick peek, **split view** (drag to compare)
- **Export** at full resolution (JPEG/PNG). On a phone this opens the share sheet, so “Save Image” puts it in Photos.
  With several photos you can export them all (a zip on desktop).
- **Save look**: stores the reference's analysis, a portable LUT, a thumbnail, its palette and your current
  settings on this device (IndexedDB). If you change the settings later, the button becomes **Update look**.
- Desktop shortcuts (Match): hold <kbd>Space</kbd> for the original, <kbd>B</kbd> A/B, <kbd>S</kbd> split,
  <kbd>1</kbd>–<kbd>9</kbd> saved looks (or the samples while you have none), <kbd>E</kbd> export. Drop images on the left half of the window
  for the reference, or on the right half for your photos.

**Capture** is the live camera with the look applied:

- tap **Start camera** the first time (iOS needs a tap); after that it starts by itself
- pick a look from the carousel (your saved looks, then the samples), and set **Intensity** over the camera view
- the look keeps adapting to what the camera sees, about once a second, with a smooth cross-fade, so it
  stays balanced from daylight to a dark room (turn off **Adapt to my photo** in Match for a fixed look)
- **A/B** shows the original instantly; press and hold the picture for a quick peek. The shutter saves what's
  showing, and **Also save the original** (the layered-squares button) saves both
- **Shutter**: on iPhone it saves the camera frame (about 1920×1440). Chrome on Android and desktop give the
  camera's full photo resolution. **HI RES** opens the phone's own camera app instead: you get its
  full-resolution photo (Night mode included), and the look is applied to it, adapted to that photo
- tap to focus where the browser supports it (Chrome on Android); grid overlay; front/back switch
- desktop: <kbd>Enter</kbd> takes a photo

The **Looks** tab is your library:

- tap a look to open it in Match, with its saved settings
- drag the handle to reorder; rename, delete (with undo) or **Export .cube** from the ⋯ menu
- **Import .cube** brings in 3D LUTs from Lightroom, Premiere, DaVinci Resolve or Final Cut. Any size works;
  they're resampled to 33³. An imported LUT is applied as-is, so the adaptive and skin options don't apply to it.
- an exported `.cube` contains the colour grade only. Grain, vignette and glow are separate effects that a LUT
  can't express. It uses the portable version of the look, built with your skin-protection setting.

![Match mode on desktop](docs/images/stage2-desktop.jpg)
![Match mode on iPhone, and the fine-tune sheet](docs/images/stage2-iphone.jpg)

## Development

```bash
npm test           # engine unit tests (Vitest, runs in Node)
npm run test:e2e   # end-to-end tests (Playwright; desktop and iPhone viewports, simulated camera)
npm run typecheck
npm run samples    # regenerate the sample images in public/samples
npx tsx scripts/preview-transfer.ts out.jpg   # contact sheet of the engine's output
```

![Engine output: references (top), day photo matched (middle), night photo matched with auto exposure (bottom)](docs/images/stage1-transfer.jpg)

*Top: the four sample references. Middle: a neutral day photo matched to each. Bottom: a night photo
matched with automatic exposure, so it keeps its night key but takes on the grade. LUT only; grain,
vignette and bloom are separate shader passes that arrive in stage 2.*

A full README (deploying to Vercel or Netlify, installing on iPhone) comes with stage 5.
