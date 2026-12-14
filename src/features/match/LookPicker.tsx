import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FAMILIES, type FamilyId } from '../../engine/families';
import { applyItem, groupLabel, groupOf, GROUPS, isCurrent, useCatalog, type CatalogItem } from '../../state/catalog';
import { useLookNote, useLookPreview, useLookPreviewHQ } from '../../state/previews';
import { toggleFavourite, useFavourites, useIsFavourite } from '../../state/favourites';
import { useStore } from '../../state/store';
import { IconPlus, IconSearch, IconStar } from '../../ui/icons';
import { LookThumb } from '../library/LookThumb';
import { chooseReference } from './pickers';

export { familyOfLook } from '../../state/catalog';

/** Filter chips: everything, your favourites, your saved looks, or one family. */
type Filter = 'all' | 'fav' | 'saved' | FamilyId;

/** Test ids stay what they always were: saved looks, samples and presets each have their own. */
function testIdFor(item: CatalogItem, ids: 'strip' | 'start' | 'browse') {
  if (item.look) return 'strip-look';
  if (item.sample) return ids === 'start' ? `sample-ref-${item.key}` : ids === 'browse' ? `browse-sample-${item.key}` : `strip-sample-${item.key}`;
  const id = item.preset!.id;
  return ids === 'start' ? `preset-${id}` : ids === 'browse' ? `browse-preset-${id}` : `strip-preset-${id}`;
}

/**
 * The favourite star on a tile. In the browser and the Looks tab it's always there; in the editor's
 * strip it shows on starred looks and on the look on screen, so the strip stays clean.
 */
/** Scroll a horizontal row so `el` sits in the middle. The browser clamps at the ends, so the
 *  first and last few items simply stay at the edge. */
function centerInRow(row: HTMLElement | null, el: HTMLElement | null | undefined, smooth = true) {
  if (!row || !el) return;
  const r = row.getBoundingClientRect(), e = el.getBoundingClientRect();
  const left = row.scrollLeft + (e.left - r.left) - (r.width - e.width) / 2;
  row.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
}

export function FavouriteStar({ item, always, size = 'md' }: { item: CatalogItem; always: boolean; size?: 'md' | 'grid' }) {
  const fav = useIsFavourite(item.key);
  const selected = useStore((s) => isCurrent(item, s.reference));
  if (!fav && !always && !selected) return null;
  const label = fav ? `Remove ${item.name} from favourites` : `Add ${item.name} to favourites`;
  return (
    <button
      onClick={(e) => { e.stopPropagation(); toggleFavourite(item.key); }}
      aria-label={label}
      title={label}
      aria-pressed={fav}
      data-testid={`fav-${item.key}`}
      className={`absolute top-0 right-0 grid place-items-center transition-transform duration-150 active:scale-90 ${size === 'grid' ? 'size-9' : 'size-7'}`}
    >
      <span className={`grid place-items-center rounded-full bg-black/45 backdrop-blur-sm ${size === 'grid' ? 'size-6' : 'size-5'} ${fav ? 'text-amber-300' : 'text-white/85'}`}>
        <IconStar filled={fav} width={size === 'grid' ? 14 : 12} height={size === 'grid' ? 14 : 12} strokeWidth={2.2} />
      </span>
    </button>
  );
}

/** One look: its preview on your photo (or a picture of it on our sample photo until that's ready), its full name and its star. */
export function LookTile({ item, testId, size = 'md', onPicked, sharp }: { item: CatalogItem; testId: string; size?: 'md' | 'grid'; onPicked?: () => void; sharp?: boolean }) {
  const small = useLookPreview(item.key);
  const hq = useLookPreviewHQ(item.key);
  const preview = sharp ? hq : small;
  const note = useLookNote(item.key);
  const selected = useStore((s) => isCurrent(item, s.reference));
  const fallback: ReactNode = item.look ? <LookThumb look={item.look} className="size-full" /> : <img src={item.thumb} alt="" loading="lazy" className="size-full object-cover" />;
  const grid = size === 'grid';
  return (
    <div className={`relative shrink-0 ${grid ? 'w-full' : 'w-[68px]'}`}>
      <button
        onClick={() => { void applyItem(item); onPicked?.(); }}
        title={item.title}
        data-testid={testId}
        data-preview={preview ? 'ready' : 'pending'}
        aria-pressed={selected}
        className="flex w-full flex-col items-center gap-1 transition-transform duration-150 active:scale-95"
      >
        <span className={`relative block w-full overflow-hidden rounded-[10px] border-2 transition-colors duration-200 ${grid ? 'aspect-[4/5]' : 'h-[76px]'} ${selected ? 'border-accent' : 'border-transparent'}`}>
          {preview ? <img src={preview} alt="" className="size-full object-cover" /> : fallback}
          {note === 'subtle' && (
            <span className="absolute inset-x-0 bottom-0 bg-black/60 py-px text-center text-[9px] font-semibold tracking-wide text-white/85 uppercase">Subtle</span>
          )}
        </span>
        <span className={`h-[26px] w-full text-center text-[11px] leading-[13px] break-words ${selected ? 'font-semibold text-white' : 'text-white/65'}`}>{item.name}</span>
      </button>
      <FavouriteStar item={item} always={grid} size={size} />
    </div>
  );
}

function useFilter(items: CatalogItem[], filter: Filter, query = '') {
  const favs = useFavourites((s) => s.keys);
  const q = query.trim().toLowerCase();
  return items.filter(
    (i) =>
      (filter === 'all' || (filter === 'fav' ? favs.includes(i.key) : filter === 'saved' ? i.section === 'saved' : i.family === filter)) &&
      (!q || i.name.toLowerCase().includes(q) || groupLabel(groupOf(i)).toLowerCase().includes(q) || i.section.includes(q)),
  );
}

