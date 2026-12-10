import { useEffect } from 'react';
import { exportPhotos, setReferenceFromUrl } from '../state/actions';
import { get, set } from '../state/store';
import { SAMPLE_REFS } from '../samples';

/** Desktop shortcuts: space (hold) = original, B = A/B, S = split, 1–9 = looks, E = export. */
export function useKeyboard() {
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = get();
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) set({ holding: true });
      } else if (e.key === 'b' || e.key === 'B') set({ bypass: !s.bypass });
      else if (e.key === 's' || e.key === 'S') set({ split: s.split === null ? 0.5 : null });
      else if (e.key === 'e' || e.key === 'E') void exportPhotos('active', s.exportFormat);
      else if (/^[1-9]$/.test(e.key)) {
        // Until the Looks library (stage 3), 1–4 switch between the sample looks.
        const sample = SAMPLE_REFS[Number(e.key) - 1];
        if (sample && s.mode === 'match') void setReferenceFromUrl(sample.url, sample.name, sample.id);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') set({ holding: false });
    };
    const blur = () => set({ holding: false });
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
}
