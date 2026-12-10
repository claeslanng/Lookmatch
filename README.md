# Lookmatch

Match any image aesthetic to your own photos and live camera. Everything runs on the device.

> **Status:** stage 1 of 5 (the analysis and LUT engine) is done. Match mode, the Looks library,
> Capture mode and the PWA come next. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the plan.

## Development

```bash
npm install
npm test           # engine unit tests (Vitest, runs in Node)
npm run typecheck
npm run samples    # regenerate the sample images in public/samples
npx tsx scripts/preview-transfer.ts out.jpg   # contact sheet of the engine's output
```

![Engine output: references (top), day photo matched (middle), night photo matched with auto exposure (bottom)](docs/images/stage1-transfer.jpg)

*Top: the four sample references. Middle: a neutral day photo matched to each. Bottom: a night photo
matched with automatic exposure, so it keeps its night key but takes on the grade. LUT only; grain,
vignette and bloom are separate shader passes that arrive in stage 2.*

A full README (deploying to Vercel or Netlify, installing on iPhone) comes with stage 5.
