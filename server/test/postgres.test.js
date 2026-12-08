import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { createClient } from "@supabase/supabase-js";
import { SupabaseVehicleRepository } from "../dist/infrastructure/supabase.js";

const db = new PGlite({ extensions: { unaccent } });
before(async () => {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  const sql = await readFile(
    new URL(
      "../supabase/migrations/20261203181407_create_vehicle_manager_inventory.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(sql);
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261203205124_progressive_vehicle_registration.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261207143454_add_vehicle_photography_status.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});
after(() => db.close());

test("RLS, role grants, constraints and plate re-entry", async () => {
  assert.equal(
    (
      await db.query(
        "select relrowsecurity from pg_class where oid='vehicle_manager.vehicles'::regclass",
      )
    ).rows[0].relrowsecurity,
    true,
  );
  for (const role of ["anon", "authenticated"]) {
    const { rows } = await db.query(
      `select has_table_privilege($1,'vehicle_manager.vehicles','SELECT,INSERT,UPDATE,DELETE') as tbl,
      has_function_privilege($1,'fetch_vehicle_manager_inventory(text,text,integer,text,text,boolean,timestamptz,uuid)','EXECUTE') as rpc`,
      [role],
    );
    assert.deepEqual(rows, [{ tbl: false, rpc: false }]);
  }
  await db.exec("set role service_role");
  const insert = `insert into public.vehicle_manager_inventory(id,arrival,brand,name,plate,year,color)
    values(gen_random_uuid(),now(),'Citroën','C4','TST1234',2024,'Prata') returning id, is_photographed`;
  const race = await Promise.allSettled([db.query(insert), db.query(insert)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  const failure = race.find((r) => r.status === "rejected").reason;
  assert.equal(failure.code, "23505");
  assert.equal(failure.constraint, "vehicles_active_plate_unique");
  const { id, is_photographed } = race.find((r) => r.status === "fulfilled").value.rows[0];
  assert.equal(is_photographed, false);
  await db.query("update public.vehicle_manager_inventory set is_photographed=true where id=$1", [id]);
  const { rows: photoRows } = await db.query(
    "select is_photographed from public.fetch_vehicle_manager_inventory() where id=$1", [id],
  );
  assert.deepEqual(photoRows, [{ is_photographed: true }]);
  const depart =
    "update public.vehicle_manager_inventory set departure=now() where id=$1 and departure is null returning departure";
  const attempts = await Promise.all([
    db.query(depart, [id]),
    db.query(depart, [id]),
  ]);
  assert.deepEqual(attempts.map((x) => x.rows.length).sort(), [0, 1]);
  await db.query(insert);
  assert.deepEqual(
    (
      await db.query(
        "select departure from public.vehicle_manager_inventory where id=$1",
        [id],
      )
    ).rows,
    attempts.find((x) => x.rows.length).rows,
  );
  await assert.rejects(
    db.query(
      "update public.vehicle_manager_inventory set arrival=now() where id=$1",
      [id],
    ),
    { code: "42501" },
  );
  await assert.rejects(
    db.query(
      "update public.vehicle_manager_inventory set departure='1900-01-01' where id=$1",
      [id],
    ),
    { code: "23514" },
  );
  const pending = insert.replace("'TST1234',2024", "null,null");
  const one = (await db.query(pending)).rows[0];
  await db.query(pending);
  await assert.rejects(
    db.query(
      "update public.vehicle_manager_inventory set plate='TST1234' where id=$1",
      [one.id],
    ),
    { code: "23505" },
  );
  await db.query(
    "update public.vehicle_manager_inventory set year=2025,plate='NEW1234' where id=$1",
    [one.id],
  );
  await db.exec("delete from public.vehicle_manager_inventory; reset role");
});

test("SQL search and SDK keyset pagination with a smaller Data API cap", async () => {
  await db.exec(`insert into public.vehicle_manager_inventory(id,arrival,departure,brand,name,plate,year,color)
    select lpad(to_hex(i),32,'0')::uuid, '2024-01-01'::timestamptz + (i%3)*interval '1 day',
      case when i%2=0 then '2024-02-01'::timestamptz end,
      case when i%2=0 then 'Citroën' else 'Ford' end,'C4','TST'||lpad(i::text,4,'0'),
      2023+i%2,case when i%2=0 then 'Prata' else 'Azul' end from generate_series(1,1005) i`);
  let calls = 0;
  // Only the PostgREST transport is simulated. The production SDK builds the
  // request and the migrated SQL function evaluates every filter and cursor.
  const fetchPage = async (url, options) => {
    calls++;
    const u = new URL(url);
    assert.equal(u.pathname, "/rest/v1/rpc/fetch_vehicle_manager_inventory");
    const args = JSON.parse(options.body);
    const order = args.p_ascending ? "asc" : "desc";
    assert.equal(
      u.searchParams.get("order"),
      "arrival." + order + ",id." + order,
    );
    const { rows } = await db.query(
      `select * from fetch_vehicle_manager_inventory($1,$2,$3,$4,$5,$6,$7,$8)
      order by arrival ${order},id ${order} limit 200`,
      [
        "brand",
        "color",
        "year",
        "search",
        "status",
        "ascending",
        "after_arrival",
        "after_id",
      ].map((k) => args["p_" + k] ?? null),
    );
    return Response.json(rows);
  };
  const client = createClient("http://localhost:54321", "local-test", {
    global: { fetch: fetchPage },
  });
  const repo = new SupabaseVehicleRepository(client);
  for (const order of ["asc", "desc"]) {
    calls = 0;
    const rows = await repo.fetchAll({ order });
    assert.equal(rows.length, 1005);
    assert.equal(new Set(rows.map((v) => v.id)).size, 1005);
    assert.equal(calls, 7);
    const keys = rows.map((v) => v.arrival.toISOString() + v.id);
    const sorted = [...keys].sort();
    assert.deepEqual(keys, order === "asc" ? sorted : sorted.reverse());
  }
  for (const filters of [
    { brand: "CITROËN" },
    { color: "prata" },
    { year: 2023 },
    { status: "out_of_stock" },
    { search: "Citroen" },
    { search: "CITROEN c4" },
    {
      brand: "Citroën",
      color: "PRATA",
      year: 2023,
      status: "out_of_stock",
      search: "c4",
    },
  ])
    assert.equal((await repo.fetchAll(filters)).length, 502);
  for (const [filters, count] of [
    [{ search: "c4" }, 1005],
    [{ status: "in_stock" }, 503],
    [{ search: "tst-00 01" }, 1],
    [{ brand: "Citro" }, 0],
    [{ search: "%" }, 0],
    [{ search: "%,)'" }, 0],
    [{ year: 2023, status: "in_stock" }, 0],
  ])
    assert.equal((await repo.fetchAll(filters)).length, count);
});
test("SDK error mapping distinguishes the active plate index, other violations and downtime", async () => {
  for (const [status, code, message, expected] of [
    [
      409,
      "23505",
      'duplicate key violates unique constraint "vehicles_active_plate_unique"',
      "VEHICLE_ALREADY_IN_STOCK",
    ],
    [
      409,
      "23505",
      'duplicate key violates unique constraint "vehicles_pkey"',
      "INTERNAL_SERVER_ERROR",
    ],
    [503, "PGRST002", "schema cache unavailable", "DATABASE_UNAVAILABLE"],
  ]) {
    const db = createClient("http://localhost:54321", "local-test", {
      global: {
        fetch: async () => Response.json({ code, message }, { status }),
      },
    });
    await assert.rejects(new SupabaseVehicleRepository(db).findById("test"), {
      code: expected,
    });
  }
});
