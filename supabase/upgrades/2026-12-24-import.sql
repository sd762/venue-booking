-- 讓舊站（Roomie）的預約可以搬進來。已啟用的資料庫在 2026-12-24-notices.sql 之後執行一次；不改動既有資料。
begin;
alter table public.profiles drop constraint profiles_id_fkey, alter column id set default gen_random_uuid();
alter table public.bookings drop constraint bookings_organizer_id_fkey,
  add constraint bookings_organizer_id_fkey foreign key (organizer_id) references public.profiles(id) on update cascade;
alter table public.key_loans drop constraint key_loans_borrower_id_fkey,
  add constraint key_loans_borrower_id_fkey foreign key (borrower_id) references public.profiles(id) on update cascade;
alter table public.audit_logs drop constraint audit_logs_actor_id_fkey,
  add constraint audit_logs_actor_id_fkey foreign key (actor_id) references public.profiles(id) on update cascade on delete set null;
alter table public.announcement_reads drop constraint announcement_reads_user_id_fkey,
  add constraint announcement_reads_user_id_fkey foreign key (user_id) references public.profiles(id) on update cascade on delete cascade;

create or replace function public.app_me()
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

revoke all on function public.admin_import_bookings(jsonb) from public, anon, authenticated;
grant execute on function public.admin_import_bookings(jsonb) to authenticated;
commit;
