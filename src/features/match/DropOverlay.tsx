import { useEffect, useState } from 'react';
import { addPhotos, setReference } from '../../state/actions';

/** Drag files anywhere: drop on the left half for the reference, right half for your photos. */
export function DropOverlay() {
  const [over, setOver] = useState(false);
  const [side, setSide] = useState<'ref' | 'photo'>('photo');
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const move = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setSide(e.clientX < window.innerWidth / 2 ? 'ref' : 'photo');
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name));
      if (!files.length) return;
      if (e.clientX < window.innerWidth / 2) void setReference(files[0], files[0].name);
      else void addPhotos(files);
    };
    // The app's own thumbnails are not drop sources: Chrome would hand over the small preview
    // file (named after its blob id) and it would be added as a new, blurry photo or reference.
    const start = (e: DragEvent) => {
      if (e.target instanceof HTMLImageElement || (e.target as Element | null)?.closest?.('img, canvas')) e.preventDefault();
    };
    window.addEventListener('dragstart', start);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', move);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragstart', start);
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', move);
      window.removeEventListener('drop', drop);
    };
  }, []);
  if (!over) return null;
  const zone = (active: boolean, title: string, sub: string) => (
    <div className={`flex flex-1 flex-col items-center justify-center rounded-3xl border-2 border-dashed transition-colors duration-150 ${active ? 'border-accent bg-accent/10' : 'border-white/20'}`}>
      <div className="text-xl font-semibold">{title}</div>
      <div className="text-sm text-white/55">{sub}</div>
    </div>
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex gap-4 bg-black/75 p-6 backdrop-blur-sm">
      {zone(side === 'ref', 'Reference', 'The look to copy')}
      {zone(side === 'photo', 'Your photos', 'One or several')}
    </div>
  );
}
