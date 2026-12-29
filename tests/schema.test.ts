import { readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const AMY = '00000000-0000-0000-0000-000000000001';
const BEN = '00000000-0000-0000-0000-000000000002';
const ADMIN = '00000000-0000-0000-0000-000000000003';
const OUTSIDER = '00000000-0000-0000-0000-000000000004';
const PASSWORD = '00000000-0000-0000-0000-000000000005';

let db: PGlite;
let room: string;
let other: string;

type Row = Record<string, any>;

/** 以登入者身分（authenticated 角色）執行一句 SQL，與瀏覽器呼叫時的權限相同。 */
function as(user: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx: Transaction) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [user]);
    await tx.exec('set local role authenticated');
    return (await tx.query<Row>(sql, params)).rows;
  });
}

const at = (hours: number) => new Date(Math.floor(Date.now() / 3.6e6) * 3.6e6 + hours * 3.6e6).toISOString();

async function book(user: string, start: number, end: number, opts: Partial<{
  room: string; request: string; priv: boolean; setup: number; more: [number, number][]; attendees: string[];
}> = {}): Promise<string> {
  const slots = [[start, end], ...(opts.more ?? [])].map(([s, e]) => ({ start: at(s), end: at(e) }));
  const rows = await as(user, 'select create_booking($1,$2,$3,$4,$5,$6,$7,$8) id', [
    opts.request ?? crypto.randomUUID(), opts.room ?? room, '週會', '內容', opts.priv ?? false,
    opts.setup ?? 0, JSON.stringify(slots), opts.attendees ?? [],
  ]);
  return rows[0].id;
}

const occurrences = (user: string) =>
  as(user, 'select * from list_occurrences($1,$2)', [at(-48), at(2000)]);

