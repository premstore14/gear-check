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
