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