beforeAll(async () => {
  db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema extensions;
    create table auth.users(id uuid primary key, email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await db.exec(`insert into public.initial_admins values ('admin@hok6.com.tw')`);
  const add = (id: string, email: string, provider = 'google') =>
    db.query(`insert into auth.users values ($1,$2,$3)`, [id, email, JSON.stringify({ provider })]);
  await add(AMY, 'Amy@hok6.com.tw');
  await add(BEN, 'ben@hok1.com.tw');
  await add(ADMIN, 'admin@hok6.com.tw');
  await add(OUTSIDER, 'x@gmail.com');
  await add(PASSWORD, 'boss@hok6.com.tw', 'email');
  for (const u of [AMY, BEN, ADMIN]) await as(u, 'select * from app_me()');
});

beforeEach(async () => {
  await db.exec('delete from public.key_loans; delete from public.booking_occurrences; delete from public.bookings; update public.profiles set active = true');
  const rooms = await as(AMY, 'select * from list_rooms()');
  expect(rooms).toHaveLength(9);
  room = rooms[0].id;
  other = rooms[1].id;
});

describe('登入與權限', () => {
  it('名單內的信箱成為管理員，其他人是一般使用者', async () => {
    expect((await as(ADMIN, 'select * from app_me()'))[0].role).toBe('admin');
    expect((await as(AMY, 'select * from app_me()'))[0]).toMatchObject({ role: 'user', email: 'amy@hok6.com.tw' });
  });
  it('拒絕外部網域與非 Google 登入', async () => {
    await expect(as(OUTSIDER, 'select * from app_me()')).rejects.toThrow('DOMAIN_NOT_ALLOWED');
    await expect(as(PASSWORD, 'select * from app_me()')).rejects.toThrow('DOMAIN_NOT_ALLOWED');
    await expect(as(OUTSIDER, 'select * from list_rooms()')).rejects.toThrow('NOT_REGISTERED');
  });
  it('停用的帳號不能使用，重新登入也不會恢復', async () => {
    await as(ADMIN, 'select admin_save_user($1,$2,$3)', [AMY, 'user', false]);
    await expect(as(AMY, 'select * from app_me()')).rejects.toThrow('ACCOUNT_DISABLED');
    await expect(book(AMY, 1, 2)).rejects.toThrow('ACCOUNT_DISABLED');
  });
  it('不能直接讀資料表、呼叫內部函式或管理功能', async () => {
    await expect(as(AMY, 'select * from public.bookings')).rejects.toThrow('permission denied');
    await expect(as(AMY, `select write_audit($1,'x','x')`, [AMY])).rejects.toThrow('permission denied');
    await expect(as(AMY, 'select * from admin_list_users()')).rejects.toThrow('ADMIN_ONLY');
    await expect(as(AMY, 'select admin_save_user($1,$2,$3)', [AMY, 'admin', true])).rejects.toThrow('ADMIN_ONLY');
  });
  it('管理員不能停用自己', async () => {
    await expect(as(ADMIN, 'select admin_save_user($1,$2,$3)', [ADMIN, 'user', true])).rejects.toThrow('CANNOT_CHANGE_SELF');
  });
});

describe('預約', () => {
  it('擋下重疊，允許首尾相接與長時間預約', async () => {
    await book(AMY, 1, 2);
    await expect(book(BEN, 1, 3)).rejects.toThrow('no_room_time_overlap');
    await book(BEN, 2, 40);
    await book(BEN, 1, 2, { room: other });
  });
  it('重複預約其中一場衝突時，全部不成立', async () => {
    await book(BEN, 30, 31);
    await expect(book(AMY, 1, 2, { more: [[30, 31]] })).rejects.toThrow('no_room_time_overlap');
    expect(await occurrences(AMY)).toHaveLength(1);
  });
  it('同一次送出重試不會建立兩筆，別人也不能沿用代碼', async () => {
    const request = crypto.randomUUID();
    expect(await book(AMY, 1, 2, { request })).toBe(await book(AMY, 1, 2, { request }));
    await expect(book(BEN, 5, 6, { request })).rejects.toThrow('NOT_OWNER');
  });
  it('不能預約已結束的時間，但可以預約正在進行的時段', async () => {
    await expect(book(AMY, -3, -2)).rejects.toThrow('PAST_TIME');
    await book(AMY, 0, 1);
  });
  it('場佈時間也會占用場地，並跟著修改與取消', async () => {
    await book(AMY, 3, 4, { setup: 60 });
    await expect(book(BEN, 2, 3)).rejects.toThrow('no_room_time_overlap');
    const meeting = (await occurrences(AMY)).find((o) => o.kind === 'meeting')!;
    await as(AMY, 'select update_occurrence($1,$2,$3,$4,$5,$6,$7,$8)', [meeting.id, room, at(2), at(4), '改', '', false, 30]);
    expect(await occurrences(AMY)).toHaveLength(2);
    await as(AMY, 'select cancel_occurrence($1,false)', [meeting.id]);
    expect(await occurrences(AMY)).toHaveLength(0);
  });
  it('改到別人的時段會失敗，原預約保持不變', async () => {
    await book(BEN, 5, 6);
    await book(AMY, 1, 2, { setup: 30 });
    const mine = (await occurrences(AMY)).find((o) => o.mine && o.kind === 'meeting')!;
    await expect(as(AMY, 'select update_occurrence($1,$2,$3,$4,$5,$6,$7,$8)', [mine.id, room, at(5), at(6), '改', '', false, 0]))
      .rejects.toThrow('no_room_time_overlap');
    const after = await occurrences(AMY);
    expect(after).toHaveLength(3);
    expect(after.find((o) => o.id === mine.id)!.title).toBe('週會');
  });
  it('只有本人或管理員能取消，取消後時段釋出', async () => {
    await book(AMY, 1, 2, { more: [[25, 26], [49, 50]] });
    const [first, second] = await occurrences(AMY);
    await expect(as(BEN, 'select cancel_occurrence($1,false)', [first.id])).rejects.toThrow('NOT_OWNER');
    expect((await as(AMY, 'select cancel_occurrence($1,true) n', [second.id]))[0].n).toBe(2);
    await book(BEN, 25, 26);
    await as(ADMIN, 'select cancel_occurrence($1,false)', [first.id]);
    expect((await as(AMY, 'select * from list_my_bookings()')).map((b) => b.status)).toEqual(['cancelled', 'cancelled', 'cancelled']);
  });
  it('使用中可提前結束，剩餘時段可再預約', async () => {
    await book(AMY, 0, 3);
    await book(AMY, 5, 6);
    const [now, later] = await occurrences(AMY);
    await expect(as(AMY, 'select release_occurrence($1)', [later.id])).rejects.toThrow('NOT_IN_USE');
    await as(AMY, 'select release_occurrence($1)', [now.id]);
    await book(BEN, 1, 3);
  });
  it('所有同仁都看得到主題與預約人；舊畫面送出不公開會被拒絕', async () => {
    await expect(book(AMY, 1, 2, { priv: true })).rejects.toThrow('bookings_always_public');
    await book(AMY, 1, 2);
    expect((await occurrences(BEN))[0]).toMatchObject({ title: '週會', description: '內容', organizer_email: 'amy@hok6.com.tw', mine: false });
  });
  it('升級後，先前不公開的預約也看得到主題與預約人', async () => {
    await book(AMY, 1, 2);
    await db.exec('alter table public.bookings drop constraint bookings_always_public; update public.bookings set is_private = true');
    await db.exec(readFileSync(new URL('../supabase/upgrades/2026-12-28-public-bookings.sql', import.meta.url), 'utf8'));
    expect((await occurrences(BEN))[0]).toMatchObject({ title: '週會', organizer_email: 'amy@hok6.com.tw', is_private: false });
    await expect(as(OUTSIDER, 'select * from list_occurrences($1,$2)', [at(0), at(9)])).rejects.toThrow('NOT_REGISTERED');
  });
  it('停用時段內不能預約，移除後可以', async () => {
    await expect(as(AMY, 'select admin_add_blackout($1,$2,$3,$4)', [room, at(1), at(9), '維修'])).rejects.toThrow('ADMIN_ONLY');
    await as(ADMIN, 'select admin_add_blackout($1,$2,$3,$4)', [room, at(1), at(9), '維修']);
    await expect(book(AMY, 2, 3)).rejects.toThrow('no_room_time_overlap');
    const [b] = await occurrences(AMY);
    expect(b.title).toBe('維修');
    await as(ADMIN, 'select admin_remove_blackout($1)', [b.id]);
    await book(AMY, 2, 3);
  });
});

describe('受邀者', () => {
  it('整理信箱，並標示目前使用者是否受邀', async () => {
    await book(AMY, 1, 2, { attendees: [' Ben@hok1.com.tw', 'ben@hok1.com.tw', 'amy@hok6.com.tw', 'guest@example.com'] });
    expect((await occurrences(BEN))[0]).toMatchObject({ title: '週會', invited: true, mine: false, attendees: ['ben@hok1.com.tw', 'guest@example.com'] });
    expect((await as(AMY, 'select * from list_my_bookings()'))[0].attendees).toHaveLength(2);
    await book(ADMIN, 3, 4, { attendees: ['guest@example.com'] });
    expect((await occurrences(BEN))[1]).toMatchObject({ title: '週會', invited: false, attendees: ['guest@example.com'] });
  });
  it('信箱格式不對就不成立；修改時沒帶名單則保留原名單', async () => {
    await expect(book(AMY, 1, 2, { attendees: ['不是信箱'] })).rejects.toThrow('BAD_EMAIL');
    await book(AMY, 1, 2, { attendees: ['guest@example.com'] });
    const [o] = await occurrences(AMY);
    const update = 'select update_occurrence($1,$2,$3,$4,$5,$6,$7,$8)';
    await as(AMY, update, [o.id, room, at(1), at(2), '改', '', false, 0]);
    expect((await occurrences(AMY))[0]).toMatchObject({ title: '改', attendees: ['guest@example.com'] });
    await as(AMY, update.replace('$8', '$8,$9'), [o.id, room, at(1), at(2), '改', '', false, 0, []]);
    expect((await occurrences(AMY))[0].attendees).toEqual([]);
  });
  it('可挑選的同仁只有啟用中的帳號，未登入者不能讀', async () => {
    await as(ADMIN, 'select admin_save_user($1,$2,$3)', [BEN, 'user', false]);
    expect((await as(AMY, 'select * from list_people()')).map((p) => p.email)).toEqual(['admin@hok6.com.tw', 'amy@hok6.com.tw']);
    await expect(as(OUTSIDER, 'select * from list_people()')).rejects.toThrow('NOT_REGISTERED');
  });
});

describe('公告、管理辦法與通訊錄', () => {
  const item = (patch: object) => JSON.stringify({
    title: '停電通知', body: '內容', image_urls: [], priority: 'normal', must_read: false, active: true, start_at: at(-1), end_at: null, ...patch,
  });
  it('只顯示期間內啟用的公告，已讀狀態各自獨立', async () => {
    await expect(as(AMY, 'select admin_save_announcement($1)', [item({})])).rejects.toThrow('ADMIN_ONLY');
    await expect(as(ADMIN, 'select admin_save_announcement($1)', [item({ image_urls: ['javascript:1'] })])).rejects.toThrow('BAD_IMAGE_URL');
    for (const patch of [{}, { title: '緊急', priority: 'urgent' }, { active: false }, { start_at: at(2) }, { start_at: at(-3), end_at: at(-2) }]) {
      await as(ADMIN, 'select admin_save_announcement($1)', [item(patch)]);
    }
    const list = await as(AMY, 'select * from list_announcements()');
    expect(list.map((a) => a.title)).toEqual(['緊急', '停電通知']);
    await as(AMY, 'select mark_announcements_read($1)', [[list[0].id]]);
    expect((await as(AMY, 'select * from list_announcements()')).map((a) => a.is_read)).toEqual([true, false]);
    expect((await as(BEN, 'select * from list_announcements()')).map((a) => a.is_read)).toEqual([false, false]);
    await as(ADMIN, 'select admin_delete_announcement($1)', [list[0].id]);
    expect(await as(ADMIN, 'select * from admin_list_announcements()')).toHaveLength(4);
  });
  it('管理辦法只有管理員能改', async () => {
    await expect(as(AMY, `select admin_save_page('policy','x')`)).rejects.toThrow('ADMIN_ONLY');
    await as(ADMIN, `select admin_save_page('policy','第一條')`);
    expect((await as(AMY, `select get_page('policy') b`))[0].b).toBe('第一條');
  });
  it('通訊錄與帳號合併，停用的帳號不列出', async () => {
    const rows = JSON.stringify([
      { email: 'Ben@hok1.com.tw', full_name: '別名', labels: ['社工'] }, { email: 'new@hok1.com.tw', full_name: '新同仁', labels: [] }, { email: '壞的', full_name: 'x' },
    ]);
    await expect(as(AMY, 'select admin_import_contacts($1,false)', [rows])).rejects.toThrow('ADMIN_ONLY');
    expect((await as(ADMIN, 'select admin_import_contacts($1,false) n', [rows]))[0].n).toBe(2);
    const list = await as(AMY, 'select * from list_contacts()');
    expect(list).toHaveLength(4);
    expect(list.find((p) => p.email === 'ben@hok1.com.tw')!.labels).toEqual(['社工']);
    await as(ADMIN, 'select admin_save_user($1,$2,$3)', [BEN, 'user', false]);
    expect((await as(AMY, 'select * from list_contacts()')).some((p) => p.email === 'ben@hok1.com.tw')).toBe(false);
  });
});

describe('使用紀錄', () => {
  it('包含已取消的會議', async () => {
    await book(AMY, 1, 2, { setup: 30 });
    await book(AMY, 5, 6);
    const [, , last] = await occurrences(AMY);
    await as(AMY, 'select cancel_occurrence($1,false)', [last.id]);
    const sql = 'select * from list_records($1,$2)';
    const rows = await as(BEN, sql, [at(-1), at(9)]);
    expect(rows.map((r) => [r.status, r.title, r.domain])).toEqual([['confirmed', '週會', 'hok6.com.tw'], ['cancelled', '週會', 'hok6.com.tw']]);
    expect((await as(ADMIN, sql, [at(-1), at(9)]))[0].organizer_email).toBe('amy@hok6.com.tw');
  });
});

describe('鑰匙', () => {
  it('記錄借用人；下一位登記時前一位記為轉交', async () => {
    await as(AMY, 'select borrow_key($1,$2)', [room, '']);
    await expect(as(AMY, 'select borrow_key($1,$2)', [room, ''])).rejects.toThrow('KEY_ALREADY_YOURS');
    await as(BEN, 'select borrow_key($1,$2)', [room, '']);
    const [current, previous] = await as(AMY, 'select * from list_keys()');
    expect(current).toMatchObject({ borrower_email: 'ben@hok1.com.tw', returned_at: null });
    expect(previous).toMatchObject({ borrower_email: 'amy@hok6.com.tw', returned_how: 'handover' });
    await expect(as(AMY, 'select return_key($1)', [current.id])).rejects.toThrow('NOT_FOUND');
    await as(BEN, 'select return_key($1)', [current.id]);
    expect((await as(AMY, 'select * from list_keys()')).every((k) => k.returned_at)).toBe(true);
  });
});

describe('管理', () => {
  it('可新增與停用場地，操作留下紀錄', async () => {
    const [r] = (await as(ADMIN, 'select * from list_rooms()')).slice(-1);
    await as(ADMIN, 'select admin_save_room($1)', [JSON.stringify({ ...r, active: false })]);
    expect(await as(AMY, 'select * from list_rooms()')).toHaveLength(8);
    await expect(book(AMY, 1, 2, { room: r.id })).rejects.toThrow('ROOM_UNAVAILABLE');
    await as(ADMIN, 'select admin_save_room($1)', [JSON.stringify({ ...r, active: true })]);
    expect((await as(ADMIN, 'select * from admin_list_audit()'))[0]).toMatchObject({ action: 'room.save' });
  });
});

describe('搬入舊站預約', () => {
  const NEW = '00000000-0000-0000-0000-000000000006';
  const old = (n: number, start: number, end: number, email: string) => {
    const id = (k: string) => `10000000-0000-0000-000${k}-00000000000${n}`;
    return {
      id: id('0'), organizer_email: email, organizer_name: '舊同仁', title: '舊會議', description: '',
      attendees: ['ben@hok1.com.tw'], created_at: at(-100),
      // 場佈故意排在會議前面，確認順序不影響結果
      occurrences: [
        { id: id('2'), room_id: room, parent_id: id('1'), kind: 'setup', start_at: at(start - 1), end_at: at(start) },
        { id: id('1'), room_id: room, parent_id: null, kind: 'meeting', start_at: at(start), end_at: at(end) },
      ],
    };
  };
  const load = (user: string, items: unknown[]) =>
    as(user, 'select admin_import_bookings($1) n', [JSON.stringify(items)]).then((r) => r[0].n);

  it('含過去的預約一併搬入，重複執行會略過', async () => {
    const items = [old(1, -40, -39, 'Old@hok6.com.tw'), old(2, 5, 6, 'amy@hok6.com.tw')];
    expect(await load(ADMIN, items)).toBe(2);
    expect(await load(ADMIN, items)).toBe(0);
    const rows = await occurrences(AMY);
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.mine && r.kind === 'meeting')).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'setup', organizer_email: 'old@hok6.com.tw', organizer_name: '舊同仁' });
  });
  it('本人第一次登入後接手舊預約並可取消', async () => {
    await load(ADMIN, [old(3, 5, 6, 'new@hok6.com.tw')]);
    await db.query(`insert into auth.users values ($1,'new@hok6.com.tw','{"provider":"google"}','{"full_name":"新同仁"}')`, [NEW]);
    expect((await as(NEW, 'select * from app_me()'))[0]).toMatchObject({ id: NEW, full_name: '新同仁', role: 'user' });
    const mine = await as(NEW, 'select * from list_my_bookings()');
    expect(mine).toHaveLength(1);
    expect((await as(NEW, 'select cancel_occurrence($1,false) n', [mine[0].id]))[0].n).toBe(1);
  });
  it('與現有預約重疊時整批退回；一般使用者不能搬', async () => {
    await book(BEN, 5, 6);
    await expect(load(ADMIN, [old(4, 20, 21, 'amy@hok6.com.tw'), old(5, 5, 6, 'amy@hok6.com.tw')])).rejects.toThrow('no_room_time_overlap');
    expect(await occurrences(AMY)).toHaveLength(1);
    await expect(load(AMY, [old(4, 20, 21, 'amy@hok6.com.tw')])).rejects.toThrow('ADMIN_ONLY');
  });
});

