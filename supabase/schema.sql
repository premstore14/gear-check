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

-- ===== update 3 (also available alone as update-3-crew.sql) =====
-- อัปเดต 3: คิวทีมงาน (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
-- หัวหน้างาน = ผู้ที่ล็อกอินแอป (admin / ทีมงาน) จัดคิวและมอบหมายงาน
-- ทีมงานแต่ละคน = รายชื่อในตาราง crew เปิดดูคิวตัวเองผ่านลิงก์ส่วนตัว (ไม่ต้องล็อกอิน)
-- คนนอกที่จะจ้าง เห็นแค่ "ว่าง / ติดคิว" ไม่เห็นว่าเป็นงานอะไร

create table if not exists public.crew (
  id text primary key,
  name text not null,
  position text not null default '',
  phone text not null default '',
  line text not null default '',
  color text not null default '#007AFF',
  note text not null default '',
  is_public boolean not null default true,
  active boolean not null default true,
  sort int not null default 0,
  token uuid not null unique default gen_random_uuid(),
  updated_at timestamptz not null default now()
);

create table if not exists public.crew_jobs (
  id text primary key,
  title text not null,
  client text not null default '',
  place text not null default '',
  day date not null,
  day_end date,
  start_time text not null default '08:00',
  end_time text not null default '18:00',
  note text not null default '',
  status text not null default 'confirmed' check (status in ('confirmed','tentative','cancelled')),
  source text not null default 'internal',
  hire_id uuid,
  updated_at timestamptz not null default now()
);

create table if not exists public.crew_assign (
  job_id text not null references public.crew_jobs(id) on delete cascade,
  crew_id text not null references public.crew(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  reason text not null default '',
  responded_at timestamptz,
  primary key (job_id, crew_id)
);

create table if not exists public.hire_requests (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  name text not null,
  phone text not null,
  org text not null default '',
  contact jsonb not null default '{}'::jsonb,
  title text not null default '',
  place text not null default '',
  note text not null default '',
  day date not null,
  day_end date not null,
  start_time text not null default '08:00',
  end_time text not null default '18:00',
  crew jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reply text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.crew          enable row level security;
alter table public.crew_jobs     enable row level security;
alter table public.crew_assign   enable row level security;
alter table public.hire_requests enable row level security;

do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('crew','crew_jobs','crew_assign','hire_requests')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

-- รายชื่อทีมงาน: ทุกคนในแอปดูได้, admin เพิ่ม/แก้/ลบ
create policy crew_read  on public.crew for select using (public.is_member());
create policy crew_write on public.crew for all using (public.is_admin()) with check (public.is_admin());
-- คิวงานและการมอบหมาย: หัวหน้างาน (ทุกคนในแอป) จัดการได้
create policy cjobs_all  on public.crew_jobs   for all using (public.is_member()) with check (public.is_member());
create policy cassign_all on public.crew_assign for all using (public.is_member()) with check (public.is_member());
-- คำขอจ้าง: คนนอกส่งผ่านฟังก์ชันเท่านั้น, ทีมดู/ตอบได้, admin ลบ
create policy hire_read   on public.hire_requests for select using (public.is_member());
create policy hire_update on public.hire_requests for update using (public.is_member()) with check (public.is_member());
create policy hire_delete on public.hire_requests for delete using (public.is_admin());

grant select, insert, update, delete on public.crew, public.crew_jobs, public.crew_assign, public.hire_requests to authenticated;
revoke all on public.crew, public.crew_jobs, public.crew_assign, public.hire_requests from anon;

-- ---------- ชื่อเล่น / ชื่อจริง แทนอีเมล ----------
alter table public.profiles add column if not exists nickname text not null default '';
alter table public.profiles add column if not exists full_name text not null default '';
alter table public.members  add column if not exists nickname text not null default '';
alter table public.members  add column if not exists full_name text not null default '';
alter table public.crew     add column if not exists full_name text not null default '';
-- ทุกคนในทีมเห็นชื่อกันได้ (ใช้แสดง "โดย ..." ในประวัติ)
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (id = auth.uid() or public.is_member());

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text; nk text; fn text;
begin
  nk := left(coalesce(trim(new.raw_user_meta_data->>'nickname'), ''), 40);
  fn := left(coalesce(trim(new.raw_user_meta_data->>'full_name'), ''), 120);
  if not exists (select 1 from public.profiles where role = 'admin') then
    r := 'admin';
    insert into public.members(email, role) values (lower(new.email), 'admin')
      on conflict (email) do update set role = 'admin';
  else
    r := coalesce((select role from public.members where email = lower(new.email)), 'none');
  end if;
  if nk = '' then nk := coalesce((select nickname from public.members where email = lower(new.email)), ''); end if;
  if fn = '' then fn := coalesce((select full_name from public.members where email = lower(new.email)), ''); end if;
  insert into public.profiles(id, email, role, nickname, full_name) values (new.id, lower(new.email), r, nk, fn)
    on conflict (id) do update set email = excluded.email, role = excluded.role, nickname = excluded.nickname, full_name = excluded.full_name;
  update public.members set nickname = nk, full_name = fn where email = lower(new.email) and (nk <> '' or fn <> '');
  return new;
end $$;

create or replace function public.set_my_name(p_nick text, p_full text) returns boolean
language plpgsql security definer set search_path = public as $$
declare em text;
begin
  if auth.uid() is null then raise exception 'ต้องเข้าสู่ระบบ'; end if;
  if coalesce(trim(p_nick), '') = '' then raise exception 'ใส่ชื่อเล่น'; end if;
  update profiles set nickname = left(trim(p_nick), 40), full_name = left(coalesce(trim(p_full), ''), 120)
   where id = auth.uid() returning email into em;
  update members set nickname = left(trim(p_nick), 40), full_name = left(coalesce(trim(p_full), ''), 120) where email = em;
  return em is not null;
end $$;
revoke all on function public.set_my_name(text,text) from public;
grant execute on function public.set_my_name(text,text) to authenticated;

-- ---------- แบรนด์ของคุณ (ชื่อ สี โลโก้) ใช้ในหน้าสาธารณะทุกหน้า ----------
create or replace function public.public_brand() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org',    coalesce(data->>'org', ''),
    'dept',   coalesce(data->>'dept', ''),
    'accent', case when coalesce(data->>'accent','') ~ '^#[0-9A-Fa-f]{6}$' then data->>'accent' else '' end,
    'logo',   case when length(coalesce(data->>'logo','')) between 1 and 300000 and data->>'logo' like 'data:image/%' then data->>'logo' else '' end
  ) from settings where id = 1;
$$;
revoke all on function public.public_brand() from public;
grant execute on function public.public_brand() to anon, authenticated;

-- ---------- หน้าจ้างงาน (คนนอก): เห็นแค่ช่วงเวลาที่ติดคิว ----------
create or replace function public.crew_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org',      coalesce((select data->>'org' from settings where id = 1), ''),
    'phone',    coalesce((select data->>'phone' from settings where id = 1), ''),
    'contacts', coalesce((select data->'contacts' from settings where id = 1 and jsonb_typeof(data->'contacts') = 'array'), '[]'::jsonb),
    'contactNote', coalesce((select data->>'contactNote' from settings where id = 1), ''),
    'crew', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'pos', c.position, 'color', c.color) order by c.sort, c.name)
                        from crew c where c.active and c.is_public), '[]'::jsonb),
    'busy', coalesce((select jsonb_agg(jsonb_build_object('c', a.crew_id, 'f', j.day, 't', coalesce(greatest(j.day_end, j.day), j.day), 'ft', j.start_time, 'tt', j.end_time))
                        from crew_assign a join crew_jobs j on j.id = a.job_id join crew c on c.id = a.crew_id
                       where c.active and c.is_public and j.status <> 'cancelled' and a.status <> 'declined'
                         and coalesce(j.day_end, j.day) >= current_date - 1), '[]'::jsonb)
  );
$$;

