import { useCallback, useState } from 'react';

export const THEMES: Record<string, { name: string; colors: [string, string, string] }> = {
  wood: { name: '木色', colors: ['#fbf5ec', '#ecd6bc', '#8a5a41'] },
  matcha: { name: '抹茶', colors: ['#f8f7ee', '#d5dfc4', '#5f7350'] },
  night: { name: '夜燈', colors: ['#2a221d', '#221b17', '#e0b08a'] },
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
