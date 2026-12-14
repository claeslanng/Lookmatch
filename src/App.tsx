import { useEffect } from 'react';
import { CaptureView } from './features/capture/CaptureView';
import { InstallButton } from './features/install/Install';
import { LibraryView } from './features/library/LibraryView';
import { MatchView } from './features/match/MatchView';
import { loadLooks } from './state/library';
import { DropOverlay } from './features/match/DropOverlay';
import { useKeyboard } from './hooks/useKeyboard';
import { useDesktop } from './hooks/useDesktop';
import { set, useStore, type Mode } from './state/store';
import { Toast } from './ui/Toast';
import { IconCamera, IconImage, IconLooks } from './ui/icons';

const TABS: { id: Mode; label: string; Icon: typeof IconImage }[] = [
  { id: 'match', label: 'Edit', Icon: IconImage },
  { id: 'capture', label: 'Camera', Icon: IconCamera },
  { id: 'library', label: 'Looks', Icon: IconLooks },
];

function TopBar() {
  const mode = useStore((s) => s.mode);
  return (
    <header className="pt-safe-bar pl-safe pr-safe relative z-20 hidden shrink-0 border-b border-white/8 bg-black lg:block">
      <div className="flex h-12 items-center justify-between px-4">
        <div className="text-[15px] font-semibold tracking-tight">
          Look<span className="text-accent">match</span>
        </div>
        <nav className="flex rounded-full bg-white/8 p-0.5" aria-label="Mode">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => set({ mode: t.id, sheet: null })} aria-current={mode === t.id ? 'page' : undefined} data-testid={`tab-${t.id}`}
              className={`min-h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200 ${mode === t.id ? 'bg-white text-black' : 'text-white/65 hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="hidden w-[70px] justify-end sm:flex"><InstallButton /></div>
      </div>
    </header>
  );
}

/** Phone navigation: a bottom tab bar in thumb reach, clear of the status bar. */
function TabBar() {
  const mode = useStore((s) => s.mode);
  return (
    <nav className="pb-safe pl-safe pr-safe relative z-20 shrink-0 border-t border-white/8 bg-[#0b0b0b] lg:hidden" aria-label="Mode" data-testid="tab-bar">
      <div className="flex h-[52px] items-stretch justify-around">
        {TABS.map((t) => {
          const on = mode === t.id;
          return (
            <button key={t.id} onClick={() => set({ mode: t.id, sheet: null })} aria-current={on ? 'page' : undefined} data-testid={`tab-${t.id}`}
              className={`flex min-w-20 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors duration-200 active:scale-95 ${on ? 'text-accent' : 'text-white/60'}`}>
              <t.Icon width={24} height={24} />
              {t.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default function App() {
  useKeyboard();
  useEffect(() => {
    void loadLooks();
  }, []);
  const mode = useStore((s) => s.mode);
  const desktop = useDesktop();
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-black text-white">
      {desktop && <TopBar />}
      <main className="pl-safe pr-safe flex min-h-0 min-w-0 flex-1 max-lg:pt-[calc(env(safe-area-inset-top)+14px)]">
        {/* Match stays mounted so its WebGL context and state survive tab switches. */}
        <div className={mode === 'match' ? 'flex min-h-0 min-w-0 flex-1' : 'hidden'}><MatchView /></div>
        {mode === 'capture' && <CaptureView />}
        {mode === 'library' && <LibraryView />}
      </main>
      {!desktop && <TabBar />}
      <DropOverlay />
      <Toast />
    </div>
  );
}
