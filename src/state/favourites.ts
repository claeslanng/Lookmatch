import { create } from 'zustand';

/**
 * Favourite looks: the ones you starred, by catalog key (a saved look's id, `preset-<id>` or a
 * sample's id). Kept on this device, and shown first wherever looks are listed.
 */
const KEY = 'lookmatch.favourites';

function load(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const useFavourites = create<{ keys: string[] }>(() => ({ keys: load() }));

export const useIsFavourite = (key: string) => useFavourites((s) => s.keys.includes(key));

export function toggleFavourite(key: string) {
  const keys = useFavourites.getState().keys;
  const next = keys.includes(key) ? keys.filter((k) => k !== key) : [key, ...keys];
  useFavourites.setState({ keys: next });
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: kept for this visit only */
  }
  navigator.vibrate?.(8);
}
