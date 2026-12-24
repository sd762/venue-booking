-- 加入自動通知信。已啟用的資料庫執行一次；只新增資料表與函式，並讓預約的建立、變更、取消排入寄信。
begin;
-- 9. 通知信 ------------------------------------------------------------------
-- 預約成立、變更、取消時把信件內容放進 mail_outbox，由公司信箱的 Google Apps Script（mail/）
-- 每分鐘來領取並寄出。程式用自己產生的連線碼證明身分，這裡只存連線碼的 SHA-256。
create table public.mail_settings (
  id boolean primary key default true check (id),
  key_hash text check (key_hash ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default false,
  last_seen_at timestamptz
);
insert into public.mail_settings default values;

create table public.mail_outbox (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('created', 'updated', 'cancelled', 'removed')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz,
  error text not null default ''
);
create index mail_outbox_pending_idx on public.mail_outbox(id) where sent_at is null;

create function public.mail_people(p_emails text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('email', e.email,
    'name', coalesce(nullif(p.full_name, ''), c.full_name, '')) order by e.n), '[]')
  from unnest(p_emails) with ordinality as e(email, n)
  left join public.profiles p on p.email = e.email
  left join public.contacts c on c.email = e.email
$$;

-- 沒有啟用寄信時不留資料，避免日後啟用時寄出過期的通知
create function public.queue_mail(p_booking uuid, p_kind text, p_slots uuid[], p_attendees text[], p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.mail_settings where enabled) then return; end if;
  insert into public.mail_outbox(kind, payload)
  select p_kind, jsonb_build_object(
    'title', b.title, 'description', b.description, 'note', p_note,
    'organizer', jsonb_build_object('name', o.full_name, 'email', o.email),
    'attendees', public.mail_people(p_attendees),
    'slots', (select jsonb_agg(jsonb_build_object('id', x.id, 'start', x.start_at, 'end', x.end_at,
        'room', concat_ws(' ', r.building, nullif(r.floor, ''), r.name)) order by x.start_at)
      from public.booking_occurrences x join public.rooms r on r.id = x.room_id where x.id = any(p_slots)))
  from public.bookings b join public.profiles o on o.id = b.organizer_id
  where b.id = p_booking and cardinality(p_slots) > 0;
end $$;

-- 畫面用：寄信程式最近有來領信才算正常
create function public.mail_active() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  return exists (select 1 from public.mail_settings where enabled and last_seen_at > now() - interval '15 minutes');
end $$;

