create table public.vehicle_photo_order (
  vehicle_id uuid primary key references vehicle_manager.vehicles(id) on delete cascade,
  filenames text[] not null
);
alter table public.vehicle_photo_order enable row level security;
revoke all on public.vehicle_photo_order from public, anon, authenticated;
grant select, insert, update on public.vehicle_photo_order to service_role;

create or replace view public.vehicle_photo_covers with (security_invoker = true) as
select distinct on (split_part(o.name, '/', 1))
  split_part(o.name, '/', 1) as vehicle_id, split_part(o.name, '/', 2) as filename
from storage.objects o
left join public.vehicle_photo_order p on p.vehicle_id::text = split_part(o.name, '/', 1)
where o.bucket_id = 'vehicle-photos'
order by split_part(o.name, '/', 1), array_position(p.filenames, split_part(o.name, '/', 2)) nulls last, o.name;
notify pgrst, 'reload schema';
