# Lookmatch

Copy the look of any image (a film still, a post, a painting, a screenshot) onto your own photos and
your live camera. Everything runs on your device: no uploads, no accounts, and it works offline once
installed. How it works: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). What changed: [`CHANGELOG.md`](CHANGELOG.md).

**Try it:** [lookmatch-seven.vercel.app](https://lookmatch-seven.vercel.app) (open it in any browser on your smartphone and
add it to the Home Screen to use it as an app).

- **Edit**: pick your photo, try every look on it, adjust, export at full resolution (or a batch)
- **Camera**: the live camera with any look applied (swipe to change look), then shoot with it
- **Looks**: your saved looks, favourites and every built-in look, with `.cube` LUT export and import for
  Lightroom, Premiere, Resolve and Final Cut

On a phone the three tabs sit in a bottom bar. Every look (your own, about 70 built-in presets and the
sample looks) is in one picker, previewed on your own photo and sorted into categories: Classics, Warm,
Cool & moody, Night & neon, Nature, Soft & bright and Black & white. Star a look to keep it at the front.
A new photo starts with the look you used last, and every built-in look starts at 75% strength.

At the front of Classics are eight **Subtle** looks (Quiet Teal, Low Light, Warm Matte, Soft Gold, Fern
Fade, Rose Fade, Cold Morning and Quiet Mono): soft film grades with lifted blacks and gentle highlights.
They're applied as a fixed grade, like an imported `.cube`, so a dark camera frame is never pushed
brighter to match a reference.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173, also reachable from a phone on the same Wi-Fi
npm run dev:https  # the same over HTTPS: needed for the camera when you open it from a phone
```

**Testing the camera on a phone.** Browsers only allow the camera on `https://` (or on `localhost`), so
from a phone use `npm run dev:https` and open the `https://…` Network address it prints. The certificate is
self-signed, so the browser warns once: on iPhone tap **Show Details › visit this website**. Or deploy it
(Vercel and Netlify serve HTTPS) and open that address.

## Deploy

It's a static site (the `dist` folder after `npm run build`), so any static host works. Both configs
are included, with the caching headers the offline mode needs (the service worker must never be cached).

