create table vehicle_manager.vehicle_imports (
  id uuid primary key default gen_random_uuid(), file_hash text not null unique,
  version integer not null default 1, sources jsonb not null, created_at timestamptz not null default now()
);
create table vehicle_manager.vehicle_import_rows (
  import_id uuid references vehicle_manager.vehicle_imports not null, source_id text not null,
  vehicle_id uuid not null, imported_at timestamptz not null default now(), primary key(import_id,source_id)
);
-- Keep the original vehicle UUID after permanent vehicle deletion.
create table vehicle_manager.vehicle_import_confirmations (
  key uuid primary key, import_id uuid references vehicle_manager.vehicle_imports not null,
  payload jsonb not null, results jsonb not null
);
alter table vehicle_manager.vehicle_imports enable row level security;
alter table vehicle_manager.vehicle_import_rows enable row level security;
alter table vehicle_manager.vehicle_import_confirmations enable row level security;
revoke all on vehicle_manager.vehicle_imports,vehicle_manager.vehicle_import_rows,vehicle_manager.vehicle_import_confirmations from public,anon,authenticated,service_role;
grant select,insert,update(version,sources) on vehicle_manager.vehicle_imports to service_role;
grant select,insert on vehicle_manager.vehicle_import_rows,vehicle_manager.vehicle_import_confirmations to service_role;

create function public.vm_import_batch(p_id uuid default null,p_hash text default null,p_sources jsonb default null,p_version integer default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b vehicle_manager.vehicle_imports;
begin
  if p_hash is not null then
    insert into vehicle_manager.vehicle_imports(file_hash,sources) values(p_hash,p_sources) on conflict(file_hash) do nothing;
    select * into strict b from vehicle_manager.vehicle_imports where file_hash=p_hash;
  elsif p_sources is not null then
    update vehicle_manager.vehicle_imports set sources=p_sources,version=version+1 where id=p_id and version=p_version returning * into b;
    if not found then raise exception 'Prévia desatualizada.' using errcode='PT409'; end if;
  else
    select * into b from vehicle_manager.vehicle_imports where id=p_id;
    if not found then raise exception 'Importação não encontrada.' using errcode='PT404'; end if;
  end if;
  return jsonb_build_object('importId',b.id,'version',b.version,'sources',b.sources,'done',
    coalesce((select jsonb_object_agg(source_id,vehicle_id) from vehicle_manager.vehicle_import_rows where import_id=b.id),'{}'));
end $$;

create function public.vm_import_confirm(p_id uuid,p_key uuid,p_payload jsonb,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b vehicle_manager.vehicle_imports; previous vehicle_manager.vehicle_import_confirmations;
  r jsonb; v vehicle_manager.vehicles; results jsonb='[]'; state text; reason text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
  select * into previous from vehicle_manager.vehicle_import_confirmations where key=p_key;
  if found then
    if previous.payload<>p_payload or previous.import_id<>p_id then raise exception 'Chave de confirmação reutilizada.' using errcode='PT409'; end if;
    return previous.results;
  end if;
  if p_rows is null then return null; end if;
  select * into strict b from vehicle_manager.vehicle_imports where id=p_id for update;
  if b.version<>(p_payload->>'version')::integer then raise exception 'Prévia desatualizada.' using errcode='PT409'; end if;
  -- Conflicts with the ordinary row-exclusive lock of INSERT, UPDATE and DELETE.
  lock table vehicle_manager.vehicles in share row exclusive mode;
  for r in select value from jsonb_array_elements(p_rows) loop
    v=jsonb_populate_record(null::vehicle_manager.vehicles,nullif(r->'vehicle','null'::jsonb));
    state=r->>'status'; reason=r->>'reason';
    if exists(select from vehicle_manager.vehicle_import_rows where import_id=p_id and source_id=r->>'id') then
      state='skipped';reason='Registro já importado.';
    elsif state='ready' then
      if exists(select from vehicle_manager.vehicles x where x.plate=v.plate) then
        state='rejected'; reason='Já existe um veículo cadastrado com esta placa.';
      elsif not ((p_payload->'acknowledgedPossibleDuplicates') ? (r->>'id')) and exists(
        select from vehicle_manager.vehicles x where x.departure is null and (x.plate is null or v.plate is null)
        and (x.year is null or v.year is null or x.year=v.year)
        and vehicle_manager.import_match_key(x.brand,x.name,x.color)=vehicle_manager.import_match_key(v.brand,v.name,v.color)
      ) then state='skipped';reason='Possível duplicidade. Revise e confirme.';
      else
        insert into vehicle_manager.vehicles(id,name,brand,color,year,plate,description,arrival,departure)
          values(v.id,v.name,v.brand,v.color,v.year,v.plate,v.description,clock_timestamp(),null);
        insert into vehicle_manager.vehicle_import_rows(import_id,source_id,vehicle_id) values(p_id,r->>'id',v.id);
        state='imported';reason='Veículo importado.';
      end if;
    end if;
    results=results || jsonb_build_object('id',r->>'id','number',r->'number','data',r->'data','status',state,'reason',reason,'vehicleId',case when state='imported' then v.id end);
  end loop;
  insert into vehicle_manager.vehicle_import_confirmations values(p_key,p_id,p_payload,results);
  return results;
end $$;
create function vehicle_manager.import_match_key(text,text,text) returns text[] language sql stable security invoker set search_path='' as $$
  select array(select lower(extensions.unaccent(regexp_replace(btrim(t),'[[:space:]]+',' ','g'))) from unnest(array[$1,$2,$3]) t)
$$;
revoke all on function vehicle_manager.import_match_key(text,text,text),public.vm_import_batch(uuid,text,jsonb,integer),public.vm_import_confirm(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function vehicle_manager.import_match_key(text,text,text),public.vm_import_batch(uuid,text,jsonb,integer),public.vm_import_confirm(uuid,uuid,jsonb,jsonb) to service_role;
