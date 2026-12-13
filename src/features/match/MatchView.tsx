import { useCallback } from 'react';
import { useLookPreviewsSync } from '../../state/previews';
import { set, useStore } from '../../state/store';
import { Sheet } from '../../ui/Sheet';
import { IconSliders } from '../../ui/icons';
import { ABButton, SplitButton } from '../controls/CompareButtons';
import { ExportPanel, ExportSheetBody, SaveButton } from '../controls/ExportControls';
import { FineTune } from '../controls/FineTune';
import { Intensity } from '../controls/Intensity';
import { LookPicker } from './LookPicker';
import { PhotoStrip } from './PhotoStrip';
import { Palette, ReferenceCard } from './ReferenceCard';
import { Stage } from './Stage';

export function MatchView() {
  const ready = useStore((s) => !!s.reference && s.photos.length > 0);
  const ref = useStore((s) => s.reference);
  const sheet = useStore((s) => s.sheet);
  const close = useCallback(() => set({ sheet: null }), []);
  useLookPreviewsSync();

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {/* Image area */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* While fine-tuning on a phone, the image moves up to stay visible above the sheet. */}
        <div className={`relative min-h-0 flex-1 p-0 transition-[padding] duration-300 ease-out-soft lg:p-6 ${sheet === 'finetune' ? 'max-lg:pb-[44dvh]' : ''}`}>
          <Stage />
          {ready && (
            <div className="absolute top-3 right-3 flex gap-2 lg:top-8 lg:right-8">
              <SplitButton />
              <ABButton />
            </div>
          )}
        </div>

        {/* Mobile controls */}
        {ready && (
          <div className={`pb-safe bg-black px-4 pt-1 lg:hidden ${sheet === 'finetune' ? 'hidden' : ''}`} data-testid="mobile-controls">
            <PhotoStrip showWhenSingle={false} />
            <LookPicker compact />
            <Intensity />
            <div className="flex items-center justify-between gap-2 pb-2">
              <button onClick={() => set({ sheet: 'reference' })} aria-label="Reference and photos" data-testid="open-reference"
                className="flex h-11 min-w-0 items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] pr-3 pl-1">
                {ref && <img src={ref.url} alt="" className="size-9 shrink-0 rounded-full object-cover" />}
                <span className="w-16"><Palette size="sm" /></span>
              </button>
              <button onClick={() => set({ sheet: 'finetune' })} aria-label="Fine-tune" data-testid="open-finetune"
                className="grid size-11 place-items-center rounded-full border border-white/12 bg-white/[0.04]">
                <IconSliders />
              </button>
              <SaveButton />
            </div>
          </div>
        )}
      </div>

      {/* Desktop side panel */}
      <aside className="hidden w-[360px] shrink-0 flex-col gap-6 overflow-y-auto border-l border-white/8 bg-ink px-5 py-5 lg:flex" data-testid="side-panel">
        <ReferenceCard />
        {ready && (
          <>
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">Your photos</h3>
              <PhotoStrip />
            </section>
            <section><Intensity /></section>
            <section className="space-y-1">
              <h3 className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">Fine-tune</h3>
              <FineTune />
            </section>
            <ExportPanel />
            <p className="text-[11px] leading-relaxed text-white/35">
              <kbd className="text-white/60">Space</kbd> hold for original · <kbd className="text-white/60">B</kbd> A/B ·{' '}
              <kbd className="text-white/60">S</kbd> split · <kbd className="text-white/60">1–9</kbd> saved looks · <kbd className="text-white/60">E</kbd> export
            </p>
          </>
        )}
      </aside>

      <Sheet open={sheet === 'finetune'} onClose={close} title="Fine-tune" testId="sheet-finetune" compact>
        <div className="pb-2"><Intensity /></div>
        <FineTune />
      </Sheet>
      <Sheet open={sheet === 'reference'} onClose={close} title="Reference & photos" testId="sheet-reference">
        <div className="space-y-5 pt-2">
          <ReferenceCard />
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">Your photos</h3>
            <PhotoStrip />
          </section>
        </div>
      </Sheet>
      <Sheet open={sheet === 'export'} onClose={close} title="Save"><ExportSheetBody /></Sheet>
    </div>
  );
}
