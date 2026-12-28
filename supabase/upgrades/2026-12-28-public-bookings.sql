-- 取消「不公開主題」：所有預約（包含先前設為不公開的）都公開，同仁才知道要找誰協調場地。
-- 已啟用的資料庫執行一次。先發布網站再執行；還開著舊畫面的人若勾選不公開，會送出失敗，不會誤公開。
begin;
update public.bookings set is_private = false where is_private;
alter table public.bookings add constraint bookings_always_public check (not is_private);

create or replace function public.list_occurrences(p_from timestamptz, p_to timestamptz)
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

create or replace function public.list_records(p_from timestamptz, p_to timestamptz)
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
commit;
