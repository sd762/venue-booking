import { addDays, dateOf, DAY, HOURS, MINUTE, minutesOf, minutesToTime, timeOf, toIso, weekdayOf } from '../data/time';
import type { Occurrence } from '../data/types';

const LAST = 23 * 60 + 59;

/** 從指定時間開始的一小時；若後面已有預約就縮短到那一場開始前 */
export function slotFrom(date: string, startMinutes: number, items: Occurrence[], length = 60) {
  const start = Date.parse(toIso(date, minutesToTime(startMinutes)));
  const next = items.map((o) => Date.parse(o.start_at)).filter((t) => t > start && t < start + length * MINUTE);
  const end = Math.min(start + length * MINUTE, ...next);
  return {
    date, start: minutesToTime(startMinutes),
    end: dateOf(end) === date ? timeOf(end) : minutesToTime(LAST),
  };
}

/** 某一天 08:00–18:00 之間，可以連續使用指定長度的開始時間，每半小時一個 */
export function freeStarts(date: string, items: Occurrence[], length: number, now: number): string[] {
  const out: string[] = [];
  for (let at = HOURS.open * 60; at + length <= HOURS.close * 60; at += 30) {
    const start = Date.parse(toIso(date, minutesToTime(at)));
    if (start < now) continue;
    if (!items.some((o) => Date.parse(o.start_at) < start + length * MINUTE && Date.parse(o.end_at) > start)) out.push(minutesToTime(at));
  }
  return out;
}

/** 指定時間起第一個可用的時段：空著就從當下開始，被占用就接在後面；結束時間取半小時整點，至少一小時 */
export function defaultSlot(now: number, items: Occurrence[]) {
  const step = 5 * MINUTE;
  let at = Math.floor(now / step) * step;
  const limit = at + DAY;
  for (let hit; at < limit; at = Math.ceil(Date.parse(hit.end_at) / step) * step) {
    // 不到 15 分鐘的空隙就跳過
    hit = items.find((o) => Date.parse(o.start_at) < at + 15 * MINUTE && Date.parse(o.end_at) > at);
    if (!hit) break;
  }
  const end = Math.ceil((at + 60 * MINUTE) / (30 * MINUTE)) * 30 * MINUTE;
  return slotFrom(dateOf(at), minutesOf(timeOf(at)), items, (end - at) / MINUTE);
}

export const weekStart = (date: string, first = 0) => addDays(date, -((weekdayOf(date) - first + 7) % 7));

/** 同一天時間重疊的場次並排：算出每一場在第幾欄、共幾欄 */
export function columns(items: Occurrence[]): Map<string, { index: number; total: number }> {
  const result = new Map<string, { index: number; total: number }>();
  let group: Occurrence[] = [];
  let ends: number[] = [];
  const close = () => { for (const o of group) result.get(o.id)!.total = ends.length; group = []; ends = []; };
  for (const o of [...items].sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))) {
    const start = Date.parse(o.start_at);
    if (ends.length && ends.every((end) => end <= start)) close();
    const free = ends.findIndex((end) => end <= start);
    const index = free === -1 ? ends.length : free;
    ends[index] = Date.parse(o.end_at);
    result.set(o.id, { index, total: 1 });
    group.push(o);
  }
  close();
  return result;
}
