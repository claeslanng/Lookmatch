import { registerSW } from 'virtual:pwa-register';
import { get, toast } from './state/store';

/**
 * Service worker: precaches the whole app (and the samples) so it works offline once loaded.
 * A new version is applied right away when there's nothing to lose (no photos open); otherwise it
 * waits until you choose to reload, so an update never interrupts an edit, and it's offered again
 * each time you come back to the app.
 */
export function setupPwa() {
  if (!('serviceWorker' in navigator) || location.search.includes('nosw')) return;
  const update = registerSW({
    onNeedRefresh() {
      if (!get().photos.length) {
        void update(true);
        return;
      }
      const offer = () => toast('A new version of Lookmatch is ready', { label: 'Reload', run: () => void update(true) });
      offer();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') offer();
      });
    },
    onOfflineReady() {
      if (localStorage.getItem('lookmatch.offline-ready')) return;
      localStorage.setItem('lookmatch.offline-ready', '1');
      toast('Lookmatch now works offline');
    },
  });
}

/** Running as an installed app (home screen / standalone window)? */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
