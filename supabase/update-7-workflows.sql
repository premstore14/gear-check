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

