-- 加入自動同步 Google 日曆。已啟用的資料庫執行一次；執行後要在管理中心啟用才會開始同步。
begin;
create or replace function public.queue_mail(p_booking uuid, p_kind text, p_slots uuid[], p_attendees text[], p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare v_calendar boolean;
begin
  select calendar_enabled into v_calendar from public.mail_settings;
  if v_calendar and p_kind = 'created' then
    insert into public.calendar_sync(occurrence_id) select unnest(p_slots) on conflict do nothing;
  end if;
  if not exists (select 1 from public.mail_settings where enabled) then return; end if;
  insert into public.mail_outbox(kind, payload)
  select p_kind, jsonb_build_object(
    'title', b.title, 'description', b.description, 'note', p_note,
    -- 已自動同步到 Google 日曆時，信裡不再請收件人自己加入
    'calendar', v_calendar and not exists (select 1 from unnest(p_slots) e where not exists (
      select 1 from public.calendar_sync c where c.occurrence_id = e)),
    'series', (select count(*) from public.booking_occurrences m where m.booking_id = b.id and m.kind = 'meeting'),
    'organizer', jsonb_build_object('name', o.full_name, 'email', o.email),
    'attendees', public.mail_people(p_attendees),
    'slots', (select jsonb_agg(jsonb_build_object('id', x.id, 'start', x.start_at, 'end', x.end_at,
        'room', concat_ws(' ', r.building, nullif(r.floor, ''), r.name)) order by x.start_at)
      from public.booking_occurrences x join public.rooms r on r.id = x.room_id where x.id = any(p_slots)))
  from public.bookings b join public.profiles o on o.id = b.organizer_id
  where b.id = p_booking and cardinality(p_slots) > 0;
end $$;

-- 自動同步 Google 日曆 -----------------------------------------------------
-- 在通知信的同一支 Google Apps Script 建立日曆活動，邀請預約人與受邀者。這裡只記「哪一場要同步、
-- 同步到第幾版」；內容在領取時才讀，所以連續修改只會同步最後的結果。只包含啟用後建立的預約，
-- 從舊站搬來的不同步，以免與同仁日曆裡原有的活動重複。
alter table public.mail_settings
  add column calendar_enabled boolean not null default false,
  add column calendar_seen_at timestamptz;

create table public.calendar_sync (
  occurrence_id uuid primary key,  -- 不設外鍵：場次被刪除時，仍要移除日曆上的活動
  version integer not null default 1,
  synced integer not null default 0,
  attempts integer not null default 0,
  claimed_at timestamptz,
  synced_at timestamptz,
  error text not null default ''
);
create index calendar_sync_pending_idx on public.calendar_sync(occurrence_id) where synced < version;

create function public.touch_calendar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'bookings' then
    update public.calendar_sync c set version = c.version + 1, attempts = 0, claimed_at = null
    from public.booking_occurrences o
    where o.id = c.occurrence_id and o.booking_id = new.id and o.status = 'confirmed' and o.end_at > now();
  else
    update public.calendar_sync c set version = c.version + 1, attempts = 0, claimed_at = null
    where c.occurrence_id = old.id;
  end if;
  return null;
end $$;
create trigger bookings_calendar after update on public.bookings for each row
  when ((old.title, old.description, old.attendees) is distinct from (new.title, new.description, new.attendees))
  execute function public.touch_calendar();
create trigger occurrences_calendar after update on public.booking_occurrences for each row
  when ((old.room_id, old.start_at, old.end_at, old.status) is distinct from (new.room_id, new.start_at, new.end_at, new.status))
  execute function public.touch_calendar();
create trigger occurrences_calendar_delete after delete on public.booking_occurrences for each row
  execute function public.touch_calendar();

-- 畫面用：同步程式最近有來領取才算正常
create function public.calendar_active() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  return exists (select 1 from public.mail_settings where calendar_enabled and calendar_seen_at > now() - interval '15 minutes');
end $$;

-- cancelled 為 true，或 payload 為 null（場次已刪除）時，要移除活動
create function public.calendar_claim(p_key text, p_limit integer default 20)
returns table (id uuid, version integer, payload jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_mailer(p_key);
  update public.mail_settings s set calendar_seen_at = now() where s.id;
  if not exists (select 1 from public.mail_settings s where s.calendar_enabled) then return; end if;
  return query
  with hit as (
    update public.calendar_sync c set claimed_at = now(), attempts = c.attempts + 1
    where c.occurrence_id in (
      select x.occurrence_id from public.calendar_sync x
      left join public.booking_occurrences o on o.id = x.occurrence_id
      where x.synced < x.version and x.attempts < 20
        and (x.claimed_at is null or x.claimed_at < now() - x.attempts * interval '5 minutes')
      order by o.created_at, o.start_at limit least(greatest(p_limit, 1), 50) for update of x skip locked)
    returning c.occurrence_id, c.version)
  select h.occurrence_id, h.version, case when o.id is not null then jsonb_build_object('cancelled', o.status = 'cancelled',
    'title', b.title, 'description', b.description, 'start', o.start_at, 'end', o.end_at,
    'room', concat_ws(' ', r.building, nullif(r.floor, ''), r.name),
    'organizer', jsonb_build_object('name', p.full_name, 'email', p.email),
    'attendees', public.mail_people(b.attendees),
    'series', (select count(*) from public.booking_occurrences m where m.booking_id = b.id and m.kind = 'meeting')) end
  from hit h
  left join public.booking_occurrences o on o.id = h.occurrence_id
  left join public.bookings b on b.id = o.booking_id
  left join public.profiles p on p.id = b.organizer_id
  left join public.rooms r on r.id = o.room_id;
end $$;

-- 同步途中又被修改時，版本較新，下一輪會再同步一次
create function public.calendar_done(p_key text, p_id uuid, p_version integer, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_mailer(p_key);
  if coalesce(p_error, '') = '' then
    update public.calendar_sync set synced = greatest(synced, p_version), synced_at = now(), error = ''
    where occurrence_id = p_id;
  else
    update public.calendar_sync set error = left(p_error, 500) where occurrence_id = p_id and version = p_version;
  end if;
end $$;

create function public.admin_calendar_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select jsonb_build_object('enabled', s.calendar_enabled, 'last_seen_at', s.calendar_seen_at,
    'synced', (select count(*) from public.calendar_sync c where c.synced = c.version),
    'pending', (select count(*) from public.calendar_sync c where c.synced < c.version),
    'problems', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select c.occurrence_id as id, coalesce(b.title, '') as title, o.start_at, o.end_at, c.error
      from public.calendar_sync c
      left join public.booking_occurrences o on o.id = c.occurrence_id
      left join public.bookings b on b.id = o.booking_id
      where c.synced < c.version and c.error <> '' order by o.start_at limit 20) x), '[]'))
  from public.mail_settings s);
