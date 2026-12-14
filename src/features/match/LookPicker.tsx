import { useMemo, useState } from 'react';
import { FAMILIES, lookFamily, type FamilyId } from '../../engine/families';
import type { Look } from '../../engine/types';
import { applyLook, applyPreset, setReferenceFromUrl } from '../../state/actions';
import { PRESETS, presetThumb } from '../../presets';
import { useLookPreview } from '../../state/previews';
import { useStore } from '../../state/store';
import { SAMPLE_REFS } from '../../samples';
import { LookThumb } from '../library/LookThumb';

/** A saved look's family (imported .cube files have no analysis, so none). */
export function familyOfLook(look: Look): FamilyId | null {
  return look.analysis ? lookFamily(look.analysis) : null;
}

function Tile({ id, name, selected, onClick, fallback, testId, title, compact }: {
  id: string; name: string; selected: boolean; onClick: () => void; fallback: React.ReactNode; testId: string; title: string; compact?: boolean;
}) {
  const preview = useLookPreview(id);
  return (
    <button onClick={onClick} title={title} data-testid={testId} data-preview={preview ? 'ready' : 'pending'}
      className={`flex shrink-0 flex-col items-center gap-1 ${compact ? 'w-14' : 'w-16'}`}>
      <span className={`relative block overflow-hidden ${compact ? 'size-14' : 'size-16'} rounded-lg border-2 transition-colors ${selected ? 'border-accent' : 'border-transparent hover:border-white/30'}`}>
        {preview ? <img src={preview} alt="" className="size-full object-cover" /> : fallback}
      </span>
      <span className={`w-full truncate text-center text-[11px] ${selected ? 'text-white' : 'text-white/55'}`}>{name}</span>
    </button>
  );
}

/**
 * The one look picker: your saved looks, the test images and the built-in presets, each previewed on
 * your own photo, with family chips to narrow the list. (MatchView keeps the previews in step with
 * the active photo.) `ids` sets the test-id prefixes, so the empty state's copy and the side panel's
 * can both be on screen.
 */
export function LookPicker({ compact = false, ids = 'strip' }: { compact?: boolean; ids?: 'strip' | 'start' }) {
  const ref = useStore((s) => s.reference);
  const looks = useStore((s) => s.looks);
  const busy = useStore((s) => s.referenceBusy);
  const sampleId = (id: string) => (ids === 'start' ? `sample-ref-${id}` : `strip-sample-${id}`);
  const presetId = (id: string) => (ids === 'start' ? `preset-${id}` : `strip-preset-${id}`);
  const [chosen, setFamily] = useState<FamilyId | null>(null);
  const family = compact ? null : chosen;

  const lookFamilies = useMemo(() => new Map(looks.map((l) => [l.id, familyOfLook(l)])), [looks]);
  const present = useMemo(() => {
    const have = new Set<FamilyId>([...SAMPLE_REFS.map((s) => s.family), ...PRESETS.map((p) => p.family)]);
    for (const f of lookFamilies.values()) if (f) have.add(f);
    return FAMILIES.filter((f) => have.has(f.id));
  }, [lookFamilies]);

  const shownLooks = family ? looks.filter((l) => lookFamilies.get(l.id) === family) : looks;
  const shownSamples = family ? SAMPLE_REFS.filter((s) => s.family === family) : SAMPLE_REFS;
  const shownPresets = family ? PRESETS.filter((p) => p.family === family) : PRESETS;
  const chip = (on: boolean) =>
    `h-8 shrink-0 rounded-full border px-3 text-[12px] transition-colors ${on ? 'border-white bg-white text-black' : 'border-white/12 text-white/70 hover:bg-white/10'}`;

  return (
    <div className="space-y-2">
      {!compact && <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Look families" data-testid={ids === 'start' ? 'start-family-chips' : 'family-chips'}>
        <button className={chip(family === null)} aria-pressed={family === null} onClick={() => setFamily(null)}>All</button>
        {present.map((f) => (
          <button key={f.id} className={chip(family === f.id)} aria-pressed={family === f.id} onClick={() => setFamily(family === f.id ? null : f.id)}
            data-testid={ids === 'start' ? `start-family-${f.id}` : `family-${f.id}`}>
            {f.label}
          </button>
        ))}
      </div>}
      <div className="flex gap-2 overflow-x-auto pb-1" data-testid={ids === 'start' ? 'start-look-strip' : compact ? 'look-strip-compact' : 'look-strip'}>
        {shownLooks.map((l) => {
          const i = looks.indexOf(l);
          return (
            <Tile key={l.id} id={l.id} name={l.name} selected={ref?.lookId === l.id} onClick={() => applyLook(l)} testId="strip-look" compact={compact}
              title={i < 9 ? `${l.name} (${i + 1})` : l.name} fallback={<LookThumb look={l} className="size-full" />} />
          );
        })}
        {shownLooks.length > 0 && shownSamples.length > 0 && <div className="mx-1 w-px shrink-0 self-stretch bg-white/10" />}
        {shownSamples.map((s) => {
          const i = SAMPLE_REFS.indexOf(s);
          return (
            <Tile key={s.id} id={s.id} name={s.name} selected={ref?.id === s.id} onClick={() => void setReferenceFromUrl(s.url, s.name, s.id)}
              testId={sampleId(s.id)} compact={compact} title={looks.length || i >= 9 ? s.name : `${s.name} (${i + 1})`}
              fallback={<img src={s.url} alt="" className="size-full object-cover" />} />
          );
        })}
        {(shownLooks.length > 0 || shownSamples.length > 0) && shownPresets.length > 0 && <div className="mx-1 w-px shrink-0 self-stretch bg-white/10" />}
        {shownPresets.map((p) => (
          <Tile key={p.id} id={`preset-${p.id}`} name={p.name} selected={ref?.id === `preset-${p.id}`} onClick={() => !busy && void applyPreset(p)}
            testId={presetId(p.id)} compact={compact} title={`${p.name} · look from a photo by ${p.credit} on Unsplash`}
            fallback={<img src={presetThumb(p)} alt="" loading="lazy" className="size-full object-cover" />} />
        ))}
        {!shownLooks.length && !shownSamples.length && !shownPresets.length && <div className="py-4 text-[12px] text-white/40">No looks in this family yet.</div>}
      </div>
    </div>
  );
}