function Chips({ filter, setFilter, items, testPrefix }: { filter: Filter; setFilter: (f: Filter) => void; items: CatalogItem[]; testPrefix: string }) {
  const present = useMemo(() => {
    const have = new Set(items.map((i) => i.family).filter(Boolean));
    return FAMILIES.filter((f) => have.has(f.id));
  }, [items]);
  const hasSaved = items.some((i) => i.section === 'saved');
  const hasFavs = useFavourites((s) => s.keys.length > 0);
  // The category of the look on screen is outlined in gold (and scrolled into view), so you can
  // always see where the current look belongs. A filled chip is the filter you chose.
  const current = useStore((s) => {
    const item = items.find((i) => isCurrent(i, s.reference));
    return item ? groupOf(item) : null;
  });
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    centerInRow(row.current, row.current?.querySelector<HTMLElement>('[data-current=true]'));
  }, [current]);
  const chip = (on: boolean, here = false) =>
    `h-8 shrink-0 rounded-full border px-3 text-[12px] transition-colors duration-150 ${on ? 'border-white bg-white font-semibold text-black' : here ? 'border-accent font-semibold text-accent' : 'border-white/15 text-white/75 hover:bg-white/10'}`;
  return (
    <div ref={row} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:px-0" role="group" aria-label="Look families" data-testid={`${testPrefix}family-chips`}>
      <button className={chip(filter === 'all')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
      {hasFavs && (
        <button className={`${chip(filter === 'fav')} inline-flex items-center gap-1`} aria-pressed={filter === 'fav'} onClick={() => setFilter(filter === 'fav' ? 'all' : 'fav')} data-testid={`${testPrefix}family-fav`}>
          <IconStar filled width={12} height={12} className={filter === 'fav' ? 'text-black' : 'text-amber-300'} />Favourites
        </button>
      )}
      {hasSaved && (
        <button className={chip(filter === 'saved', current === 'saved')} data-current={current === 'saved'} aria-pressed={filter === 'saved'} onClick={() => setFilter(filter === 'saved' ? 'all' : 'saved')} data-testid={`${testPrefix}family-saved`}>Saved</button>
      )}
      {present.map((f) => (
        <button key={f.id} className={chip(filter === f.id, current === f.id)} data-current={current === f.id} aria-pressed={filter === f.id} onClick={() => setFilter(filter === f.id ? 'all' : f.id)} data-testid={`${testPrefix}family-${f.id}`}>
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
  const favs = useFavourites((s) => s.keys);
  const group = (i: CatalogItem) => (favs.includes(i.key) ? 'fav' : groupOf(i));
  const prefix = ids === 'start' ? 'start-' : '';
  // Keep the chosen look in the middle of the strip (the ends stay put at the edges).
  const strip = useRef<HTMLDivElement>(null);
  const currentKey = useStore((s) => items.find((i) => isCurrent(i, s.reference))?.key ?? null);
  const first = useRef(true);
  useEffect(() => {
    const row = strip.current;
    centerInRow(row, row?.querySelector<HTMLElement>('[data-preview][aria-pressed=true]'), !first.current);
    first.current = false;
  }, [currentKey, filter, shown.length]);
  return (
    <div className="space-y-2">
      {chips && <Chips filter={filter} setFilter={setFilter} items={items} testPrefix={prefix} />}
      <div ref={strip} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0" data-testid={ids === 'start' ? 'start-look-strip' : 'look-strip'}>
        {shown.map((item, i) => (
          <div key={item.key} className="contents">
            {i > 0 && group(shown[i - 1]) !== group(item) && <div className="mx-0.5 h-[76px] w-px shrink-0 bg-white/10" />}
            <LookTile item={item} testId={testIdFor(item, ids)} />
          </div>
        ))}
        {!shown.length && <div className="py-4 text-[12px] text-white/50">{filter === 'fav' ? 'Star a look to keep it here.' : 'No looks in this family yet.'}</div>}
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
  const favs = useFavourites((s) => s.keys);
  const starred = filter === 'fav' ? [] : shown.filter((i) => favs.includes(i.key));
  // On open, bring the chosen look to the middle of the list (its own section, not Favourites).
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const sel = [...(box.current?.querySelectorAll<HTMLElement>('[data-preview][aria-pressed=true]') ?? [])];
      (sel.find((el) => !el.dataset.testid?.startsWith('browse-fav-')) ?? sel[0])?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }, 60);
    return () => clearTimeout(t);
  }, []);
  return (
    <div ref={box} className="space-y-3" data-testid="look-browser">
      <label className="flex h-10 items-center gap-2 rounded-xl bg-white/[0.08] px-3 text-white/60">
        <IconSearch width={18} height={18} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search looks" aria-label="Search looks" data-testid="look-search"
          className="min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-white/60" />
      </label>
      <Chips filter={filter} setFilter={setFilter} items={items} testPrefix="browse-" />
      {starred.length > 0 && (
        <section className="space-y-2 pt-1" data-testid="browse-favourites">
          <h3 className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">Favourites</h3>
          <div className="grid grid-cols-4 gap-2">
            {starred.map((item) => <LookTile key={item.key} item={item} testId={`browse-fav-${item.key}`} size="grid" onPicked={onPicked} />)}
          </div>
        </section>
      )}
      {GROUPS.map((sec) => {
        const list = shown.filter((i) => groupOf(i) === sec.id);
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
