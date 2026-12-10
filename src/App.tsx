import { useEffect } from 'react';
import { LibraryView } from './features/library/LibraryView';
import { MatchView } from './features/match/MatchView';
import { loadLooks } from './state/library';
import { DropOverlay } from './features/match/DropOverlay';
import { useKeyboard } from './hooks/useKeyboard';
import { set, useStore, type Mode } from './state/store';
import { Toast } from './ui/Toast';

const TABS: { id: Mode; label: string }[] = [
  { id: 'match', label: 'Match' },
  { id: 'capture', label: 'Capture' },
  { id: 'library', label: 'Looks' },
];

function TopBar() {
  const mode = useStore((s) => s.mode);
  return (
    <header className="pt-safe pl-safe pr-safe relative z-20 shrink-0 border-b border-white/8 bg-black">
      <div className="flex h-12 items-center justify-between px-4">
        <div className="text-[15px] font-semibold tracking-tight">
          Look<span className="text-accent">match</span>
        </div>
        <nav className="flex rounded-full bg-white/8 p-0.5 max-sm:-mr-2" aria-label="Mode">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => set({ mode: t.id })} aria-current={mode === t.id ? 'page' : undefined} data-testid={`tab-${t.id}`}
              className={`min-h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200 ${mode === t.id ? 'bg-white text-black' : 'text-white/65 hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="hidden w-[70px] sm:block" />
      </div>
    </header>
  );
}

function ComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center animate-fade-in">
      <div className="text-lg font-semibold">{title}</div>
      <p className="max-w-sm text-sm text-white/55">{text}</p>
    </div>
  );
}

export default function App() {
  useKeyboard();
  useEffect(() => {
    void loadLooks();
  }, []);
  const mode = useStore((s) => s.mode);
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-black text-white">
      <TopBar />
      <main className="pl-safe pr-safe flex min-h-0 flex-1">
        {/* Match stays mounted so its WebGL context and state survive tab switches. */}
        <div className={mode === 'match' ? 'flex min-h-0 flex-1' : 'hidden'}><MatchView /></div>
        {mode === 'capture' && <ComingSoon title="Capture" text="Live camera with your look applied in real time. Coming in stage 4." />}
        {mode === 'library' && <LibraryView />}
      </main>
      <DropOverlay />
      <Toast />
    </div>
  );
}
