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
