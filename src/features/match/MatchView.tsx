import { useCallback, useEffect, useState } from 'react';
import { useDesktop } from '../../hooks/useDesktop';
import { removePhoto } from '../../state/actions';
import { applyItem, defaultItem } from '../../state/catalog';
import { useLookPreviewsSync } from '../../state/previews';
import { activePhoto, get, set, useStore } from '../../state/store';
import { Sheet } from '../../ui/Sheet';
import { IconChevronDown, IconSliders } from '../../ui/icons';
import { AdjustPanel } from '../controls/Adjust';
import { ABButton, SplitButton } from '../controls/CompareButtons';
import { ExportPanel, ExportSheetBody, SaveButton } from '../controls/ExportControls';
import { FineTune } from '../controls/FineTune';
import { Intensity } from '../controls/Intensity';
import { LookBrowser, LookPicker } from './LookPicker';
import { PhotoStrip } from './PhotoStrip';
import { Palette, ReferenceCard, Tags } from './ReferenceCard';
import { SaveLookButton } from './SaveLook';
import { Stage } from './Stage';

const HINT = 'lookmatch.compare-hint';

/** A new photo with no look yet starts with the look you used last (or a gentle built-in one). */
function useDefaultLook() {
  const needs = useStore((s) => s.photos.length > 0 && !s.reference && !s.referenceBusy);
  useEffect(() => {
    if (needs) void applyItem(defaultItem(get().looks));
  }, [needs]);
}

/** Phone header: your photo(s), the look's name (opens every look), Export. */
function EditorHeader() {
  const ref = useStore((s) => s.reference);
  const photo = useStore(activePhoto);
  const count = useStore((s) => s.photos.length);
  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3">
      <button onClick={() => set({ sheet: 'photos' })} aria-label={count > 1 ? `Your ${count} photos` : 'Your photo'} data-testid="open-photos"
        className="relative grid size-11 shrink-0 place-items-center">
        {photo && <img src={photo.thumbUrl} alt="" className="size-8 rounded-md object-cover ring-1 ring-white/25" />}
        {count > 1 && <span className="absolute top-0.5 right-0 grid h-4 min-w-4 place-items-center rounded-full bg-white px-1 text-[10px] font-bold text-black">{count}</span>}
      </button>
      <button onClick={() => set({ sheet: 'reference' })} data-testid="open-reference" aria-label={`Look: ${ref?.name ?? 'none'}. Show all looks`}
        className="flex h-11 min-w-0 items-center gap-1 rounded-full px-3 text-[16px] font-semibold active:bg-white/5">
        <span className="truncate" data-testid="editor-look-name">{ref?.name ?? 'Choose a look'}</span>
        <IconChevronDown width={16} height={16} className="shrink-0 text-white/60" />
      </button>
      <SaveButton />
    </div>
  );
}

/** “Hold to compare”, shown until you've held the photo once. */
function CompareHint() {
  const holding = useStore((s) => s.holding);
  const [seen, setSeen] = useState(() => localStorage.getItem(HINT) === '1');
  useEffect(() => {
    if (holding && !seen) {
      localStorage.setItem(HINT, '1');
      setSeen(true);
    }
  }, [holding, seen]);
  if (seen) return null;
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-white/15 bg-black/55 px-3 py-2 text-[12px] font-medium backdrop-blur-md" data-testid="compare-hint">
      Hold the photo to compare
    </div>
  );
}

export function MatchView() {
  const ready = useStore((s) => !!s.reference && s.photos.length > 0);
  const hasPhotos = useStore((s) => s.photos.length > 0);
  const sheet = useStore((s) => s.sheet);
  const desktop = useDesktop();
  const close = useCallback(() => set({ sheet: null }), []);
  useLookPreviewsSync();
  useDefaultLook();
  const adjusting = !desktop && sheet === 'finetune' && ready;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {/* Image area */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {!desktop && hasPhotos && <EditorHeader />}
        <div className="relative min-h-0 flex-1 p-0 lg:p-6">
          <Stage />
          {ready && (
            <>
              {!desktop && <CompareHint />}
              <div className="absolute right-3 bottom-3 flex gap-2 lg:top-8 lg:right-8 lg:bottom-auto">
                <SplitButton />
                <ABButton />
              </div>
            </>
          )}
        </div>

        {/* Phone controls: the look strip and strength, or Adjust in their place */}
        {!desktop && ready && (adjusting ? <AdjustPanel /> : (
          <div className="pb-safe bg-black px-4 pt-2.5" data-testid="mobile-controls">
            <PhotoStrip showWhenSingle={false} />
            <LookPicker />
            <div className="flex items-center gap-2 pt-1 pb-2">
              <div className="min-w-0 flex-1"><Intensity compact /></div>
              <button onClick={() => set({ sheet: 'finetune' })} aria-label="Adjust" data-testid="open-finetune"
                className="grid size-11 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.04] active:scale-95">
                <IconSliders />
              </button>
              <SaveLookButton variant="star" />
            </div>
          </div>
        ))}
      </div>

      {/* Desktop side panel */}
      {desktop && (
        <aside className="flex w-[360px] shrink-0 flex-col gap-6 overflow-y-auto border-l border-white/8 bg-ink px-5 py-5" data-testid="side-panel">
          <ReferenceCard />
          {ready && (
            <>
              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">Your photos</h3>
                <PhotoStrip />
              </section>
              <section><Intensity /></section>
              <section className="space-y-1">
                <h3 className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">Adjust</h3>
                <FineTune />
              </section>
              <ExportPanel />
              <p className="text-[11px] leading-relaxed text-white/50">
                <kbd className="text-white/70">Space</kbd> hold for original · <kbd className="text-white/70">B</kbd> A/B ·{' '}
                <kbd className="text-white/70">S</kbd> split · <kbd className="text-white/70">1–9</kbd> saved looks · <kbd className="text-white/70">E</kbd> export
              </p>
            </>
          )}
        </aside>
      )}

      {!desktop && (
        <>
          <Sheet open={sheet === 'reference'} onClose={close} title="Looks" testId="sheet-reference" done>
            <CurrentLook />
            <LookBrowser />
          </Sheet>
          <Sheet open={sheet === 'photos'} onClose={close} title="Your photos" testId="sheet-photos">
            <div className="space-y-4 pt-1">
              <PhotoStrip />
              <button onClick={() => { for (const p of get().photos) removePhoto(p.id); close(); }} data-testid="start-over"
                className="h-11 w-full rounded-xl border border-white/15 text-[14px] font-medium text-white/85">
                Start over with a new photo
              </button>
            </div>
          </Sheet>
          <Sheet open={sheet === 'export'} onClose={close} title="Export"><ExportSheetBody /></Sheet>
        </>
      )}
    </div>
  );
}

/** The look on screen, at the top of the Looks sheet: its colours and character. */
function CurrentLook() {
  const ref = useStore((s) => s.reference);
  if (!ref) return null;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl bg-white/[0.05] p-3" data-testid="current-look">
      <img src={ref.url} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="truncate text-[15px] font-semibold" data-testid="reference-name">{ref.name}</div>
        <Palette size="sm" />
        <Tags />
      </div>
    </div>
  );
}
