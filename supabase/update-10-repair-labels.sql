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
