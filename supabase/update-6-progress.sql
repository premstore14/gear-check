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
