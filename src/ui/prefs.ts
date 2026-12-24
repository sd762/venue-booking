import { useCallback, useState } from 'react';

export const THEMES: Record<string, { name: string; colors: [string, string, string] }> = {
  qingfu: { name: '清福', colors: ['#fcf1f2', '#2c4a3f', '#d98a3d'] },
  luxe: { name: '奢華', colors: ['#14110c', '#c8a86b', '#2f7d63'] },
  light: { name: '典雅', colors: ['#f7f4ee', '#8a6716', '#15866a'] },
  apple: { name: '極簡', colors: ['#fbfbfd', '#1d1d1f', '#0071e3'] },
  sams: { name: '穩重', colors: ['#f6f6f6', '#0a0a0a', '#1428a0'] },
  clarity: { name: '秩序', colors: ['#f5f7fa', '#3659c9', '#16866a'] },
  slate: { name: '墨序', colors: ['#f7f7f8', '#27272a', '#2563eb'] },
  bloom: { name: '花序', colors: ['#fffaf7', '#6d5bd0', '#2d8070'] },
  poise: { name: '澄衡', colors: ['#f7f9fc', '#4056c8', '#167a6e'] },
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
