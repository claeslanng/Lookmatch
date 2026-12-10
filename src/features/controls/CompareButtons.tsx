import { set, useStore } from '../../state/store';
import { IconSplit } from '../../ui/icons';

/** A/B latch (look ⇄ original) and split-view toggle. */
export function ABButton({ className = '' }: { className?: string }) {
  const bypass = useStore((s) => s.bypass);
  return (
    <button
      onClick={() => set((s) => ({ bypass: !s.bypass }))}
      aria-pressed={bypass}
      aria-label={bypass ? 'Showing original (B). Tap for the look.' : 'Showing the look (A). Tap for the original.'}
      title="A/B: look ⇄ original (B)"
      data-testid="ab-toggle"
      className={`flex h-11 items-center gap-1 rounded-full px-1 text-[13px] font-semibold backdrop-blur-md transition-colors ${className} bg-black/45 border border-white/15`}
    >
      <span className={`grid size-9 place-items-center rounded-full transition-colors duration-200 ${!bypass ? 'bg-white text-black' : 'text-white/60'}`}>A</span>
      <span className={`grid size-9 place-items-center rounded-full transition-colors duration-200 ${bypass ? 'bg-white text-black' : 'text-white/60'}`}>B</span>
    </button>
  );
}

export function SplitButton({ className = '' }: { className?: string }) {
  const on = useStore((s) => s.split !== null);
  return (
    <button
      onClick={() => set((s) => ({ split: s.split === null ? 0.5 : null }))}
      aria-pressed={on}
      title="Split view (S)"
      aria-label="Split view"
      data-testid="split-toggle"
      className={`grid size-11 place-items-center rounded-full border border-white/15 backdrop-blur-md transition-colors ${on ? 'bg-white text-black' : 'bg-black/45 text-white'} ${className}`}
    >
      <IconSplit />
    </button>
  );
}
