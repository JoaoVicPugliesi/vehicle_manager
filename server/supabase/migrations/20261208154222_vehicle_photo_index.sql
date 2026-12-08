create view public.vehicle_photo_covers with (security_invoker = true) as
select distinct on (split_part(name, '/', 1))
  split_part(name, '/', 1) as vehicle_id, split_part(name, '/', 2) as filename
from storage.objects
where bucket_id = 'vehicle-photos'
order by split_part(name, '/', 1), name;

revoke all on public.vehicle_photo_covers from public, anon, authenticated;
grant select on public.vehicle_photo_covers to service_role;
notify pgrst, 'reload schema';
