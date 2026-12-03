-- =====================================================================
-- Gear Check — Supabase schema
-- วิธีใช้: Supabase Dashboard → SQL Editor → New query → วางทั้งไฟล์ → Run
-- รันซ้ำได้ (ใช้ if not exists / or replace)
-- =====================================================================

-- ---------- roles ----------
-- คนแรกที่สมัครจะเป็น admin อัตโนมัติ
-- คนถัดไปได้สิทธิ์ตามอีเมลที่ admin เพิ่มไว้ในตาราง members ถ้าไม่มีจะเป็น 'none' (รอ admin ให้สิทธิ์)

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'none' check (role in ('admin','staff','none')),
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  email text primary key,
  role text not null check (role in ('admin','staff')),
  added_at timestamptz not null default now()
);

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'none');
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() in ('admin','staff');
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'admin';
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if not exists (select 1 from public.profiles where role = 'admin') then
    r := 'admin';
    insert into public.members(email, role) values (lower(new.email), 'admin')
      on conflict (email) do update set role = 'admin';
  else
    r := coalesce((select role from public.members where email = lower(new.email)), 'none');
  end if;
  insert into public.profiles(id, email, role) values (new.id, lower(new.email), r)
    on conflict (id) do update set email = excluded.email, role = excluded.role;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- เมื่อ admin เพิ่ม/แก้/ลบอีเมลใน members ให้สิทธิ์ของคนที่สมัครไว้แล้วเปลี่ยนตาม
create or replace function public.sync_member_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update public.profiles set role = 'none' where email = old.email;
    return old;
  end if;
  new.email := lower(new.email);
  update public.profiles set role = new.role where email = new.email;
  return new;
end $$;

drop trigger if exists members_sync on public.members;
create trigger members_sync before insert or update on public.members
  for each row execute function public.sync_member_role();
drop trigger if exists members_sync_del on public.members;
create trigger members_sync_del after delete on public.members
  for each row execute function public.sync_member_role();

-- กันลบ admin คนสุดท้าย
create or replace function public.keep_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE' and old.role = 'admin') or (tg_op = 'UPDATE' and old.role = 'admin' and new.role <> 'admin') then
    if (select count(*) from public.members where role = 'admin') <= 1 then
      raise exception 'ต้องมี admin อย่างน้อย 1 คน';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists members_keep_admin on public.members;
create trigger members_keep_admin before update or delete on public.members
  for each row execute function public.keep_last_admin();

-- ---------- data ----------
create table if not exists public.items (
  id text primary key,
  name text not null,
  cat text not null default 'อื่น ๆ',
  code text not null unique,
  updated_at timestamptz not null default now()
);

