import { InstallCard } from '../install/Install';
import { useState } from 'react';
import type { Look } from '../../engine/types';
import { setReferenceFromUrl } from '../../state/actions';
import { deleteLook, exportCube, importCubes, openLook, renameLook, reorderLooks } from '../../state/library';
import { set, useStore } from '../../state/store';
import { FAMILIES, familyLabel } from '../../engine/families';
import { familyOfLook } from '../match/LookPicker';
import { SAMPLE_REFS } from '../../samples';
import { NameDialog } from '../../ui/Dialog';
import { SortableList } from '../../ui/SortableList';
import { IconPlus } from '../../ui/icons';
import { LookThumb, lookTags, PaletteStrip } from './LookThumb';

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

function LookRow({ look, handle, dragging, active, index }: { look: Look; handle: React.ReactNode; dragging: boolean; active: boolean; index: number }) {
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
              {index < 9 && <kbd className="hidden text-[11px] text-white/30 lg:inline">{index + 1}</kbd>}
              {family && <span className="shrink-0 rounded bg-white/10 px-1.5 text-[10px] font-semibold tracking-wide text-white/60 uppercase" data-testid="look-family">{familyLabel(family)}</span>}
              {look.source === 'cube' && <span className="rounded bg-white/10 px-1.5 text-[10px] font-semibold tracking-wide text-white/60 uppercase">LUT</span>}
            </div>
            <PaletteStrip look={look} className="h-2 max-w-48" />
            {tags.length > 0 && <div className="truncate text-[12px] text-white/45">{tags.join(' · ')}</div>}
          </div>
        </button>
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

export function LibraryView() {
  const looks = useStore((s) => s.looks);
  const loaded = useStore((s) => s.looksLoaded);
  const activeLookId = useStore((s) => s.reference?.lookId);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 justify-center overflow-y-auto" data-testid="library">
      <div className="pb-safe w-full max-w-2xl px-4 py-5 animate-fade-in">
        <InstallCard />
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Your looks</h1>
            <p className="text-[13px] text-white/50">Saved looks appear in Match and Capture. Drag to reorder.</p>
          </div>
          <button onClick={chooseCubes} className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-4 text-[13px] font-medium hover:bg-white/5" data-testid="import-cube">
            <IconPlus width={16} height={16} /> Import .cube
          </button>
        </div>

        {loaded && looks.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/15 px-6 py-10 text-center" data-testid="library-empty">
            <div className="text-[15px] font-semibold">No saved looks yet</div>
            <p className="mx-auto mt-1 max-w-xs text-[13px] text-white/50">
              In Match, choose a reference and tap <span className="text-white/80">Save look</span>, or import a .cube LUT from Lightroom, Premiere, Resolve or Final Cut.
            </p>
            <button onClick={() => set({ mode: 'match' })} className="mt-4 h-11 rounded-full bg-white px-5 text-[14px] font-semibold text-black">Go to Match</button>
          </div>
        )}

        <SortableList
          items={looks}
          getId={(l) => l.id}
          onReorder={reorderLooks}
          render={(look, handle, dragging) => (
            <LookRow look={look} handle={handle} dragging={dragging} active={look.id === activeLookId} index={looks.indexOf(look)} />
          )}
        />

        <h2 className="mt-8 mb-2 text-[11px] font-semibold tracking-wider text-white/40 uppercase">Samples</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="sample-families">
          {FAMILIES.flatMap((f) => SAMPLE_REFS.filter((s) => s.family === f.id)).map((s) => (
            <button key={s.id} onClick={() => { void setReferenceFromUrl(s.url, s.name, s.id); set({ mode: 'match' }); }}
              className="overflow-hidden rounded-xl border border-white/8 bg-panel text-left hover:border-white/20">
              <img src={s.url} alt="" className="aspect-[3/2] w-full object-cover" />
              <div className="px-3 py-2">
                <div className="text-[13px]">{s.name}</div>
                <div className="text-[11px] text-white/45">{familyLabel(s.family)}</div>
              </div>
            </button>
          ))}
        </div>
        <p className="mt-6 text-[12px] leading-relaxed text-white/35">
          A .cube export contains the colour grade only (grain, vignette and glow are separate effects). It uses the portable version of the look,
          which isn't adapted to any one photo. Looks are stored on this device only.
        </p>
      </div>
    </div>
  );
}
