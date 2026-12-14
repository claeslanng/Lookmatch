import { useEffect, useState } from 'react';
import { isStandalone } from '../../pwa';
import { IconClose, IconShare } from '../../ui/icons';

type PromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we offer our own button
    deferred = e as PromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const DISMISS = 'lookmatch.install-dismissed';

/** What installing looks like here: a browser prompt (Chrome, Edge), the iOS Share menu, or nothing. */
export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  if (isStandalone()) return { kind: 'installed' as const };
  if (deferred) return { kind: 'prompt' as const, run: async () => { await deferred?.prompt(); deferred = null; force((n) => n + 1); } };
  if (isIOS()) return { kind: 'ios' as const };
  return { kind: 'none' as const };
}

/** Small "Install" button for the top bar (browsers with an install prompt). */
export function InstallButton() {
  const i = useInstall();
  if (i.kind !== 'prompt') return null;
  return (
    <button onClick={() => void i.run()} data-testid="install" className="h-9 rounded-full border border-white/15 px-3.5 text-[13px] font-medium hover:bg-white/5">
      Install
    </button>
  );
}

/** A dismissible card explaining Add to Home Screen on iPhone (Safari has no install prompt). */
export function InstallCard() {
  const i = useInstall();
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISS) === '1');
  if (hidden || (i.kind !== 'ios' && i.kind !== 'prompt')) return null;
  const close = () => {
    localStorage.setItem(DISMISS, '1');
    setHidden(true);
  };
  return (
    <div className="relative mb-5 flex items-start gap-3 rounded-2xl bg-white/6 p-4 pr-12" data-testid="install-card">
      <img src="/icons/apple-touch-icon.png" alt="" className="size-11 shrink-0 rounded-[10px]" />
      <div className="text-[13px] leading-snug">
        <div className="text-[14px] font-semibold">Install Lookmatch</div>
        {i.kind === 'ios' ? (
          <p className="mt-0.5 text-white/60">
            Tap <IconShare width={15} height={15} className="-mt-0.5 inline" aria-label="Share" /> Share in Safari, then <span className="text-white/85">Add to Home Screen</span>.
            It opens full screen, works offline, and keeps your looks safer from Safari clearing site data.
          </p>
        ) : (
          <>
            <p className="mt-0.5 text-white/60">Full screen, works offline, and your looks are kept safer.</p>
            <button onClick={() => void i.run()} className="mt-2.5 h-10 rounded-full bg-white px-4 text-[13px] font-semibold text-black">Install</button>
          </>
        )}
      </div>
      <button onClick={close} aria-label="Dismiss" className="absolute right-2 top-2 grid size-10 place-items-center rounded-full text-white/50 hover:text-white">
        <IconClose width={16} height={16} />
      </button>
    </div>
  );
}

/** The same tip as a slim, dismissible banner at the bottom of the Looks tab. */
export function InstallBanner() {
  const i = useInstall();
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISS) === '1');
  const [open, setOpen] = useState(false);
  if (hidden || (i.kind !== 'ios' && i.kind !== 'prompt')) return null;
  const close = () => {
    localStorage.setItem(DISMISS, '1');
    setHidden(true);
  };
  return (
    <div className="mx-4 mb-3 shrink-0 rounded-2xl bg-white/[0.07] px-3 py-2 text-[13px] lg:mx-auto lg:w-full lg:max-w-3xl" data-testid="install-card">
      <div className="flex items-center gap-3">
        <img src="/icons/apple-touch-icon.png" alt="" className="size-8 shrink-0 rounded-[8px]" />
        <span className="min-w-0 flex-1 text-white/80">Install Lookmatch to keep your looks safe</span>
        {i.kind === 'prompt' ? (
          <button onClick={() => void i.run()} className="h-9 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black">Install</button>
        ) : (
          <button onClick={() => setOpen((o) => !o)} className="min-h-9 px-1 font-semibold text-accent" aria-expanded={open}>How</button>
        )}
        <button onClick={close} aria-label="Dismiss" className="grid size-9 place-items-center rounded-full text-white/60 hover:text-white">
          <IconClose width={16} height={16} />
        </button>
      </div>
      {open && (
        <p className="animate-fade-in pt-2 pb-1 text-[12px] leading-snug text-white/70">
          Tap <IconShare width={14} height={14} className="-mt-0.5 inline" aria-label="Share" /> Share in Safari, then <span className="text-white">Add to Home Screen</span>.
          It opens full screen, works offline, and keeps your looks safer from Safari clearing site data.
        </p>
      )}
    </div>
  );
}