create table if not exists public.jobs (
  id text primary key,
  name text not null,
  created bigint not null default 0,
  item_ids jsonb,              -- null = ใช้อุปกรณ์ทุกชิ้น
  day date,
  day_end date,
  meta jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.checks (
  job_id text not null references public.jobs(id) on delete cascade,
  item_id text not null,
  kind text not null check (kind in ('out','in')),
  at bigint not null,
  by_user uuid default auth.uid(),
  primary key (job_id, item_id, kind)
);

create table if not exists public.loans (
  id text primary key,
  status text not null check (status in ('pending','approved','out','returned','rejected')),
  from_day date,
  to_day date,
  items jsonb not null default '[]'::jsonb,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.signatures (
  loan_id text primary key,
  png text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.settings(id) values (1) on conflict do nothing;

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  name text not null,
  phone text not null,
  org text not null default '',
  note text not null default '',
  from_day date not null,
  to_day date not null,
  items jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','out','returned','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- columns added for time support (safe to re-run)
alter table public.jobs add column if not exists call_time text;
alter table public.jobs add column if not exists wrap_time text;
alter table public.requests add column if not exists from_time text not null default '09:00';
alter table public.requests add column if not exists to_time text not null default '18:00';

-- ---------- row level security ----------
alter table public.profiles   enable row level security;
alter table public.members    enable row level security;
alter table public.items      enable row level security;
alter table public.jobs       enable row level security;
alter table public.checks     enable row level security;
alter table public.loans      enable row level security;
alter table public.signatures enable row level security;
alter table public.settings   enable row level security;
alter table public.requests   enable row level security;

-- ลบ policy เก่า (ให้รันซ้ำได้)
do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('profiles','members','items','jobs','checks','loans','signatures','settings','requests')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

-- profiles: เห็นของตัวเอง / admin เห็นทั้งหมด
create policy profiles_read on public.profiles for select using (id = auth.uid() or public.is_admin());

-- members: admin จัดการ, ทีมงานดูได้
create policy members_read  on public.members for select using (public.is_member());
create policy members_write on public.members for all using (public.is_admin()) with check (public.is_admin());

-- items / settings: ทีมดูได้, admin แก้
create policy items_read  on public.items for select using (public.is_member());
create policy items_write on public.items for all using (public.is_admin()) with check (public.is_admin());
create policy settings_read  on public.settings for select using (public.is_member());
create policy settings_write on public.settings for all using (public.is_admin()) with check (public.is_admin());

-- jobs: ทีมสร้าง/แก้ได้, admin ลบ
create policy jobs_read   on public.jobs for select using (public.is_member());
create policy jobs_insert on public.jobs for insert with check (public.is_member());
create policy jobs_update on public.jobs for update using (public.is_member()) with check (public.is_member());
create policy jobs_delete on public.jobs for delete using (public.is_admin());

-- checks: ทีมสแกนได้ทั้งหมด
create policy checks_all on public.checks for all using (public.is_member()) with check (public.is_member());

-- loans / signatures: ทีมจัดการ, admin ลบ
create policy loans_read   on public.loans for select using (public.is_member());
create policy loans_insert on public.loans for insert with check (public.is_member());
create policy loans_update on public.loans for update using (public.is_member()) with check (public.is_member());
create policy loans_delete on public.loans for delete using (public.is_admin());
create policy sig_read   on public.signatures for select using (public.is_member());
create policy sig_insert on public.signatures for insert with check (public.is_member());
create policy sig_update on public.signatures for update using (public.is_member()) with check (public.is_member());
create policy sig_delete on public.signatures for delete using (public.is_admin());

-- requests: คนนอกส่งผ่านฟังก์ชันด้านล่างเท่านั้น, ทีมดู/ตอบได้
create policy req_read   on public.requests for select using (public.is_member());
create policy req_update on public.requests for update using (public.is_member()) with check (public.is_member());
create policy req_delete on public.requests for delete using (public.is_admin());

-- ---------- table privileges ----------
-- Needed when "Grant API access to new tables automatically" is off.
-- Signed-in users reach tables only through the RLS policies above;
-- visitors without login (anon) get no table access at all, only the functions below.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.members, public.items, public.jobs, public.checks,
  public.loans, public.signatures, public.settings, public.requests
  to authenticated;
revoke all on
  public.profiles, public.members, public.items, public.jobs, public.checks,
  public.loans, public.signatures, public.settings, public.requests
  from anon;
grant execute on function public.my_role(), public.is_member(), public.is_admin() to authenticated;

-- ---------- public functions for the borrow page (no login) ----------
create or replace function public.public_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org',   coalesce((select data->>'org' from settings where id = 1), ''),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'cat', cat) order by cat, name) from items), '[]'::jsonb),
    'busy',  coalesce((
      select jsonb_agg(b) from (
        select jsonb_build_object('i', x.item, 'f', l.from_day, 't', l.to_day, 'ft', coalesce(l.data->>'fromT','00:00'), 'tt', coalesce(l.data->>'toT','23:59')) b
          from loans l, jsonb_array_elements_text(l.items) as x(item)
         where l.status in ('approved','out') and l.from_day is not null and l.to_day is not null
        union all
        select jsonb_build_object('i', g.item, 'f', j.day, 't', coalesce(greatest(j.day_end, j.day), j.day), 'ft', coalesce(j.call_time,'00:00'), 'tt', coalesce(j.wrap_time,'23:59'))
          from jobs j,
               lateral (
                 select jsonb_array_elements_text(j.item_ids) as item where j.item_ids is not null
                 union
                 select c.item_id from checks c where j.item_ids is null and c.job_id = j.id and c.kind = 'out'
               ) g
         where j.day is not null
        union all
        select jsonb_build_object('i', x.item, 'f', r.from_day, 't', r.to_day, 'ft', r.from_time, 'tt', r.to_time)
          from requests r, jsonb_array_elements_text(r.items) as x(item)
         where r.status = 'approved'
           and not exists (select 1 from loans l where l.id = 'r_' || r.id::text)
      ) s), '[]'::jsonb)
  );
$$;

drop function if exists public.submit_request(text,text,text,text,date,date,jsonb);
create or replace function public.submit_request(
  p_name text, p_phone text, p_org text, p_note text,
  p_from date, p_to date, p_items jsonb,
  p_from_time text default '09:00', p_to_time text default '18:00'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; n int;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'กรอกชื่อและเบอร์โทร'; end if;
  if length(p_name) > 120 or length(p_phone) > 40 or length(coalesce(p_org,'')) > 160 or length(coalesce(p_note,'')) > 1000 then raise exception 'ข้อความยาวเกินไป'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'วันคืนต้องไม่ก่อนวันยืม'; end if;
  if p_from_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_to_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'รูปแบบเวลาไม่ถูกต้อง'; end if;
  if (p_to + p_to_time::time) <= (p_from + p_from_time::time) then raise exception 'เวลาคืนต้องหลังเวลารับ'; end if;
  if p_from < current_date - 1 or p_to > current_date + 366 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then raise exception 'เลือกอุปกรณ์ 1–100 ชิ้น'; end if;
  select count(*) into n from jsonb_array_elements_text(p_items) x(i) where not exists (select 1 from items where id = x.i);
  if n > 0 then raise exception 'มีอุปกรณ์ที่ไม่อยู่ในระบบ'; end if;
  -- กันสแปม: เบอร์เดียวกันส่งคำขอรอตอบได้ไม่เกิน 5 รายการ
  if (select count(*) from requests where phone = trim(p_phone) and status = 'pending') >= 5 then raise exception 'มีคำขอรอตอบมากเกินไป'; end if;
  insert into requests(name, phone, org, note, from_day, to_day, items, from_time, to_time)
    values (trim(p_name), trim(p_phone), coalesce(trim(p_org),''), coalesce(trim(p_note),''), p_from, p_to, p_items, p_from_time, p_to_time)
    returning token into t;
  return t;
end $$;

create or replace function public.request_status(p_tokens uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'token', r.token, 'status', r.status, 'from', r.from_day, 'to', r.to_day, 'ft', r.from_time, 'tt', r.to_time, 'created', r.created_at,
    'items', (select coalesce(jsonb_agg(coalesce(i.name, 'อุปกรณ์')), '[]'::jsonb) from jsonb_array_elements_text(r.items) x(id) left join items i on i.id = x.id)
  ) order by r.created_at desc), '[]'::jsonb)
  from requests r where r.token = any(p_tokens[1:50]);
$$;

revoke all on function public.public_catalog() from public;
revoke all on function public.submit_request(text,text,text,text,date,date,jsonb,text,text) from public;
revoke all on function public.request_status(uuid[]) from public;
grant execute on function public.public_catalog() to anon, authenticated;
grant execute on function public.submit_request(text,text,text,text,date,date,jsonb,text,text) to anon, authenticated;
grant execute on function public.request_status(uuid[]) to anon, authenticated;

-- ---------- realtime ----------
do $$ declare t text; begin
  foreach t in array array['items','jobs','checks','loans','settings','requests','members','profiles'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

-- ===== update 2 (also available alone as update-2-qty-contact.sql) =====
-- อัปเดต 2: จำนวนอุปกรณ์ + ช่องทางติดต่อ + เหตุผลการอนุมัติ/ของแทน (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
alter table public.items    add column if not exists qty int not null default 1;
alter table public.requests add column if not exists qty jsonb not null default '{}'::jsonb;
alter table public.requests add column if not exists contact jsonb not null default '{}'::jsonb;
alter table public.requests add column if not exists reply text not null default '';
alter table public.requests add column if not exists alt jsonb not null default '[]'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'items_qty_range') then
    alter table public.items add constraint items_qty_range check (qty between 1 and 999);
  end if;
end $$;

create or replace function public.public_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org',      coalesce((select data->>'org' from settings where id = 1), ''),
    'phone',    coalesce((select data->>'phone' from settings where id = 1), ''),
    'contacts', coalesce((select data->'contacts' from settings where id = 1 and jsonb_typeof(data->'contacts') = 'array'), '[]'::jsonb),
    'contactNote', coalesce((select data->>'contactNote' from settings where id = 1), ''),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'cat', cat, 'qty', qty) order by cat, name) from items), '[]'::jsonb),
    'busy',  coalesce((
      select jsonb_agg(b) from (
        select jsonb_build_object('i', x.item, 'n', greatest(coalesce((l.data->'qty'->>x.item)::int, 1), 1), 'f', l.from_day, 't', l.to_day, 'ft', coalesce(l.data->>'fromT','00:00'), 'tt', coalesce(l.data->>'toT','23:59')) b
          from loans l, jsonb_array_elements_text(l.items) as x(item)
         where l.status in ('approved','out') and l.from_day is not null and l.to_day is not null
        union all
        select jsonb_build_object('i', g.item, 'n', coalesce((select qty from items where id = g.item), 1), 'f', j.day, 't', coalesce(greatest(j.day_end, j.day), j.day), 'ft', coalesce(j.call_time,'00:00'), 'tt', coalesce(j.wrap_time,'23:59'))
          from jobs j,
               lateral (
                 select jsonb_array_elements_text(j.item_ids) as item where j.item_ids is not null
                 union
                 select c.item_id from checks c where j.item_ids is null and c.job_id = j.id and c.kind = 'out'
               ) g
         where j.day is not null
        union all
        select jsonb_build_object('i', x.item, 'n', greatest(coalesce((r.qty->>x.item)::int, 1), 1), 'f', r.from_day, 't', r.to_day, 'ft', r.from_time, 'tt', r.to_time)
          from requests r, jsonb_array_elements_text(r.items) as x(item)
         where r.status = 'approved'
           and not exists (select 1 from loans l where l.id = 'r_' || r.id::text)
      ) s), '[]'::jsonb)
  );
