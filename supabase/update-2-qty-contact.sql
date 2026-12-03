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
