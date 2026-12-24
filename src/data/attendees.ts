export const MAX_ATTENDEES = 100;
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** 從輸入或貼上的文字取出信箱；「姓名 <信箱>」也可以。看不懂的部分放在 rest。 */
export function parseEmails(text: string): { emails: string[]; rest: string } {
  const emails: string[] = [];
  const rest: string[] = [];
  for (const part of text.split(/[,;，；、\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const email = (/<([^<>]+)>\s*$/.exec(part)?.[1] ?? part).trim().toLowerCase();
    if (EMAIL.test(email)) emails.push(email);
    else if (part.split(/\s+/).every((word) => EMAIL.test(word))) emails.push(...part.toLowerCase().split(/\s+/));
    else rest.push(part);
  }
  return { emails: [...new Set(emails)], rest: rest.join('、') };
}

/** 與資料庫的 clean_attendees 相同 */
export function cleanAttendees(emails: string[], organizer: string): string[] {
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => e && e !== organizer))].sort();
  if (list.some((e) => !EMAIL.test(e))) throw new Error('BAD_EMAIL');
  if (list.length > MAX_ATTENDEES) throw new Error('TOO_MANY_ATTENDEES');
  return list;
}

export interface CalendarEvent {
  title: string; description: string; place: string; start: string; end: string; attendees: string[];
}

/** Google 日曆的新增活動頁，內容與邀請對象都先填好；使用者按「儲存」後由 Google 寄出邀請。
 * 瀏覽器登入多個 Google 帳號時，用 account 指定以哪一個寄出。 */
export function calendarLink(event: CalendarEvent, account: string): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const query = new URLSearchParams({
    action: 'TEMPLATE', text: event.title, location: event.place, details: event.description,
    dates: `${stamp(event.start)}/${stamp(event.end)}`,
  });
  if (account) query.set('authuser', account);
  if (event.attendees.length) query.set('add', event.attendees.join(','));
  return `https://calendar.google.com/calendar/render?${query}`;
}
