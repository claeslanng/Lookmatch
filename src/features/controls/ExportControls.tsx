import { exportPhotos } from '../../state/actions';
import { set, useStore } from '../../state/store';
import { IconShare, Spinner } from '../../ui/icons';

export function FormatPicker() {
  const fmt = useStore((s) => s.exportFormat);
  return (
    <div className="flex rounded-full bg-white/10 p-0.5 text-[12px] font-medium" role="radiogroup" aria-label="Export format">
      {(['jpeg', 'png'] as const).map((f) => (
        <button key={f} role="radio" aria-checked={fmt === f} onClick={() => set({ exportFormat: f })}
          className={`min-h-8 rounded-full px-3 transition-colors ${fmt === f ? 'bg-white text-black' : 'text-white/70'}`}>
          {f === 'jpeg' ? 'JPEG' : 'PNG'}
        </button>
      ))}
    </div>
  );
}

function progressLabel(e: { done: number; total: number }) {
  return e.total > 1 ? `Rendering ${Math.min(e.done + 1, e.total)}/${e.total}…` : 'Rendering…';
}

/** Desktop export section. */
export function ExportPanel() {
  const exporting = useStore((s) => s.exporting);
  const n = useStore((s) => s.photos.length);
  const fmt = useStore((s) => s.exportFormat);
  const disabled = !!exporting || !n;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wider text-white/60 uppercase">Export</h3>
        <FormatPicker />
      </div>
      <button onClick={() => exportPhotos('active', fmt)} disabled={disabled} data-testid="export"
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white font-semibold text-black transition-opacity disabled:opacity-40">
        {exporting ? <><Spinner /> {progressLabel(exporting)}</> : <><IconShare width={18} height={18} /> Export full resolution</>}
      </button>
      {n > 1 && (
        <button onClick={() => exportPhotos('all', fmt)} disabled={disabled} data-testid="export-all"
          className="h-11 w-full rounded-xl border border-white/20 text-[14px] font-medium disabled:opacity-40">
          Export all {n} photos
        </button>
      )}
    </section>
  );
}

/** Mobile Export button: saves the photo directly with one photo, asks with several. */
export function SaveButton() {
  const exporting = useStore((s) => s.exporting);
  const n = useStore((s) => s.photos.length);
  const fmt = useStore((s) => s.exportFormat);
  return (
    <button
      onClick={() => (n > 1 ? set({ sheet: 'export' }) : exportPhotos('active', fmt))}
      disabled={!!exporting || !n}
      data-testid="save"
      className="flex h-11 items-center gap-1.5 rounded-full bg-white px-4 text-[14px] font-semibold text-black transition-transform active:scale-95 disabled:opacity-50"
    >
      {exporting ? <Spinner /> : <IconShare width={17} height={17} />}
      {exporting ? `${exporting.done}/${exporting.total}` : 'Export'}
    </button>
  );
}

export function ExportSheetBody() {
  const n = useStore((s) => s.photos.length);
  const fmt = useStore((s) => s.exportFormat);
  const go = (w: 'active' | 'all') => {
    set({ sheet: null });
    void exportPhotos(w, fmt);
  };
  return (
    <div className="space-y-3 pt-2">
      <div className="flex justify-end"><FormatPicker /></div>
      <button onClick={() => go('active')} className="h-12 w-full rounded-xl bg-white font-semibold text-black">This photo</button>
      <button onClick={() => go('all')} className="h-12 w-full rounded-xl border border-white/20 font-medium">All {n} photos</button>
      <p className="text-center text-[12px] text-white/60">Full resolution. Choose “Save Image” in the share sheet to add it to Photos.</p>
    </div>
  );
}
