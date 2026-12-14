import { useMemo, useState, type ReactNode } from 'react';
import { FAMILIES, type FamilyId } from '../../engine/families';
import { applyItem, isCurrent, SECTIONS, useCatalog, type CatalogItem } from '../../state/catalog';
import { useLookNote, useLookPreview } from '../../state/previews';
import { useStore } from '../../state/store';
import { IconPlus, IconSearch } from '../../ui/icons';
import { LookThumb } from '../library/LookThumb';
import { chooseReference } from './pickers';

export { familyOfLook } from '../../state/catalog';

/** Filter chips: everything, your saved looks, or one family. */
type Filter = 'all' | 'saved' | FamilyId;

/** Test ids stay what they always were: saved looks, samples and presets each have their own. */
function testIdFor(item: CatalogItem, ids: 'strip' | 'start' | 'browse') {
  if (item.look) return 'strip-look';
  if (item.sample) return ids === 'start' ? `sample-ref-${item.key}` : ids === 'browse' ? `browse-sample-${item.key}` : `strip-sample-${item.key}`;
  const id = item.preset!.id;
  return ids === 'start' ? `preset-${id}` : ids === 'browse' ? `browse-preset-${id}` : `strip-preset-${id}`;
}

/** One look: its preview on your photo (or a picture of it on our sample photo until that's ready) and its full name. */
export function LookTile({ item, testId, size = 'md', onPicked }: { item: CatalogItem; testId: string; size?: 'md' | 'grid'; onPicked?: () => void }) {
  const preview = useLookPreview(item.key);
  const note = useLookNote(item.key);
  const selected = useStore((s) => isCurrent(item, s.reference));
  const fallback: ReactNode = item.look ? <LookThumb look={item.look} className="size-full" /> : <img src={item.thumb} alt="" loading="lazy" className="size-full object-cover" />;
  const grid = size === 'grid';
  return (
    <button
      onClick={() => { void applyItem(item); onPicked?.(); }}
      title={item.title}
      data-testid={testId}
      data-preview={preview ? 'ready' : 'pending'}
      aria-pressed={selected}
      className={`flex shrink-0 flex-col items-center gap-1 transition-transform duration-150 active:scale-95 ${grid ? 'w-full' : 'w-16'}`}
    >
      <span className={`relative block w-full overflow-hidden rounded-[10px] border-2 transition-colors duration-200 ${grid ? 'aspect-[4/5]' : 'h-[76px]'} ${selected ? 'border-accent' : 'border-transparent'}`}>
        {preview ? <img src={preview} alt="" className="size-full object-cover" /> : fallback}
        {note === 'subtle' && (
          <span className="absolute inset-x-0 bottom-0 bg-black/60 py-px text-center text-[9px] font-semibold tracking-wide text-white/85 uppercase">Subtle</span>
        )}
      </span>
      <span className={`line-clamp-2 h-[26px] w-full text-center text-[11px] leading-[13px] ${selected ? 'font-semibold text-white' : 'text-white/65'}`}>{item.name}</span>
    </button>
  );
}

function useFilter(items: CatalogItem[], filter: Filter, query = '') {
  const q = query.trim().toLowerCase();
  return items.filter(
    (i) =>
      (filter === 'all' || (filter === 'saved' ? i.section === 'saved' : i.family === filter)) &&
      (!q || i.name.toLowerCase().includes(q) || SECTIONS.find((s) => s.id === i.section)!.label.toLowerCase().includes(q)),
  );
}

