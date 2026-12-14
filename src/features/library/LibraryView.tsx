import { InstallBanner } from '../install/Install';
import { useState } from 'react';
import type { Look } from '../../engine/types';
import { deleteLook, exportCube, importCubes, openLook, renameLook, reorderLooks, saveCurrentLook } from '../../state/library';
import { get, set, useStore } from '../../state/store';
import { familyLabel } from '../../engine/families';
import { familyOfLook } from '../match/LookPicker';
import { BUILT_IN, groupOf, GROUPS, useCatalog } from '../../state/catalog';
import { useFavourites } from '../../state/favourites';
import { useGalleryPreviewsSync, useLookPreviewHQ } from '../../state/previews';
import { pickFiles } from '../../io/pick';
import { setReference } from '../../state/actions';
import { LookTile } from '../match/LookPicker';
import { NameDialog } from '../../ui/Dialog';
import { SortableList } from '../../ui/SortableList';
import { IconMore, IconPlus } from '../../ui/icons';
import { LookThumb, lookTags, PaletteStrip } from './LookThumb';

/** Your starred looks, first in the built-in list, so they're one tap away. */
function FavouritesSection() {
  const items = useCatalog();
  const favs = useFavourites((s) => s.keys);
  const starred = items.filter((i) => favs.includes(i.key));
  if (!starred.length) {
    return <p className="text-[12px] text-white/55" data-testid="favourites-hint">Tap ☆ on a look to make it a favourite: it then comes first, here and in the editor.</p>;
  }
  return (
    <section className="space-y-2" data-testid="library-favourites">
      <h2 className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">Favourites</h2>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {starred.map((i) => <LookTile key={i.key} item={i} size="grid" sharp testId={`library-fav-${i.key}`} onPicked={() => set({ mode: 'match' })} />)}
      </div>
    </section>
  );
}

async function chooseCubes() {
  const files = await pickFilesCube();
  if (files.length) {
    const first = await importCubes(files);
    if (first) openLook(first);
  }
}

function pickFilesCube(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    // iOS doesn't know the .cube type; accepting everything keeps the files selectable there.
    input.accept = /iPhone|iPad/.test(navigator.userAgent) ? '' : '.cube,text/plain';
    input.multiple = true;
    input.style.display = 'none';
    input.onchange = () => {
      resolve(Array.from(input.files ?? []).filter((f) => /\.cube$/i.test(f.name)));
      input.remove();
    };
    document.body.appendChild(input);
    input.click();
  });
}

function LookRow({ look, handle, dragging, active, index, editing }: { look: Look; handle: React.ReactNode; dragging: boolean; active: boolean; index: number; editing?: boolean }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const tags = lookTags(look);
  const family = familyOfLook(look);
  return (
    <div
      className={`rounded-2xl border bg-panel transition-shadow ${active ? 'border-accent/70' : 'border-white/8'} ${dragging ? 'shadow-2xl shadow-black ring-1 ring-white/20' : ''}`}
      data-testid="look-row"
      data-look-id={look.id}
    >
      <div className="flex items-center gap-1 pr-1">
        {handle}
        <button onClick={() => openLook(look)} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left" data-testid="look-open">
          <LookThumb look={look} className="size-14 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-baseline gap-2">
              <span className="truncate text-[15px] font-semibold" data-testid="look-name">{look.name}</span>
              {index < 9 && <kbd className="hidden text-[11px] text-white/50 lg:inline">{index + 1}</kbd>}
              {family && <span className="shrink-0 rounded bg-white/10 px-1.5 text-[10px] font-semibold tracking-wide text-white/60 uppercase" data-testid="look-family">{familyLabel(family)}</span>}
              {look.source === 'cube' && <span className="rounded bg-white/10 px-1.5 text-[10px] font-semibold tracking-wide text-white/60 uppercase">LUT</span>}
            </div>
            <PaletteStrip look={look} className="h-2 max-w-48" />
            {tags.length > 0 && <div className="truncate text-[12px] text-white/60">{tags.join(' · ')}</div>}
          </div>
        </button>
        {editing && (
          <button onClick={() => void deleteLook(look.id)} aria-label={`Delete ${look.name}`} data-testid="look-row-delete"
            className="h-9 shrink-0 rounded-full bg-red-500/15 px-3 text-[13px] text-red-300 active:scale-95">
            Delete
          </button>
        )}
        <button onClick={() => setMenu((m) => !m)} aria-label={`More actions for ${look.name}`} aria-expanded={menu} data-testid="look-menu"
          className={`grid size-11 shrink-0 place-items-center rounded-full text-xl leading-none ${menu ? 'bg-white/10' : 'text-white/60'}`}>
          ⋯
        </button>
      </div>
      {menu && (
        <div className="animate-fade-in flex flex-wrap gap-2 border-t border-white/8 px-3 py-2">
          <button onClick={() => setRenaming(true)} className="h-10 rounded-full bg-white/8 px-4 text-[13px]" data-testid="look-rename">Rename</button>
          <button onClick={() => exportCube(look)} className="h-10 rounded-full bg-white/8 px-4 text-[13px]" data-testid="look-export-cube">Export .cube</button>
          <button onClick={() => { setMenu(false); void deleteLook(look.id); }} className="h-10 rounded-full bg-red-500/15 px-4 text-[13px] text-red-300" data-testid="look-delete">Delete</button>
        </div>
      )}
      <NameDialog open={renaming} title="Rename look" initial={look.name} onClose={() => setRenaming(false)}
        onConfirm={(n) => { setRenaming(false); setMenu(false); void renameLook(look.id, n); }} />
    </div>
  );
}