create or replace function public.submit_hire(
  p_name text, p_phone text, p_org text, p_title text, p_place text, p_note text,
  p_from date, p_to date, p_from_time text, p_to_time text,
  p_crew jsonb, p_contact jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; n int; c jsonb := '{}'::jsonb; k text;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'กรอกชื่อและเบอร์โทร'; end if;
  if length(p_name) > 120 or length(p_phone) > 40 or length(coalesce(p_org,'')) > 160 or length(coalesce(p_title,'')) > 200
     or length(coalesce(p_place,'')) > 300 or length(coalesce(p_note,'')) > 1500 then raise exception 'ข้อความยาวเกินไป'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'วันจบต้องไม่ก่อนวันเริ่ม'; end if;
  if p_from_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_to_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'รูปแบบเวลาไม่ถูกต้อง'; end if;
  if p_from < current_date - 1 or p_to > current_date + 400 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if jsonb_typeof(p_crew) <> 'array' or jsonb_array_length(p_crew) = 0 or jsonb_array_length(p_crew) > 30 then raise exception 'เลือกทีมงาน 1–30 คน'; end if;
  select count(*) into n from jsonb_array_elements_text(p_crew) x(i) where not exists (select 1 from crew where id = x.i and active and is_public);
  if n > 0 then raise exception 'มีทีมงานที่ไม่อยู่ในระบบ'; end if;
  if jsonb_typeof(coalesce(p_contact,'{}'::jsonb)) = 'object' then
    foreach k in array array['line','email','pref'] loop
      if coalesce(trim(p_contact->>k), '') <> '' then c := c || jsonb_build_object(k, left(trim(p_contact->>k), 120)); end if;
    end loop;
  end if;
  if (select count(*) from hire_requests where phone = trim(p_phone) and status = 'pending') >= 5 then raise exception 'มีคำขอรอตอบมากเกินไป'; end if;
  insert into hire_requests(name, phone, org, contact, title, place, note, day, day_end, start_time, end_time, crew)
    values (trim(p_name), trim(p_phone), coalesce(trim(p_org),''), c, coalesce(trim(p_title),''), coalesce(trim(p_place),''), coalesce(trim(p_note),''),
            p_from, p_to, p_from_time, p_to_time, p_crew)
    returning token into t;
  return t;
end $$;

create or replace function public.hire_status(p_tokens uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'status', h.status, 'reply', h.reply, 'title', h.title, 'from', h.day, 'to', h.day_end, 'ft', h.start_time, 'tt', h.end_time,
    'crew', (select coalesce(jsonb_agg(coalesce(c.name, 'ทีมงาน')), '[]'::jsonb) from jsonb_array_elements_text(h.crew) x(id) left join crew c on c.id = x.id)
  ) order by h.created_at desc), '[]'::jsonb)
  from hire_requests h where h.token = any(p_tokens[1:50]);
$$;

-- ---------- ลิงก์ส่วนตัวของทีมงาน ----------
create or replace function public.crew_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when c.id is null then null else jsonb_build_object(
    'org', coalesce((select data->>'org' from settings where id = 1), ''),
    'name', c.name, 'full', c.full_name, 'pos', c.position, 'color', c.color,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'client', j.client, 'place', j.place, 'note', j.note,
        'from', j.day, 'to', coalesce(greatest(j.day_end, j.day), j.day), 'ft', j.start_time, 'tt', j.end_time,
        'jstatus', j.status, 'status', a.status, 'reason', a.reason,
        'team', (select coalesce(jsonb_agg(jsonb_build_object('name', c2.name, 'pos', c2.position, 'status', a2.status) order by c2.sort, c2.name), '[]'::jsonb)
                   from crew_assign a2 join crew c2 on c2.id = a2.crew_id where a2.job_id = j.id and a2.crew_id <> c.id)
      ) order by j.day, j.start_time)
        from crew_assign a join crew_jobs j on j.id = a.job_id
       where a.crew_id = c.id and coalesce(j.day_end, j.day) >= current_date - 60
    ), '[]'::jsonb)
  ) end
  from (select 1) d left join crew c on c.token = p_token and c.active;
$$;

create or replace function public.crew_respond(p_token uuid, p_job text, p_status text, p_reason text default '') returns boolean
language plpgsql security definer set search_path = public as $$
declare cid text;
begin
  if p_status not in ('accepted','declined') then raise exception 'สถานะไม่ถูกต้อง'; end if;
  select id into cid from crew where token = p_token and active;
  if cid is null then raise exception 'ลิงก์ไม่ถูกต้องหรือถูกยกเลิกแล้ว'; end if;
  update crew_assign set status = p_status, reason = left(coalesce(trim(p_reason), ''), 300), responded_at = now()
   where job_id = p_job and crew_id = cid;
  if not found then raise exception 'ไม่พบงานนี้'; end if;
  update crew_jobs set updated_at = now() where id = p_job;
  return true;
end $$;

revoke all on function public.crew_public() from public;
revoke all on function public.submit_hire(text,text,text,text,text,text,date,date,text,text,jsonb,jsonb) from public;
revoke all on function public.hire_status(uuid[]) from public;
revoke all on function public.crew_me(uuid) from public;
revoke all on function public.crew_respond(uuid,text,text,text) from public;
grant execute on function public.crew_public() to anon, authenticated;
grant execute on function public.submit_hire(text,text,text,text,text,text,date,date,text,text,jsonb,jsonb) to anon, authenticated;
grant execute on function public.hire_status(uuid[]) to anon, authenticated;
grant execute on function public.crew_me(uuid) to anon, authenticated;
grant execute on function public.crew_respond(uuid,text,text,text) to anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['crew','crew_jobs','crew_assign','hire_requests'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ===== update 4 (also available alone as update-4-kits.sql) =====
-- อัปเดต 4: ชุดอุปกรณ์ (Set) + จองอุปกรณ์ไปกับงานทีม + ลูกค้าเลือกทีมพร้อมอุปกรณ์ (รันซ้ำได้)

create table if not exists public.kits (
  id text primary key,
  name text not null,
  note text not null default '',
  items jsonb not null default '{}'::jsonb,   -- { item_id: จำนวน }
  is_public boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.kits enable row level security;
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'kits'
  loop execute format('drop policy %I on public.kits', p.policyname); end loop;
end $$;
create policy kits_read  on public.kits for select using (public.is_member());
create policy kits_write on public.kits for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.kits to authenticated;
revoke all on public.kits from anon;

-- อุปกรณ์ที่จองไว้กับงานทีม / ที่ลูกค้าขอมากับคำขอจ้าง
alter table public.crew_jobs     add column if not exists items jsonb not null default '{}'::jsonb;
alter table public.hire_requests add column if not exists items jsonb not null default '{}'::jsonb;
alter table public.hire_requests add column if not exists kits  jsonb not null default '[]'::jsonb;

-- แคตตาล็อกสาธารณะ: เพิ่มชุดอุปกรณ์ และนับอุปกรณ์ที่จองไว้กับงานทีมด้วย
create or replace function public.public_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org',      coalesce((select data->>'org' from settings where id = 1), ''),
    'phone',    coalesce((select data->>'phone' from settings where id = 1), ''),
    'contacts', coalesce((select data->'contacts' from settings where id = 1 and jsonb_typeof(data->'contacts') = 'array'), '[]'::jsonb),
    'contactNote', coalesce((select data->>'contactNote' from settings where id = 1), ''),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'cat', cat, 'qty', qty) order by cat, name) from items), '[]'::jsonb),
    'kits',  coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'note', k.note,
                         'items', (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(k.items) e where exists (select 1 from items i where i.id = e.key)))
                       order by k.sort, k.name) from kits k where k.is_public), '[]'::jsonb),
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
        union all
        select jsonb_build_object('i', e.key, 'n', greatest(case when e.value::text ~ '^[0-9]+$' then e.value::text::int else 1 end, 1), 'f', cj.day, 't', coalesce(greatest(cj.day_end, cj.day), cj.day), 'ft', cj.start_time, 'tt', cj.end_time)
          from crew_jobs cj, jsonb_each(cj.items) e
         where cj.status <> 'cancelled' and coalesce(cj.day_end, cj.day) >= current_date - 1
      ) s), '[]'::jsonb)
  );
$$;

