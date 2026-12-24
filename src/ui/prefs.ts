import { useCallback, useState } from 'react';

export const THEMES: Record<string, { name: string; colors: [string, string, string] }> = {
  sign: { name: '指標黃', colors: ['#ffffff', '#fcc917', '#16191d'] },
  ink: { name: '墨黑', colors: ['#ffffff', '#16191d', '#fcc917'] },
  night: { name: '夜間', colors: ['#14171a', '#0c0e10', '#fcc917'] },
};
export const SIZES: Record<string, string> = { normal: '標準', large: '大字', xlarge: '特大' };
export const DENSITIES: Record<string, string> = { compact: '緊湊', normal: '標準', relaxed: '寬鬆' };

/** 記在這個瀏覽器的個人設定；無法使用儲存空間時只在本次有效。 */
export function usePref<T>(key: string, initial: T, valid: (value: T) => boolean = () => true): [T, (value: T) => void] {
  const name = `venue-booking-${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(name);
      if (raw !== null) {
        const saved = JSON.parse(raw) as T;
        if (valid(saved)) return saved;
      }
    } catch { /* 讀不到或格式不對就用預設 */ }
    return initial;
  });
  const save = useCallback((next: T) => {
    setValue(next);
    try { localStorage.setItem(name, JSON.stringify(next)); } catch { /* 只套用這一次 */ }
  }, [name]);
  return [value, save];
}

export const useFavorites = () => usePref<string[]>('favorites', [], Array.isArray);
