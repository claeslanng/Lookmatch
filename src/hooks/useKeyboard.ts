import { useEffect } from 'react';
import { applyLook, exportPhotos, setReferenceFromUrl } from '../state/actions';
import { get, set } from '../state/store';
import { SAMPLE_REFS } from '../samples';

/** Desktop shortcuts: space (hold) = original, B = A/B, 1–9 = saved looks; in Match S = split,
 *  E = export; in Capture Enter = shutter (handled by the capture view). */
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
      else if ((e.key === 's' || e.key === 'S') && s.mode === 'match') set({ split: s.split === null ? 0.5 : null });
      else if ((e.key === 'e' || e.key === 'E') && s.mode === 'match') void exportPhotos('active', s.exportFormat);
      else if (/^[1-9]$/.test(e.key) && s.mode !== 'library') {
        // 1–9: saved looks in library order; the samples while there are none.
        const i = Number(e.key) - 1;
        if (s.looks.length) {
          if (s.looks[i]) applyLook(s.looks[i]);
        } else {
          const sample = SAMPLE_REFS[i];
          if (sample) void setReferenceFromUrl(sample.url, sample.name, sample.id);
        }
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
