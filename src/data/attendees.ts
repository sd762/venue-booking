import { formatSlot } from './time';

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

/** 邀請內容全文：就算沒填說明，也看得到時間、地點與預約人 */
export function inviteText(events: CalendarEvent[], organizer: string, site: string): string {
  const { title, place, description, attendees } = events[0];
  return [
    `會議主題：${title}`,
    events.length === 1 ? `時間：${formatSlot(events[0].start, events[0].end)}`
      : `時間：共 ${events.length} 場\n${events.map((e) => `・${formatSlot(e.start, e.end)}`).join('\n')}`,
    `地點：${place}`, `預約人：${organizer}`,
    attendees.length && `與會人員：${attendees.join('、')}`,
    description && `說明：\n${description}`,
    `\n查看預約：${site}`,
  ].filter(Boolean).join('\n');
}

/** 網址太長時 Google 會開不起來，內容過長就截短並註明 */
function fit(text: string): string {
  const limit = 4000;
  if (encodeURIComponent(text).length <= limit) return text;
  const chars = [...text];
  while (encodeURIComponent(chars.join('')).length > limit) chars.length -= 20;
  return `${chars.join('')}…\n（內容較長，完整內容請登入預約系統查看）`;
}

/** Google 日曆的新增活動頁，內容與邀請對象都先填好；使用者按「儲存」後由 Google 寄出邀請。
 * 瀏覽器登入多個 Google 帳號時，用 account 指定以哪一個寄出。 */
export function calendarLink(event: CalendarEvent, account: string, details = event.description): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const query = new URLSearchParams({
    action: 'TEMPLATE', text: event.title, location: event.place, details: fit(details),
    dates: `${stamp(event.start)}/${stamp(event.end)}`,
  });
  if (account) query.set('authuser', account);
  if (event.attendees.length) query.set('add', event.attendees.join(','));
  return `https://calendar.google.com/calendar/render?${query}`;
}

/** Gmail 的寫信頁，收件人與內容都先填好，並寄一份副本給預約人 */
export function gmailLink(event: CalendarEvent, account: string, subject: string, body: string): string {
  const query = new URLSearchParams({ view: 'cm', fs: '1', to: event.attendees.join(','), su: subject, body: fit(body) });
  if (account) query.set('cc', account);
  // Gmail 不理會 authuser，要把帳號放在路徑裡才會用對信箱
  return `https://mail.google.com/mail/${account ? `u/${account}/` : ''}?${query}`;
}
