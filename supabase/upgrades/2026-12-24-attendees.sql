-- 加入受邀者。只有在 2026-12-24 之前建立的資料庫需要執行一次；新資料庫直接用 schema.sql。
begin;
alter table public.bookings add column attendees text[] not null default '{}' check (cardinality(attendees) <= 100);
create index bookings_attendees_idx on public.bookings using gin (attendees);

drop function public.list_occurrences(timestamptz, timestamptz);
drop function public.list_my_bookings();
drop function public.create_booking(uuid, uuid, text, text, boolean, integer, jsonb);
drop function public.update_occurrence(uuid, uuid, timestamptz, timestamptz, text, text, boolean, integer);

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
    case when o.kind = 'blackout' then o.blackout_reason when v.ok then b.title end,
    case when v.ok then b.description end,
    case when v.ok then p.full_name end,
    case when v.ok then p.email end,
    coalesce(b.is_private, false),
    coalesce(b.organizer_id = u.id, false),
    coalesce(u.email = any(b.attendees), false),
    case when v.ok then b.attendees else '{}'::text[] end
  from public.booking_occurrences o
  left join public.bookings b on b.id = o.booking_id
  left join public.profiles p on p.id = b.organizer_id
  cross join lateral (
    select b.id is not null and (not b.is_private or b.organizer_id = u.id
      or u.email = any(b.attendees) or u.role = 'admin') as ok
  ) v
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
  return v_booking;
end $$;

create function public.update_occurrence(
  p_id uuid, p_room_id uuid, p_start timestamptz, p_end timestamptz,
  p_title text, p_description text, p_is_private boolean, p_setup_minutes integer,
  p_attendees text[] default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.profiles := public.require_user(); o public.booking_occurrences;
begin
  o := public.lock_own_occurrence(p_id);
  if o.end_at <= now() then raise exception 'PAST_TIME'; end if;
  if coalesce(p_setup_minutes, 0) not between 0 and 120 then raise exception 'BAD_SETUP'; end if;
  perform public.require_bookable(p_room_id, p_end);
  update public.bookings set title = trim(p_title), description = coalesce(trim(p_description), ''),
    is_private = coalesce(p_is_private, false),
    attendees = case when p_attendees is null then attendees else public.clean_attendees(p_attendees,
      (select p.email from public.profiles p where p.id = organizer_id)) end
  where id = o.booking_id;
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
end $$;

revoke all on function
  public.clean_attendees(text[], text), public.list_people(),
  public.list_occurrences(timestamptz, timestamptz), public.list_my_bookings(),
  public.create_booking(uuid, uuid, text, text, boolean, integer, jsonb, text[]),
  public.update_occurrence(uuid, uuid, timestamptz, timestamptz, text, text, boolean, integer, text[])
from public, anon, authenticated;
grant execute on function
  public.list_people(), public.list_occurrences(timestamptz, timestamptz), public.list_my_bookings(),
  public.create_booking(uuid, uuid, text, text, boolean, integer, jsonb, text[]),
  public.update_occurrence(uuid, uuid, timestamptz, timestamptz, text, text, boolean, integer, text[])
to authenticated;
notify pgrst, 'reload schema';
commit;