-- คำขอจ้าง: เลือกทีมงาน และ/หรือ อุปกรณ์ / ชุดอุปกรณ์
drop function if exists public.submit_hire(text,text,text,text,text,text,date,date,text,text,jsonb,jsonb);
create or replace function public.submit_hire(
  p_name text, p_phone text, p_org text, p_title text, p_place text, p_note text,
  p_from date, p_to date, p_from_time text, p_to_time text,
  p_crew jsonb, p_contact jsonb default '{}'::jsonb,
  p_items jsonb default '{}'::jsonb, p_kits jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; n int; c jsonb := '{}'::jsonb; k text; it jsonb := '{}'::jsonb; ks jsonb := '[]'::jsonb;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'กรอกชื่อและเบอร์โทร'; end if;
  if length(p_name) > 120 or length(p_phone) > 40 or length(coalesce(p_org,'')) > 160 or length(coalesce(p_title,'')) > 200
     or length(coalesce(p_place,'')) > 300 or length(coalesce(p_note,'')) > 1500 then raise exception 'ข้อความยาวเกินไป'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'วันจบต้องไม่ก่อนวันเริ่ม'; end if;
  if p_from_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_to_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'รูปแบบเวลาไม่ถูกต้อง'; end if;
  if p_from < current_date - 1 or p_to > current_date + 400 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if jsonb_typeof(coalesce(p_crew,'[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_crew,'[]'::jsonb)) > 30 then raise exception 'เลือกทีมงานได้ไม่เกิน 30 คน'; end if;
  select count(*) into n from jsonb_array_elements_text(coalesce(p_crew,'[]'::jsonb)) x(i) where not exists (select 1 from crew where id = x.i and active and is_public);
  if n > 0 then raise exception 'มีทีมงานที่ไม่อยู่ในระบบ'; end if;
  if jsonb_typeof(coalesce(p_items,'{}'::jsonb)) = 'object' then
    select coalesce(jsonb_object_agg(i.id, least(greatest((p_items->>i.id)::int, 1), i.qty)), '{}'::jsonb) into it
      from items i where p_items ? i.id and (p_items->>i.id) ~ '^[0-9]{1,4}$';
  end if;
  if jsonb_typeof(coalesce(p_kits,'[]'::jsonb)) = 'array' then
    select coalesce(jsonb_agg(x.i), '[]'::jsonb) into ks from jsonb_array_elements_text(p_kits) x(i) where exists (select 1 from kits where id = x.i and is_public);
  end if;
  if jsonb_array_length(coalesce(p_crew,'[]'::jsonb)) = 0 and it = '{}'::jsonb then raise exception 'เลือกทีมงานหรืออุปกรณ์อย่างน้อย 1 รายการ'; end if;
  if jsonb_typeof(coalesce(p_contact,'{}'::jsonb)) = 'object' then
    foreach k in array array['line','email','pref'] loop
      if coalesce(trim(p_contact->>k), '') <> '' then c := c || jsonb_build_object(k, left(trim(p_contact->>k), 120)); end if;
    end loop;
  end if;
  if (select count(*) from hire_requests where phone = trim(p_phone) and status = 'pending') >= 5 then raise exception 'มีคำขอรอตอบมากเกินไป'; end if;
  insert into hire_requests(name, phone, org, contact, title, place, note, day, day_end, start_time, end_time, crew, items, kits)
    values (trim(p_name), trim(p_phone), coalesce(trim(p_org),''), c, coalesce(trim(p_title),''), coalesce(trim(p_place),''), coalesce(trim(p_note),''),
            p_from, p_to, p_from_time, p_to_time, coalesce(p_crew,'[]'::jsonb), it, ks)
    returning token into t;
  return t;
end $$;

create or replace function public.hire_status(p_tokens uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'status', h.status, 'reply', h.reply, 'title', h.title, 'from', h.day, 'to', h.day_end, 'ft', h.start_time, 'tt', h.end_time,
    'crew', (select coalesce(jsonb_agg(coalesce(c.name, 'ทีมงาน')), '[]'::jsonb) from jsonb_array_elements_text(h.crew) x(id) left join crew c on c.id = x.id),
    'items', (select coalesce(jsonb_agg(i.name || case when e.value::text <> '1' then ' ×' || e.value::text else '' end), '[]'::jsonb) from jsonb_each(h.items) e join items i on i.id = e.key)
  ) order by h.created_at desc), '[]'::jsonb)
  from hire_requests h where h.token = any(p_tokens[1:50]);
$$;

-- ลิงก์ทีมงาน: เห็นรายการอุปกรณ์ที่ต้องเอาไปด้วย
create or replace function public.crew_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when c.id is null then null else jsonb_build_object(
    'org', coalesce((select data->>'org' from settings where id = 1), ''),
    'name', c.name, 'full', c.full_name, 'pos', c.position, 'color', c.color,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'client', j.client, 'place', j.place, 'note', j.note,
        'from', j.day, 'to', coalesce(greatest(j.day_end, j.day), j.day), 'ft', j.start_time, 'tt', j.end_time,
        'jstatus', j.status, 'status', a.status, 'reason', a.reason,
        'team', (select coalesce(jsonb_agg(jsonb_build_object('name', c2.name, 'pos', c2.position, 'status', a2.status) order by c2.sort, c2.name), '[]'::jsonb)
                   from crew_assign a2 join crew c2 on c2.id = a2.crew_id where a2.job_id = j.id and a2.crew_id <> c.id),
        'gear', (select coalesce(jsonb_agg(i.name || case when e.value::text <> '1' then ' ×' || e.value::text else '' end order by i.cat, i.name), '[]'::jsonb)
                   from jsonb_each(j.items) e join items i on i.id = e.key)
      ) order by j.day, j.start_time)
        from crew_assign a join crew_jobs j on j.id = a.job_id
       where a.crew_id = c.id and coalesce(j.day_end, j.day) >= current_date - 60
    ), '[]'::jsonb)
  ) end
  from (select 1) d left join crew c on c.token = p_token and c.active;
$$;

revoke all on function public.public_catalog() from public;
revoke all on function public.submit_hire(text,text,text,text,text,text,date,date,text,text,jsonb,jsonb,jsonb,jsonb) from public;
revoke all on function public.hire_status(uuid[]) from public;
revoke all on function public.crew_me(uuid) from public;
grant execute on function public.public_catalog() to anon, authenticated;
grant execute on function public.submit_hire(text,text,text,text,text,text,date,date,text,text,jsonb,jsonb,jsonb,jsonb) to anon, authenticated;
grant execute on function public.hire_status(uuid[]) to anon, authenticated;
grant execute on function public.crew_me(uuid) to anon, authenticated;

do $$ begin
  begin execute 'alter publication supabase_realtime add table public.kits';
  exception when duplicate_object then null; end;
end $$;
notify pgrst, 'reload schema';

-- ===== update 5 (also available alone as update-5-callsheet.sql) =====
-- อัปเดต 5: Call Sheet + หมุดแผนที่ + ปิดสิทธิ์ฟังก์ชันภายใน (รันซ้ำได้)

-- ข้อมูล Call Sheet ของงานทีม: { map, parking, hospital, dress, schedule:[{t,d}], calls:{crew_id:"06:00"} }
alter table public.crew_jobs add column if not exists sheet jsonb not null default '{}'::jsonb;

-- ฟังก์ชันภายใน ไม่ต้องเรียกผ่าน API
revoke execute on function public.handle_new_user()  from public, anon, authenticated;
revoke execute on function public.keep_last_admin()  from public, anon, authenticated;
revoke execute on function public.sync_member_role() from public, anon, authenticated;
revoke execute on function public.my_role(), public.is_member(), public.is_admin() from public, anon;
grant execute on function public.my_role(), public.is_member(), public.is_admin() to authenticated;

-- ลิงก์ทีมงาน: เพิ่ม Call Sheet เวลาเรียกของตัวเอง และเบอร์ทีมในงานเดียวกัน
create or replace function public.crew_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when c.id is null then null else jsonb_build_object(
    'org', coalesce((select data->>'org' from settings where id = 1), ''),
    'orgPhone', coalesce((select data->>'phone' from settings where id = 1), ''),
    'name', c.name, 'full', c.full_name, 'pos', c.position, 'color', c.color,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'client', j.client, 'place', j.place, 'note', j.note,
        'from', j.day, 'to', coalesce(greatest(j.day_end, j.day), j.day), 'ft', j.start_time, 'tt', j.end_time,
        'jstatus', j.status, 'status', a.status, 'reason', a.reason,
        'mycall', coalesce(j.sheet->'calls'->>c.id, ''),
        'sheet', jsonb_build_object('map', coalesce(j.sheet->>'map',''), 'parking', coalesce(j.sheet->>'parking',''),
                   'hospital', coalesce(j.sheet->>'hospital',''), 'dress', coalesce(j.sheet->>'dress',''),
                   'schedule', case when jsonb_typeof(j.sheet->'schedule') = 'array' then j.sheet->'schedule' else '[]'::jsonb end),
        'team', (select coalesce(jsonb_agg(jsonb_build_object('name', c2.name, 'full', c2.full_name, 'pos', c2.position, 'status', a2.status,
                         'phone', case when a2.status <> 'declined' then c2.phone else '' end,
                         'call', coalesce(j.sheet->'calls'->>c2.id, '')) order by c2.sort, c2.name), '[]'::jsonb)
                   from crew_assign a2 join crew c2 on c2.id = a2.crew_id where a2.job_id = j.id and a2.crew_id <> c.id),
        'gear', (select coalesce(jsonb_agg(i.name || case when e.value::text <> '1' then ' ×' || e.value::text else '' end order by i.cat, i.name), '[]'::jsonb)
                   from jsonb_each(j.items) e join items i on i.id = e.key)
      ) order by j.day, j.start_time)
        from crew_assign a join crew_jobs j on j.id = a.job_id
       where a.crew_id = c.id and coalesce(j.day_end, j.day) >= current_date - 60
    ), '[]'::jsonb)
  ) end
  from (select 1) d left join crew c on c.token = p_token and c.active;
$$;
revoke all on function public.crew_me(uuid) from public;
grant execute on function public.crew_me(uuid) to anon, authenticated;
notify pgrst, 'reload schema';

-- ===== update 6 (also available alone as update-6-progress.sql) =====
-- อัปเดต 6: ติดตามความคืบหน้างาน (ขั้นตอน + รายการสิ่งที่ต้องทำ) (รันซ้ำได้)
-- stage: plan เตรียมงาน · prep พรีโปร · shoot ถ่ายทำ · post ตัดต่อ/โพสต์ · review ส่งตรวจ · done ส่งงานแล้ว
-- tasks: [{ id, t: ชื่องาน, who: crew_id หรือ "", due: "YYYY-MM-DD", done: bool, at: เวลาเสร็จ(ms), by: ชื่อคนกด }]
alter table public.crew_jobs add column if not exists stage text not null default 'plan';
alter table public.crew_jobs add column if not exists tasks jsonb not null default '[]'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crew_jobs_stage_ok') then
    alter table public.crew_jobs add constraint crew_jobs_stage_ok check (stage in ('plan','prep','shoot','post','review','done'));
  end if;
