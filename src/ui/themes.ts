export const THEMES: Record<string, string> = {
  qingfu: '清福', clarity: '秩序', bloom: '花序', poise: '澄衡', luxe: '奢華',
};
const KEY = 'venue-booking-theme';

export function savedTheme(): string {
  try {
    const value = localStorage.getItem(KEY);
    if (value && value in THEMES) return value;
  } catch { /* 無法讀取時用預設 */ }
  return 'qingfu';
}

export function applyTheme(theme: string): void {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(KEY, theme); } catch { /* 無法儲存時只套用這一次 */ }
}
