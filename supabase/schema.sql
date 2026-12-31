-- 場地預約系統資料庫。在新的 Supabase 專案 SQL Editor 執行一次。
-- 瀏覽器不能直接讀寫資料表，只能呼叫下方開放給登入者的函式。
begin;
create extension if not exists btree_gist with schema extensions;

-- 1. 資料表 ------------------------------------------------------------------
create table public.allowed_domains (
  domain text primary key check (domain = lower(domain))
);

-- 名單上的信箱第一次登入時會成為管理員
create table public.initial_admins (
  email text primary key check (email = lower(email))
);

create table public.profiles (
  -- 登入過的人等於 auth.users 的 id；從舊站搬來、還沒登入過的人先用隨機 id，第一次登入時由 app_me 換成本人的
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null default '',
  role text not null default 'user' check (role in ('user', 'admin')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  building text not null check (length(trim(building)) > 0),
  floor text not null default '',
  capacity integer not null check (capacity > 0),
  equipment text[] not null default '{}',
  color text not null default '#1f7a5c' check (color ~ '^#[0-9a-fA-F]{6}$'),
  requires_key boolean not null default true,
  usage_note text not null default '',
  sort_order integer not null default 0,
  active boolean not null default true
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  organizer_id uuid not null references public.profiles(id) on update cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 2000),
  -- 所有預約都公開，同仁才知道要找誰協調場地；欄位只為了相容既有函式而保留
  is_private boolean not null default false constraint bookings_always_public check (not is_private),
  -- 受邀者信箱，小寫、不重複；主題與受邀者都屬於整個系列
  attendees text[] not null default '{}' check (cardinality(attendees) <= 100),
  created_at timestamptz not null default now()
);

create table public.booking_occurrences (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete cascade,
  room_id uuid not null references public.rooms(id),
  parent_id uuid references public.booking_occurrences(id) on delete cascade,
  kind text not null default 'meeting' check (kind in ('meeting', 'setup', 'blackout')),
  blackout_reason text,
  start_at timestamptz not null,
  end_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint occurrences_valid_period check (end_at > start_at),
  constraint occurrences_kind_shape check (
    (kind = 'blackout' and booking_id is null and blackout_reason is not null)
    or (kind = 'meeting' and booking_id is not null and parent_id is null)
    or (kind = 'setup' and booking_id is not null and parent_id is not null)
  ),
  -- 同一場地的時段不能重疊；兩個人同時送出也只有一筆會成功
  constraint no_room_time_overlap exclude using gist (
    room_id with =, tstzrange(start_at, end_at, '[)') with &&
  ) where (status = 'confirmed')
);
create index occurrences_start_idx on public.booking_occurrences(start_at);
create index occurrences_booking_idx on public.booking_occurrences(booking_id);
create index occurrences_parent_idx on public.booking_occurrences(parent_id);
create index bookings_organizer_idx on public.bookings(organizer_id);
create index bookings_attendees_idx on public.bookings using gin (attendees);

