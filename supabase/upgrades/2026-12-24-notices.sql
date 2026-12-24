-- 加入公告、管理辦法、通訊錄與使用紀錄查詢。已啟用的資料庫執行一次；只新增，不改動既有資料與函式。
begin;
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
  user_id uuid not null references public.profiles(id) on delete cascade,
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

-- 空間分析與後台查詢用的會議紀錄，包含已取消；不公開的內容遮蔽規則與 list_occurrences 相同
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
    case when v.ok then b.title end, case when v.ok then p.full_name end, case when v.ok then p.email end,
    split_part(p.email, '@', 2), b.is_private
  from public.booking_occurrences o
  join public.bookings b on b.id = o.booking_id
  join public.profiles p on p.id = b.organizer_id
  cross join lateral (
    select not b.is_private or b.organizer_id = u.id or u.email = any(b.attendees) or u.role = 'admin' as ok
  ) v
  where o.kind = 'meeting' and o.start_at < p_to and o.start_at >= p_from
  order by o.start_at;
end $$;

alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon, authenticated;
alter table public.announcement_reads enable row level security;
revoke all on public.announcement_reads from public, anon, authenticated;
alter table public.site_pages enable row level security;
revoke all on public.site_pages from public, anon, authenticated;
alter table public.contacts enable row level security;
revoke all on public.contacts from public, anon, authenticated;

revoke all on function
  public.list_announcements(), public.mark_announcements_read(uuid[]), public.admin_list_announcements(),
  public.admin_save_announcement(jsonb), public.admin_delete_announcement(uuid),
  public.get_page(text), public.admin_save_page(text, text),
  public.list_contacts(), public.admin_import_contacts(jsonb, boolean),
  public.list_records(timestamptz, timestamptz)
from public, anon, authenticated;
grant execute on function
  public.list_announcements(), public.mark_announcements_read(uuid[]), public.admin_list_announcements(),
  public.admin_save_announcement(jsonb), public.admin_delete_announcement(uuid),
  public.get_page(text), public.admin_save_page(text, text),
  public.list_contacts(), public.admin_import_contacts(jsonb, boolean),
  public.list_records(timestamptz, timestamptz)
to authenticated;
notify pgrst, 'reload schema';
commit;
