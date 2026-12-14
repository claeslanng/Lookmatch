import { addPhotoFromUrl, setReferenceFromUrl } from '../../state/actions';
import { useStore } from '../../state/store';
import { SAMPLE_PHOTOS, SAMPLE_REFS } from '../../samples';
import { IconImage, IconPlus, Spinner } from '../../ui/icons';
import { choosePhotos, chooseReference } from './pickers';
import { PresetPicker } from './PresetPicker';

function Step({ n, title, sub, done, busy, thumb, onClick, testId }: {
  n: number; title: string; sub: string; done: boolean; busy: boolean; thumb?: string; onClick: () => void; testId: string;
}) {
  return (
    <button
      onClick={onClick}
      data-testid={testId}
      className={`group flex min-h-[76px] w-full items-center gap-4 rounded-2xl border px-4 py-3 text-left transition-colors duration-200 ${done ? 'border-white/10 bg-white/[0.04]' : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.09]'}`}
    >
      <div className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/10">
        {thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : busy ? <Spinner /> : <IconImage className="text-white/60" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold tracking-wider text-white/40 uppercase">Step {n}</div>
        <div className="text-[15px] font-semibold">{title}</div>
        <div className="truncate text-[13px] text-white/55">{sub}</div>
      </div>
      <div className={`grid size-9 place-items-center rounded-full ${done ? 'bg-accent text-black' : 'bg-white/10 text-white/80'}`}>
        {done ? '✓' : <IconPlus width={18} height={18} />}
      </div>
    </button>
  );
}

export function EmptyState() {
  const reference = useStore((s) => s.reference);
  const refBusy = useStore((s) => s.referenceBusy);
  const photos = useStore((s) => s.photos);
  const photoBusy = useStore((s) => s.photoBusy);

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-3 px-5 py-8 animate-fade-in">
        <h1 className="mb-1 text-[26px] leading-tight font-semibold tracking-tight">Copy any look<br /><span className="text-white/50">onto your photos.</span></h1>
        <Step
          n={1}
          title={reference ? reference.name : 'Choose a reference'}
          sub={reference ? reference.tags.join(' · ') : 'A film still, a post, a painting — the look you want'}
          done={!!reference}
          busy={refBusy}
          thumb={reference?.url}
          onClick={chooseReference}
          testId="pick-reference"
        />
        <Step
          n={2}
          title={photos.length ? `${photos.length} photo${photos.length > 1 ? 's' : ''}` : 'Add your photo'}
          sub={photos.length ? 'Tap to add more' : 'JPEG, PNG, HEIC or WebP · several at once for batch'}
          done={photos.length > 0}
          busy={photoBusy}
          thumb={photos[0]?.thumbUrl}
          onClick={choosePhotos}
          testId="pick-photos"
        />
        <p className="hidden pt-1 text-center text-[12px] text-white/40 lg:block">or drop images anywhere</p>

        {!reference && <div className="mt-5"><PresetPicker /></div>}
        <div className="mt-5">
          <div className="mb-2 text-[11px] font-semibold tracking-wider text-white/40 uppercase">{reference ? 'Try with samples' : 'Test images'}</div>
          <div className="flex flex-wrap gap-2">
            {!reference &&
              SAMPLE_REFS.map((s) => (
                <button key={s.id} onClick={() => setReferenceFromUrl(s.url, s.name, s.id)} data-testid={`sample-ref-${s.id}`}
                  className="flex h-11 items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] pr-4 pl-1 text-[13px] hover:bg-white/10">
                  <img src={s.url} alt="" className="size-9 rounded-full object-cover" />{s.name}
                </button>
              ))}
            {reference && !photos.length &&
              SAMPLE_PHOTOS.map((s) => (
                <button key={s.url} onClick={() => addPhotoFromUrl(s.url, s.name)} data-testid={`sample-photo-${s.label.toLowerCase()}`}
                  className="flex h-11 items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] pr-4 pl-1 text-[13px] hover:bg-white/10">
                  <img src={s.url} alt="" className="size-9 rounded-full object-cover" />{s.label} photo
                </button>
              ))}
          </div>
        </div>
        <p className="mt-6 text-center text-[11px] text-white/35">Everything happens on this device. Nothing is uploaded.</p>
      </div>
    </div>
  );
}