create table public.key_loans (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id),
  borrower_id uuid not null references public.profiles(id) on update cascade,
  borrowed_at timestamptz not null default now(),
  returned_at timestamptz,
  returned_how text check (returned_how in ('returned', 'handover')),
  note text not null default '' check (length(note) <= 500),
  constraint key_loans_return_shape check ((returned_at is null) = (returned_how is null))
);
-- 一把鑰匙同一時間只會在一個人手上
create unique index key_loans_one_open on public.key_loans(room_id) where returned_at is null;
create index key_loans_history_idx on public.key_loans(borrowed_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on update cascade on delete set null,
  action text not null,
  summary text not null,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs(created_at desc);

-- 2. 內部函式 ----------------------------------------------------------------
create function public.require_user() returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = auth.uid();
  if p.id is null then raise exception 'NOT_REGISTERED'; end if;
  if not p.active then raise exception 'ACCOUNT_DISABLED'; end if;
  return p;
end $$;

create function public.require_admin() returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare p public.profiles := public.require_user();
begin
  if p.role <> 'admin' then raise exception 'ADMIN_ONLY'; end if;
  return p;
end $$;

create function public.write_audit(p_actor uuid, p_action text, p_summary text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs(actor_id, action, summary) values (p_actor, p_action, p_summary);
$$;

create function public.room_label(p_room uuid) returns text
language sql stable security definer set search_path = '' as $$
  select building || ' ' || name from public.rooms where id = p_room;
$$;

create function public.slot_label(p_start timestamptz, p_end timestamptz) returns text
language sql stable set search_path = '' as $$
  select to_char(p_start at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI') || '–' ||
         to_char(p_end at time zone 'Asia/Taipei', 'HH24:MI');
$$;

create function public.require_bookable(p_room uuid, p_end timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.rooms where id = p_room and active) then
    raise exception 'ROOM_UNAVAILABLE';
  end if;
  if p_end <= now() then raise exception 'PAST_TIME'; end if;
end $$;

-- 整理受邀者信箱：去空白、轉小寫、去重複、排除主辦人；格式不對就整筆退回
create function public.clean_attendees(p_emails text[], p_organizer text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare v text[];
begin
  select coalesce(array_agg(distinct e order by e), '{}') into v
  from (select lower(trim(x)) as e from unnest(p_emails) x) t
  where e <> '' and e <> p_organizer;
  if exists (select 1 from unnest(v) e where length(e) > 254 or e !~ '^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$') then
    raise exception 'BAD_EMAIL';
  end if;
  if cardinality(v) > 100 then raise exception 'TOO_MANY_ATTENDEES'; end if;
  return v;
end $$;

-- 取得可由目前使用者管理的會議場次（本人或管理員），並鎖定該列
create function public.lock_own_occurrence(p_id uuid) returns public.booking_occurrences
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user(); o public.booking_occurrences;
begin
  select * into o from public.booking_occurrences
  where id = p_id and kind = 'meeting' and status = 'confirmed' for update;
  if o.id is null then raise exception 'NOT_FOUND'; end if;
  if u.role <> 'admin' and not exists (
    select 1 from public.bookings where id = o.booking_id and organizer_id = u.id
  ) then raise exception 'NOT_OWNER'; end if;
  return o;
end $$;

-- 3. 登入 --------------------------------------------------------------------
-- 只接受 Google 登入且網域在名單內的帳號；每次呼叫不會改動角色或啟用狀態。
create function public.app_me()
returns table (id uuid, email text, full_name text, role text)
language plpgsql security definer set search_path = '' as $$
declare a auth.users; v_email text; p public.profiles;
begin
  select * into a from auth.users x where x.id = auth.uid();
  if a.id is null then raise exception 'NOT_SIGNED_IN'; end if;
  v_email := lower(a.email);
  if coalesce(a.raw_app_meta_data ->> 'provider', '') <> 'google' or not exists (
    select 1 from public.allowed_domains d where d.domain = split_part(v_email, '@', 2)
  ) then raise exception 'DOMAIN_NOT_ALLOWED'; end if;

  -- 從舊站搬來的同仁第一次登入：把保留的資料（含舊預約）接到本人的帳號
  update public.profiles t set id = a.id,
    full_name = coalesce(nullif(a.raw_user_meta_data ->> 'full_name', ''), t.full_name),
    role = case when exists (select 1 from public.initial_admins i where i.email = v_email) then 'admin' else t.role end
  where t.email = v_email and t.id <> a.id
    and not exists (select 1 from auth.users x where x.id = t.id);

  insert into public.profiles as t (id, email, full_name, role) values (
    a.id, v_email,
    coalesce(nullif(a.raw_user_meta_data ->> 'full_name', ''), split_part(v_email, '@', 1)),
    case when exists (select 1 from public.initial_admins i where i.email = v_email)
      then 'admin' else 'user' end
  ) on conflict on constraint profiles_pkey do nothing;

  p := public.require_user();
  return query select p.id, p.email, p.full_name, p.role;
end $$;

-- 4. 查詢 --------------------------------------------------------------------
create function public.list_rooms() returns setof public.rooms
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  return query select * from public.rooms r
    where r.active or u.role = 'admin' order by r.sort_order, r.building, r.name;
end $$;

-- 邀請與會人員時可以挑選的同仁（登入過且啟用中的帳號）
create function public.list_people() returns table (email text, full_name text)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  return query select p.email, p.full_name from public.profiles p where p.active order by p.full_name, p.email;
end $$;

create function public.list_occurrences(p_from timestamptz, p_to timestamptz)
returns table (
  id uuid, booking_id uuid, room_id uuid, parent_id uuid, kind text,
  start_at timestamptz, end_at timestamptz, title text, description text,
  organizer_name text, organizer_email text, is_private boolean, mine boolean,
  invited boolean, attendees text[]
)
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  if p_to - p_from > interval '800 days' then raise exception 'RANGE_TOO_LARGE'; end if;
  return query
  select o.id, o.booking_id, o.room_id, o.parent_id, o.kind, o.start_at, o.end_at,
    case when o.kind = 'blackout' then o.blackout_reason else b.title end,
    b.description,
    p.full_name,
    p.email,
    coalesce(b.is_private, false),
    coalesce(b.organizer_id = u.id, false),
    coalesce(u.email = any(b.attendees), false),
    coalesce(b.attendees, '{}'::text[])
  from public.booking_occurrences o
  left join public.bookings b on b.id = o.booking_id
  left join public.profiles p on p.id = b.organizer_id
  where o.status = 'confirmed' and o.start_at < p_to and o.end_at > p_from
  order by o.start_at;
end $$;

create function public.list_my_bookings()
returns table (
  id uuid, booking_id uuid, room_id uuid, start_at timestamptz, end_at timestamptz,
  status text, title text, description text, is_private boolean,
  setup_minutes integer, series_size integer, attendees text[]
)
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  return query
  select o.id, o.booking_id, o.room_id, o.start_at, o.end_at, o.status,
    b.title, b.description, b.is_private,
    coalesce((select (extract(epoch from s.end_at - s.start_at) / 60)::integer
      from public.booking_occurrences s
      where s.parent_id = o.id and s.status = 'confirmed' limit 1), 0),
    (select count(*)::integer from public.booking_occurrences c
      where c.booking_id = b.id and c.kind = 'meeting'),
    b.attendees
  from public.booking_occurrences o join public.bookings b on b.id = o.booking_id
  where b.organizer_id = u.id and o.kind = 'meeting'
  order by o.start_at desc limit 1000;
end $$;

-- 5. 預約 --------------------------------------------------------------------
-- p_slots: [{"start": "...", "end": "..."}]，全部成立或全部不成立
create function public.create_booking(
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

-- 主題、說明、受邀者套用到整個系列；場地與時間只改這一場
-- 沒有傳 p_attendees 時保留原本的受邀者
create function public.update_occurrence(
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

create function public.cancel_occurrence(p_id uuid, p_following boolean) returns integer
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

create function public.release_occurrence(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user(); o public.booking_occurrences;
begin
  o := public.lock_own_occurrence(p_id);
  if not (o.start_at < now() and now() < o.end_at) then raise exception 'NOT_IN_USE'; end if;
  update public.booking_occurrences set end_at = now() where id = o.id;
  perform public.write_audit(u.id, 'booking.release',
    public.room_label(o.room_id) || ' ' || public.slot_label(o.start_at, o.end_at) || ' 提前結束');
end $$;

-- 6. 鑰匙 --------------------------------------------------------------------
create function public.list_keys(p_limit integer default 100)
returns table (
  id uuid, room_id uuid, borrower_name text, borrower_email text,
  borrowed_at timestamptz, returned_at timestamptz, returned_how text, note text, mine boolean
)
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  return query select k.id, k.room_id, p.full_name, p.email, k.borrowed_at, k.returned_at,
    k.returned_how, k.note, k.borrower_id = u.id
  from public.key_loans k join public.profiles p on p.id = k.borrower_id
  order by (k.returned_at is null) desc, k.borrowed_at desc
  limit least(greatest(p_limit, 1), 1000);
end $$;

-- 鑰匙還登記在別人手上時，直接登記會記為「轉交」，前一位的紀錄同時結束
create function public.borrow_key(p_room_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user(); v_holder uuid;
begin
  perform 1 from public.rooms where id = p_room_id and active and requires_key for update;
  if not found then raise exception 'NO_KEY'; end if;
  select borrower_id into v_holder from public.key_loans
  where room_id = p_room_id and returned_at is null;
  if v_holder = u.id then raise exception 'KEY_ALREADY_YOURS'; end if;
  update public.key_loans set returned_at = now(), returned_how = 'handover'
  where room_id = p_room_id and returned_at is null;
  insert into public.key_loans(room_id, borrower_id, note)
  values (p_room_id, u.id, coalesce(trim(p_note), ''));
end $$;

create function public.return_key(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  update public.key_loans set returned_at = now(), returned_how = 'returned'
  where id = p_id and returned_at is null and (borrower_id = u.id or u.role = 'admin');
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

-- 7. 管理員 ------------------------------------------------------------------
create function public.admin_save_room(p_room jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); r public.rooms; v_id uuid;
begin
  r := jsonb_populate_record(null::public.rooms, p_room);
  if r.id is null then
    insert into public.rooms(name, building, floor, capacity, equipment, color, requires_key, usage_note, sort_order, active)
    values (trim(r.name), trim(r.building), r.floor, r.capacity, r.equipment, r.color, r.requires_key, r.usage_note, r.sort_order, r.active)
    returning id into v_id;
  else
    update public.rooms set name = trim(r.name), building = trim(r.building), floor = r.floor,
      capacity = r.capacity, equipment = r.equipment, color = r.color, requires_key = r.requires_key,
      usage_note = r.usage_note, sort_order = r.sort_order, active = r.active
    where id = r.id returning id into v_id;
    if v_id is null then raise exception 'NOT_FOUND'; end if;
  end if;
  perform public.write_audit(u.id, 'room.save', public.room_label(v_id));
  return v_id;
end $$;

create function public.admin_add_blackout(p_room_id uuid, p_start timestamptz, p_end timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin();
begin
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;
  insert into public.booking_occurrences(room_id, kind, blackout_reason, start_at, end_at)
  values (p_room_id, 'blackout', trim(p_reason), p_start, p_end);
  perform public.write_audit(u.id, 'blackout.add', public.room_label(p_room_id) || ' ' || public.slot_label(p_start, p_end));
end $$;

create function public.admin_remove_blackout(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); o public.booking_occurrences;
begin
  update public.booking_occurrences set status = 'cancelled', cancelled_at = now()
  where id = p_id and kind = 'blackout' and status = 'confirmed' returning * into o;
  if o.id is null then raise exception 'NOT_FOUND'; end if;
  perform public.write_audit(u.id, 'blackout.remove', public.room_label(o.room_id) || ' ' || public.slot_label(o.start_at, o.end_at));
end $$;

create function public.admin_list_users()
returns table (id uuid, email text, full_name text, role text, active boolean)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query select p.id, p.email, p.full_name, p.role, p.active from public.profiles p order by p.email;
end $$;

create function public.admin_save_user(p_id uuid, p_role text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); v_email text;
begin
  if p_id = u.id then raise exception 'CANNOT_CHANGE_SELF'; end if;
  update public.profiles set role = p_role, active = p_active where id = p_id returning email into v_email;
  if v_email is null then raise exception 'NOT_FOUND'; end if;
  perform public.write_audit(u.id, 'user.save', v_email || '：' ||
    case p_role when 'admin' then '管理員' else '一般' end || '、' || case when p_active then '啟用' else '停用' end);
end $$;

create function public.admin_list_audit()
returns table (id bigint, actor text, action text, summary text, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query select a.id, coalesce(p.full_name, ''), a.action, a.summary, a.created_at
  from public.audit_logs a left join public.profiles p on p.id = a.actor_id
  order by a.id desc limit 200;
end $$;

-- 8. 公告、管理辦法、通訊錄、使用紀錄 ------------------------------------------
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 200),
  body text not null default '' check (length(body) <= 10000),
  image_urls text[] not null default '{}' check (cardinality(image_urls) <= 10),
  priority text not null default 'normal' check (priority in ('normal', 'warning', 'urgent')),
  -- 登入後一定要按「我已閱讀」
  must_read boolean not null default false,
  active boolean not null default true,
  start_at timestamptz not null default now(),
  end_at timestamptz,
  created_at timestamptz not null default now(),
  constraint announcements_valid_period check (end_at is null or end_at > start_at)
);

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on update cascade on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
create index announcement_reads_user_idx on public.announcement_reads(user_id);

-- 可由管理員編輯的文字頁，目前只有管理辦法（policy）
create table public.site_pages (
  key text primary key,
  body text not null check (length(body) <= 20000),
  updated_at timestamptz not null default now()
);

-- 管理員匯入的通訊錄，讓還沒登入過的同仁也能被邀請
create table public.contacts (
  email text primary key check (email = lower(email)),
  full_name text not null default '',
  labels text[] not null default '{}'
);

create function public.list_announcements()
returns table (
  id uuid, title text, body text, image_urls text[], priority text, must_read boolean,
  start_at timestamptz, end_at timestamptz, is_read boolean
)
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  return query
  select a.id, a.title, a.body, a.image_urls, a.priority, a.must_read, a.start_at, a.end_at,
    exists (select 1 from public.announcement_reads r where r.announcement_id = a.id and r.user_id = u.id)
  from public.announcements a
  where a.active and a.start_at <= now() and (a.end_at is null or a.end_at > now())
  order by array_position(array['urgent', 'warning', 'normal'], a.priority), a.start_at desc;
end $$;

create function public.mark_announcements_read(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  insert into public.announcement_reads(announcement_id, user_id)
  select a.id, u.id from public.announcements a where a.id = any(p_ids)
  on conflict do nothing;
end $$;

create function public.admin_list_announcements() returns setof public.announcements
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query select * from public.announcements a order by a.start_at desc;
end $$;

create function public.admin_save_announcement(p_item jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); a public.announcements; v_id uuid;
begin
  a := jsonb_populate_record(null::public.announcements, p_item);
  if exists (select 1 from unnest(a.image_urls) x where x !~ '^https://') then raise exception 'BAD_IMAGE_URL'; end if;
  if a.id is null then
    insert into public.announcements(title, body, image_urls, priority, must_read, active, start_at, end_at)
    values (trim(a.title), a.body, a.image_urls, a.priority, a.must_read, a.active, a.start_at, a.end_at)
    returning id into v_id;
  else
    update public.announcements set title = trim(a.title), body = a.body, image_urls = a.image_urls,
      priority = a.priority, must_read = a.must_read, active = a.active, start_at = a.start_at, end_at = a.end_at
    where id = a.id returning id into v_id;
    if v_id is null then raise exception 'NOT_FOUND'; end if;
  end if;
  perform public.write_audit(u.id, 'announcement.save', trim(a.title));
  return v_id;
end $$;

create function public.admin_delete_announcement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); v_title text;
begin
  delete from public.announcements where id = p_id returning title into v_title;
  if v_title is null then raise exception 'NOT_FOUND'; end if;
  perform public.write_audit(u.id, 'announcement.delete', v_title);
end $$;

create function public.get_page(p_key text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  return coalesce((select body from public.site_pages where key = p_key), '');
end $$;

create function public.admin_save_page(p_key text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin();
begin
  if p_key <> 'policy' then raise exception 'NOT_FOUND'; end if;
  insert into public.site_pages(key, body) values (p_key, p_body)
  on conflict (key) do update set body = excluded.body, updated_at = now();
  perform public.write_audit(u.id, 'page.save', '管理辦法');
end $$;

-- 可邀請的對象：啟用中的帳號加上通訊錄；停用的帳號不列出
create function public.list_contacts() returns table (email text, full_name text, labels text[])
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_user();
  return query
  select coalesce(p.email, c.email), coalesce(nullif(p.full_name, ''), c.full_name), coalesce(c.labels, '{}')
  from (select * from public.profiles x where x.active) p
  full join (
    select * from public.contacts y
    where not exists (select 1 from public.profiles z where z.email = y.email and not z.active)
  ) c on c.email = p.email
  order by 2, 1;
end $$;

-- p_replace 為真時以這份名單取代整份通訊錄
create function public.admin_import_contacts(p_contacts jsonb, p_replace boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); n integer;
begin
  if jsonb_typeof(p_contacts) <> 'array' or jsonb_array_length(p_contacts) not between 1 and 5000 then
    raise exception 'BAD_CONTACTS';
  end if;
  if p_replace then delete from public.contacts where true; end if;
  insert into public.contacts as t (email, full_name, labels)
  select distinct on (lower(trim(x.email))) lower(trim(x.email)), left(trim(coalesce(x.full_name, '')), 200), coalesce(x.labels, '{}')
  from jsonb_to_recordset(p_contacts) as x(email text, full_name text, labels text[])
  where lower(trim(x.email)) ~ '^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$'
  on conflict (email) do update set full_name = excluded.full_name, labels = excluded.labels;
  get diagnostics n = row_count;
  perform public.write_audit(u.id, 'contacts.import', n || ' 筆' || case when p_replace then '（取代原名單）' else '' end);
  return n;
end $$;

-- 空間分析與後台查詢用的會議紀錄，包含已取消
create function public.list_records(p_from timestamptz, p_to timestamptz)
returns table (
  id uuid, room_id uuid, start_at timestamptz, end_at timestamptz, status text, title text,
  organizer_name text, organizer_email text, domain text, is_private boolean
)
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user();
begin
  if p_to - p_from > interval '800 days' then raise exception 'RANGE_TOO_LARGE'; end if;
  return query
  select o.id, o.room_id, o.start_at, o.end_at, o.status,
    b.title, p.full_name, p.email,
    split_part(p.email, '@', 2), b.is_private
  from public.booking_occurrences o
  join public.bookings b on b.id = o.booking_id
  join public.profiles p on p.id = b.organizer_id
  where o.kind = 'meeting' and o.start_at < p_to and o.start_at >= p_from
  order by o.start_at;
end $$;

-- 從舊站（Roomie）搬入預約。沿用舊站的編號，已搬過的會略過，所以可以分批或重複執行；
-- 任何一筆與現有預約重疊時，整批退回。
-- p_bookings: [{id, organizer_email, organizer_name, title, description, attendees, created_at,
--               occurrences: [{id, room_id, parent_id, kind, start_at, end_at}]}]
create function public.admin_import_bookings(p_bookings jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_admin(); b record; v_owner uuid; v_email text; n integer := 0;
begin
  if jsonb_typeof(p_bookings) <> 'array' or jsonb_array_length(p_bookings) not between 1 and 1000 then
    raise exception 'BAD_IMPORT';
  end if;
  for b in select * from jsonb_to_recordset(p_bookings) as x(
    id uuid, organizer_email text, organizer_name text, title text, description text,
    attendees text[], created_at timestamptz, occurrences jsonb) loop
    continue when exists (select 1 from public.bookings t where t.id = b.id);
    v_email := lower(trim(b.organizer_email));
    if not exists (select 1 from public.allowed_domains d where d.domain = split_part(v_email, '@', 2)) then
      raise exception 'DOMAIN_NOT_ALLOWED';
    end if;
    insert into public.profiles(email, full_name)
    values (v_email, coalesce(nullif(trim(b.organizer_name), ''), split_part(v_email, '@', 1)))
    on conflict (email) do nothing;
    select p.id into v_owner from public.profiles p where p.email = v_email;
    insert into public.bookings(id, request_id, organizer_id, title, description, attendees, created_at)
    values (b.id, b.id, v_owner, trim(b.title), coalesce(trim(b.description), ''),
      public.clean_attendees(b.attendees, v_email), coalesce(b.created_at, now()));
    -- 會議先於場佈，場佈才找得到所屬的會議
    insert into public.booking_occurrences(id, booking_id, room_id, parent_id, kind, start_at, end_at, created_at)
    select o.id, b.id, o.room_id, o.parent_id, o.kind, o.start_at, o.end_at, coalesce(b.created_at, now())
    from jsonb_to_recordset(b.occurrences) as o(
      id uuid, room_id uuid, parent_id uuid, kind text, start_at timestamptz, end_at timestamptz)
    order by o.parent_id nulls first;
    n := n + 1;
  end loop;
  if n > 0 then perform public.write_audit(u.id, 'booking.import', '從舊站搬入 ' || n || ' 筆預約'); end if;
  return n;
end $$;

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

-- 10. 自動同步 Google 日曆 -----------------------------------------------------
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

-- 11. 權限 --------------------------------------------------------------------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.app_me(), public.list_rooms(), public.list_occurrences(timestamptz, timestamptz),
  public.list_my_bookings(), public.list_people(),
  public.create_booking(uuid, uuid, text, text, boolean, integer, jsonb, text[]),
  public.update_occurrence(uuid, uuid, timestamptz, timestamptz, text, text, boolean, integer, text[]),
  public.cancel_occurrence(uuid, boolean), public.release_occurrence(uuid),
  public.list_keys(integer), public.borrow_key(uuid, text), public.return_key(uuid),
  public.admin_save_room(jsonb),
  public.admin_add_blackout(uuid, timestamptz, timestamptz, text), public.admin_remove_blackout(uuid),
  public.admin_list_users(), public.admin_save_user(uuid, text, boolean), public.admin_list_audit(),
  public.list_announcements(), public.mark_announcements_read(uuid[]), public.admin_list_announcements(),
  public.admin_save_announcement(jsonb), public.admin_delete_announcement(uuid),
  public.get_page(text), public.admin_save_page(text, text),
  public.list_contacts(), public.admin_import_contacts(jsonb, boolean),
  public.list_records(timestamptz, timestamptz),
  public.admin_import_bookings(jsonb),
  public.mail_active(), public.admin_mail_status(), public.admin_save_mail(text, boolean),
  public.calendar_active(), public.admin_calendar_status(), public.admin_save_calendar(boolean)
to authenticated;
-- 寄信程式沒有登入，改以連線碼驗證
grant execute on function public.mail_claim(text, integer), public.mail_done(text, bigint, text),
  public.calendar_claim(text, integer), public.calendar_done(text, uuid, integer, text) to anon;

-- 12. 初始資料 ----------------------------------------------------------------
insert into public.allowed_domains values
  ('hok.com.tw'), ('hok1.com.tw'), ('hok2.com.tw'), ('hok3.com.tw'), ('hok6.com.tw');

insert into public.rooms(building, name, floor, capacity, equipment, color, sort_order) values
  ('本館', '會議室一', '2F', 8, '{電視,視訊設備,白板}', '#3678f6', 1),
  ('本館', '訪客餐廳', '1F', 20, '{投影機,活動桌椅}', '#19a47a', 2),
  ('本館', '多功能室', '3F', 30, '{投影機,麥克風,活動桌椅}', '#8b5cf6', 3),
  ('本館', '視聽室', '3F', 18, '{大螢幕,環繞音響,視訊設備}', '#e14d72', 4),
  ('法人館', '會議室一', '2F', 10, '{電視,白板}', '#e58b22', 5),
  ('法人館', '會議室二', '2F', 6, '{電視,白板}', '#12a3a8', 6),
  ('法人館', '小白兔教室', '3F', 24, '{投影機,教學白板}', '#d653b2', 7),
  ('法人館', '視聽室', '4F', 36, '{大螢幕,麥克風,音響}', '#5368d9', 8),
  ('法人館', '禮堂', '5F', 120, '{舞台,投影機,無線麥克風}', '#ef6a47', 9);
commit;