function Chips({ filter, setFilter, items, testPrefix }: { filter: Filter; setFilter: (f: Filter) => void; items: CatalogItem[]; testPrefix: string }) {
  const present = useMemo(() => {
    const have = new Set(items.map((i) => i.family).filter(Boolean));
    return FAMILIES.filter((f) => have.has(f.id));
  }, [items]);
  const hasSaved = items.some((i) => i.section === 'saved');
  const chip = (on: boolean) =>
    `h-8 shrink-0 rounded-full border px-3 text-[12px] transition-colors duration-150 ${on ? 'border-white bg-white font-semibold text-black' : 'border-white/15 text-white/75 hover:bg-white/10'}`;
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:px-0" role="group" aria-label="Look families" data-testid={`${testPrefix}family-chips`}>
      <button className={chip(filter === 'all')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
      {hasSaved && (
        <button className={chip(filter === 'saved')} aria-pressed={filter === 'saved'} onClick={() => setFilter(filter === 'saved' ? 'all' : 'saved')} data-testid={`${testPrefix}family-saved`}>Saved</button>
      )}
      {present.map((f) => (
        <button key={f.id} className={chip(filter === f.id)} aria-pressed={filter === f.id} onClick={() => setFilter(filter === f.id ? 'all' : f.id)} data-testid={`${testPrefix}family-${f.id}`}>
          {f.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The one look picker, as a strip: your saved looks, the built-in presets and the test images, each
 * previewed on your own photo, with chips to narrow the list. (MatchView keeps the previews in step with
 * the active photo.) `ids` sets the test-id prefixes, so the start screen's copy and the editor's can both
 * be on screen.
 */
export function LookPicker({ ids = 'strip', chips = true }: { compact?: boolean; ids?: 'strip' | 'start'; chips?: boolean }) {
  const items = useCatalog();
  const [filter, setFilter] = useState<Filter>('all');
  const shown = useFilter(items, filter);
  const prefix = ids === 'start' ? 'start-' : '';
  return (
    <div className="space-y-2">
      {chips && <Chips filter={filter} setFilter={setFilter} items={items} testPrefix={prefix} />}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0" data-testid={ids === 'start' ? 'start-look-strip' : 'look-strip'}>
        {shown.map((item, i) => (
          <div key={item.key} className="contents">
            {i > 0 && shown[i - 1].section !== item.section && <div className="mx-0.5 h-[76px] w-px shrink-0 bg-white/10" />}
            <LookTile item={item} testId={testIdFor(item, ids)} />
          </div>
        ))}
        {!shown.length && <div className="py-4 text-[12px] text-white/50">No looks in this family yet.</div>}
      </div>
    </div>
  );
}

/** The full look browser: search, chips, and every look in sections, with “Copy from an image” first. */
export function LookBrowser({ onPicked }: { onPicked?: () => void }) {
  const items = useCatalog();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const shown = useFilter(items, filter, query);
  return (
    <div className="space-y-3" data-testid="look-browser">
      <label className="flex h-10 items-center gap-2 rounded-xl bg-white/[0.08] px-3 text-white/60">
        <IconSearch width={18} height={18} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search looks" aria-label="Search looks" data-testid="look-search"
          className="min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-white/60" />
      </label>
      <Chips filter={filter} setFilter={setFilter} items={items} testPrefix="browse-" />
      {SECTIONS.map((sec) => {
        const list = shown.filter((i) => i.section === sec.id);
        const showCopy = sec.id === 'saved' && filter === 'all' && !query;
        if (!list.length && !showCopy) return null;
        return (
          <section key={sec.id} className="space-y-2 pt-1">
            <h3 className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">{sec.label}</h3>
            <div className="grid grid-cols-4 gap-2">
              {showCopy && (
                <button onClick={() => { onPicked?.(); void chooseReference(); }} data-testid="copy-from-image"
                  className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-1 rounded-[10px] border-2 border-dashed border-white/25 px-1 text-center text-[11px] leading-tight text-white/75 active:scale-95">
                  <IconPlus width={20} height={20} />Copy from an image
                </button>
              )}
              {list.map((item) => <LookTile key={item.key} item={item} testId={testIdFor(item, 'browse')} size="grid" onPicked={onPicked} />)}
            </div>
          </section>
        );
      })}
      {!shown.length && <p className="py-6 text-center text-[13px] text-white/55">No looks match “{query}”.</p>}
    </div>
  );
}
