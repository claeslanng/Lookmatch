import { removePhoto, selectPhoto, matchToActivePhoto } from '../../state/actions';
import { useStore } from '../../state/store';
import { IconClose, IconPlus } from '../../ui/icons';
import { choosePhotos } from './pickers';

/** Thumbnails of my photos (batch). Tap to edit one; the Look applies to all. */
export function PhotoStrip({ showWhenSingle = true }: { showWhenSingle?: boolean }) {
  const photos = useStore((s) => s.photos);
  const activeId = useStore((s) => s.activeId);
  const refId = useStore((s) => s.reference?.id);
  if (!photos.length || (!showWhenSingle && photos.length < 2)) return null;
  const activeIsRef = refId === `photo-ref-${activeId}`;
  return (
    <div>
    <div className="flex gap-2 overflow-x-auto py-1" data-testid="photo-strip">
      {photos.map((p) => (
        <div key={p.id} className="group relative shrink-0">
          <button
            onClick={() => selectPhoto(p.id)}
            className={`block size-14 overflow-hidden rounded-lg border-2 transition-colors ${p.id === activeId ? 'border-white' : 'border-transparent opacity-70 hover:opacity-100'}`}
            aria-label={`Edit ${p.name}`}
          >
            <img src={p.thumbUrl} alt="" className="size-full object-cover" />
          </button>
          <button
            onClick={() => removePhoto(p.id)}
            aria-label={`Remove ${p.name}`}
            className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-black/80 text-white/80 lg:hidden lg:group-hover:grid"
          >
            <IconClose width={14} height={14} />
          </button>
        </div>
      ))}
      <button onClick={choosePhotos} aria-label="Add photos" data-testid="add-photos"
        className="grid size-14 shrink-0 place-items-center rounded-lg border border-dashed border-white/25 text-white/60 hover:text-white">
        <IconPlus />
      </button>
    </div>
    {showWhenSingle && photos.length > 1 && (
      <button onClick={() => void matchToActivePhoto()} disabled={activeIsRef} data-testid="photo-as-reference"
        className="min-h-9 text-[13px] text-accent hover:underline disabled:text-white/60 disabled:no-underline">
        {activeIsRef ? 'This photo is the reference' : 'Match the others to this photo'}
      </button>
    )}
    </div>
  );
}