/** A saved look as a gallery card: its preview on your last photo (or its own picture), name and family. */
function LookCard({ look, active, index }: { look: Look; active: boolean; index: number }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const preview = useLookPreviewHQ(look.id);
  const family = familyOfLook(look);
  return (
    <div className={`relative overflow-hidden rounded-2xl border bg-panel ${active ? 'border-accent/70' : 'border-white/8'}`} data-testid="look-row" data-look-id={look.id}>
      <button onClick={() => openLook(look)} className="block w-full text-left active:opacity-80" data-testid="look-open">
        {preview ? <img src={preview} alt="" className="aspect-[4/5] w-full object-cover" /> : <LookThumb look={look} className="aspect-[4/5] w-full" />}
        <div className="px-3 pt-2 pb-2.5 pr-10">
          <div className="text-[14px] leading-tight font-semibold break-words" data-testid="look-name">{look.name}</div>
          <div className="truncate text-[11px] text-white/60">
            {look.source === 'cube' ? 'Imported LUT' : family ? familyLabel(family) : 'Look'}
            {index < 9 && <span className="hidden lg:inline"> · key {index + 1}</span>}
          </div>
        </div>
      </button>
      <button onClick={() => setMenu((m) => !m)} aria-label={`More actions for ${look.name}`} aria-expanded={menu} data-testid="look-menu"
        className={`absolute right-0 bottom-0 grid size-11 place-items-center rounded-full ${menu ? 'text-white' : 'text-white/65'}`}>
        <IconMore width={20} height={20} />
      </button>
      {menu && (
        <div className="animate-fade-in absolute inset-x-0 bottom-12 mx-2 flex flex-col gap-1 rounded-xl border border-white/10 bg-[#1c1c1c]/95 p-1.5 shadow-2xl backdrop-blur-xl">
          <button onClick={() => setRenaming(true)} className="h-10 rounded-lg px-3 text-left text-[13px] hover:bg-white/8" data-testid="look-rename">Rename</button>
          <button onClick={() => { setMenu(false); exportCube(look); }} className="h-10 rounded-lg px-3 text-left text-[13px] hover:bg-white/8" data-testid="look-export-cube">Export .cube</button>
          <button onClick={() => { setMenu(false); void deleteLook(look.id); }} className="h-10 rounded-lg px-3 text-left text-[13px] text-red-300 hover:bg-red-500/10" data-testid="look-delete">Delete</button>
        </div>
      )}
      <NameDialog open={renaming} title="Rename look" initial={look.name} onClose={() => setRenaming(false)}
        onConfirm={(n) => { setRenaming(false); setMenu(false); void renameLook(look.id, n); }} />
    </div>
  );
}

/** Copy a look from an image straight into your looks: it's saved, named after the file, and can be deleted again. */
const copyLook = async () => {
  const [f] = await pickFiles(false);
  if (!f) return;
  const id = `ref-${Date.now().toString(36)}`;
  await setReference(f, f.name.replace(/\.[^.]+$/, ''), id);
  if (get().reference?.id === id) await saveCurrentLook();
};