describe('通知信', () => {
  const KEY = 'test-key';
  const anon = (sql: string, params: unknown[] = []) => db.transaction(async (tx: Transaction) => {
    await tx.exec('set local role anon');
    return (await tx.query<Row>(sql, params)).rows;
  });
  const claim = () => anon('select * from mail_claim($1)', [KEY]);
  const enable = (on: boolean) => as(ADMIN, `select admin_save_mail(encode(sha256(convert_to($1,'UTF8')),'hex'), $2)`, [KEY, on]);
  beforeEach(async () => { await db.exec('delete from public.mail_outbox'); await enable(true); });

  it('沒有啟用時不排信', async () => {
    await enable(false);
    await book(AMY, 1, 2);
    await enable(true);
    expect(await claim()).toHaveLength(0);
  });

  it('只有連線碼正確才領得到信，一般使用者不能領', async () => {
    await book(AMY, 1, 2, { attendees: ['ben@hok1.com.tw'] });
    await expect(anon('select * from mail_claim($1)', ['wrong'])).rejects.toThrow('NOT_ALLOWED');
    await expect(anon('select * from mail_outbox')).rejects.toThrow('permission denied');
    await expect(as(AMY, 'select * from mail_claim($1)', [KEY])).rejects.toThrow('permission denied');
    await expect(as(AMY, 'select admin_mail_status()')).rejects.toThrow('ADMIN_ONLY');
    const [mail] = await claim();
    expect(mail).toMatchObject({ kind: 'created', payload: { title: '週會', organizer: { email: 'amy@hok6.com.tw' }, attendees: [{ email: 'ben@hok1.com.tw' }] } });
    expect(mail.payload.slots).toHaveLength(1);
    expect(await claim()).toHaveLength(0);
    await anon('select mail_done($1,$2,$3)', [KEY, mail.id, '']);
    const [{ s }] = await as(ADMIN, 'select admin_mail_status() s');
    expect(s.mails[0]).toMatchObject({ title: '週會', attendees: 1, failed: false });
    expect(s.mails[0].sent_at).toBeTruthy();
    expect((await as(AMY, 'select mail_active() a'))[0].a).toBe(true);
  });

  it('改時間、移除受邀者與取消都會通知；沒有變動就不寄', async () => {
    await book(AMY, 1, 2, { attendees: ['ben@hok1.com.tw', 'c@example.com'], more: [[25, 26], [49, 50]] });
    await claim();
    const mine = await as(AMY, 'select * from list_my_bookings() order by start_at');
    const update = (start: number, attendees: string[]) => as(AMY, 'select update_occurrence($1,$2,$3,$4,$5,$6,false,0,$7)',
      [mine[0].id, room, at(start), at(start + 1), '週會', '內容', attendees]);
    await update(1, ['ben@hok1.com.tw', 'c@example.com']);
    expect(await claim()).toHaveLength(0);
    await update(3, ['ben@hok1.com.tw', 'c@example.com']);
    const moved = await claim();
    expect(moved.map((m) => [m.kind, m.payload.slots.length])).toEqual([['updated', 1]]);
    expect(moved[0].payload.note).not.toBe('');
    await update(3, ['ben@hok1.com.tw']);
    const removed = await claim();
    expect(removed.map((m) => [m.kind, m.payload.attendees.length, m.payload.slots.length])).toEqual([['updated', 1, 3], ['removed', 1, 3]]);
    await as(ADMIN, 'select cancel_occurrence($1, true)', [mine[1].id]);
    const [cancelled] = await claim();
    expect(cancelled).toMatchObject({ kind: 'cancelled' });
    expect(cancelled.payload.slots).toHaveLength(2);
    expect(cancelled.payload.note).toContain('管理員');
  });
});

