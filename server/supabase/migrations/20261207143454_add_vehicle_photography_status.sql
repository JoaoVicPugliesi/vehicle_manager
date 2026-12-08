alter table vehicle_manager.vehicles
  add column is_photographed boolean not null default false;

create or replace view public.vehicle_manager_inventory with (security_invoker = true) as
select id, name, plate, year, color, description, brand, arrival, departure, is_photographed
from vehicle_manager.vehicles;

grant update (is_photographed)
  on vehicle_manager.vehicles, public.vehicle_manager_inventory to service_role;
