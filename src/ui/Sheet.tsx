import { useEffect, type ReactNode } from 'react';
import { IconClose } from './icons';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  testId?: string;
  /** Compact, non-dimming sheet that leaves the image visible above it. */
  compact?: boolean;
  /** A “Done” button instead of the close cross. */
  done?: boolean;
}

/** Mobile bottom sheet. Backdrop is light so the image stays visible while adjusting. */
export function Sheet({ open, onClose, title, children, testId, compact, done }: SheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={`fixed inset-0 z-40 lg:hidden ${compact ? 'pointer-events-none' : ''}`} data-testid={testId}>
      {/* Compact sheets have no backdrop, so the image above stays interactive (hold to compare). */}
      {!compact && <div className="absolute inset-0 bg-black/20" onClick={onClose} />}
      <div
        role="dialog"
        aria-label={title}
        className={`animate-sheet-in pointer-events-auto absolute inset-x-0 bottom-0 overflow-y-auto ${compact ? 'h-[44dvh]' : 'max-h-[72dvh]'} rounded-t-2xl border-t border-white/10 bg-panel/95 px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] backdrop-blur-xl`}
      >
        <div className="sticky top-0 z-10 -mx-5 flex items-center justify-between bg-panel/95 px-5 pt-2 pb-1 backdrop-blur-xl">
          <div className="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-white/25" />
          <h2 className="pt-3 text-[15px] font-semibold">{title}</h2>
          {done ? (
            <button onClick={onClose} className="-mr-1 min-h-11 px-2 pt-3 text-[15px] font-semibold text-accent" data-testid="sheet-done">Done</button>
          ) : (
            <button aria-label="Close" onClick={onClose} className="-mr-2 grid size-11 place-items-center text-white/70">
              <IconClose />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
