import { useState } from 'react';
import { isDirty, saveCurrentLook } from '../../state/library';
import { useStore } from '../../state/store';
import { NameDialog } from '../../ui/Dialog';
import { IconBookmark } from '../../ui/icons';

/**
 * Save the current look to your looks, or update it when its settings changed. `variant="star"` is the
 * phone editor's round button: an outline bookmark to save, a filled one once saved, with a dot when
 * the settings changed since. (Stars are for favourites, on the look tiles.)
 */
export function SaveLookButton({ className = '', variant = 'pill' }: { className?: string; variant?: 'pill' | 'star' }) {
  const ref = useStore((s) => s.reference);
  useStore((s) => s.params); // re-render on param changes (dirty state)
  useStore((s) => s.looks);
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!ref) return null;
  const saved = !!ref.lookId;
  const dirty = saved && isDirty();
  const label = busy ? 'Saving…' : !saved ? 'Save look' : dirty ? 'Update look' : 'Saved ✓';
  const run = async (name?: string) => {
    setBusy(true);
    await saveCurrentLook(name);
    setBusy(false);
  };
  const onClick = () => (saved ? dirty && run() : setNaming(true));
  return (
    <>
      {variant === 'star' ? (
        <button onClick={onClick} disabled={busy || (saved && !dirty)} data-testid="save-look" aria-label={label} title={label}
          className={`relative grid size-11 shrink-0 place-items-center rounded-full border transition-colors duration-200 active:scale-95 ${saved ? 'border-accent/60 text-accent' : 'border-white/15 bg-white/[0.04] text-white'} ${className}`}>
          <IconBookmark filled={saved} width={20} height={20} />
          {dirty && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent" />}
          <span className="sr-only">{label}</span>
        </button>
      ) : (
        <button onClick={onClick} disabled={busy || (saved && !dirty)} data-testid="save-look"
          className={`h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors ${saved && !dirty ? 'text-white/60' : 'bg-accent text-black'} ${className}`}>
          {label}
        </button>
      )}
      <NameDialog open={naming} title="Save look" initial={ref.name} onClose={() => setNaming(false)}
        onConfirm={(n) => { setNaming(false); void run(n); }} />
    </>
  );
}
