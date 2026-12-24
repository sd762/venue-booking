import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { calendarLink, gmailLink, inviteText, parseEmails } from '../src/data/attendees';
import { analyze } from '../src/data/analytics';
import { createDemoApi } from '../src/data/demo';
import { toCsv } from '../src/data/files';
import { IMPORT_HEADERS, parseRows } from '../src/data/importRows';
import { parseRequest } from '../src/data/parseRequest';
import type { BookingRecord, Occurrence, Room } from '../src/data/types';
import { writeXlsx } from '../src/data/xlsx';
import { explain } from '../src/data/errors';
import { repeatDates } from '../src/data/recurrence';
import { addDays, dateOf, formatSlot, timeOf, toIso } from '../src/data/time';
import { defaultSlot } from '../src/ui/slots';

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
  it('邀請內容一定有時間地點，信件會寄副本給預約人', () => {
    const event = { title: '盤點&月會', description: '', place: '本館－會議室一', attendees: ['a@b.co'], start: '2026-12-24T01:00:00Z', end: '2026-12-24T02:00:00Z' };
    const text = inviteText([event], '王小明', 'https://example.com/');
    expect(text).toContain('時間：12月24日（四） 09:00–10:00');
    expect(text).toContain('地點：本館－會議室一');
    const url = new URL(gmailLink(event, 'me@hok1.com.tw', '會議邀請：盤點&月會', text));
    expect(url.pathname).toBe('/mail/u/me@hok1.com.tw/');
    expect(url.searchParams.get('cc')).toBe('me@hok1.com.tw');
    expect(url.searchParams.get('su')).toBe('會議邀請：盤點&月會');
    expect(url.searchParams.get('body')).toBe(text);
    expect(gmailLink(event, 'me@hok1.com.tw', '', '字'.repeat(2000)).length).toBeLessThan(4500);
  });
});

describe('口語搜尋', () => {
  // 2026-12-24 是星期四
  const now = Date.parse('2026-12-24T10:00:00+08:00');
  const rooms = [{ building: '本館', equipment: ['投影機'] }, { building: '法人館', equipment: ['視訊設備'] }] as Room[];
  it.each([
    ['明天下午2點 8人 開1.5小時', { date: '2026-12-25', start: '14:00', people: 8, minutes: 90 }],
    ['下週三早上十點半 法人館 要視訊', { date: '2026-12-30', start: '10:30', building: '法人館', equipment: '視訊設備' }],
    ['週日下午兩點到四點', { date: '2026-12-27', start: '14:00', minutes: 120 }],
    ['1/5 09:30 半小時 十二人', { date: '2027-01-05', start: '09:30', minutes: 30, people: 12 }],
    ['2小時半 投影機', { minutes: 150, equipment: '投影機' }],
    ['隨便', {}],
  ])('%s', (text, expected) => expect(parseRequest(text, now, rooms)).toEqual(expected));
});

describe('Excel 匯入', () => {
  const rooms = [
    { id: 'a', building: '本館', name: '視聽室', active: true }, { id: 'b', building: '法人館', name: '視聽室', active: true },
  ] as Room[];
  const row = (...cells: (string | number)[]) => cells;
  it('範本寫出後讀得回來', () => {
    const file = writeXlsx([{ name: '範本', rows: [['館別', '時間'], ['A & <B>', '0900']], widths: [10, 10], blankRows: 2 }]);
    expect(Object.keys(unzipSync(file))).toContain('xl/worksheets/sheet1.xml');
  });
  it('接受文字與 Excel 數值的日期時間，問題列附上原因', () => {
    const list = parseRows([
      IMPORT_HEADERS,
      row('本館', '視聽室', '2027/1/5', '900', '1030', '週會', '', 'a@b.co; c@d.co'),
      row('法人館', '視聽室', 46392, 0.375, 0.5, '訓練'),
      row('', '視聽室', '2027/1/5', '0900', '1000', 'x'),
      row('本館', '視聽室', '2027/2/30', '0900', '1000', 'x'),
      row('本館', '視聽室', '2027/1/5', '1000', '1100', 'x'),
      row('', '', '', ''),
    ], rooms, Date.parse('2026-12-24T00:00:00Z'));
    expect(list.map((r) => r.problem)).toEqual(['', '', '「視聽室」不只一間，請填寫館別', '日期格式不正確，請用 YYYY/MM/DD', '和檔案中前面的列時間重疊']);
    expect(list[0]).toMatchObject({ line: 2, date: '2027-01-05', start: '09:00', end: '10:30', attendees: ['a@b.co', 'c@d.co'] });
    expect(list[1]).toMatchObject({ date: '2027-01-05', start: '09:00', end: '12:00' });
  });
});

describe('匯出', () => {
  it('CSV 會跳脫逗號並避免公式', () => {
    expect(toCsv([['a,b', '=1+1', 3]])).toBe('\ufeff"a,b",\'=1+1,3\r\n');
  });
});

describe('空間分析', () => {
  it('使用率只計開放時段，取消率以全部會議計算', () => {
    const record = (room: string, start: string, end: string, status = 'confirmed') => ({
      id: start, room_id: room, start_at: `2026-12-${start}:00+08:00`, end_at: `2026-12-${end}:00+08:00`, status, domain: 'hok1.com.tw',
    }) as BookingRecord;
    const rooms = [{ id: 'a' }, { id: 'b' }] as Room[];
    const r = analyze([
      record('a', '21T08:00', '21T18:00'), record('a', '22T17:00', '22T20:00'), record('b', '22T09:00', '22T10:00', 'cancelled'),
    ], rooms, '2026-12-21', '2026-12-22', 'confirmed');
    expect(r).toMatchObject({ count: 2, hoursPerRoom: 6.5, usage: 27.5, cancelRate: 33.3 });
    expect(r.trend.map((t) => t.count)).toEqual([1, 1]);
    expect(r.ranking.map((x) => x.count)).toEqual([2, 0]);
  });
});

describe('預設時段', () => {
  const at = (time: string) => Date.parse(toIso('2026-12-24', time));
  const taken = (start: string, end: string) => ({ start_at: toIso('2026-12-24', start), end_at: toIso('2026-12-24', end) }) as Occurrence;
  it('現在空著就從現在開始，並在下一場之前結束', () => {
    expect(defaultSlot(at('10:22'), [])).toEqual({ date: '2026-12-24', start: '10:20', end: '11:30' });
    expect(defaultSlot(at('10:22'), [taken('11:00', '12:00')])).toMatchObject({ start: '10:20', end: '11:00' });
    expect(defaultSlot(at('09:00'), [])).toMatchObject({ start: '09:00', end: '10:00' });
  });
  it('使用中或空隙太短就接在後面', () => {
    expect(defaultSlot(at('10:22'), [taken('10:00', '10:47')])).toMatchObject({ start: '10:50', end: '12:00' });
    expect(defaultSlot(at('10:22'), [taken('10:30', '11:00')])).toMatchObject({ start: '11:00', end: '12:00' });
  });
});
