import { useState } from 'react';
import { isDirty, saveCurrentLook } from '../../state/library';
import { useStore } from '../../state/store';
import { NameDialog } from '../../ui/Dialog';

/** Save the current reference as a Look, or update it when its settings changed. */
export function SaveLookButton({ className = '' }: { className?: string }) {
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
  return (
    <>
      <button
        onClick={() => (saved ? dirty && run() : setNaming(true))}
        disabled={busy || (saved && !dirty)}
        data-testid="save-look"
        className={`h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors ${saved && !dirty ? 'text-white/50' : 'bg-accent text-black'} ${className}`}
      >
        {label}
      </button>
      <NameDialog open={naming} title="Save look" initial={ref.name} onClose={() => setNaming(false)}
        onConfirm={(n) => { setNaming(false); void run(n); }} />
    </>
  );
}
