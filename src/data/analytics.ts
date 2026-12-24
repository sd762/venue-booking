import { addDays, dateOf, DAY, HOURS, MINUTE, timeOf, toIso, weekdayOf } from './time';
import type { BookingRecord, Room } from './types';

export interface Bucket { from: string; to: string; count: number }

/** 起訖日期（含）之間的統計。使用率只計 08:00–18:00，取消率以全部會議為分母。 */
export function analyze(records: BookingRecord[], rooms: Room[], from: string, to: string, mode: 'confirmed' | 'cancelled') {
  const chosen = records.filter((r) => r.status === mode);
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  let minutes = 0;
  let open = 0;
  for (const r of chosen) {
    const start = Date.parse(r.start_at);
    const end = Date.parse(r.end_at);
    minutes += (end - start) / MINUTE;
    for (let day = dateOf(start); day <= to && Date.parse(toIso(day, '00:00')) < end; day = addDays(day, 1)) {
      const midnight = Date.parse(toIso(day, '00:00'));
      open += Math.max(0, Math.min(end, midnight + HOURS.close * 60 * MINUTE) - Math.max(start, midnight + HOURS.open * 60 * MINUTE)) / MINUTE;
    }
  }

  // 一個月內逐日，更長則逐週
  const step = days > 31 ? 7 : 1;
  const trend: Bucket[] = [];
  for (let day = from; day <= to; day = addDays(day, step)) {
    const last = addDays(day, step - 1);
    trend.push({ from: day, to: last > to ? to : last, count: 0 });
  }
  const heat = new Map<string, number>();
  const domains = new Map<string, number>();
  const byRoom = new Map<string, number>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const r of chosen) {
    const day = dateOf(r.start_at);
    trend[Math.floor((Date.parse(day) - Date.parse(from)) / DAY / step)].count += 1;
    add(heat, `${weekdayOf(day)}-${Number(timeOf(r.start_at).slice(0, 2))}`);
    add(domains, r.domain || '其他');
    add(byRoom, r.room_id);
  }
  const sorted = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1]);
  const size = Math.max(1, rooms.length);
  return {
    count: chosen.length,
    hoursPerRoom: Math.round((minutes / 60 / size) * 10) / 10,
    usage: Math.round((open / (days * size * (HOURS.close - HOURS.open) * 60)) * 1000) / 10,
    cancelRate: records.length ? Math.round((records.filter((r) => r.status === 'cancelled').length / records.length) * 1000) / 10 : 0,
    trend, weekly: step === 7, heat, peak: sorted(heat)[0], domains: sorted(domains),
    ranking: rooms.map((room) => ({ room, count: byRoom.get(room.id) ?? 0 })).sort((a, b) => b.count - a.count),
  };
}
