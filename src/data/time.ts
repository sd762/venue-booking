/** 全站一律以台北時間（UTC+8，無日光節約）顯示與輸入，不受電腦時區影響。 */
const OFFSET = 8 * 3_600_000;
export const MINUTE = 60_000;
export const DAY = 86_400_000;

const shifted = (value: string | number) => new Date(new Date(value).getTime() + OFFSET);

/** YYYY-MM-DD */
export const dateOf = (value: string | number) => shifted(value).toISOString().slice(0, 10);
/** HH:mm */
export const timeOf = (value: string | number) => shifted(value).toISOString().slice(11, 16);
export const toIso = (date: string, time: string) => new Date(`${date}T${time}:00+08:00`).toISOString();
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** 0 是星期日 */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function formatDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日（${WEEKDAYS[weekdayOf(date)]}）`;
}

export function formatSlot(start: string, end: string): string {
  const from = dateOf(start);
  const to = dateOf(end);
  return `${formatDate(from)} ${timeOf(start)}–${to === from ? '' : `${formatDate(to)} `}${timeOf(end)}`;
}

export const formatMoment = (value: string) => `${dateOf(value)} ${timeOf(value)}`;

export const minutesToTime = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** 看板與行事曆預設顯示的時段；其他時間一樣可以預約 */
export const HOURS = { open: 8, close: 18 };
