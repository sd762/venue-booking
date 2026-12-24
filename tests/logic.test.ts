import { describe, expect, it } from 'vitest';
import { calendarLink, parseEmails } from '../src/data/attendees';
import { createDemoApi } from '../src/data/demo';
import { explain } from '../src/data/errors';
import { repeatDates } from '../src/data/recurrence';
import { addDays, dateOf, formatSlot, timeOf, toIso } from '../src/data/time';

describe('台北時間', () => {
  it('跨日時仍以台北日期為準', () => {
    expect(toIso('2027-01-01', '07:30')).toBe('2026-12-31T23:30:00.000Z');
    expect(dateOf('2026-12-31T23:30:00Z')).toBe('2027-01-01');
    expect(timeOf('2026-12-31T23:30:00Z')).toBe('07:30');
    expect(formatSlot('2026-12-23T01:00:00Z', '2026-12-23T02:00:00Z')).toBe('12月23日（三） 09:00–10:00');
  });
});

describe('重複日期', () => {
  const base = { interval: 1, count: 3, weekdays: [] };
  it('每月 31 日遇到小月改用月底', () => {
    expect(repeatDates('2027-01-31', { ...base, frequency: 'monthly' })).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('隔週的多個星期幾', () => {
    expect(repeatDates('2026-12-23', { frequency: 'weekly', interval: 2, count: 4, weekdays: [1, 3] }))
      .toEqual(['2026-12-23', '2027-01-04', '2027-01-06', '2027-01-18']);
  });
  it('最多 180 場', () => {
    expect(repeatDates('2027-01-01', { ...base, frequency: 'daily', count: 999 })).toHaveLength(180);
  });
});

describe('試用模式', () => {
  const details = { title: '測試', description: '', is_private: false, setup_minutes: 0, attendees: [] };
  const day = addDays(dateOf(Date.now()), 3);
  const slot = (start: string, end: string) => ({ start: toIso(day, start), end: toIso(day, end) });

  it('衝突時整批不成立，並給出看得懂的說明', async () => {
    const api = createDemoApi(null);
    await api.createBooking('a', 'room-1', details, [slot('10:00', '11:00')]);
    const error = await api.createBooking('b', 'room-1', details, [slot('08:00', '09:00'), slot('10:30', '12:00')]).catch((e) => e);
    expect(explain(error)).toContain('被訂走');
    expect(await api.myBookings()).toHaveLength(1);
  });
  it('修改時不會和自己原本的場佈衝突', async () => {
    const api = createDemoApi(null);
    await api.createBooking('a', 'room-1', { ...details, setup_minutes: 30 }, [slot('10:00', '11:00')]);
    const [booking] = await api.myBookings();
    await api.updateOccurrence(booking.id, 'room-1', slot('09:30', '10:30'), { ...details, setup_minutes: 15 });
    expect((await api.myBookings())[0]).toMatchObject({ setup_minutes: 15, start_at: toIso(day, '09:30') });
  });
});

describe('受邀者', () => {
  it('可貼上多個信箱，看不懂的部分留給使用者修正', () => {
    expect(parseEmails('王小明 <Ming@hok1.com.tw>; a@b.co，a@b.co、小華')).toEqual({ emails: ['ming@hok1.com.tw', 'a@b.co'], rest: '小華' });
  });
  it('Google 日曆連結帶入時間與邀請對象', () => {
    const url = new URL(calendarLink({
      title: '週會 & 檢討', description: '', place: '本館－會議室一', attendees: ['a@b.co', 'c@d.co'],
      start: '2026-12-24T01:00:00.000Z', end: '2026-12-24T02:00:00Z',
    }, 'me@hok1.com.tw'));
    expect(url.searchParams.get('authuser')).toBe('me@hok1.com.tw');
    expect(url.searchParams.get('add')).toBe('a@b.co,c@d.co');
    expect(url.searchParams.get('dates')).toBe('20261224T010000Z/20261224T020000Z');
    expect(url.searchParams.get('text')).toBe('週會 & 檢討');
  });
});