end $$;

-- ทีมงานติ๊กงานของตัวเองผ่านลิงก์ส่วนตัว (ติ๊กได้เฉพาะงานที่มอบให้ตัวเอง หรืองานที่ไม่ได้ระบุคน)
create or replace function public.crew_task(p_token uuid, p_job text, p_task text, p_done boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare cid text; cname text; ts jsonb; i int; n int;
begin
  select id, name into cid, cname from crew where token = p_token and active;
  if cid is null then raise exception 'ลิงก์ไม่ถูกต้องหรือถูกยกเลิกแล้ว'; end if;
  if not exists (select 1 from crew_assign where job_id = p_job and crew_id = cid and status <> 'declined') then raise exception 'ไม่พบงานนี้'; end if;
  select tasks into ts from crew_jobs where id = p_job for update;
  n := coalesce(jsonb_array_length(ts), 0);
  for i in 0 .. n - 1 loop
    if ts->i->>'id' = p_task then
      if coalesce(ts->i->>'who', '') not in ('', cid) then raise exception 'งานนี้มอบให้คนอื่น'; end if;
      ts := jsonb_set(ts, array[i::text], (ts->i) || jsonb_build_object('done', p_done,
              'at', case when p_done then (extract(epoch from now()) * 1000)::bigint else null end,
              'by', case when p_done then cname else null end));
      update crew_jobs set tasks = ts, updated_at = now() where id = p_job;
      return true;
    end if;
  end loop;
  raise exception 'ไม่พบรายการนี้';
end $$;
revoke all on function public.crew_task(uuid,text,text,boolean) from public;
grant execute on function public.crew_task(uuid,text,text,boolean) to anon, authenticated;

-- ลิงก์ทีมงาน: เพิ่มขั้นตอนงานและรายการสิ่งที่ต้องทำ
create or replace function public.crew_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when c.id is null then null else jsonb_build_object(
    'org', coalesce((select data->>'org' from settings where id = 1), ''),
    'orgPhone', coalesce((select data->>'phone' from settings where id = 1), ''),
    'id', c.id, 'name', c.name, 'full', c.full_name, 'pos', c.position, 'color', c.color,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'client', j.client, 'place', j.place, 'note', j.note,
        'from', j.day, 'to', coalesce(greatest(j.day_end, j.day), j.day), 'ft', j.start_time, 'tt', j.end_time,
        'jstatus', j.status, 'status', a.status, 'reason', a.reason, 'stage', j.stage,
        'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t->>'id', 't', t->>'t', 'due', coalesce(t->>'due',''),
                          'done', coalesce((t->>'done')::boolean, false), 'by', coalesce(t->>'by',''),
                          'mine', coalesce(t->>'who','') = c.id, 'open', coalesce(t->>'who','') = '',
                          'who', coalesce((select name from crew w where w.id = t->>'who'), ''))), '[]'::jsonb)
                    from jsonb_array_elements(case when jsonb_typeof(j.tasks) = 'array' then j.tasks else '[]'::jsonb end) t),
        'mycall', coalesce(j.sheet->'calls'->>c.id, ''),
        'sheet', jsonb_build_object('map', coalesce(j.sheet->>'map',''), 'parking', coalesce(j.sheet->>'parking',''),
                   'hospital', coalesce(j.sheet->>'hospital',''), 'dress', coalesce(j.sheet->>'dress',''),
                   'schedule', case when jsonb_typeof(j.sheet->'schedule') = 'array' then j.sheet->'schedule' else '[]'::jsonb end),
        'team', (select coalesce(jsonb_agg(jsonb_build_object('name', c2.name, 'full', c2.full_name, 'pos', c2.position, 'status', a2.status,
                         'phone', case when a2.status <> 'declined' then c2.phone else '' end,
                         'call', coalesce(j.sheet->'calls'->>c2.id, '')) order by c2.sort, c2.name), '[]'::jsonb)
                   from crew_assign a2 join crew c2 on c2.id = a2.crew_id where a2.job_id = j.id and a2.crew_id <> c.id),
        'gear', (select coalesce(jsonb_agg(i.name || case when e.value::text <> '1' then ' ×' || e.value::text else '' end order by i.cat, i.name), '[]'::jsonb)
                   from jsonb_each(j.items) e join items i on i.id = e.key)
      ) order by j.day, j.start_time)
        from crew_assign a join crew_jobs j on j.id = a.job_id
       where a.crew_id = c.id and (coalesce(j.day_end, j.day) >= current_date - 60 or j.stage <> 'done')
    ), '[]'::jsonb)
  ) end
  from (select 1) d left join crew c on c.token = p_token and c.active;
$$;
revoke all on function public.crew_me(uuid) from public;
grant execute on function public.crew_me(uuid) to anon, authenticated;
notify pgrst, 'reload schema';



-- อัปเดต 7: แยกทีมถ่ายทำ / ทีมโพสต์ (รันซ้ำได้ ไม่ลบรายการเดิม)
alter table public.crew_jobs add column if not exists workflow_type text;
alter table public.crew_jobs add column if not exists production_stage text not null default 'plan';
alter table public.crew_jobs add column if not exists post_stage text not null default 'waiting';
alter table public.crew_assign add column if not exists department text not null default 'both';

-- งานเก่าคงขอบเขตทั้งสองทีม รายการเดิมที่ไม่ระบุ department ถือเป็นงานร่วม
update public.crew_jobs set workflow_type = 'full',
  production_stage = case when stage in ('post','review','done') then 'done' else stage end,
  post_stage = case stage when 'post' then 'edit' when 'review' then 'review' when 'done' then 'done' else 'waiting' end
