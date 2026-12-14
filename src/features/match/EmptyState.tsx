import { addPhotoFromUrl } from '../../state/actions';
import { set, useStore } from '../../state/store';
import { SAMPLE_PHOTOS } from '../../samples';
import { IconCamera, IconPlus, Spinner } from '../../ui/icons';
import { choosePhotos, chooseReference } from './pickers';

/**
 * The first screen asks for one thing: your photo. A look is put on it straight away (the one you used
 * last, or a gentle built-in one), and you browse looks on your own picture from there. Copying a look
 * from an image first is still one tap away.
 */
export function EmptyState() {
  const reference = useStore((s) => s.reference);
  const refBusy = useStore((s) => s.referenceBusy);
  const photoBusy = useStore((s) => s.photoBusy);

  return (
    <div className="absolute inset-0 overflow-y-auto" data-testid="start">
      <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 px-5 pt-4 pb-6 animate-fade-in lg:justify-center">
        <div className="text-[17px] font-semibold tracking-tight lg:hidden">Look<span className="text-accent">match</span></div>
        <h1 className="text-[30px] leading-[1.1] font-bold tracking-tight">Give your photo<br /><span className="text-white/55">a new look.</span></h1>

        {reference && (
          <div className="flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-2 pr-4" data-testid="look-ready">
            <img src={reference.url} alt="" className="size-11 rounded-lg object-cover" />
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="text-white/60">Look ready</div>
              <div className="truncate font-semibold">{reference.name}</div>
            </div>
            {refBusy && <Spinner />}
          </div>
        )}

        <button onClick={choosePhotos} data-testid="pick-photos"
          className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-[22px] border-[1.5px] border-dashed border-white/25 bg-white/[0.03] transition-[background-color,transform] duration-150 hover:bg-white/[0.06] active:scale-[0.99]">
          <span className="grid size-[60px] place-items-center rounded-full bg-accent text-black">{photoBusy ? <Spinner /> : <IconPlus width={28} height={28} />}</span>
          <span className="text-[17px] font-semibold">Choose a photo</span>
          <span className="text-[13px] text-white/60">From your library · several at once is fine</span>
        </button>
        <button onClick={() => set({ mode: 'capture' })} data-testid="start-camera-tab"
          className="flex h-12 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] text-[15px] font-semibold active:scale-[0.99]">
          <IconCamera width={20} height={20} /> Shoot with a look
        </button>
        <p className="hidden text-center text-[12px] text-white/55 lg:block">or drop images anywhere</p>

        <div className="mt-3 space-y-2">
          <div className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">No photo handy? Try one</div>
          <div className="grid grid-cols-4 gap-2.5">
            {SAMPLE_PHOTOS.map((s) => (
              <button key={s.url} onClick={() => addPhotoFromUrl(s.url, s.name)} data-testid={`sample-photo-${s.label.toLowerCase()}`} aria-label={`${s.label} sample photo`}
                className="overflow-hidden rounded-xl transition-transform duration-150 active:scale-95">
                <img src={s.url} alt="" className="aspect-[4/5] w-full object-cover" />
              </button>
            ))}
          </div>
        </div>

        <button onClick={chooseReference} data-testid="pick-reference" className="mt-1 min-h-11 text-[14px] text-accent">
          {reference ? 'Copy a different look from an image' : 'Or copy a look from any image first'}
        </button>
        <p className="mt-auto pt-4 text-center text-[12px] text-white/50">Everything stays on this device. Nothing is uploaded.</p>
      </div>
    </div>
  );
}
