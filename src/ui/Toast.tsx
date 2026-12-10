import { useStore } from '../state/store';

export function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+64px)] z-50 flex justify-center px-4">
      <div key={toast.id} role="status" className="animate-fade-in rounded-full bg-white/95 px-4 py-2 text-[13px] font-medium text-black shadow-xl">
        {toast.text}
      </div>
    </div>
  );
}