export function LibraryView() {
  useGalleryPreviewsSync();
  const looks = useStore((s) => s.looks);
  const loaded = useStore((s) => s.looksLoaded);
  const activeLookId = useStore((s) => s.reference?.lookId);
  const [tab, setTab] = useState<'mine' | 'built-in'>('mine');
  const [ordering, setOrdering] = useState(false);
  const seg = (on: boolean) => `flex-1 rounded-lg py-2 text-[13px] transition-colors duration-150 ${on ? 'bg-white/15 font-semibold text-white' : 'text-white/65'}`;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="library-view">
      <div className="flex min-h-0 flex-1 justify-center overflow-y-auto" data-testid="library">
        <div className="w-full max-w-3xl px-4 pt-3 pb-6 animate-fade-in lg:py-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-[30px] font-bold tracking-tight">Looks</h1>
            <button onClick={chooseCubes} className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-4 text-[13px] font-medium hover:bg-white/5" data-testid="import-cube">
              <IconPlus width={16} height={16} /> Import .cube
            </button>
          </div>
          <div className="mt-3 mb-4 flex rounded-xl bg-white/[0.07] p-0.5" role="tablist">
            <button role="tab" aria-selected={tab === 'mine'} className={seg(tab === 'mine')} onClick={() => setTab('mine')} data-testid="looks-mine">Mine · {looks.length}</button>
            <button role="tab" aria-selected={tab === 'built-in'} className={seg(tab === 'built-in')} onClick={() => setTab('built-in')} data-testid="looks-built-in">Built-in · {BUILT_IN.length}</button>
          </div>

          {tab === 'mine' && (
            <>
              {looks.length > 0 && (
                <div className="mb-3 flex items-center justify-between text-[13px] text-white/60">
                  <span>{ordering ? 'Drag to reorder, or delete looks you no longer need.' : 'Tap a look to use it.'}</span>
                  <button onClick={() => setOrdering((o) => !o)} className="min-h-11 pl-3 font-semibold text-accent" data-testid="reorder">{ordering ? 'Done' : 'Edit'}</button>
                </div>
              )}
              {ordering ? (
                <SortableList items={looks} getId={(l) => l.id} onReorder={reorderLooks}
                  render={(look, handle, dragging) => <LookRow look={look} handle={handle} dragging={dragging} active={look.id === activeLookId} index={looks.indexOf(look)} editing />} />
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {looks.map((l, i) => <LookCard key={l.id} look={l} active={l.id === activeLookId} index={i} />)}
                  {loaded && (
                    <div className={`flex flex-col gap-2 ${looks.length ? '' : 'col-span-2 sm:col-span-3 lg:col-span-4'}`}>
                      <button onClick={() => void copyLook()} data-testid="library-copy"
                        className="flex min-h-32 flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-white/25 p-4 text-center text-[13px] text-white/85 active:scale-[0.98]">
                        <IconPlus width={26} height={26} />
                        Copy a look from an image
                        <span className="text-[12px] text-white/55">{looks.length ? 'Saved here, ready to use' : 'No saved looks yet. Pick any photo whose look you like.'}</span>
                      </button>
                      <button onClick={() => void chooseCubes()} data-testid="library-import-cube"
                        className="h-11 rounded-2xl border border-white/15 text-[13px] text-white/80 active:scale-[0.98]">
                        Import a .cube file
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'built-in' && (
            <div className="space-y-5" data-testid="sample-families">
              <FavouritesSection />
              {GROUPS.filter((g) => g.id !== 'saved').map((sec) => (
                <section key={sec.id} className="space-y-2">
                  <h2 className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">{sec.label}</h2>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {BUILT_IN.filter((i) => groupOf(i) === sec.id).map((i) => (
                      <LookTile key={i.key} item={i} size="grid" sharp testId={`library-${i.key}`} onPicked={() => set({ mode: 'match' })} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          <p className="mt-8 text-[12px] leading-relaxed text-white/50">
            A .cube export contains the colour grade only (grain, vignette and glow are separate effects). It uses the portable version of the look,
            which isn't adapted to any one photo. Looks are stored on this device only.
          </p>
        </div>
      </div>
      <InstallBanner />
    </div>
  );
}
