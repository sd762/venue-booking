import type { MyBooking } from './types';

export function download(name: string, content: BlobPart, type: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** 開頭加 BOM，Excel 才會以 UTF-8 開啟；= + - @ 開頭的文字加單引號，避免被當成公式。 */
export const toCsv = (rows: (string | number)[][]) => `\ufeff${rows.map((row) => row.map((value) => {
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}).join(',')).join('\r\n')}\r\n`;

/** 每行最多 75 個位元組，超過要折行 */
function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  let size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 73) { out.push(part); part = ''; size = 0; }
    part += char; size += bytes;
  }
  return [...out, part].join('\r\n ');
}

export function toIcs(bookings: MyBooking[], placeOf: (roomId: string) => string, now: number): string {
  const stamp = (value: string | number) => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//venue-booking//TW',
    ...bookings.flatMap((b) => [
      'BEGIN:VEVENT', `UID:${b.id}@venue-booking`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(b.start_at)}`, `DTEND:${stamp(b.end_at)}`,
      `SUMMARY:${escape(b.title)}`, `LOCATION:${escape(placeOf(b.room_id))}`, `DESCRIPTION:${escape(b.description)}`,
      `STATUS:${b.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT',
    ]),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
