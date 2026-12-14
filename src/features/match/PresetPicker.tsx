import { useState } from 'react';
import { applyPreset } from '../../state/actions';
import { useStore } from '../../state/store';
import { PRESETS, presetThumb, type PresetCategory } from '../../presets';

const TABS: { id: PresetCategory; label: string }[] = [
  { id: 'portrait', label: 'Portrait' },
  { id: 'city', label: 'City' },
];

/** Built-in looks, grouped into Portrait and City, each shown on our own sample photo. */
export function PresetPicker() {
  const [tab, setTab] = useState<PresetCategory>('portrait');
  const refId = useStore((s) => s.reference?.id);
  const busy = useStore((s) => s.referenceBusy);
  const list = PRESETS.filter((p) => p.category === tab);
  return (
    <section className="space-y-2" data-testid="preset-picker">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">Presets</h3>
        <div className="flex rounded-full bg-white/[0.06] p-0.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} data-testid={`preset-tab-${t.id}`}
              className={`min-h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${tab === t.id ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white/80'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {list.map((p) => {
          const active = refId === `preset-${p.id}`;
          return (
            <button key={p.id} onClick={() => !busy && applyPreset(p)} data-testid={`preset-${p.id}`} title={`${p.name} · look from a photo by ${p.credit} on Unsplash`}
              className="w-[72px] shrink-0 text-left">
              <div className={`aspect-[3/4] overflow-hidden rounded-lg border-2 transition-colors ${active ? 'border-accent' : 'border-transparent hover:border-white/30'}`}>
                <img src={presetThumb(p)} alt="" loading="lazy" className="size-full object-cover" />
              </div>
              <div className={`mt-1 truncate text-[11px] ${active ? 'text-white' : 'text-white/60'}`}>{p.name}</div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