$$;

drop function if exists public.submit_request(text,text,text,text,date,date,jsonb);
drop function if exists public.submit_request(text,text,text,text,date,date,jsonb,text,text);
create or replace function public.submit_request(
  p_name text, p_phone text, p_org text, p_note text,
  p_from date, p_to date, p_items jsonb,
  p_from_time text default '09:00', p_to_time text default '18:00',
  p_qty jsonb default '{}'::jsonb, p_contact jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; n int; q jsonb := '{}'::jsonb; c jsonb := '{}'::jsonb; k text;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'กรอกชื่อและเบอร์โทร'; end if;
  if length(p_name) > 120 or length(p_phone) > 40 or length(coalesce(p_org,'')) > 160 or length(coalesce(p_note,'')) > 1000 then raise exception 'ข้อความยาวเกินไป'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'วันคืนต้องไม่ก่อนวันยืม'; end if;
  if p_from_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_to_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'รูปแบบเวลาไม่ถูกต้อง'; end if;
  if (p_to + p_to_time::time) <= (p_from + p_from_time::time) then raise exception 'เวลาคืนต้องหลังเวลารับ'; end if;
  if p_from < current_date - 1 or p_to > current_date + 366 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then raise exception 'เลือกอุปกรณ์ 1–100 รายการ'; end if;
  select count(*) into n from jsonb_array_elements_text(p_items) x(i) where not exists (select 1 from items where id = x.i);
  if n > 0 then raise exception 'มีอุปกรณ์ที่ไม่อยู่ในระบบ'; end if;
  -- จำนวน: เก็บเฉพาะชิ้นที่เลือก และไม่เกินจำนวนที่มี
  if jsonb_typeof(coalesce(p_qty,'{}'::jsonb)) = 'object' then
    select coalesce(jsonb_object_agg(i.id, least(greatest((p_qty->>i.id)::int, 1), i.qty)), '{}'::jsonb) into q
      from items i where p_items ? i.id and (p_qty->>i.id) ~ '^[0-9]{1,4}$';
  end if;
  -- ช่องทางติดต่อของผู้ยืม: รับเฉพาะคีย์ที่รู้จัก ความยาวจำกัด
  if jsonb_typeof(coalesce(p_contact,'{}'::jsonb)) = 'object' then
    foreach k in array array['line','email','pref'] loop
      if coalesce(trim(p_contact->>k), '') <> '' then c := c || jsonb_build_object(k, left(trim(p_contact->>k), 120)); end if;
    end loop;
  end if;
  -- กันสแปม: เบอร์เดียวกันส่งคำขอรอตอบได้ไม่เกิน 5 รายการ
  if (select count(*) from requests where phone = trim(p_phone) and status = 'pending') >= 5 then raise exception 'มีคำขอรอตอบมากเกินไป'; end if;
  insert into requests(name, phone, org, note, from_day, to_day, items, from_time, to_time, qty, contact)
    values (trim(p_name), trim(p_phone), coalesce(trim(p_org),''), coalesce(trim(p_note),''), p_from, p_to, p_items, p_from_time, p_to_time, q, c)
    returning token into t;
  return t;
end $$;

create or replace function public.request_status(p_tokens uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'token', r.token, 'status', r.status, 'from', r.from_day, 'to', r.to_day, 'ft', r.from_time, 'tt', r.to_time, 'created', r.created_at,
    'reply', r.reply,
    'alt', (select coalesce(jsonb_agg(i.name || ' (' || i.code || ')'), '[]'::jsonb) from jsonb_array_elements_text(case when jsonb_typeof(r.alt) = 'array' then r.alt else '[]'::jsonb end) x(id) join items i on i.id = x.id),
    'items', (select coalesce(jsonb_agg(coalesce(i.name, 'อุปกรณ์') || case when coalesce((r.qty->>x.id)::int, 1) > 1 then ' ×' || (r.qty->>x.id) else '' end), '[]'::jsonb)
                from jsonb_array_elements_text(r.items) x(id) left join items i on i.id = x.id)
  ) order by r.created_at desc), '[]'::jsonb)
  from requests r where r.token = any(p_tokens[1:50]);
$$;

revoke all on function public.public_catalog() from public;
revoke all on function public.submit_request(text,text,text,text,date,date,jsonb,text,text,jsonb,jsonb) from public;
revoke all on function public.request_status(uuid[]) from public;
grant execute on function public.public_catalog() to anon, authenticated;
grant execute on function public.submit_request(text,text,text,text,date,date,jsonb,text,text,jsonb,jsonb) to anon, authenticated;
grant execute on function public.request_status(uuid[]) to anon, authenticated;
notify pgrst, 'reload schema';
