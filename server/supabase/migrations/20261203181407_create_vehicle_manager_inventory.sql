create schema vehicle_manager;
revoke all on schema vehicle_manager from public, anon, authenticated;
grant usage on schema vehicle_manager to service_role;

create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
grant usage on schema extensions to service_role;

create table vehicle_manager.vehicles (
  id uuid primary key,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  plate text not null check (plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  year integer not null check (year >= 1950),
  color text not null check (char_length(btrim(color)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  brand text not null check (char_length(btrim(brand)) between 1 and 100),
  arrival timestamptz not null,
  departure timestamptz check (departure >= arrival)
);
create unique index vehicles_active_plate_unique on vehicle_manager.vehicles (plate) where departure is null;
create index vehicles_arrival_id on vehicle_manager.vehicles (arrival, id);
create index vehicles_brand on vehicle_manager.vehicles (lower(brand));
create index vehicles_color on vehicle_manager.vehicles (lower(color));
create index vehicles_year on vehicle_manager.vehicles (year);

alter table vehicle_manager.vehicles enable row level security;
revoke all on vehicle_manager.vehicles from public, anon, authenticated, service_role;
grant select, insert, delete, update(departure) on vehicle_manager.vehicles to service_role;

create view public.vehicle_manager_inventory with (security_invoker = true) as
select id, name, plate, year, color, description, brand, arrival, departure
from vehicle_manager.vehicles;
revoke all on public.vehicle_manager_inventory from public, anon, authenticated, service_role;
grant select, insert, delete, update(departure) on public.vehicle_manager_inventory to service_role;

-- PostgREST applies the requested order and page limit to these rows.
create function public.fetch_vehicle_manager_inventory(
  p_brand text default null, p_color text default null, p_year integer default null,
  p_search text default null, p_status text default null, p_ascending boolean default false,
  p_after_arrival timestamptz default null, p_after_id uuid default null
) returns setof public.vehicle_manager_inventory
language sql stable security invoker set search_path = '' as $$
  select v.* from vehicle_manager.vehicles v
  where (p_brand is null or lower(v.brand) = lower(p_brand))
    and (p_color is null or lower(v.color) = lower(p_color))
    and (p_year is null or v.year = p_year)
    and (p_status is null or (v.departure is null) = (p_status = 'in_stock'))
    and (p_search is null
      or strpos(lower(extensions.unaccent(v.brand || ' ' || v.name)), lower(extensions.unaccent(p_search))) > 0
      or strpos(v.plate, nullif(upper(regexp_replace(p_search, '[[:space:]-]', '', 'g')), '')) > 0)
    and (p_after_arrival is null
      or (p_ascending and (v.arrival,v.id) > (p_after_arrival,p_after_id))
      or (not p_ascending and (v.arrival,v.id) < (p_after_arrival,p_after_id)));
$$;
revoke all on function public.fetch_vehicle_manager_inventory(text,text,integer,text,text,boolean,timestamptz,uuid)
  from public, anon, authenticated;
grant execute on function public.fetch_vehicle_manager_inventory(text,text,integer,text,text,boolean,timestamptz,uuid)
  to service_role;
