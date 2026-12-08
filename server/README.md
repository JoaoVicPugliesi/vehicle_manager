# Vehicle Manager API

Local inventory API for Alencar Motors. Requires Node.js 22.13 or newer, npm and a configured Supabase project.

## Setup

1. Run `npm ci` in `server/`. Copy `.env.example` to `.env`.
2. In the project's Supabase dashboard, copy the project API URL from **Connect** and a server secret from **Settings → API Keys**. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. A legacy **service_role** JWT is also supported through `SUPABASE_SERVICE_ROLE_KEY`. Store credentials only in the ignored server environment file or the server process environment.
3. Apply the migration below. The Data API must be enabled and expose the `public` schema. Startup probes the vehicles table and reports configuration or access failures.
4. Run `npm run dev` for watch mode, or `npm run build` followed by `npm start`. Defaults are `HOST=127.0.0.1`, `PORT=3000` and `CLIENT_ORIGIN=http://localhost:5173`.
5. In `client/.env.local`, set `VITE_USE_MOCK_API=false` and `VITE_API_BASE_URL=http://localhost:3000`. Run `npm ci` and `npm run dev` in `client/`. Open the exact origin configured in `CLIENT_ORIGIN`. Restart Vite after changing environment variables. Set `VITE_USE_MOCK_API=true` for the existing localStorage demo.

## Migration

The selected project is Alencar Motors’ **data_control** in São Paulo. Inventory lives in vehicle_manager.vehicles. The Data API uses an updatable invoker-security view public.vehicle_manager_inventory and the invoker-security search function public.fetch_vehicle_manager_inventory. Both allow only backend access. The project-level server key also has privileges on other applications' tables.

The reviewed SQL is in `supabase/migrations/20261203181407_create_vehicle_manager_inventory.sql`. Confirm the **organization, project reference and development use** before applying it. Inspect the target's public tables, existing functions and extension locations. The migration expects a fresh vehicles table and installs PostgreSQL's `unaccent` in `extensions`. If an existing table, function or differently located extension conflicts, reconcile the schema first.

For a fresh installation, execute the migration files once in timestamp order in the project's SQL Editor inside a transaction (`BEGIN` and `COMMIT`). When using Supabase's migration tooling instead, apply the same versioned file using the configured migration history for that project. Avoid applying it through both workflows.

Verify in the SQL Editor:

```sql
select relrowsecurity from pg_class where oid = 'vehicle_manager.vehicles'::regclass;
select indexname, indexdef from pg_indexes where schemaname = 'vehicle_manager' and tablename = 'vehicles';
select grantee, privilege_type from information_schema.role_table_grants
where table_schema='vehicle_manager' and table_name='vehicles';
select grantee, column_name from information_schema.column_privileges
where table_schema='vehicle_manager' and table_name='vehicles' and privilege_type='UPDATE';
select rolname, has_function_privilege(rolname,
 'public.fetch_vehicle_manager_inventory(text,text,integer,text,text,boolean,timestamptz,uuid)', 'EXECUTE')
from pg_roles where rolname in ('anon','authenticated','service_role');
```

