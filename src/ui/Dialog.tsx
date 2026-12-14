import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface NameDialogProps {
  open: boolean;
  title: string;
  initial: string;
  confirmLabel?: string;
  onConfirm: (name: string) => void;
  onClose: () => void;
}

/**
 * Small centred dialog asking for a name (save / rename). Rendered into <body>: inside a reorderable
 * row (which is transformed while it moves) `fixed` would be relative to the row, not the screen.
 */
export function NameDialog({ open, title, initial, confirmLabel = 'Save', onConfirm, onClose }: NameDialogProps) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setValue(initial);
      setTimeout(() => input.current?.select(), 30);
    }
  }, [open, initial]);
  if (!open) return null;
  const submit = () => {
    if (value.trim()) onConfirm(value.trim());
  };
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 px-6 backdrop-blur-sm" onClick={onClose}>
      <form
        role="dialog"
        aria-label={title}
        data-testid="name-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="animate-fade-in w-full max-w-sm rounded-2xl border border-white/10 bg-panel p-5 shadow-2xl"
      >
        <h2 className="mb-3 text-[15px] font-semibold">{title}</h2>
        <input
          ref={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          maxLength={60}
          autoFocus
          enterKeyHint="done"
          className="h-11 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-[16px] outline-none focus:border-accent"
          data-testid="name-input"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-11 rounded-xl px-4 text-[14px] text-white/70">Cancel</button>
          <button type="submit" disabled={!value.trim()} className="h-11 rounded-xl bg-white px-5 text-[14px] font-semibold text-black disabled:opacity-40" data-testid="name-confirm">
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
