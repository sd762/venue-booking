import { addDays, weekdayOf } from './time';

export type Frequency = 'none' | 'daily' | 'weekly' | 'monthly';
export interface Repeat { frequency: Frequency; interval: number; count: number; weekdays: number[] }
export const MAX_SLOTS = 180;

/** 從第一天起列出每一場的日期（YYYY-MM-DD）。 */
export function repeatDates(first: string, repeat: Repeat): string[] {
  const interval = Math.min(52, Math.max(1, Math.floor(repeat.interval) || 1));
  const count = Math.min(MAX_SLOTS, Math.max(1, Math.floor(repeat.count) || 1));
  if (repeat.frequency === 'none') return [first];
  if (repeat.frequency === 'daily') return Array.from({ length: count }, (_, i) => addDays(first, i * interval));
  if (repeat.frequency === 'monthly') return Array.from({ length: count }, (_, i) => addMonths(first, i * interval));

  const weekdays = repeat.weekdays.length ? repeat.weekdays : [weekdayOf(first)];
  const monday = addDays(first, -((weekdayOf(first) + 6) % 7));
  const dates: string[] = [];
  for (let week = 0; dates.length < count; week += interval) {
    for (let day = 0; day < 7 && dates.length < count; day += 1) {
      const date = addDays(monday, week * 7 + day);
      if (date >= first && weekdays.includes(weekdayOf(date))) dates.push(date);
    }
  }
  return dates;
}

/** 遇到沒有的日期（例如 2 月 31 日）改用該月最後一天。 */
function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}
