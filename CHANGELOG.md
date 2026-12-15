# Changelog

All notable changes to Lookmatch. Live at [lookmatch-seven.vercel.app](https://lookmatch-seven.vercel.app).

## Unreleased

- New README with fresh screenshots, a user guide in `docs/GUIDE.md`, and the MIT License.

## 1.1.0 (2026-12-15)

### Added
- Eight new **Subtle** looks at the front of Classics: Quiet Teal, Low Light, Warm Matte, Soft Gold, Fern Fade,
  Rose Fade, Cold Morning and Quiet Mono. Soft film grades with lifted blacks, applied as a fixed grade so dark
  camera frames aren't stretched (#14).
- Camera cleans the blotchy colour noise out of the shadows in low light, in the preview and the shot alike (#13).

### Changed
- Camera's shutter saves exactly the frame you see, graded the same way, instead of a separate still that
  could come out cooler and darker (#13).
- Smart regions are off in Camera, where live person detection lagged a moving subject and left a halo.
  Edit keeps them (#13).
- The Looks tab shows sharper, larger examples of every look on your photo (#12).
- On iPhone, the header sits lower so the status bar blur no longer smears it (#11).

### Fixed
- Black specks and blotches in dark areas with some imported `.cube` LUTs (#15).
- Less banding in smooth dark gradients (#13).

## 1.0.0 (2026-12-14)

The first release: copy the look of any image onto your own photos and your live camera, on your device,
offline, and installable on iPhone from Safari.

- **Edit**, **Camera** and **Looks** tabs, with every look previewed on your own photo
- About 60 built-in looks in categories, favourites, and **Copy from an image**
- Smart regions (on-device person detection), `.cube` LUT import and export
- Built up over #2 to #10: faster camera, look previews and families, real sample photos, better dark photos,
  the phone redesign, Night & neon and Classics categories, and an updated README