create function public.require_mailer(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.mail_settings set last_seen_at = now()
  where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'NOT_ALLOWED'; end if;
end $$;

create function public.mail_claim(p_key text, p_limit integer default 20)
returns table (id bigint, kind text, payload jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_mailer(p_key);
  delete from public.mail_outbox m where m.created_at < now() - interval '30 days';
  return query
  update public.mail_outbox m set claimed_at = now(), attempts = m.attempts + 1
  where m.id in (
    select x.id from public.mail_outbox x
    where x.sent_at is null and x.attempts < 5 and x.created_at > now() - interval '2 days'
      and (x.claimed_at is null or x.claimed_at < now() - interval '10 minutes')
    order by x.id limit least(greatest(p_limit, 1), 50) for update skip locked)
  returning m.id, m.kind, m.payload;
end $$;

create function public.mail_done(p_key text, p_id bigint, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_mailer(p_key);
  update public.mail_outbox set sent_at = case when coalesce(p_error, '') = '' then now() end,
    error = left(coalesce(p_error, ''), 500)
  where id = p_id and sent_at is null;
end $$;

create function public.admin_mail_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return (select jsonb_build_object('connected', key_hash is not null, 'enabled', enabled, 'last_seen_at', last_seen_at,
    'mails', coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (
      select m.id, m.kind, m.payload->>'title' as title, m.payload->'organizer'->>'name' as organizer,
        jsonb_array_length(m.payload->'attendees') as attendees, m.created_at, m.sent_at, m.error,
        m.sent_at is null and (m.attempts >= 5 or m.created_at < now() - interval '2 days') as failed
      from public.mail_outbox m order by m.id desc limit 100) x), '[]'))
  from public.mail_settings);
end $$;

-- p_key_hash 留空時沿用原本的連線碼
create function public.admin_save_mail(p_key_hash text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin();
begin
  update public.mail_settings set key_hash = coalesce(nullif(lower(trim(p_key_hash)), ''), key_hash), enabled = p_enabled where id;
  if p_enabled and exists (select 1 from public.mail_settings where key_hash is null) then raise exception 'MAIL_NOT_CONNECTED'; end if;
  perform public.write_audit(u.id, 'mail.save', case when p_enabled then '啟用' else '停用' end);
end $$;

create or replace function public.create_booking(
  p_request_id uuid, p_room_id uuid, p_title text, p_description text,
  p_is_private boolean, p_setup_minutes integer, p_slots jsonb,
  p_attendees text[] default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  u public.profiles := public.require_user();
  v_booking uuid; v_occ uuid; v_owner uuid; s record;
begin
  select b.id, b.organizer_id into v_booking, v_owner
  from public.bookings b where b.request_id = p_request_id;
  if v_booking is not null then
    if v_owner <> u.id then raise exception 'NOT_OWNER'; end if;
    return v_booking;  -- 同一次送出重試，不重複建立
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) not between 1 and 180 then
    raise exception 'BAD_SLOTS';
  end if;
  if coalesce(p_setup_minutes, 0) not between 0 and 120 then raise exception 'BAD_SETUP'; end if;

  insert into public.bookings(request_id, organizer_id, title, description, is_private, attendees)
  values (p_request_id, u.id, trim(p_title), coalesce(trim(p_description), ''), coalesce(p_is_private, false),
    public.clean_attendees(p_attendees, u.email))
  returning id into v_booking;

  for s in select x.start, x."end" from jsonb_to_recordset(p_slots)
           as x(start timestamptz, "end" timestamptz) loop
    perform public.require_bookable(p_room_id, s."end");
    insert into public.booking_occurrences(booking_id, room_id, start_at, end_at)
    values (v_booking, p_room_id, s.start, s."end") returning id into v_occ;
    if p_setup_minutes > 0 then
      insert into public.booking_occurrences(booking_id, room_id, parent_id, kind, start_at, end_at)
      values (v_booking, p_room_id, v_occ, 'setup',
        s.start - make_interval(mins => p_setup_minutes), s.start);
    end if;
  end loop;
  perform public.write_audit(u.id, 'booking.create', public.room_label(p_room_id) || '，' ||
    jsonb_array_length(p_slots) || ' 場，首場 ' || (select public.slot_label(min(o.start_at), min(o.end_at))
      from public.booking_occurrences o where o.booking_id = v_booking and o.kind = 'meeting'));
  perform public.queue_mail(v_booking, 'created',
    (select array_agg(o.id) from public.booking_occurrences o where o.booking_id = v_booking and o.kind = 'meeting'),
    (select b.attendees from public.bookings b where b.id = v_booking));
  return v_booking;
end $$;

create or replace function public.update_occurrence(
  p_id uuid, p_room_id uuid, p_start timestamptz, p_end timestamptz,
  p_title text, p_description text, p_is_private boolean, p_setup_minutes integer,
  p_attendees text[] default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u public.profiles := public.require_user(); o public.booking_occurrences;
  v_old public.bookings; v_new public.bookings; v_slots uuid[]; v_removed text[];
begin
  o := public.lock_own_occurrence(p_id);
  if o.end_at <= now() then raise exception 'PAST_TIME'; end if;
  select * into v_old from public.bookings where id = o.booking_id;
  if coalesce(p_setup_minutes, 0) not between 0 and 120 then raise exception 'BAD_SETUP'; end if;
  perform public.require_bookable(p_room_id, p_end);
  update public.bookings set title = trim(p_title), description = coalesce(trim(p_description), ''),
    is_private = coalesce(p_is_private, false),
    attendees = case when p_attendees is null then attendees else public.clean_attendees(p_attendees,
      (select p.email from public.profiles p where p.id = organizer_id)) end
  where id = o.booking_id returning * into v_new;
  delete from public.booking_occurrences where parent_id = o.id;
  update public.booking_occurrences set room_id = p_room_id, start_at = p_start, end_at = p_end
  where id = o.id;
  if p_setup_minutes > 0 then
    insert into public.booking_occurrences(booking_id, room_id, parent_id, kind, start_at, end_at)
    values (o.booking_id, p_room_id, o.id, 'setup',
      p_start - make_interval(mins => p_setup_minutes), p_start);
  end if;
  perform public.write_audit(u.id, 'booking.update',
    public.room_label(o.room_id) || ' ' || public.slot_label(o.start_at, o.end_at) || ' 改為 ' ||
    public.room_label(p_room_id) || ' ' || public.slot_label(p_start, p_end));

  -- 主題、說明、受邀者屬於整個系列，有變動時列出所有還沒結束的場次
  select array_agg(x.id) into v_slots from public.booking_occurrences x
  where x.booking_id = o.booking_id and x.kind = 'meeting' and x.status = 'confirmed' and x.end_at > now()
    and (x.id = o.id or (v_old.title, v_old.description, v_old.attendees) is distinct from (v_new.title, v_new.description, v_new.attendees));
  if (v_old.title, v_old.description, v_old.attendees, o.room_id, o.start_at, o.end_at)
    is distinct from (v_new.title, v_new.description, v_new.attendees, p_room_id, p_start, p_end) then
    perform public.queue_mail(o.booking_id, 'updated', v_slots, v_new.attendees,
      case when (o.room_id, o.start_at, o.end_at) is distinct from (p_room_id, p_start, p_end)
        then public.room_label(o.room_id) || ' ' || public.slot_label(o.start_at, o.end_at) else '' end);
  end if;
  v_removed := array(select unnest(v_old.attendees) except select unnest(v_new.attendees) order by 1);
  if cardinality(v_removed) > 0 then
    perform public.queue_mail(o.booking_id, 'removed', v_slots, v_removed);
  end if;
end $$;

create or replace function public.cancel_occurrence(p_id uuid, p_following boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user(); o public.booking_occurrences; n integer; v_slots uuid[];
begin
  o := public.lock_own_occurrence(p_id);
  if o.end_at <= now() then raise exception 'PAST_TIME'; end if;
  with hit as (
    update public.booking_occurrences t set status = 'cancelled', cancelled_at = now()
    where t.kind = 'meeting' and t.status = 'confirmed' and (
      t.id = o.id or (p_following and t.booking_id = o.booking_id and t.start_at >= o.start_at))
    returning t.id
  ), kids as (
    update public.booking_occurrences t set status = 'cancelled', cancelled_at = now()
    where t.parent_id in (select id from hit) returning t.id
  ) select count(*), array_agg(id) into n, v_slots from hit;
  perform public.write_audit(u.id, 'booking.cancel', public.room_label(o.room_id) || ' ' ||
    public.slot_label(o.start_at, o.end_at) || case when n > 1 then ' 起共 ' || n || ' 場' else '' end);
  perform public.queue_mail(o.booking_id, 'cancelled', v_slots,
    (select b.attendees from public.bookings b where b.id = o.booking_id),
    case when u.id <> (select b.organizer_id from public.bookings b where b.id = o.booking_id) then '由管理員 ' || u.full_name || ' 取消' else '' end);
  return n;
end $$;

alter table public.mail_settings enable row level security;
alter table public.mail_outbox enable row level security;
revoke all on public.mail_settings, public.mail_outbox from public, anon, authenticated;
revoke all on function
  public.mail_people(text[]), public.queue_mail(uuid, text, uuid[], text[], text), public.mail_active(), public.require_mailer(text), public.mail_claim(text, integer),
  public.mail_done(text, bigint, text), public.admin_mail_status(), public.admin_save_mail(text, boolean)
from public, anon, authenticated;
grant execute on function public.mail_active(), public.admin_mail_status(), public.admin_save_mail(text, boolean) to authenticated;
-- 寄信程式沒有登入，改以連線碼驗證
grant execute on function public.mail_claim(text, integer), public.mail_done(text, bigint, text) to anon;
commit;
