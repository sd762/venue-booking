import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../mail/Code.gs', import.meta.url), 'utf8');
const { buildMail } = runInNewContext(`${source}\n({ buildMail })`, { console }) as { buildMail(kind: string, payload: unknown): Record<string, string> };
const payload = {
  title: '積分 <b>& 體檢</b>', description: '請帶資料\n第二行', note: '',
  organizer: { name: '王小明', email: 'ming@hok6.com.tw' }, attendees: [{ name: '', email: 'a@b.co' }, { name: '李四', email: 'c@d.co' }],
  slots: [{ id: 'x1', start: '2026-11-30T07:00:00+00:00', end: '2026-11-30T08:00:00+00:00', room: '法人館 1F 會議室二' }],
};

it('預約成立信的主旨、收件人與內容', () => {
  const mail = buildMail('created', payload);
  expect(mail.subject).toBe('【會議室預約成立】積分 <b>& 體檢</b>｜2026-11-30 1500－1600');
  expect([mail.to, mail.cc]).toEqual(['ming@hok6.com.tw', 'a@b.co,c@d.co']);
  expect(mail.html).not.toContain('<b>');
  expect(mail.text).toContain('空間：法人館 1F 會議室二');
  expect(mail.text).toContain('李四（c@d.co）');
  expect(mail.ics).toContain('DTSTART:20261130T070000Z');
  expect(mail.ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
});

it('多場次與取消、移除', () => {
  const slots = [payload.slots[0], { ...payload.slots[0], id: 'x2', start: '2026-12-07T07:00:00Z', end: '2026-12-07T08:00:00Z' }];
  const cancelled = buildMail('cancelled', { ...payload, slots, note: '由管理員 甲 取消' });
  expect(cancelled.subject).toContain('2026-11-30 起共 2 場');
  expect(cancelled.text).toContain('2026-12-07　1500－1600');
  expect(cancelled.ics).toBe('');
  const removed = buildMail('removed', payload);
  expect([removed.to, removed.cc]).toEqual(['a@b.co,c@d.co', '']);
  expect(removed.text).not.toContain('與會者');
});
