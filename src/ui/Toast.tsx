import { set, useStore } from '../state/store';

export function Toast() {
  const toast = useStore((s) => s.toast);
  // While editing on a phone the bottom holds the look strip and controls, so the message shows at the
  // top of the photo instead; elsewhere it sits just above the tab bar.
  const editing = useStore((s) => s.mode === 'match' && s.photos.length > 0);
  if (!toast) return null;
  return (
    <div className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 lg:top-auto lg:bottom-6 ${editing ? 'top-[calc(env(safe-area-inset-top)+70px)]' : 'bottom-[calc(env(safe-area-inset-bottom)+68px)]'}`}>
      <div key={toast.id} role="status" className="animate-fade-in flex items-center gap-3 rounded-full bg-white/95 py-2 pr-2 pl-4 text-[13px] font-medium text-black shadow-xl" data-testid="toast">
        <span className={toast.action ? '' : 'pr-2'}>{toast.text}</span>
        {toast.action && (
          <button
            className="pointer-events-auto min-h-8 rounded-full bg-black px-3 text-[12px] font-semibold text-white"
            onClick={() => {
              toast.action!.run();
              set({ toast: null });
            }}
            data-testid="toast-action"
          >
            {toast.action.label}
          </button>
        )}
      </div>
    </div>
  );
}