where workflow_type is null;
alter table public.crew_jobs alter column workflow_type set default 'production';
alter table public.crew_jobs alter column workflow_type set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.crew_jobs'::regclass and conname='crew_jobs_workflow_ok') then
    alter table public.crew_jobs add constraint crew_jobs_workflow_ok check (workflow_type in ('production','post','full'));
    alter table public.crew_jobs add constraint crew_jobs_production_stage_ok check (production_stage in ('plan','prep','shoot','handoff','done'));
    alter table public.crew_jobs add constraint crew_jobs_post_stage_ok check (post_stage in ('waiting','edit','review','delivery','done'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.crew_assign'::regclass and conname='crew_assign_department_ok') then
    alter table public.crew_assign add constraint crew_assign_department_ok check (department in ('production','post','both'));
  end if;
end $$;

-- Keep the legacy stage for older clients, date filters and archival rules.
-- New clients update one team's column only, never the other team's progress.
create or replace function public.sync_crew_workflow() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.stage is distinct from old.stage and new.workflow_type = old.workflow_type
       and new.production_stage = old.production_stage and new.post_stage = old.post_stage then
      if new.workflow_type <> 'post' then
        new.production_stage := case when new.stage in ('post','review','done') then 'done' else new.stage end;
      end if;
      if new.workflow_type <> 'production' then
        new.post_stage := case new.stage when 'post' then 'edit' when 'review' then 'review' when 'done' then 'done' else 'waiting' end;
      end if;
    end if;
  end if;
  if (new.workflow_type = 'post' or new.production_stage = 'done')
     and (new.workflow_type = 'production' or new.post_stage = 'done') then
    new.stage := 'done';
  elsif new.workflow_type <> 'post' and new.production_stage <> 'done' then
    new.stage := case when new.production_stage = 'handoff' then 'shoot' else new.production_stage end;
  else
    new.stage := case new.post_stage when 'waiting' then 'plan' when 'edit' then 'post' else 'review' end;
  end if;
  return new;
end $$;
revoke all on function public.sync_crew_workflow() from public, anon, authenticated;
drop trigger if exists crew_workflow_sync on public.crew_jobs;
create trigger crew_workflow_sync before insert or update on public.crew_jobs
for each row execute function public.sync_crew_workflow();

-- Public crew links still use only token-gated RPCs; no table grants to anon.
create or replace function public.crew_task(p_token uuid, p_job text, p_task text, p_done boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare cid text; cname text; dep text; ts jsonb; wt text; td text; i int;
begin
  select id, name into cid, cname from public.crew where token = p_token and active;
  if cid is null then raise exception 'ลิงก์ไม่ถูกต้องหรือถูกยกเลิกแล้ว'; end if;
  select a.department into dep from public.crew_assign a
    where a.job_id = p_job and a.crew_id = cid and a.status = 'accepted';
  if dep is null then raise exception 'ต้องรับงานนี้ก่อน'; end if;
  select j.tasks, j.workflow_type into ts, wt from public.crew_jobs j
    where j.id = p_job and j.status <> 'cancelled' for update;
  if not found then raise exception 'ไม่พบงานนี้หรืองานถูกยกเลิก'; end if;
  for i in 0 .. coalesce(jsonb_array_length(ts), 0) - 1 loop
    if ts->i->>'id' = p_task then
      td := coalesce(ts->i->>'department', 'shared');
      if td not in ('production','post') then td := 'shared'; end if;
      if td <> 'shared' and (dep not in ('both', td) or wt not in ('full', td)) then
        raise exception 'รายการนี้เป็นของอีกทีม';
      end if;
      if coalesce(ts->i->>'who', '') not in ('', cid) then raise exception 'งานนี้มอบให้คนอื่น'; end if;
      ts := jsonb_set(ts, array[i::text], (ts->i) || jsonb_build_object('done', p_done,
        'at', case when p_done then (extract(epoch from now()) * 1000)::bigint else null end,
        'by', case when p_done then cname else null end));
      update public.crew_jobs set tasks = ts, updated_at = now() where id = p_job;
      return true;
    end if;
  end loop;
  raise exception 'ไม่พบรายการนี้';
end $$;
revoke all on function public.crew_task(uuid,text,text,boolean) from public;
grant execute on function public.crew_task(uuid,text,text,boolean) to anon, authenticated;


create or replace function public.crew_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when c.id is null then null else jsonb_build_object(
    'org', coalesce((select data->>'org' from public.settings where id = 1), ''),
    'orgPhone', coalesce((select data->>'phone' from public.settings where id = 1), ''),
    'id', c.id, 'name', c.name, 'full', c.full_name, 'pos', c.position, 'color', c.color,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'client', j.client, 'place', j.place, 'note', j.note,
        'from', j.day, 'to', coalesce(greatest(j.day_end, j.day), j.day), 'ft', j.start_time, 'tt', j.end_time,
        'jstatus', j.status, 'status', a.status, 'reason', a.reason, 'stage', j.stage,
        'workflow_type', j.workflow_type, 'production_stage', j.production_stage, 'post_stage', j.post_stage, 'department', a.department,
        'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t->>'id', 't', t->>'t', 'department', coalesce(t->>'department','shared'), 'due', coalesce(t->>'due',''),
                          'done', coalesce((t->>'done')::boolean, false), 'by', coalesce(t->>'by',''),
                          'mine', coalesce(t->>'who','') = c.id, 'open', coalesce(t->>'who','') = '',
                          'who', coalesce((select name from public.crew w where w.id = t->>'who'), ''))), '[]'::jsonb)
                    from jsonb_array_elements(case when jsonb_typeof(j.tasks) = 'array' then j.tasks else '[]'::jsonb end) t
                    where coalesce(t->>'department','shared') not in ('production','post')
                       or ((a.department in ('both', t->>'department')) and j.workflow_type in ('full', t->>'department'))),
        'mycall', coalesce(j.sheet->'calls'->>c.id, ''),
        'sheet', jsonb_build_object('map', coalesce(j.sheet->>'map',''), 'parking', coalesce(j.sheet->>'parking',''),
                   'hospital', coalesce(j.sheet->>'hospital',''), 'dress', coalesce(j.sheet->>'dress',''),
                   'schedule', case when jsonb_typeof(j.sheet->'schedule') = 'array' then j.sheet->'schedule' else '[]'::jsonb end),
        'team', (select coalesce(jsonb_agg(jsonb_build_object('name', c2.name, 'full', c2.full_name, 'pos', c2.position, 'status', a2.status, 'department', a2.department,
                         'phone', case when a2.status <> 'declined' then c2.phone else '' end,
                         'call', coalesce(j.sheet->'calls'->>c2.id, '')) order by c2.sort, c2.name), '[]'::jsonb)
                   from public.crew_assign a2 join public.crew c2 on c2.id = a2.crew_id where a2.job_id = j.id and a2.crew_id <> c.id),
        'gear', (select coalesce(jsonb_agg(i.name || case when e.value::text <> '1' then ' ×' || e.value::text else '' end order by i.cat, i.name), '[]'::jsonb)
                   from jsonb_each(j.items) e join public.items i on i.id = e.key)
      ) order by j.day, j.start_time)
        from public.crew_assign a join public.crew_jobs j on j.id = a.job_id
       where a.crew_id = c.id and (coalesce(j.day_end, j.day) >= current_date - 60 or j.stage <> 'done')
    ), '[]'::jsonb)
  ) end
  from (select 1) d left join public.crew c on c.token = p_token and c.active;
$$;
revoke all on function public.crew_me(uuid) from public;
grant execute on function public.crew_me(uuid) to anon, authenticated;
notify pgrst, 'reload schema';

-- อัปเดต 8: แจ้งเตือน LINE รายคน (รันซ้ำได้)
-- การส่งจริงทำโดย Edge Function "line" (เก็บคีย์ LINE ไว้ใน Edge Function Secrets เท่านั้น)
create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.line_links (
  kind text not null check (kind in ('crew','user')),
  ref text not null,                       -- crew.id หรือ profiles.id
  line_user_id text not null,
  display text not null default '',
  prefs jsonb not null default '{}'::jsonb, -- { topic: false } = ปิดหัวข้อนั้น
  created_at timestamptz not null default now(),
  primary key (kind, ref)
);
create table if not exists public.line_codes (
  code text primary key, kind text not null, ref text not null, expires_at timestamptz not null
);
create table if not exists public.notify_queue (
  id bigserial primary key, line_user_id text not null, topic text not null default '', body text not null,
  created_at timestamptz not null default now(), sent_at timestamptz, err text, tries int not null default 0
);
create index if not exists notify_queue_pending on public.notify_queue (created_at) where sent_at is null;
create table if not exists public.notify_once (key text primary key, at timestamptz not null default now());
alter table public.line_links   enable row level security;
alter table public.line_codes   enable row level security;
alter table public.notify_queue enable row level security;
alter table public.notify_once  enable row level security;
revoke all on public.line_links, public.line_codes, public.notify_queue, public.notify_once from anon, authenticated;

-- ---------- ตัวช่วย ----------
create or replace function public.th_date(d date) returns text language sql immutable as $$
  select extract(day from d)::int || ' ' || (array['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'])[extract(month from d)::int];
$$;
create or replace function public.site_url() returns text language sql stable security definer set search_path = public as $$
  select rtrim(coalesce((select data->>'siteUrl' from settings where id = 1), ''), '/');
