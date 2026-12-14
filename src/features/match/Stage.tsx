import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Renderer } from '../../gl/Renderer';
import { renderParams } from '../../state/actions';
import { setRenderer } from '../../state/rendererRegistry';
import { activePhoto, get, set, toast, useStore } from '../../state/store';
import { Spinner } from '../../ui/icons';
import { EmptyState } from './EmptyState';
import { maskTexture } from '../../seg/segmenter';

/** The image area: WebGL canvas fitted to the photo, with compare interactions and overlays. */
export function Stage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [glError, setGlError] = useState<string | null>(null);
  const photo = useStore(activePhoto);
  const hasRef = useStore((s) => !!s.reference);
  const lut = useStore((s) => s.lut);
  const lutBusy = useStore((s) => s.lutBusy || s.referenceBusy);
  const showingOriginal = useStore((s) => s.bypass || s.holding);
  const split = useStore((s) => s.split);
  const ready = !!photo && hasRef && !!lut;

  // Create the renderer once.
  useEffect(() => {
    try {
      const r = new Renderer(canvasRef.current!);
      rendererRef.current = r;
      setRenderer(r);
      if (location.search.includes('e2e')) (window as unknown as { __renderer?: Renderer }).__renderer = r;
      r.onRestored = () => requestRender();
    } catch (e) {
      setGlError(e instanceof Error ? e.message : String(e));
    }
    return () => {
      setRenderer(null);
    };
  }, []);

  // Render scheduling: coalesce store changes into one frame.
  const frame = useRef(0);
  const requestRender = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const r = rendererRef.current;
      const s = get();
      // Hidden while Capture is open: don't spend the phone's GPU on a picture nobody sees.
      if (!r || !s.lut || !activePhoto(s) || s.mode !== 'match') return;
      r.render(renderParams(s.params));
    });
  };

  // Track the available area.
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit the canvas to the photo (contain), at device pixels, capped by the preview bitmap.
  const fit = (() => {
    if (!photo || !box.w || !box.h) return null;
    const ar = photo.preview.width / photo.preview.height;
    let w = box.w, h = box.w / ar;
    if (h > box.h) { h = box.h; w = h * ar; }
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const pw = Math.min(photo.preview.width, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(pw / ar));
    return { cssW: Math.floor(w), cssH: Math.floor(h), pw, ph };
  })();

  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !photo) return;
    r.setSource(photo.preview, photo.preview.width, photo.preview.height);
    requestRender();
  }, [photo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const regionLuts = useStore((s) => s.regionLuts);
  const mask = photo?.mask;
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !lut) return;
    r.setLut(lut);
    r.setRegions(regionLuts);
    requestRender();
  }, [lut, regionLuts]); // eslint-disable-line react-hooks/exhaustive-deps

  // Smart regions mask for the active photo.
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setMask(mask ? maskTexture(mask) : null);
    requestRender();
  }, [mask]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = canvasRef.current!;
    if (!fit) return;
    if (c.width !== fit.pw || c.height !== fit.ph) {
      c.width = fit.pw;
      c.height = fit.ph;
    }
    requestRender();
  }); // after every render (cheap; coalesced)

  // Params/compare state → re-render (bloom depends on the graded image).
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if (s.params !== prev.params) rendererRef.current?.invalidate();
        if (s.params !== prev.params || s.bypass !== prev.bypass || s.holding !== prev.holding || s.split !== prev.split || s.mode !== prev.mode) requestRender();
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (glError) toast(glError);
  }, [glError]);

  // Press-and-hold for the original; drag to move the split line when split view is on.
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const splitDrag = useRef<number | null>(null);
  const splitAt = (clientX: number) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    set({ split: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) });
  };
  const onDown = (e: PointerEvent) => {
    if (!ready) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (get().split !== null) {
      splitDrag.current = e.pointerId;
      splitAt(e.clientX);
      return;
    }
    holdTimer.current = setTimeout(() => set({ holding: true }), 140);
  };
  const onMove = (e: PointerEvent) => {
    if (splitDrag.current === e.pointerId) splitAt(e.clientX);
  };
  const onUp = () => {
    clearTimeout(holdTimer.current);
    splitDrag.current = null;
    if (get().holding) set({ holding: false });
  };

  return (
    <div ref={wrapRef} className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div
        className={`relative transition-opacity duration-300 ${ready ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        style={fit ? { width: fit.cssW, height: fit.cssH } : { width: 0, height: 0 }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        data-testid="stage"
      >
        <canvas ref={canvasRef} className="block h-full w-full touch-none" data-testid="preview-canvas" />
        {ready && split !== null && (
          <>
            <div className="pointer-events-none absolute inset-y-0 w-px bg-white/90 shadow-[0_0_8px_rgba(0,0,0,0.6)]" style={{ left: `${split * 100}%` }}>
              <div className="absolute top-1/2 left-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-[11px] font-bold text-black shadow-lg">⇆</div>
            </div>
            <span className="pointer-events-none absolute top-3 left-3 rounded bg-black/55 px-2 py-0.5 text-[11px] font-medium tracking-wide text-white/90 uppercase">Original</span>
            <span className="pointer-events-none absolute top-3 right-3 rounded bg-black/55 px-2 py-0.5 text-[11px] font-medium tracking-wide text-white/90 uppercase">Look</span>
          </>
        )}
        {ready && showingOriginal && split === null && (
          <span className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[11px] font-semibold tracking-wide text-white uppercase animate-fade-in" data-testid="original-badge">
            Original
          </span>
        )}
      </div>
      {!ready && !(photo && hasRef) && <EmptyState />}
      {lutBusy && (
        <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-[12px] text-white/80" data-testid="busy">
          <Spinner /> Analysing…
        </div>
      )}
      {glError && <p className="absolute inset-x-6 text-center text-sm text-white/70">{glError}</p>}
    </div>
  );
}
