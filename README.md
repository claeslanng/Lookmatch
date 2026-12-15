<div align="center">

# Lookmatch

**Copy the look of any image onto your own photos and your live camera.**

A film still, a post, a painting, a screenshot: pick one, and Lookmatch grades your photos to match it.
Everything runs on your phone. No uploads, no account, and it works offline.

[**Open Lookmatch →**](https://lookmatch-seven.vercel.app)

[![Version](https://img.shields.io/github/package-json/v/claeslanng/lookmatch?color=f5c451&label=version)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-f5c451)](LICENSE)
![Works offline](https://img.shields.io/badge/works-offline-555)
![No account](https://img.shields.io/badge/no-account-555)

<img src="docs/images/phone-edit.jpg" alt="Edit: the Golden Film look on a portrait" width="200">&nbsp;
<img src="docs/images/phone-night.jpg" alt="Edit: the Neon Gel look on a night photo" width="200">&nbsp;
<img src="docs/images/phone-looks.jpg" alt="Looks: every built-in look, previewed on your photo" width="200">&nbsp;
<img src="docs/images/phone-camera.jpg" alt="Camera: the live camera with a look applied" width="200">

</div>

## What it does

- **Edit.** Pick a photo and see every look previewed *on your photo*. Tap one, set the strength, fine-tune
  colour, contrast, grain, vignette and glow, then export at full resolution. Several photos at once works too.
- **Camera.** The live camera with any look applied. Swipe to change look, and the shutter saves exactly what
  you see. In dim light it cleans up blotchy shadow noise first.
- **Looks.** About 70 built-in looks in seven categories (Classics, Warm, Cool & moody, Night & neon, Nature,
  Soft & bright, Black & white), plus your own. Star your favourites.
- **Copy from an image.** Turn any picture into a look of your own, saved on your device.
- **Works with your editor.** Import and export `.cube` LUTs for Lightroom, Premiere, DaVinci Resolve and Final Cut.
- **Private by design.** Your photos never leave the device. There are no analytics and no account.

## Get it on your phone

1. Open [lookmatch-seven.vercel.app](https://lookmatch-seven.vercel.app) in **Safari** on iPhone (or Chrome on Android).
2. Tap **Share**, then **Add to Home Screen**. On Android, tap **Install**.
3. Open **Lookmatch** from your Home Screen. It runs full screen and works offline from then on.

It also works in any desktop browser:

<img src="docs/images/desktop-edit.jpg" alt="Lookmatch on desktop: the Golden Hour look on a day portrait" width="820">

The [user guide](docs/GUIDE.md) covers every button, the camera, LUTs, browser support and privacy in detail.

## For developers

Lookmatch is a static web app (React, TypeScript, WebGL2, Vite) and an installable PWA. How the colour
engine works is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), and what changed in each version is in
[`CHANGELOG.md`](CHANGELOG.md).

### Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173, also reachable from a phone on the same Wi-Fi
npm run dev:https  # the same over HTTPS: needed for the camera when you open it from a phone
```

Browsers only allow the camera on `https://` (or `localhost`), so from a phone use `npm run dev:https` and open
the `https://…` Network address it prints. The certificate is self-signed, so the browser warns once: on iPhone
tap **Show Details › visit this website**.

### Tests and scripts

```bash
npm test           # engine unit tests (Vitest, runs in Node)
npm run test:e2e   # end-to-end tests (Playwright; desktop and iPhone viewports, simulated camera)
npm run typecheck
npm run samples    # regenerate the sample images in public/samples
npm run icons      # regenerate the app icons and iOS launch screens in public/
npx tsx scripts/preview-transfer.ts out.jpg   # contact sheet of the engine's output
```

### Deploy

It's a static site (the `dist` folder after `npm run build`), so any static host works. Configs for both
**Vercel** (`vercel.json`) and **Netlify** (`netlify.toml`) are included, with the caching headers the offline
mode needs. Import the repo at [vercel.com/new](https://vercel.com/new) or
[app.netlify.com](https://app.netlify.com), or run `npx vercel --prod`. Either gives you the `https://`
address that the camera and installing need.

### Project layout

| Folder | What's in it |
|---|---|
| `src/engine` | The colour engine: image analysis, look transfer, LUTs, skin protection, recipes |
| `src/gl` | WebGL2 renderer and shaders |
| `src/features` | The screens: editor, camera, looks library, install |
| `src/state`, `src/ui` | App state (zustand) and shared UI pieces |
| `src/workers`, `src/seg` | Background analysis and on-device person segmentation |
| `public` | Icons, launch screens, sample photos and the built-in looks |
| `scripts` | Generators for samples, icons and look thumbnails |
| `tests` | Engine unit tests and end-to-end tests |

## Credits and license

The sample photos are from [Unsplash](https://unsplash.com), used under the
[Unsplash License](https://unsplash.com/license); see [`public/samples/CREDITS.md`](public/samples/CREDITS.md).
The code is released under the [MIT License](LICENSE).
