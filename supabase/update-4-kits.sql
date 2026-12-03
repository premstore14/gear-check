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
