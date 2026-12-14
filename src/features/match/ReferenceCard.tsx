import { LookPicker } from './LookPicker';
import { PresetPicker } from './PresetPicker';
import { SaveLookButton } from './SaveLook';
import { useStore } from '../../state/store';
import { Spinner } from '../../ui/icons';
import { chooseReference } from './pickers';

export function Palette({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const palette = useStore((s) => s.reference?.palette);
  if (!palette) return null;
  return (
    <div className={`flex overflow-hidden rounded-lg ${size === 'sm' ? 'h-5' : 'h-8'}`} data-testid="palette">
      {palette.map((c, i) => (
        <div key={i} title={`rgb(${c.rgb.join(', ')}) · ${Math.round(c.weight * 100)}%`} style={{ background: `rgb(${c.rgb.join(',')})`, flexGrow: Math.max(0.35, c.weight * 10) }} />
      ))}
    </div>
  );
}

export function Tags() {
  const tags = useStore((s) => s.reference?.tags);
  if (!tags?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="tags">
      {tags.map((t) => (
        <span key={t} className="rounded-full border border-white/12 px-2.5 py-0.5 text-[12px] text-white/75">{t}</span>
      ))}
    </div>
  );
}

/** Reference image with palette swatches, vibe tags, and ways to change it. */
export function ReferenceCard() {
  const ref = useStore((s) => s.reference);
  const busy = useStore((s) => s.referenceBusy);
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">{ref?.lookId ? 'Look' : 'Reference'}</h3>
        <div className="flex items-center gap-1">
          <SaveLookButton />
          <button onClick={chooseReference} className="min-h-9 px-2 text-[13px] text-accent hover:underline" data-testid="change-reference">
            {ref ? 'New reference' : 'Choose'}
          </button>
        </div>
      </div>
      {ref ? (
        <>
          <div className="relative overflow-hidden rounded-xl bg-white/5">
            <img src={ref.url} alt={`Reference: ${ref.name}`} className="max-h-56 w-full object-cover" />
            {busy && <div className="absolute inset-0 grid place-items-center bg-black/50"><Spinner /></div>}
          </div>
          <div className="text-[15px] font-semibold" data-testid="reference-name">{ref.name}</div>
          <Palette />
          <Tags />
        </>
      ) : (
        <div className="text-[13px] text-white/50">{busy ? 'Analysing…' : 'No reference yet.'}</div>
      )}
      <LookPicker />
      {ref && <PresetPicker />}
    </section>
  );
}