describe('同步 Google 日曆', () => {
  const KEY = 'test-key';
  const anon = (sql: string, params: unknown[] = []) => db.transaction(async (tx: Transaction) => {
    await tx.exec('set local role anon');
    return (await tx.query<Row>(sql, params)).rows;
  });
  const claim = () => anon('select * from calendar_claim($1)', [KEY]);
  const done = (r: Row, error = '') => anon('select calendar_done($1,$2,$3,$4)', [KEY, r.id, r.version, error]);
  const drain = async () => { const rows = await claim(); for (const r of rows) await done(r); return rows; };
  const enable = (on: boolean) => as(ADMIN, 'select admin_save_calendar($1)', [on]);
  beforeEach(async () => {
    await db.exec('delete from public.calendar_sync; delete from public.mail_outbox');
    await as(ADMIN, `select admin_save_mail(encode(sha256(convert_to($1,'UTF8')),'hex'), true)`, [KEY]);
    await claim();
    await enable(true);
  });

  it('同步程式沒有回應時不能啟用；停用時不同步新預約', async () => {
    await enable(false);
    await book(AMY, 1, 2);
    await enable(true);
    expect(await claim()).toHaveLength(0);
    await db.exec('update public.mail_settings set calendar_seen_at = null');
    await expect(enable(true)).rejects.toThrow('CALENDAR_NOT_CONNECTED');
    expect((await as(AMY, 'select calendar_active() a'))[0].a).toBe(false);
  });
  it('一般使用者不能領取或設定', async () => {
    await expect(anon('select * from calendar_claim($1)', ['wrong'])).rejects.toThrow('NOT_ALLOWED');
    await expect(as(AMY, 'select * from calendar_claim($1)', [KEY])).rejects.toThrow('permission denied');
    await expect(as(AMY, 'select admin_save_calendar(true)')).rejects.toThrow('ADMIN_ONLY');
    await expect(as(AMY, 'select admin_calendar_status()')).rejects.toThrow('ADMIN_ONLY');
    await expect(as(AMY, 'select * from public.calendar_sync')).rejects.toThrow('permission denied');
  });
  it('新預約、改時間、改主題、提前結束與取消都會同步，場佈不會', async () => {
    await book(AMY, 0, 3, { setup: 30, attendees: ['ben@hok1.com.tw'], more: [[25, 26]] });
    const [mail] = await anon('select * from mail_claim($1)', [KEY]);
    expect(mail.payload).toMatchObject({ calendar: true, series: 2 });
    const first = await drain();
    expect(first).toHaveLength(2);
    expect(first[0].payload).toMatchObject({ cancelled: false, series: 2, title: '週會', organizer: { email: 'amy@hok6.com.tw' }, attendees: [{ email: 'ben@hok1.com.tw' }] });
    expect(await claim()).toHaveLength(0);
    const [now, later] = await as(AMY, 'select * from list_my_bookings() order by start_at');
    const update = (title: string, start: number) => as(AMY, 'select update_occurrence($1,$2,$3,$4,$5,$6,false,0)', [later.id, room, at(start), at(start + 1), title, '內容']);
    await update('週會', 25);
    expect(await claim()).toHaveLength(0);
    await update('週會', 27);
    expect((await drain()).map((r) => r.id)).toEqual([later.id]);
    await update('改名', 27);
    expect((await drain()).map((r) => r.payload.title)).toEqual(['改名', '改名']);
    await as(AMY, 'select release_occurrence($1)', [now.id]);
    expect((await drain()).map((r) => r.id)).toEqual([now.id]);
    await as(AMY, 'select cancel_occurrence($1,false)', [later.id]);
    expect((await drain()).map((r) => [r.id, r.payload.cancelled])).toEqual([[later.id, true]]);
  });
  it('同步途中又改時間會再同步一次；失敗會留下原因並稍後重試', async () => {
    await book(AMY, 1, 2);
    const [r] = await claim();
    await as(AMY, 'select update_occurrence($1,$2,$3,$4,$5,$6,false,0)', [r.id, room, at(4), at(5), '週會', '內容']);
    await done(r);
    const [again] = await claim();
    expect(again.version).toBe(2);
    await done(again, '額度用完');
    expect(await claim()).toHaveLength(0);
    expect((await as(ADMIN, 'select admin_calendar_status() s'))[0].s).toMatchObject({ enabled: true, pending: 1, problems: [{ title: '週會', error: '額度用完' }] });
    await db.exec(`update public.calendar_sync set claimed_at = now() - interval '6 minutes'`);
    expect(await claim()).toHaveLength(1);
  });
  it('升級檔與完整的資料庫定義一致', () => {
    const read = (f: string) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
    const schema = read('schema.sql');
    const functions = read('upgrades/2026-12-29-calendar.sql').match(/create (?:or replace )?function[\s\S]*?\nend \$\$;/g)!;
    expect(functions).toHaveLength(7);
    for (const f of functions) expect(schema).toContain(f.replace('or replace ', ''));
  });
});

// Supabase 的 API 連線會拒絕沒有 WHERE 的 UPDATE 與 DELETE，PGlite 不會，所以直接檢查原始碼
it('資料庫函式的 UPDATE 與 DELETE 都有 WHERE', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8').replace(/--.*/g, '');
  const statements = sql.match(/\b(?:update\s+public\.\w+[^;]*?\bset\b|delete\s+from)[^;]*;/gi) ?? [];
  expect(statements.length).toBeGreaterThan(10);
  expect(statements.filter((s) => !/\bwhere\b/i.test(s))).toEqual([]);
});