end $$;

-- 停用期間的新預約不會同步；已同步的活動若有修改或取消，重新啟用後會補上
create function public.admin_save_calendar(p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin();
begin
  if p_enabled and not exists (select 1 from public.mail_settings where calendar_seen_at > now() - interval '15 minutes') then
    raise exception 'CALENDAR_NOT_CONNECTED';
  end if;
  update public.mail_settings set calendar_enabled = p_enabled where id;
  -- 之前失敗到停止重試的，重新啟用時再試一次
  update public.calendar_sync set attempts = 0, claimed_at = null where p_enabled and synced < version;
  perform public.write_audit(u.id, 'calendar.save', case when p_enabled then '啟用' else '停用' end);
end $$;

alter table public.calendar_sync enable row level security;
revoke all on public.calendar_sync from public, anon, authenticated;
revoke all on function
  public.touch_calendar(), public.calendar_active(), public.calendar_claim(text, integer), public.calendar_done(text, uuid, integer, text),
  public.admin_calendar_status(), public.admin_save_calendar(boolean)
from public, anon, authenticated;
grant execute on function public.calendar_active(), public.admin_calendar_status(), public.admin_save_calendar(boolean) to authenticated;
-- 同步程式沒有登入，改以連線碼驗證
grant execute on function public.calendar_claim(text, integer), public.calendar_done(text, uuid, integer, text) to anon;
commit;
