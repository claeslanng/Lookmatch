import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 1024px)';
const mq = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY) : null);

/** True on the wide (desktop) layout, the same breakpoint as Tailwind's `lg`. */
export function useDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = mq();
      m?.addEventListener('change', cb);
      return () => m?.removeEventListener('change', cb);
    },
    () => !!mq()?.matches,
    () => true,
  );
}
