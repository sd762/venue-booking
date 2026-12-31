import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../mail/Code.gs', import.meta.url), 'utf8');
interface Call { method: string; path: string; body?: any }
const { buildMail, syncEvent } = runInNewContext(`${source}\n({ buildMail, syncEvent })`, { console }) as {
  buildMail(kind: string, payload: unknown): Record<string, string>;
  syncEvent(calendar: string, item: unknown, request: (method: string, path: string, body?: unknown) => { code: number; text: string }): void;
};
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

it('已同步日曆時，信裡不再請人自己加入', () => {
  const one = buildMail('created', { ...payload, calendar: true, series: 1 });
  expect(one.html).not.toContain('calendar.google.com');
  expect(one.ics).toBe('');
  expect(one.text).toContain('自動加入您的 Google 日曆');
  expect(buildMail('updated', { ...payload, calendar: true, series: 3 }).ics).toContain('BEGIN:VEVENT');
  expect(buildMail('cancelled', { ...payload, calendar: true, series: 1 }).text).toContain('會自動移除');
});

describe('日曆活動', () => {
  const event = { ...payload, cancelled: false, series: 1, start: payload.slots[0].start, end: payload.slots[0].end, room: '會議室二' };
  const run = (item: unknown, replies: Record<string, [number, unknown?]>) => {
    const calls: Call[] = [];
    syncEvent('cal@group', { id: '0a-1b', version: 1, payload: item }, (method, path, body) => {
      calls.push({ method, path, body });
      const [code, reply] = replies[method];
      return { code, text: JSON.stringify(reply ?? {}) };
    });
    return calls;
  };
  it('新建時邀請預約人與與會者，編號固定', () => {
    const [, post] = run(event, { get: [404], post: [200] });
    expect(post).toMatchObject({ method: 'post', path: 'calendars/cal%40group/events?sendUpdates=externalOnly' });
    expect(post.body).toMatchObject({ id: 'vb0a1b', location: '會議室二', start: { dateTime: '2026-11-30T07:00:00.000Z' } });
    expect(post.body.attendees.map((a: any) => [a.email, a.responseStatus])).toEqual([['ming@hok6.com.tw', 'accepted'], ['a@b.co', 'needsAction'], ['c@d.co', 'needsAction']]);
  });
  it('更新時保留已回覆的狀態，移除的人不留', () => {
    const attendees = [{ email: 'C@d.co', responseStatus: 'declined' }, { email: 'gone@d.co', responseStatus: 'accepted' }];
    const [, patch] = run({ ...event, series: 2 }, { get: [200, { attendees }], patch: [200] });
    expect(patch.path).toBe('calendars/cal%40group/events/vb0a1b?sendUpdates=none');
    expect(patch.body.attendees.map((a: any) => a.responseStatus)).toEqual(['accepted', 'needsAction', 'declined']);
  });
  it('取消時移除，已經不在也算完成；其他錯誤要回報', () => {
    expect(run({ ...event, cancelled: true }, { delete: [410] }).map((c) => c.method)).toEqual(['delete']);
    expect(run(null, { delete: [204] })).toHaveLength(1);
    expect(() => run(event, { get: [403] })).toThrow('Google 日曆 403');
  });
});