$$;
create or replace function public.notify_to(p_kind text, p_ref text, p_topic text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into notify_queue(line_user_id, topic, body)
    select line_user_id, p_topic, left(p_body, 4900) from line_links
     where kind = p_kind and ref = p_ref and coalesce(prefs->>p_topic, 'true') <> 'false';
end $$;
create or replace function public.notify_heads(p_topic text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into notify_queue(line_user_id, topic, body)
    select l.line_user_id, p_topic, left(p_body, 4900) from line_links l join profiles p on p.id::text = l.ref
     where l.kind = 'user' and p.role in ('admin','staff') and coalesce(l.prefs->>p_topic, 'true') <> 'false';
end $$;
create or replace function public.job_when(j public.crew_jobs) returns text language sql stable as $$
  select public.th_date(j.day) || case when j.day_end is not null and j.day_end > j.day then ' – ' || public.th_date(j.day_end) else '' end
         || ' · ' || j.start_time || '–' || j.end_time;
$$;

-- ---------- เชื่อมบัญชี ----------
create or replace function public.line_new_code(p_kind text, p_ref text) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  delete from line_codes where expires_at < now() or (kind = p_kind and ref = p_ref);
  loop
    c := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from line_codes where code = c);
  end loop;
  insert into line_codes values (c, p_kind, p_ref, now() + interval '30 minutes');
  return c;
end $$;
create or replace function public.line_oa() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select data->>'lineOA' from settings where id = 1), '');
$$;
-- ทีมงาน (ผ่านลิงก์ส่วนตัว)
create or replace function public.line_crew_status(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('oa', public.line_oa(), 'linked', l.line_user_id is not null, 'display', coalesce(l.display,''), 'prefs', coalesce(l.prefs,'{}'::jsonb))
  from crew c left join line_links l on l.kind = 'crew' and l.ref = c.id where c.token = p_token and c.active;
$$;
create or replace function public.line_crew_code(p_token uuid) returns text
language plpgsql security definer set search_path = public as $$
declare cid text;
begin select id into cid from crew where token = p_token and active; if cid is null then raise exception 'ลิงก์ไม่ถูกต้อง'; end if;
  return public.line_new_code('crew', cid); end $$;
create or replace function public.line_crew_set(p_token uuid, p_prefs jsonb, p_unlink boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
declare cid text;
begin select id into cid from crew where token = p_token and active; if cid is null then raise exception 'ลิงก์ไม่ถูกต้อง'; end if;
  if p_unlink then delete from line_links where kind = 'crew' and ref = cid;
  else update line_links set prefs = coalesce(p_prefs, '{}'::jsonb) where kind = 'crew' and ref = cid; end if;
  return true; end $$;
-- ผู้ใช้แอป (หัวหน้า / admin)
create or replace function public.line_me_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('oa', public.line_oa(),
    'linked', exists (select 1 from line_links where kind = 'user' and ref = auth.uid()::text),
    'display', coalesce((select display from line_links where kind = 'user' and ref = auth.uid()::text), ''),
    'prefs', coalesce((select prefs from line_links where kind = 'user' and ref = auth.uid()::text), '{}'::jsonb),
    'sent', (select count(*) from notify_queue where sent_at >= date_trunc('month', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok'),
    'pending', (select count(*) from notify_queue where sent_at is null and err is null),
    'cap', coalesce((select (data->>'lineCap')::int from settings where id = 1), 280),
    'people', (select count(*) from line_links));
$$;
create or replace function public.line_me_code() returns text
language plpgsql security definer set search_path = public as $$
begin if not public.is_member() then raise exception 'ไม่มีสิทธิ์'; end if; return public.line_new_code('user', auth.uid()::text); end $$;
create or replace function public.line_me_set(p_prefs jsonb, p_unlink boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_unlink then delete from line_links where kind = 'user' and ref = auth.uid()::text;
  else update line_links set prefs = coalesce(p_prefs, '{}'::jsonb) where kind = 'user' and ref = auth.uid()::text; end if;
  return true; end $$;
-- เรียกจาก Edge Function เท่านั้น (service role)
create or replace function public.line_consume(p_code text, p_line_user text, p_display text) returns text
language plpgsql security definer set search_path = public as $$
declare r record; nm text;
begin
  select * into r from line_codes where code = p_code and expires_at > now();
  if r is null then return null; end if;
  delete from line_codes where code = p_code;
  insert into line_links(kind, ref, line_user_id, display) values (r.kind, r.ref, p_line_user, coalesce(p_display,''))
    on conflict (kind, ref) do update set line_user_id = excluded.line_user_id, display = excluded.display;
  if r.kind = 'crew' then select name into nm from crew where id = r.ref;
  else select coalesce(nullif(nickname,''), email) into nm from profiles where id::text = r.ref; end if;
  return coalesce(nm, '');
end $$;

-- ---------- เหตุการณ์ → คิวข้อความ ----------
create or replace function public.trg_assign_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare j crew_jobs; c crew; u text := public.site_url();
begin
  select * into j from crew_jobs where id = new.job_id; select * into c from crew where id = new.crew_id;
  if j.id is null or c.id is null or j.status = 'cancelled' then return new; end if;
  if tg_op = 'INSERT' then
    perform public.notify_to('crew', c.id, 'new_job', '📋 งานใหม่: ' || j.title || E'\n📅 ' || public.job_when(j)
      || case when j.place <> '' then E'\n📍 ' || j.place else '' end
      || case when coalesce(j.sheet->'calls'->>c.id,'') <> '' then E'\n⏰ เวลาเรียกของคุณ ' || (j.sheet->'calls'->>c.id) else '' end
      || case when u <> '' then E'\n\nกดรับหรือปฏิเสธ: ' || u || '/crew.html?t=' || c.token else '' end);
  elsif new.status is distinct from old.status and new.status in ('accepted','declined') then
    perform public.notify_heads('respond', case when new.status = 'accepted' then '✅ ' || c.name || ' รับงาน ' || j.title
      else '❌ ' || c.name || ' ปฏิเสธงาน ' || j.title || case when new.reason <> '' then E'\nเหตุผล: ' || new.reason else '' end end
      || E'\n📅 ' || public.job_when(j));
  end if;
  return new;
end $$;
drop trigger if exists assign_notify on public.crew_assign;
create trigger assign_notify after insert or update of status on public.crew_assign for each row execute function public.trg_assign_notify();

create or replace function public.trg_job_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record; u text := public.site_url(); msg text;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then msg := '🚫 งานยกเลิก: ' || new.title || E'\n📅 ' || public.job_when(old);
  elsif new.status <> 'cancelled' and (new.day, new.day_end, new.start_time, new.end_time, new.place) is distinct from (old.day, old.day_end, old.start_time, old.end_time, old.place) then
    msg := '🔁 งานเปลี่ยนรายละเอียด: ' || new.title || E'\n📅 ' || public.job_when(new) || case when new.place <> '' then E'\n📍 ' || new.place else '' end;
  else return new; end if;
  for a in select c.id, c.token from crew_assign x join crew c on c.id = x.crew_id where x.job_id = new.id and x.status <> 'declined' loop
    perform public.notify_to('crew', a.id, 'change', msg || case when u <> '' and new.status <> 'cancelled' then E'\n\nดูรายละเอียด: ' || u || '/crew.html?t=' || a.token else '' end);
  end loop;
  return new;
end $$;
drop trigger if exists job_notify on public.crew_jobs;
create trigger job_notify after update on public.crew_jobs for each row execute function public.trg_job_notify();

create or replace function public.trg_request_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text := public.site_url();
begin
  if tg_table_name = 'requests' then
    perform public.notify_heads('request', '📦 คำขอยืมใหม่จาก ' || new.name || ' (' || new.phone || ')' || E'\n📅 ' || public.th_date(new.from_day) || ' ' || new.from_time || ' → ' || public.th_date(new.to_day) || ' ' || new.to_time
      || E'\n' || jsonb_array_length(new.items) || ' รายการ' || case when u <> '' then E'\n\nเปิดแอป: ' || u else '' end);
  else
    perform public.notify_heads('hire', '🎬 คำขอจ้างใหม่จาก ' || new.name || ' (' || new.phone || ')' || case when new.title <> '' then E'\nงาน: ' || new.title else '' end
      || E'\n📅 ' || public.th_date(new.day) || ' ' || new.start_time || ' → ' || public.th_date(new.day_end) || ' ' || new.end_time
      || E'\nทีม ' || jsonb_array_length(new.crew) || ' คน · อุปกรณ์ ' || (select count(*) from jsonb_object_keys(new.items)) || ' รายการ'
      || case when u <> '' then E'\n\nเปิดแอป: ' || u else '' end);
  end if;
  return new;
end $$;
drop trigger if exists request_notify on public.requests;
create trigger request_notify after insert on public.requests for each row execute function public.trg_request_notify();
drop trigger if exists hire_notify on public.hire_requests;
create trigger hire_notify after insert on public.hire_requests for each row execute function public.trg_request_notify();

-- ---------- งานตามเวลา ----------
create or replace function public.line_tick() returns void
language plpgsql security definer set search_path = public as $$
declare r record; u text := public.site_url(); now_bkk timestamp := now() at time zone 'Asia/Bangkok'; msg text;
begin
  -- เตือนก่อนคอล 12 ชม.
  for r in select j.*, c.id cid, c.token, coalesce(nullif(j.sheet->'calls'->>c.id,''), j.start_time) callt
             from crew_jobs j join crew_assign a on a.job_id = j.id and a.status = 'accepted' join crew c on c.id = a.crew_id
            where j.status <> 'cancelled' and j.day between (now_bkk::date) and (now_bkk::date + 1) loop
    if (r.day + r.callt::time) between now_bkk and now_bkk + interval '12 hours'
       and not exists (select 1 from notify_once where key = 'call:' || r.id || ':' || r.cid || ':' || r.day) then
      insert into notify_once(key) values ('call:' || r.id || ':' || r.cid || ':' || r.day);
      perform public.notify_to('crew', r.cid, 'remind', '⏰ เตือนคอล: ' || r.title || E'\n📅 ' || public.th_date(r.day) || ' เรียก ' || r.callt
        || case when r.place <> '' then E'\n📍 ' || r.place else '' end
        || case when coalesce(r.sheet->>'map','') <> '' then E'\n🗺 ' || (r.sheet->>'map') else '' end
        || case when u <> '' then E'\n\nCall Sheet: ' || u || '/crew.html?t=' || r.token else '' end);
    end if;
  end loop;
  -- สิ่งที่ต้องทำครบกำหนดพรุ่งนี้ (แจ้งช่วง 09:00–21:00)
  if extract(hour from now_bkk) between 9 and 20 then
    for r in select j.id jid, j.title, t->>'id' tid, t->>'t' tt, t->>'who' who, c.token
               from crew_jobs j, jsonb_array_elements(case when jsonb_typeof(j.tasks)='array' then j.tasks else '[]'::jsonb end) t join crew c on c.id = t->>'who'
              where j.status <> 'cancelled' and coalesce((t->>'done')::boolean,false) = false and (t->>'due') = (now_bkk::date + 1)::text loop
      if not exists (select 1 from notify_once where key = 'task:' || r.jid || ':' || r.tid) then
        insert into notify_once(key) values ('task:' || r.jid || ':' || r.tid);
        perform public.notify_to('crew', r.who, 'task', '📝 ครบกำหนดพรุ่งนี้: ' || r.tt || E'\nงาน ' || r.title || case when u <> '' then E'\n\nติ๊กเมื่อเสร็จ: ' || u || '/crew.html?t=' || r.token else '' end);
      end if;
    end loop;
  end if;
  -- ของเลยกำหนดคืน (วันละครั้ง หลัง 09:00)
  if extract(hour from now_bkk) >= 9 and not exists (select 1 from notify_once where key = 'overdue:' || now_bkk::date) then
    select string_agg('• ' || coalesce(data->>'name','ผู้ยืม') || ' (' || coalesce(data->>'phone','') || ') ครบ ' || public.th_date(to_day), E'\n') into msg
      from loans where status = 'out' and to_day is not null and (to_day + coalesce(data->>'toT','23:59')::time) < now_bkk;
    insert into notify_once(key) values ('overdue:' || now_bkk::date);
    if msg is not null then perform public.notify_heads('overdue', E'⚠️ ของเลยกำหนดคืน\n' || msg); end if;
  end if;
  -- สรุปเช้า 08:00
  if extract(hour from now_bkk) >= 8 and not exists (select 1 from notify_once where key = 'morning:' || now_bkk::date) then
    insert into notify_once(key) values ('morning:' || now_bkk::date);
    select string_agg('• ' || j.start_time || ' ' || j.title || coalesce(' — ' || (select string_agg(c.name, ', ') from crew_assign a join crew c on c.id = a.crew_id where a.job_id = j.id and a.status <> 'declined'), ''), E'\n' order by j.start_time)
      into msg from crew_jobs j where j.status <> 'cancelled' and now_bkk::date between j.day and coalesce(j.day_end, j.day);
    perform public.notify_heads('morning', '☀️ สรุปวันนี้ ' || public.th_date(now_bkk::date) || E'\n\nงานทีม:\n' || coalesce(msg, '• ไม่มี')
      || E'\n\nของที่ต้องคืนวันนี้:\n' || coalesce((select string_agg('• ' || coalesce(data->>'name','ผู้ยืม') || ' ' || coalesce(data->>'toT',''), E'\n') from loans where status = 'out' and to_day = now_bkk::date), '• ไม่มี'));
  end if;
  delete from notify_once where at < now() - interval '60 days';
  delete from notify_queue where created_at < now() - interval '120 days';
end $$;

-- ปลุก Edge Function ให้ส่งข้อความในคิว
create or replace function public.line_kick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from notify_queue where sent_at is null and err is null and tries < 5) then
    perform net.http_post(url := 'https://rkesrqlxvmrodfpmnzrg.supabase.co/functions/v1/line', body := '{"drain":true}'::jsonb,
                          headers := '{"Content-Type":"application/json"}'::jsonb);
  end if;
end $$;

-- สิทธิ์
revoke all on function public.notify_to(text,text,text,text), public.notify_heads(text,text), public.line_new_code(text,text),
  public.line_consume(text,text,text), public.line_tick(), public.line_kick(), public.site_url(),
  public.trg_assign_notify(), public.trg_job_notify(), public.trg_request_notify() from public, anon, authenticated;
revoke all on function public.line_crew_status(uuid), public.line_crew_code(uuid), public.line_crew_set(uuid,jsonb,boolean) from public;
grant execute on function public.line_crew_status(uuid), public.line_crew_code(uuid), public.line_crew_set(uuid,jsonb,boolean) to anon, authenticated;
revoke all on function public.line_me_status(), public.line_me_code(), public.line_me_set(jsonb,boolean), public.line_oa() from public, anon;
grant execute on function public.line_me_status(), public.line_me_code(), public.line_me_set(jsonb,boolean) to authenticated;
grant execute on function public.line_consume(text,text,text) to service_role;

-- ตั้งเวลา
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('line-tick','line-kick');
  perform cron.schedule('line-tick', '*/10 * * * *', 'select public.line_tick()');
  perform cron.schedule('line-kick', '* * * * *', 'select public.line_kick()');
end $$;
notify pgrst, 'reload schema';
-- update-9: ลิงก์ซิงก์ปฏิทิน (iCal) สำหรับ Google / Apple / Outlook
create table if not exists public.cal_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.cal_tokens enable row level security;
revoke all on public.cal_tokens from anon, authenticated;

create or replace function public.ics_esc(t text) returns text language sql immutable as $$
  select replace(replace(replace(replace(coalesce(t,''), E'\\', E'\\\\'), ';', E'\\;'), ',', E'\\,'), E'\n', E'\\n');
$$;
create or replace function public.ics_ts(d date, t text) returns text language sql immutable as $$
  select to_char(((d + coalesce(nullif(t,''),'09:00')::time) at time zone 'Asia/Bangkok') at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"');
$$;

create or replace function public.ics_job(j public.crew_jobs, who text, callt text, link text) returns text
language plpgsql stable as $$
declare st text := coalesce(nullif(callt,''), nullif(j.start_time,''), '09:00');
        en text := coalesce(nullif(j.end_time,''), '18:00');
        d2 date := coalesce(j.day_end, j.day);
        cx boolean := j.status = 'cancelled';
begin
  if d2 = j.day and en::time <= st::time then d2 := d2 + 1; end if;
  return E'BEGIN:VEVENT\r\nUID:' || j.id || coalesce('-' || who, '') || E'@gearcheck\r\n'
    || 'DTSTAMP:' || to_char(now() at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') || E'\r\n'
    || 'SEQUENCE:' || floor(extract(epoch from coalesce(j.updated_at, now())) / 60)::bigint % 2000000000 || E'\r\n'
    || 'DTSTART:' || public.ics_ts(j.day, st) || E'\r\n'
    || 'DTEND:' || public.ics_ts(d2, en) || E'\r\n'
    || 'SUMMARY:' || public.ics_esc(case when cx then '❌ ยกเลิก – ' else '' end || j.title) || E'\r\n'
    || case when j.place <> '' then 'LOCATION:' || public.ics_esc(j.place) || E'\r\n' else '' end
    || 'DESCRIPTION:' || public.ics_esc(
         case when cx then 'งานนี้ถูกยกเลิกแล้ว' || E'\n' else '' end
         || case when nullif(callt,'') is not null then 'เวลาเรียก ' || callt || E'\n' else '' end
         || coalesce(nullif(j.client,'') || E'\n', '')
         || coalesce(nullif(j.note,''), '')
         || case when link <> '' then E'\n\n' || link else '' end) || E'\r\n'
    || case when coalesce(j.sheet->>'map','') <> '' then 'URL:' || public.ics_esc(j.sheet->>'map') || E'\r\n' else '' end
    || case when cx then E'TRANSP:TRANSPARENT\r\n' else E'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:' || public.ics_esc(j.title) || E'\r\nTRIGGER:-PT2H\r\nEND:VALARM\r\n' end
    || E'END:VEVENT\r\n';
end $$;

create or replace function public.ics_wrap(name text, body text) returns text language sql immutable as $$
  select E'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Gear Check//TH\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n'
    || 'X-WR-CALNAME:' || public.ics_esc(name) || E'\r\nX-WR-TIMEZONE:Asia/Bangkok\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nX-PUBLISHED-TTL:PT1H\r\n'
    || coalesce(body, '') || E'END:VCALENDAR\r\n';
$$;

-- ทีมงาน: เฉพาะงานของตัวเอง
create or replace function public.ics_crew(p_token uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare c crew; u text := public.site_url(); body text;
begin
  select * into c from crew where token = p_token and active;
  if c.id is null then return null; end if;
  select string_agg(public.ics_job(j, c.id, j.sheet->'calls'->>c.id, case when u <> '' then u || '/crew.html?t=' || c.token else '' end), '')
    into body
    from crew_jobs j join crew_assign a on a.job_id = j.id and a.crew_id = c.id and a.status <> 'declined'
   where coalesce(j.day_end, j.day) >= current_date - 60
     and (j.status <> 'cancelled' or j.updated_at > now() - interval '7 days');
  return public.ics_wrap('งาน · ' || c.name, body);
end $$;

-- แอดมิน/สตาฟ: งานทีมทั้งหมด + รับ/คืนของยืม
create or replace function public.ics_user(p_token uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare uid uuid; u text := public.site_url(); body text; lo text;
begin
  select t.user_id into uid from cal_tokens t join profiles p on p.id = t.user_id
   where t.token = p_token and p.role in ('admin','staff');
  if uid is null then return null; end if;
  select string_agg(public.ics_job(j, null,
           null, u), '') into body
    from crew_jobs j
   where coalesce(j.day_end, j.day) >= current_date - 60
     and (j.status <> 'cancelled' or j.updated_at > now() - interval '7 days');
  select string_agg(
      E'BEGIN:VEVENT\r\nUID:loan-' || l.id || '-' || k || E'@gearcheck\r\n'
      || 'DTSTAMP:' || to_char(now() at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') || E'\r\n'
      || 'DTSTART:' || public.ics_ts(case k when 'out' then l.from_day else l.to_day end, case k when 'out' then l.data->>'fromT' else l.data->>'toT' end) || E'\r\n'
      || 'DURATION:PT30M' || E'\r\n'
      || 'SUMMARY:' || public.ics_esc(case k when 'out' then '📦 รับของ: ' else '↩️ คืนของ: ' end || coalesce(l.data->>'name','ผู้ยืม')) || E'\r\n'
      || 'DESCRIPTION:' || public.ics_esc(coalesce(l.data->>'phone','') || E'\n' || jsonb_array_length(case when jsonb_typeof(l.items)='array' then l.items else '[]'::jsonb end) || ' รายการ') || E'\r\n'
      || E'END:VEVENT\r\n', '') into lo
    from loans l, unnest(array['out','in']) k
   where l.status in ('out','booked','pending') and l.to_day >= current_date - 30
     and (case k when 'out' then l.from_day else l.to_day end) is not null;
  return public.ics_wrap('Gear Check · คิวทั้งหมด', coalesce(body,'') || coalesce(lo,''));
end $$;

create or replace function public.cal_me_token(p_reset boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not public.is_member() then raise exception 'ไม่มีสิทธิ์'; end if;
  if p_reset then delete from cal_tokens where user_id = auth.uid(); end if;
  insert into cal_tokens(user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select token into t from cal_tokens where user_id = auth.uid();
  return t;
end $$;

revoke all on function public.ics_crew(uuid), public.ics_user(uuid) from public, anon, authenticated;
grant execute on function public.ics_crew(uuid), public.ics_user(uuid) to service_role;
revoke all on function public.cal_me_token(boolean) from public, anon;
grant execute on function public.cal_me_token(boolean) to authenticated;
notify pgrst, 'reload schema';

-- update-10: สถานะซ่อมรายชิ้น + จำป้ายที่พิมพ์แล้ว (รันซ้ำได้)
-- items.repair = {"<เลขชิ้น>": {"n": "อาการ", "at": <ms>}} ของชิ้นเดียวใช้ "1"
alter table public.items add column if not exists repair jsonb not null default '{}'::jsonb;
do $$ begin
  alter table public.items add constraint items_repair_object check (jsonb_typeof(repair) = 'object');
exception when duplicate_object then null; end $$;

-- จำนวนที่ใช้ได้ = ทั้งหมด - ชิ้นที่ซ่อม
create or replace function public.gear_ok(p_qty int, p_repair jsonb) returns int
language sql immutable set search_path = '' as $$
  select greatest(p_qty - (select count(*)::int from jsonb_object_keys(coalesce(p_repair, '{}'::jsonb)) k
                            where case when k ~ '^[0-9]{1,3}$' then k::int between 1 and p_qty else false end), 0);
$$;

create table if not exists public.label_prints (
  code text primary key check (length(code) <= 80),
  name text not null default '' check (length(name) <= 300),
  at   bigint not null default 0
);
alter table public.label_prints enable row level security;
drop policy if exists label_prints_member on public.label_prints;
create policy label_prints_member on public.label_prints for all to authenticated
  using (public.is_member()) with check (public.is_member());
revoke all on public.label_prints from anon;
grant select, insert, update, delete on public.label_prints to authenticated;

create or replace function public.public_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org',      coalesce((select data->>'org' from settings where id = 1), ''),
    'phone',    coalesce((select data->>'phone' from settings where id = 1), ''),
    'contacts', coalesce((select data->'contacts' from settings where id = 1 and jsonb_typeof(data->'contacts') = 'array'), '[]'::jsonb),
    'contactNote', coalesce((select data->>'contactNote' from settings where id = 1), ''),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'cat', cat, 'qty', public.gear_ok(qty, repair), 'fix', qty - public.gear_ok(qty, repair)) order by cat, name) from items), '[]'::jsonb),
    'kits',  coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'note', k.note,
                         'items', (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(k.items) e where exists (select 1 from items i where i.id = e.key)))
                       order by k.sort, k.name) from kits k where k.is_public), '[]'::jsonb),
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
        union all
        select jsonb_build_object('i', e.key, 'n', greatest(case when e.value::text ~ '^[0-9]+$' then e.value::text::int else 1 end, 1), 'f', cj.day, 't', coalesce(greatest(cj.day_end, cj.day), cj.day), 'ft', cj.start_time, 'tt', cj.end_time)
          from crew_jobs cj, jsonb_each(cj.items) e
         where cj.status <> 'cancelled' and coalesce(cj.day_end, cj.day) >= current_date - 1
      ) s), '[]'::jsonb)
  );
