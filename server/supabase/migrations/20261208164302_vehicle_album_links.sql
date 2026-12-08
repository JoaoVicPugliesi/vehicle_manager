create table public.vehicle_album_links (
  vehicle_id uuid primary key references vehicle_manager.vehicles(id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);
alter table public.vehicle_album_links enable row level security;
revoke all on public.vehicle_album_links from public, anon, authenticated;
grant select, insert, delete on public.vehicle_album_links to service_role;

create function public.read_vehicle_album(album_token uuid)
returns table (brand text, model text, path text)
language sql stable security invoker set search_path = '' as $$
  select v.brand, v.name, o.name
  from public.vehicle_album_links a
  join vehicle_manager.vehicles v on v.id = a.vehicle_id
  join storage.objects o on o.bucket_id = 'vehicle-photos'
    and split_part(o.name, '/', 1) = v.id::text
  left join public.vehicle_photo_order p on p.vehicle_id = v.id
  where a.token = album_token
  order by array_position(p.filenames, split_part(o.name, '/', 2)) nulls last, o.name
  limit 5
$$;
revoke all on function public.read_vehicle_album(uuid) from public, anon, authenticated;
grant execute on function public.read_vehicle_album(uuid) to service_role;
notify pgrst, 'reload schema';
