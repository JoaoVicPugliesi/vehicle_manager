alter table vehicle_manager.vehicles
  alter column plate drop not null,
  alter column year drop not null;

grant update (name, brand, color, plate, year, description)
  on vehicle_manager.vehicles, public.vehicle_manager_inventory to service_role;