$$;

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
  if exists (select 1 from items i where p_items ? i.id and public.gear_ok(i.qty, i.repair) = 0) then raise exception 'มีอุปกรณ์ที่ส่งซ่อมอยู่ กรุณาเลือกใหม่'; end if;
  -- จำนวน: เก็บเฉพาะชิ้นที่เลือก และไม่เกินจำนวนที่มี
  if jsonb_typeof(coalesce(p_qty,'{}'::jsonb)) = 'object' then
    select coalesce(jsonb_object_agg(i.id, least(greatest((p_qty->>i.id)::int, 1), public.gear_ok(i.qty, i.repair))), '{}'::jsonb) into q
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

create or replace function public.submit_hire(
  p_name text, p_phone text, p_org text, p_title text, p_place text, p_note text,
  p_from date, p_to date, p_from_time text, p_to_time text,
  p_crew jsonb, p_contact jsonb default '{}'::jsonb,
  p_items jsonb default '{}'::jsonb, p_kits jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid; n int; c jsonb := '{}'::jsonb; k text; it jsonb := '{}'::jsonb; ks jsonb := '[]'::jsonb;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'กรอกชื่อและเบอร์โทร'; end if;
  if length(p_name) > 120 or length(p_phone) > 40 or length(coalesce(p_org,'')) > 160 or length(coalesce(p_title,'')) > 200
     or length(coalesce(p_place,'')) > 300 or length(coalesce(p_note,'')) > 1500 then raise exception 'ข้อความยาวเกินไป'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'วันจบต้องไม่ก่อนวันเริ่ม'; end if;
  if p_from_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_to_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'รูปแบบเวลาไม่ถูกต้อง'; end if;
  if p_from < current_date - 1 or p_to > current_date + 400 then raise exception 'ช่วงวันที่ไม่ถูกต้อง'; end if;
  if jsonb_typeof(coalesce(p_crew,'[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_crew,'[]'::jsonb)) > 30 then raise exception 'เลือกทีมงานได้ไม่เกิน 30 คน'; end if;
  select count(*) into n from jsonb_array_elements_text(coalesce(p_crew,'[]'::jsonb)) x(i) where not exists (select 1 from crew where id = x.i and active and is_public);
  if n > 0 then raise exception 'มีทีมงานที่ไม่อยู่ในระบบ'; end if;
  if jsonb_typeof(coalesce(p_items,'{}'::jsonb)) = 'object' then
    if exists (select 1 from items i where p_items ? i.id and public.gear_ok(i.qty, i.repair) = 0) then raise exception 'มีอุปกรณ์ที่ส่งซ่อมอยู่ กรุณาเลือกใหม่'; end if;
    select coalesce(jsonb_object_agg(i.id, least(greatest((p_items->>i.id)::int, 1), public.gear_ok(i.qty, i.repair))), '{}'::jsonb) into it
      from items i where p_items ? i.id and (p_items->>i.id) ~ '^[0-9]{1,4}$';
  end if;
  if jsonb_typeof(coalesce(p_kits,'[]'::jsonb)) = 'array' then
    select coalesce(jsonb_agg(x.i), '[]'::jsonb) into ks from jsonb_array_elements_text(p_kits) x(i) where exists (select 1 from kits where id = x.i and is_public);
  end if;
  if jsonb_array_length(coalesce(p_crew,'[]'::jsonb)) = 0 and it = '{}'::jsonb then raise exception 'เลือกทีมงานหรืออุปกรณ์อย่างน้อย 1 รายการ'; end if;
  if jsonb_typeof(coalesce(p_contact,'{}'::jsonb)) = 'object' then
    foreach k in array array['line','email','pref'] loop
      if coalesce(trim(p_contact->>k), '') <> '' then c := c || jsonb_build_object(k, left(trim(p_contact->>k), 120)); end if;
    end loop;
  end if;
  if (select count(*) from hire_requests where phone = trim(p_phone) and status = 'pending') >= 5 then raise exception 'มีคำขอรอตอบมากเกินไป'; end if;
  insert into hire_requests(name, phone, org, contact, title, place, note, day, day_end, start_time, end_time, crew, items, kits)
    values (trim(p_name), trim(p_phone), coalesce(trim(p_org),''), c, coalesce(trim(p_title),''), coalesce(trim(p_place),''), coalesce(trim(p_note),''),
            p_from, p_to, p_from_time, p_to_time, coalesce(p_crew,'[]'::jsonb), it, ks)
    returning token into t;
  return t;
end $$;
notify pgrst, 'reload schema';
