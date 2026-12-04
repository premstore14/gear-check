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