**Vercel:** push the repo to GitHub, then at [vercel.com/new](https://vercel.com/new) import it. It
picks up `vercel.json`; no settings to change. Or from the terminal: `npx vercel --prod`.

**Netlify:** at [app.netlify.com](https://app.netlify.com) choose *Add new site › Import an existing
project* and pick the repo. It picks up `netlify.toml`. Or: `npx netlify deploy --build --prod`.

Both give you an `https://` address, which the camera and installing need.

## Install on iPhone

1. Open the deployed `https://` address in **Safari**. (Chrome on iPhone can add to the Home Screen too
   from iOS 16.4, through its Share menu, but Safari is the reliable route.)
2. Tap **Share** (the square with the arrow), then **Add to Home Screen**, then **Add**.
3. Open **Lookmatch** from the Home Screen. It runs full screen, with its own icon and launch screen, and
   works offline: everything, samples included, is stored on the phone after the first visit.
4. In Camera, tap **Start camera** and allow access. The installed app may ask for the camera again,
   separately from Safari.

On Android and desktop, Chrome and Edge show an **Install** button (in the top bar on desktop, and on the
Looks tab).

**Updates:** a new version is applied by itself when no photo is open. While you're editing, the app shows
*A new version of Lookmatch is ready* instead; tap **Reload**, so an update never interrupts an edit.

**Your looks live on the device** (IndexedDB), not in an account. iOS can clear storage of websites
you haven't used for a few weeks; installing to the Home Screen protects against that, and
**Export .cube** is a backup that any editor can open.

## Using it

Framing doesn't count as part of a look: black letterbox/pillarbox bars, white frames and flat margins
around a reference are ignored when it's analysed, and bars in your own photos are left as they are.

**Edit**: pick one or more photos, then pick a look (or copy one from any image) and adjust:

- **Look picker**: every look is previewed *on your photo*, so you can see what each one does before tapping
  it. The chosen look stays centred in the strip, and its category chip is outlined. **Category** chips
  (Classics, Warm, Cool & moody, Night & neon, Nature, Soft & bright, Black & white, plus Favourites and Saved)
  narrow the list; a saved look's category is worked out from its colours and tones, so nothing needs tagging.
  Tap the ★ on a look to make it a favourite. **Copy from an image** turns any picture into a look
- **Start over**: tap your photo's thumbnail at the top left to add photos, remove one, or start over
- **Match the others to this photo** (with several photos): the active photo becomes the reference, to make a
  set consistent, for example a shoot where one picture is already edited the way you want
- **Strength** (0–100, default 75), plus **Fine-tune**: Color, Tone/Contrast, Saturation, Grain, Vignette, Glow
- **Adapt to my photo** (on by default), with automatic **exposure match** (or a manual 0–100)
- **Protect skin tones**: on/off, plus a strength slider
- **Smart regions** (on by default, with *Adapt to my photo*): when both pictures have a person in them, a
  small on-device AI model (MediaPipe selfie segmentation) separates the person from the background. The
  background takes on the reference's backdrop (a white wall can become a dark studio backdrop), while
  you keep your own skin and clothes, graded with the reference's light. The model (about 16 MB, plus the
  runtime) downloads the first time it's needed and is then cached for offline use. Nothing is uploaded.
- **A/B** toggle (look ⇄ original), **press and hold** for a quick peek, **split view** (drag to compare)
- **Export** at full resolution (JPEG/PNG). On a phone this opens the share sheet, so “Save Image” puts it in Photos.
  With several photos you can export them all (a zip on desktop).
- **Save look**: stores the reference's analysis, a portable LUT, a thumbnail, its palette and your current
  settings on this device (IndexedDB). If you change the settings later, the button becomes **Update look**.
- Desktop shortcuts (Edit): hold <kbd>Space</kbd> for the original, <kbd>B</kbd> A/B, <kbd>S</kbd> split,
  <kbd>1</kbd>–<kbd>9</kbd> saved looks (or the samples while you have none), <kbd>E</kbd> export. Drop images on the left half of the window
  for the reference, or on the right half for your photos.

**Camera** is the live camera with the look applied:

- tap **Start camera** the first time (iOS needs a tap); after that it starts by itself
- pick any look from the carousel (or swipe the picture to change look), and set the strength over the camera view
- the look keeps adapting to what the camera sees, about once a second, with a smooth cross-fade, so it
  stays balanced from daylight to a dark room (turn off **Adapt to my photo** in Edit for a fixed look)
- **Smart regions** are off in Camera: live person detection lagged behind a moving subject and left a
  halo around them, so the camera (and its HD photo) uses the whole-frame look. Edit still has them
- **A/B** shows the original instantly; press and hold the picture for a quick peek. The shutter saves what's
  showing (B saves the camera frame untouched: no vignette, grain or glow), and **Also save the original** (the layered-squares button) saves both
- **Shutter**: saves exactly the frame you see, graded the same way (about 1920×1440 on a phone). In dim light the
  camera's blotchy colour noise is cleaned from the shadows before the look is applied, in the preview and the shot alike. **HD** opens the phone's own camera app instead: you get its
  full-resolution photo (Night mode included), and the look is applied to it, adapted to that photo
- tap to focus where the browser supports it (Chrome on Android); grid overlay; front/back switch
- desktop: <kbd>Enter</kbd> takes a photo

The **Looks** tab is your library:

- tap a look to open it in Edit, with its saved settings; favourites are listed first
- looks you copy from an image or import are saved under **Mine**, and can be deleted again
- tap **Edit** to reorder or delete, and drag the handle to reorder; rename, delete (with undo) or **Export .cube** from the ⋯ menu
- the gallery shows a sharp, larger example of every look on your own photo
- **Import .cube** brings in 3D LUTs from Lightroom, Premiere, DaVinci Resolve or Final Cut. Any size works;
  they're resampled to 33³. An imported LUT is applied as-is, so the adaptive and skin options don't apply to it.
  LUTs that go below black in the shadows are handled safely (no black specks in dark areas).
- an exported `.cube` contains the colour grade only. Grain, vignette and glow are separate effects that a LUT
  can't express. It uses the portable version of the look, built with your skin-protection setting.

<img src="docs/images/edit-iphone.jpg" alt="Edit on iPhone: the Orange & Teal look, category chips and the look strip" width="300"> <img src="docs/images/edit-desktop.jpg" alt="Edit on desktop" width="520">

## Development

```bash
npm test           # engine unit tests (Vitest, runs in Node)
npm run test:e2e   # end-to-end tests (Playwright; desktop and iPhone viewports, simulated camera)
npm run typecheck
npm run samples    # regenerate the sample images in public/samples
npm run icons      # regenerate the app icons and iOS launch screens in public/
npx tsx scripts/preview-transfer.ts out.jpg   # contact sheet of the engine's output
```

![Engine output: references (top), day photo matched (middle), night photo matched with auto exposure (bottom)](docs/images/stage1-transfer.jpg)

*Top: the four sample references. Middle: a neutral day photo matched to each. Bottom: a night photo
matched with automatic exposure, so it keeps its night key but takes on the grade. LUT only; grain,
vignette and glow are separate shader passes on top.*

## Browser support and limits

- **Needs WebGL2:** Safari 15+ (iOS 15+), Chrome, Edge, Firefox. Exports are capped at the GPU's largest
  texture (usually 16384 px on recent phones), with a note when an image is scaled down.
- **HEIC** opens natively in Safari. Other browsers use a bundled decoder, which is slower.
- **iPhone live shots** come from the video stream (about 1920×1440); use **HD** for full resolution.
  Every iPhone browser uses Safari's engine, so Chrome there doesn't change this.
- **Tap to focus** only where the browser exposes it (Chrome on Android). iPhone keeps continuous autofocus.
- Frame rate in Camera depends on the device; it's built for 30 fps on a recent iPhone.

## Privacy

Images never leave the device: analysis runs in a Web Worker, grading in WebGL, person segmentation
in the browser (MediaPipe, served from this app's own origin), and nothing is sent anywhere. There are no analytics. The only network requests are for the app's own files, and after the
first visit those come from the offline cache.
