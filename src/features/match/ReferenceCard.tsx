import { setReferenceFromUrl } from '../../state/actions';
import { useStore } from '../../state/store';
import { SAMPLE_REFS } from '../../samples';
import { Spinner } from '../../ui/icons';
import { chooseReference } from './pickers';

export function Palette({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const palette = useStore((s) => s.reference?.analysis.palette);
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
  const tags = useStore((s) => s.reference?.analysis.tags);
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
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">Reference</h3>
        <button onClick={chooseReference} className="min-h-9 text-[13px] text-accent hover:underline" data-testid="change-reference">
          {ref ? 'Change' : 'Choose'}
        </button>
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
      <div className="flex gap-2 overflow-x-auto pb-1">
        {SAMPLE_REFS.map((s, i) => (
          <button key={s.id} onClick={() => setReferenceFromUrl(s.url, s.name, s.id)} title={`${s.name} (${i + 1})`}
            className={`relative size-12 shrink-0 overflow-hidden rounded-lg border-2 transition-colors ${ref?.id === s.id ? 'border-accent' : 'border-transparent hover:border-white/30'}`}>
            <img src={s.url} alt={s.name} className="size-full object-cover" />
          </button>
        ))}
      </div>
    </section>
  );
}
