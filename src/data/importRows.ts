import { parseEmails } from './attendees';
import { DAY, minutesToTime, toIso } from './time';
import type { Occurrence, Room } from './types';
import type { Cell } from './xlsx';

export const IMPORT_HEADERS = ['館別', '會議室', '日期(YYYY/MM/DD)', '開始(HHMM)', '結束(HHMM)', '會議主題', '說明(選填)', '邀請人Email(選填;分隔)'];

export interface ImportRow {
  line: number; problem: string; room?: Room; date: string; start: string; end: string;
  title: string; description: string; attendees: string[];
}

export function parseDate(value: Cell): string {
  // Excel 以 1899-12-30 起算的天數記錄日期
  if (typeof value === 'number') return value > 20000 && value < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * DAY).toISOString().slice(0, 10) : '';
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value.trim());
  if (!m) return '';
  const date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const real = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(real.getTime()) && real.toISOString().startsWith(date) ? date : '';
}

export function parseTime(value: Cell): string {
  if (typeof value === 'number' && value > 0 && value < 1) return minutesToTime(Math.round(value * 1440) % 1440);
  const m = /^(\d{1,2}):?(\d{2})(?::\d{2})?$/.exec(String(value).trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

/** 把工作表的列轉成預約；有問題的列附上原因，不會匯入。 */
export function parseRows(cells: Cell[][], rooms: Room[], now: number): ImportRow[] {
  const header = cells[0]?.some((c) => /館別|會議室|日期/.test(String(c)));
  const accepted: ImportRow[] = [];
  return cells.map((row, index): ImportRow | null => {
    if ((index === 0 && header) || row.every((c) => String(c).trim() === '')) return null;
    const text = (i: number) => String(row[i] ?? '').trim();
    const matches = rooms.filter((r) => r.active && r.name === text(1) && (!text(0) || r.building === text(0)));
    const emails = parseEmails(text(7).replace(/\s+/g, ';'));
    const item: ImportRow = {
      line: index + 1, problem: '', room: matches.length === 1 ? matches[0] : undefined,
      date: parseDate(row[2] ?? ''), start: parseTime(row[3] ?? ''), end: parseTime(row[4] ?? ''),
      title: text(5), description: text(6), attendees: emails.emails,
    };
    item.problem = !matches.length ? `找不到會議室「${text(0)}${text(0) && '－'}${text(1)}」`
      : matches.length > 1 ? `「${text(1)}」不只一間，請填寫館別`
        : !item.date ? '日期格式不正確，請用 YYYY/MM/DD'
          : !item.start || !item.end ? '時間格式不正確，請用四位數，例如 0900'
            : item.start >= item.end ? '結束時間必須晚於開始時間'
              : Date.parse(toIso(item.date, item.end)) <= now ? '這段時間已經過去'
                : !item.title ? '缺少會議主題'
                  : item.title.length > 200 || item.description.length > 2000 ? '主題或說明太長'
                    : emails.rest ? `信箱格式不正確：${emails.rest}`
                      : accepted.some((a) => a.room === item.room && a.date === item.date && a.start < item.end && a.end > item.start) ? '和檔案中前面的列時間重疊' : '';
    if (!item.problem) accepted.push(item);
    return item;
  }).filter((r) => r !== null);
}

export function markTaken(rows: ImportRow[], taken: Occurrence[]): ImportRow[] {
  return rows.map((row) => {
    if (row.problem) return row;
    const start = Date.parse(toIso(row.date, row.start));
    const end = Date.parse(toIso(row.date, row.end));
    const hit = taken.some((o) => o.room_id === row.room!.id && Date.parse(o.start_at) < end && Date.parse(o.end_at) > start);
    return hit ? { ...row, problem: '這段時間已被占用' } : row;
  });
}
