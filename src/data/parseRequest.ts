import { addDays, dateOf, minutesOf, minutesToTime, WEEKDAYS, weekdayOf } from './time';
import type { Room } from './types';

export interface SlotRequest { date?: string; start?: string; minutes?: number; people?: number; building?: string; equipment?: string }

const DIGITS = '零一二三四五六七八九十';
/** 把「兩點」「十二人」這類國字數字換成阿拉伯數字，只處理 1 到 99 */
const toArabic = (text: string) => text.replace(/兩/g, '二')
  .replace(/([一二三四五六七八九])?十([一二三四五六七八九])?(?=\s*(?:個|點|人|位|小時|分|月|日|號))/g, (_, a, b) => String((a ? DIGITS.indexOf(a) : 1) * 10 + (b ? DIGITS.indexOf(b) : 0)))
  .replace(/(?<!週|周|星期|禮拜)([一二三四五六七八九])(?=\s*(?:個|點|人|位|小時|分|月|日|號))/g, (_, a) => String(DIGITS.indexOf(a)));

/** 解析「明天下午2點 8人 開1.5小時」這類需求；只在瀏覽器內以規則判斷。 */
export function parseRequest(input: string, now: number, rooms: Room[]): SlotRequest {
  const text = toArabic(input.normalize('NFKC'));
  const today = dateOf(now);
  const out: SlotRequest = {};

  const week = /(下)?(?:週|周|星期|禮拜)([一二三四五六日天])/.exec(text);
  const full = /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(text);
  const short = /(\d{1,2})[/月](\d{1,2})/.exec(text);
  if (/大後天/.test(text)) out.date = addDays(today, 3);
  else if (/後天/.test(text)) out.date = addDays(today, 2);
  else if (/明天|明日|明早/.test(text)) out.date = addDays(today, 1);
  else if (/今天|今日|現在|今晚/.test(text)) out.date = today;
  else if (week) {
    // 「下週三」是下一個週一到週日之中的週三；「週三」是今天以後最近的週三
    const target = week[2] === '天' ? 0 : WEEKDAYS.indexOf(week[2]);
    const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
    out.date = week[1] ? addDays(monday, 7 + ((target + 6) % 7)) : addDays(today, (target - weekdayOf(today) + 7) % 7);
  } else if (full || short) {
    const [year, month, day] = full ? full.slice(1).map(Number) : [Number(today.slice(0, 4)), Number(short![1]), Number(short![2])];
    const make = (y: number) => new Date(Date.UTC(y, month - 1, day)).toISOString().slice(0, 10);
    const date = make(year);
    if (Number(date.slice(8)) === day) out.date = !full && date < today ? make(year + 1) : date;
  }

  const afternoon = /下午|午後|晚上|晚間|今晚/.test(text);
  const time = /(\d{1,2})(?:[:]([0-5]\d)|點(半|([0-5]?\d)分?)?)/.exec(text);
  if (time && Number(time[1]) < 24) {
    const hour = Number(time[1]) + (afternoon && Number(time[1]) < 12 ? 12 : 0);
    out.start = minutesToTime(hour * 60 + (time[3] === '半' ? 30 : Number(time[2] ?? time[4] ?? 0)));
  } else if (/中午/.test(text)) out.start = '12:00';

  const range = /(\d{1,2}):?([0-5]\d)?點?\s*(?:到|至|~|-|–)\s*(\d{1,2})(?::([0-5]\d)|點(半)?)/.exec(text);
  const hours = /(?<![\d:.])(\d+(?:\.\d+)?)(?:\s*個?小時(半)?|個?(半)小時)/.exec(text);
  const minutes = /(\d+)\s*分鐘/.exec(text);
  if (hours) out.minutes = Math.round(Number(hours[1]) * 60) + (hours[2] || hours[3] ? 30 : 0);
  else if (/半個?小時/.test(text)) out.minutes = 30;
  else if (minutes) out.minutes = Number(minutes[1]);
  else if (range && out.start) {
    const end = (Number(range[3]) + (afternoon && Number(range[3]) < 12 ? 12 : 0)) * 60 + (range[5] ? 30 : Number(range[4] ?? 0));
    if (end > minutesOf(out.start)) out.minutes = end - minutesOf(out.start);
  }
  if (out.minutes !== undefined && !(out.minutes > 0 && out.minutes < 1440)) delete out.minutes;

  const people = /(\d+)\s*個?(?:人|位)/.exec(text);
  if (people) out.people = Number(people[1]);
  out.building = [...new Set(rooms.map((r) => r.building))].find((b) => text.includes(b));
  out.equipment = [...new Set(rooms.flatMap((r) => r.equipment))].find((e) => text.includes(e) || (e === '視訊設備' && text.includes('視訊')));
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}