RLS must be enabled. Browser roles have no table access or execute permission on the search function. The backend role has SELECT, INSERT, DELETE and column-level UPDATE on departure and the six editable registration fields. The function uses invoker privileges. Indexes cover active plate uniqueness, arrival with UUID as a tie-breaker, lowercased brand and color, and model year. See the [Supabase Data API security guide](https://supabase.com/docs/guides/api/securing-your-api).

## Architecture and inventory rules

`src/index.ts` wires Node's HTTP server to six application operations and a single Supabase SDK client. `domain/` contains the vehicle, validation, errors and repository interface. `application/` handles registration, listing, detail, partial update, departure and deletion. `infrastructure/` maps database responses and timestamp strings into domain entities. `http/` handles routing, error statuses, CORS and JSON.

The TypeScript server assigns UUIDs, arrival and departure. PostgreSQL stores timezone-aware timestamps. Responses serialize them as UTC ISO 8601 strings. New registrations trim text and normalize plates to uppercase without whitespace or hyphens. Both Brazilian legacy and Mercosul formats are accepted. Names, brands and colors have a 100-character limit. Description defaults to an empty string and allows 1,000 characters. Year must be an integer from 1950 to the current year plus two.

A null departure means active stock. A partial unique index prevents concurrent registration of an active plate. An atomic conditional update preserves the first departure. Registering the same plate after departure creates a new UUID and keeps its history. Deletion permanently removes one UUID.

## HTTP contract

| Method and path | Input | Success |
| --- | --- | --- |
| POST /vehicles | Required name, brand and color. Optional plate, year and description | 201 and complete record |
| GET /vehicles | Optional query parameters | 200 and complete array |
| GET /vehicles/:id | UUID | 200 and complete record |
| PATCH /vehicles/:id | Any subset of the six registration fields. Omitted fields retain their values. Null or blank plate and year clear those fields. | 200 and complete record |
| PATCH /vehicles/:id/departure | Empty body | 204 |
| DELETE /vehicles/:id | Empty body | 204 |

Combine `brand`, `color`, `year`, `status`, `search` and `order`. Brand and color match the full value case-insensitively. Year is exact. Use `year=unknown` for missing years. Add `completeness=complete` or `completeness=incomplete` to filter by the presence of both plate and year across either stock status. Status accepts `in_stock` or `out_of_stock`. Search matches part of the name, brand, combined brand and name, or normalized plate. Text search ignores accents and case. Search terms are literal RPC arguments. Sorting uses arrival then UUID, descending by default or ascending with `order=asc`. Internal cursor pagination continues until an empty page, including when the project caps responses below the requested page size. The dashboard still loads the complete array and filters it locally.

Examples (POSIX shell; substitute the UUID returned by POST):

```sh
curl -i http://localhost:3000/vehicles -H 'Content-Type: application/json' \
  -d '{"brand":"Nissan","name":"Kicks Advance","plate":"QLP-2A31","year":2026,"color":"Vermelho"}'
curl 'http://localhost:3000/vehicles?brand=Nissan&year=2026&status=in_stock&order=desc'
curl "http://localhost:3000/vehicles/$ID"
curl -i -X PATCH "http://localhost:3000/vehicles/$ID/departure"
curl -i -X DELETE "http://localhost:3000/vehicles/$ID"
```

Errors return `{"code":"VEHICLE_NOT_FOUND","message":"Veículo não encontrado."}`. The client can display its existing Portuguese messages using the HTTP status.

| Status | Codes |
| --- | --- |
| 400 | INVALID_REQUEST, INVALID_VEHICLE_ID, INVALID_FILTERS |
| 403 | ORIGIN_DENIED |
| 404 | VEHICLE_NOT_FOUND, ROUTE_NOT_FOUND |
| 409 | VEHICLE_ALREADY_IN_STOCK, VEHICLE_ALREADY_DEPARTED |
| 422 | INVALID_PLATE |
| 500 | INTERNAL_SERVER_ERROR |
| 503 | DATABASE_UNAVAILABLE |

## Verification and security

Run `npm run typecheck`, `npm test` and `npm run build` in each project. Server tests use Node's test runner, an in-memory repository, an ephemeral HTTP listener and PGlite. The PostgreSQL tests apply the versioned migration, check grants, exercise filtered queries and test pagination through the SDK with a capped transport. Ordinary tests require no credentials.

This development API has no application authentication. Keep it bound to loopback and keep real inventory off public endpoints. CORS permits the configured frontend origin. Other local applications can still call the API. The browser contains only the HTTP API address. The Supabase secret or legacy service-role key bypasses RLS and belongs exclusively on the trusted server.

## CSV vehicle imports

Apply `supabase/migrations/20261203215601_safe_vehicle_import.sql` after the two inventory migrations. The API and demo share the parser and row validation. Install dependencies in both project directories before running the client locally.

| Endpoint | Input | Result |
| --- | --- | --- |
| POST /vehicles/import/preview | Raw UTF-8 bytes, Content-Type text/csv | Stable import ID, version, rows, matches and counters |
| POST /vehicles/import/review | Import ID, version, optional selectedRowIds and optional edit containing id and all six cells | Server-reviewed selection. Editing advances the version. |
| POST /vehicles/import/confirm | Import ID, version, selectedRowIds, acknowledgedPossibleDuplicates and UUID idempotencyKey | Persisted per-row outcomes and totals |

The default limits are 5 MiB and 1,000 data records. Configure them with positive integers in `CSV_MAX_BYTES` and `CSV_MAX_ROWS`. The header is record 1. Uploading identical bytes resumes the same import and its corrections. The server retains parsed source cells, row identities and confirmation outcomes. Replaying the same confirmation recovers its result after a timeout. Use a new key for a new selection or retry of skipped rows.

Confirmation holds a write-conflicting table lock on inventory during its database transaction. Ordinary reads can continue. The service role executes the invoker-security functions. Successful row receipts retain the original vehicle UUID after deletion. A changed or reordered file has a different hash. Missing-plate matches in active stock require operator review.
### Fotos dos veículos

Em um novo projeto Supabase, aplique as migrações e crie um bucket privado chamado
`vehicle-photos` no Storage. Configure o limite por arquivo em 8 MiB e permita
`image/jpeg`, `image/png` e `image/webp`. A API usa a chave de servidor já
configurada para enviar fotos e gerar links temporários de leitura.
