import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Renderer } from '../../gl/Renderer';
import { deliver, isTouchDevice } from '../../io/export';
import { ACCEPT } from '../../io/decode';
import { renderParams } from '../../state/actions';
import { applyItem, defaultItem, isCurrent, useCatalog, type CatalogItem } from '../../state/catalog';
import { get, set, toast, useStore } from '../../state/store';
import { Slider } from '../../ui/Slider';
import { IconFlip, IconLayers, Spinner, IconCamera } from '../../ui/icons';
import { ABButton } from '../controls/CompareButtons';
import { LookThumb } from '../library/LookThumb';
import { Camera, cameraWasAllowed, type CameraState } from './camera';
import { LiveLut, wantsRegions } from './liveLut';
import { LiveMask } from './liveMask';
import { gradeNativePhoto, nativeOriginal, shootLive, shootOriginal, type Shot } from './shoot';

const PREF = 'lookmatch.capture';
type Prefs = { grid: boolean; saveOriginal: boolean };
const loadPrefs = (): Prefs => ({ grid: false, saveOriginal: false, ...JSON.parse(localStorage.getItem(PREF) ?? '{}') });

const e2e = typeof location !== 'undefined' && location.search.includes('e2e');

/** Capture mode: the live camera with the look applied, shutter, and a look carousel. */
export function CaptureView() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cam = useRef<Camera | null>(null);
  const renderer = useRef<Renderer | null>(null);
  const live = useRef<LiveLut | null>(null);
  const liveMask = useRef<LiveMask | null>(null);
  const busyShooting = useRef(false);
  const [state, setState] = useState<CameraState>({ status: 'idle', facing: 'environment', canFocus: false, canSwitch: false });
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [vid, setVid] = useState({ w: 0, h: 0 });
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [shooting, setShooting] = useState<false | 'live' | 'native'>(false);
  const [flash, setFlash] = useState(0);
  const [lastShot, setLastShot] = useState<Shot | null>(null);
  const [focus, setFocus] = useState<{ x: number; y: number; id: number } | null>(null);
  const [glError, setGlError] = useState<string | null>(null);
  const nativeInput = useRef<HTMLInputElement>(null);
  const showingOriginal = useStore((s) => s.bypass || s.holding);
  const reference = useStore((s) => s.reference);
  const params = useStore((s) => s.params);
  const intensity = useStore((s) => s.params.intensity);
  const catalog = useCatalog();

  // The camera is useful from the first visit: with no look chosen yet, start with the default one.
  useEffect(() => {
    if (!get().reference && !get().referenceBusy) void applyItem(defaultItem(get().looks));
  }, []);

  const updatePrefs = (p: Partial<Prefs>) =>
    setPrefs((old) => {
      const next = { ...old, ...p };
      localStorage.setItem(PREF, JSON.stringify(next));
      return next;
    });

  // Set up camera + renderer; start straight away if the camera was allowed before
  // (first time: wait for a tap, which iOS needs).
  useEffect(() => {
    const c = new Camera();
    cam.current = c;
    c.onChange = (s) => {
      setState(s);
      if (s.status === 'live') setVid({ w: c.video.videoWidth, h: c.video.videoHeight });
    };
    try {
      const r = new Renderer(canvasRef.current!);
      renderer.current = r;
      live.current = new LiveLut(r);
      liveMask.current = new LiveMask(r);
      if (e2e) Object.assign(window, { __captureRenderer: r, __liveMask: liveMask.current });
    } catch (e) {
      setGlError(e instanceof Error ? e.message : String(e));
    }
    if (cameraWasAllowed()) void c.start();
    const onVis = () => {
      if (document.hidden) c.stop();
      else if (cameraWasAllowed()) void c.start();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      c.onChange = undefined;
      c.dispose();
      liveMask.current?.dispose();
      set({ holding: false });
    };
  }, []);

  // Size the area.
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Frame loop: upload the video frame, render with the live LUT.
  useEffect(() => {
    if (state.status !== 'live') return;
    const c = cam.current!;
    const v = c.video;
    let stop = false;
    let handle = 0;
    let frames = 0;
    let t0 = performance.now();
    const hasRVFC = 'requestVideoFrameCallback' in v;
    const loop = () => {
      if (stop) return;
      const r = renderer.current;
      if (r && !busyShooting.current && v.videoWidth) {
        if (v.videoWidth !== vid.w || v.videoHeight !== vid.h) setVid({ w: v.videoWidth, h: v.videoHeight });
        const now = performance.now();
        live.current?.tick(now);
        r.setSource(v, v.videoWidth, v.videoHeight);
        const s = get();
        // Person detection only matters while the look is on screen.
        liveMask.current?.frame(v, now, s.params.intensity > 0 && !s.bypass && !s.holding);
        // Intensity 0 shows the camera exactly as it is: no LUT, grain, vignette or glow.
        const original = s.bypass || s.holding || s.params.intensity === 0;
        r.render(renderParams(s.params, { content: [0, 0, 1, 1], split: null, seed: (now % 9973) / 9973, bypass: original }));
        frames++;
        if (now - t0 > 1000) {
          if (e2e) Object.assign(window, { __captureFps: (frames * 1000) / (now - t0) });
          frames = 0;
          t0 = now;
        }
      }
      handle = hasRVFC ? v.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    };
    loop();
    return () => {
      stop = true;
      if (hasRVFC) v.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [state.status, vid.w, vid.h]);

  // Keep the live LUT current: look/params changes right away, scene changes about once a second.
  useEffect(() => {
    if (state.status !== 'live') return;
    const tick = () => {
      const s = get();
      const ref = s.reference;
      const m = liveMask.current;
      m?.setEnabled(wantsRegions(ref?.analysis, s.params));
      void live.current?.update(cam.current!.video, ref ? { id: ref.id, analysis: ref.analysis, fixedLut: ref.fixedLut } : null, s.params, m?.current ?? null);
    };
    tick();
    const id = setInterval(tick, 900);
    return () => clearInterval(id);
  }, [state.status, reference?.id, reference?.analysis?.regions, params.adaptive, params.skinProtect, params.skinStrength, params.exposureMatch, params.regions]);

  useEffect(() => {
    live.current?.reset();
    liveMask.current?.clear();
  }, [state.facing]);

  // Canvas fit: whole frame visible (like the phone's camera), at device pixels.
  const fit = (() => {
    if (!vid.w || !box.w || !box.h) return null;
    const ar = vid.w / vid.h;
    let w = box.w, h = box.w / ar;
    if (h > box.h) { h = box.h; w = h * ar; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.min(vid.w, Math.round(w * dpr));
    return { cssW: Math.floor(w), cssH: Math.floor(h), pw, ph: Math.max(1, Math.round(pw / ar)) };
  })();

  const mirrored = state.facing === 'user';

  // ---- Shutter ----
  const afterShot = async (shot: Shot) => {
    setLastShot(shot);
    if (e2e) Object.assign(window, { __lastShot: shot });
    if (!isTouchDevice()) {
      await deliver(shot.files);
      return;
    }
    // The share sheet needs a fresh tap; rendering may have outlived the shutter tap.
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (activation && !activation.isActive) toast('Shot ready', { label: 'Save', run: () => void deliver(shot.files) });
    else await deliver(shot.files);
  };

  const shoot = async () => {
    const c = cam.current, r = renderer.current, l = live.current;
    if (!c || !r || !l || state.status !== 'live' || busyShooting.current) return;
    busyShooting.current = true;
    setShooting('live');
    setFlash((n) => n + 1);
    try {
      const s = get();
      // Shutter saves what you see: the look, or the untouched camera image at intensity 0 or when B is showing.
      const mask = liveMask.current?.current;
      const regions = l.bgTarget && mask ? { background: l.bgTarget, mask } : null;
      const shot = s.bypass || s.params.intensity === 0
        ? await shootOriginal(c.video, c.track)
        : await shootLive(r, c.video, c.track, l.target, renderParams(s.params, { bypass: false }), prefs.saveOriginal, regions);
      await afterShot(shot);
    } catch (e) {
      toast(`Couldn't take the photo: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busyShooting.current = false;
      setShooting(false);
    }
  };

  const onNativePhoto = async (file: File | undefined) => {
    const r = renderer.current, l = live.current;
    if (!file || !r || !l) return;
    busyShooting.current = true;
    setShooting('native');
    try {
      const s = get();
      const shot = s.params.intensity === 0
        ? await nativeOriginal(file)
        : await gradeNativePhoto(r, file, l.target, renderParams(s.params), prefs.saveOriginal);
      await afterShot(shot);
    } catch (e) {
      toast(`Couldn't open that photo: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busyShooting.current = false;
      setShooting(false);
      if (nativeInput.current) nativeInput.current.value = '';
    }
  };

  // Enter = shutter (desktop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        void shoot();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- Touch on the preview: tap = focus (where supported), press and hold = original ----
  const press = useRef<{ t: ReturnType<typeof setTimeout>; held: boolean; x: number; y: number } | null>(null);
  const step = (dir: 1 | -1) => {
    const i = catalog.findIndex((c) => isCurrent(c, get().reference));
    const next = catalog[(i + dir + catalog.length) % catalog.length];
    if (next) void applyItem(next);
  };
  const onMovePreview = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = press.current;
    if (!p || p.held) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    // Swipe left or right to change look (cancels the hold-for-original and tap-to-focus).
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      clearTimeout(p.t);
      press.current = null;
      step(dx < 0 ? 1 : -1);
    }
  };
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = { held: false, x: e.clientX, y: e.clientY, t: setTimeout(() => { p.held = true; set({ holding: true }); }, 220) };
    press.current = p;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    clearTimeout(p.t);
    if (p.held) return set({ holding: false });
    if (!state.canFocus) return;
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    let x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (mirrored) x = 1 - x;
    void cam.current?.focusAt(x, y);
    setFocus({ x: e.clientX - rect.left, y: e.clientY - rect.top, id: Date.now() });
  };
  const onCancel = () => {
    if (press.current) clearTimeout(press.current.t);
    press.current = null;
    set({ holding: false });
  };

  const live_ = state.status === 'live';

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-black" data-testid="capture-view">
      <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute inset-0 grid justify-items-center items-center">
          <div className="relative" style={fit ? { width: fit.cssW, height: fit.cssH } : { width: 0, height: 0 }}>
            <canvas
              ref={canvasRef}
              width={fit?.pw ?? 1}
              height={fit?.ph ?? 1}
              data-testid="capture-canvas"
              onPointerDown={onDown}
              onPointerMove={onMovePreview}
              onPointerUp={onUp}
              onPointerCancel={onCancel}
              onContextMenu={(e) => e.preventDefault()}
              className="block size-full touch-none select-none"
              style={{ transform: mirrored ? 'scaleX(-1)' : undefined, WebkitTouchCallout: 'none' }}
            />
            {prefs.grid && live_ && (
              <div className="pointer-events-none absolute inset-0" data-testid="grid-overlay">
                {[1, 2].map((i) => (
                  <div key={'v' + i} className="absolute inset-y-0 w-px bg-white/35" style={{ left: `${(i * 100) / 3}%` }} />
                ))}
                {[1, 2].map((i) => (
                  <div key={'h' + i} className="absolute inset-x-0 h-px bg-white/35" style={{ top: `${(i * 100) / 3}%` }} />
                ))}
              </div>
            )}
            {focus && (
              <div key={focus.id} className="pointer-events-none absolute size-16 -translate-x-1/2 -translate-y-1/2 rounded-md border border-accent animate-focus"
                style={{ left: focus.x, top: focus.y }} />
            )}
            {flash > 0 && <div key={flash} className="pointer-events-none absolute inset-0 bg-white animate-flash" />}
            {live_ && reference && !showingOriginal && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center gap-1.5" data-testid="capture-look-name">
                <span key={reference.id} className="animate-fade-in rounded-full bg-black/55 px-3.5 py-1.5 text-[14px] font-semibold backdrop-blur-md">{reference.name}</span>
                <span className="text-[11px] text-white/85 [text-shadow:0_1px_4px_#000]">Swipe to change look · hold for original</span>
              </div>
            )}
            {live_ && showingOriginal && (
              <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-[12px] font-medium backdrop-blur-md">Original</div>
            )}
          </div>
        </div>

        {!live_ && <CameraGate state={state} glError={glError} onStart={() => void cam.current?.start()} />}

        {/* Top controls */}
        {live_ && (
          <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3">
            <div className="flex gap-2">
              <RoundToggle on={prefs.grid} onClick={() => updatePrefs({ grid: !prefs.grid })} label="Grid" testId="grid-toggle">
                <GridGlyph />
              </RoundToggle>
              <RoundToggle on={prefs.saveOriginal} onClick={() => updatePrefs({ saveOriginal: !prefs.saveOriginal })} label="Also save the original" testId="save-original-toggle">
                <IconLayers width={19} height={19} />
              </RoundToggle>
            </div>
            <div className="flex gap-2">
              <ABButton />
              {state.canSwitch && (
                <button onClick={() => void cam.current?.switchFacing()} aria-label="Switch camera" data-testid="flip-camera"
                  className="grid size-11 place-items-center rounded-full border border-white/15 bg-black/45 backdrop-blur-md active:scale-95 transition-transform">
                  <IconFlip width={20} height={20} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="pb-safe shrink-0 bg-black">
        <div className="mx-auto w-full max-w-xl px-4 pt-3">
          <div className={`flex items-center gap-3 transition-opacity ${reference ? '' : 'pointer-events-none opacity-40'}`}>
            <span className="w-16 shrink-0 text-[12px] text-white/65">Strength</span>
            <div className="min-w-0 flex-1">
              <Slider label="Strength" value={intensity} defaultValue={75} onChange={(x) => set((s) => ({ params: { ...s.params, intensity: x } }))}
                showLabel={false} testId="capture-intensity" />
            </div>
            <span className="w-8 text-right text-[13px] tabular-nums text-white/80" data-testid="capture-intensity-value">{intensity}</span>
          </div>
          <LookCarousel />
          <div className="flex items-center justify-between pb-3 pt-1">
            <button
              onClick={() => lastShot && void deliver(lastShot.files)}
              disabled={!lastShot}
              aria-label="Save the last shot again"
              data-testid="last-shot"
              className="size-12 overflow-hidden rounded-lg border border-white/15 bg-white/5 disabled:opacity-30"
            >
              {lastShot?.thumbUrl && <img src={lastShot.thumbUrl} alt="" className="size-full object-cover" />}
            </button>
            <button
              onClick={() => void shoot()}
              disabled={!live_ || !!shooting}
              aria-label="Take photo"
              data-testid="shutter"
              className="grid size-[76px] place-items-center rounded-full border-[3px] border-white disabled:opacity-40 active:scale-95 transition-transform"
            >
              <span className="grid size-[60px] place-items-center rounded-full bg-white text-black">{shooting === 'live' && <Spinner />}</span>
            </button>
            <button
              onClick={() => nativeInput.current?.click()}
              disabled={!!shooting}
              aria-label="HD: shoot with the phone's own camera at full resolution"
              title="HD: take the photo with your phone's own camera at full resolution, then apply the look"
              data-testid="hires"
              className="flex size-12 flex-col items-center justify-center rounded-full border border-white/15 bg-white/5 text-[10px] font-semibold leading-none tracking-wide disabled:opacity-40"
            >
              {shooting === 'native' ? <Spinner /> : <span className="text-[12px] font-bold">HD</span>}
            </button>
            <input ref={nativeInput} type="file" accept={ACCEPT} capture="environment" className="hidden" data-testid="hires-input"
              onChange={(e) => void onNativePhoto(e.target.files?.[0])} />
          </div>
        </div>
      </div>
    </div>
  );
}

function CameraGate({ state, glError, onStart }: { state: CameraState; glError: string | null; onStart: () => void }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-8 text-center animate-fade-in" data-testid="camera-gate">
      <div className="max-w-xs">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-white/8"><IconCamera width={26} height={26} /></div>
        {glError ? (
          <p className="text-sm text-white/70">{glError}</p>
        ) : state.status === 'starting' ? (
          <p className="flex items-center justify-center gap-2 text-sm text-white/70"><Spinner /> Starting camera…</p>
        ) : (
          <>
            <p className="mb-5 text-sm text-white/65">{state.error ?? 'See your look live through the camera, then shoot with it applied.'}</p>
            <button onClick={onStart} data-testid="start-camera" className="h-12 rounded-full bg-white px-6 text-[15px] font-semibold text-black active:scale-[0.98] transition-transform">
              {state.error ? 'Try again' : 'Start camera'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function RoundToggle({ on, onClick, label, testId, children }: { on: boolean; onClick: () => void; label: string; testId: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} aria-label={label} title={label} data-testid={testId}
      className={`grid size-11 place-items-center rounded-full border backdrop-blur-md transition-colors duration-200 ${on ? 'border-white bg-white text-black' : 'border-white/15 bg-black/45 text-white'}`}>
      {children}
    </button>
  );
}

const GridGlyph = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
    <rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" />
  </svg>
);

/** Every look (saved first, then the built-in ones); tap to switch, or swipe on the preview. */
function LookCarousel() {
  const items = useCatalog();
  const ref = useStore((s) => s.reference);
  const strip = useRef<HTMLDivElement>(null);
  const current = items.findIndex((i) => isCurrent(i, ref));
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [current]);
  const testId = (i: CatalogItem) => (i.look ? 'carousel-look' : i.preset ? `carousel-preset-${i.preset.id}` : `carousel-sample-${i.key}`);
  return (
    <div ref={strip} className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 py-3 [scrollbar-width:none]" data-testid="look-carousel">
      {items.map((it) => {
        const on = isCurrent(it, ref);
        return (
          <button key={it.key} onClick={() => void applyItem(it)} className="flex w-16 shrink-0 snap-center flex-col items-center gap-1" data-testid={testId(it)} aria-pressed={on} title={it.title}>
            <span className={`relative size-14 overflow-hidden rounded-full border-2 transition-[border-color,transform] duration-200 active:scale-95 ${on ? 'border-accent' : 'border-transparent'}`}>
              {it.look ? <LookThumb look={it.look} className="size-full" /> : <img src={it.thumb} alt="" loading="lazy" className="size-full object-cover" />}
            </span>
            <span className={`h-[26px] w-full text-center text-[11px] leading-[13px] break-words ${on ? 'font-semibold text-white' : 'text-white/70'}`}>{it.name}</span>
          </button>
        );
      })}
    </div>
  );
}
