import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { parseCsv, review } from "../dist/application/import-review.js";
import { VehicleImports } from "../dist/application/imports.js";
import { vehicleServer } from "../dist/http/server.js";
const bytes = (s) => Buffer.from(s);
test("CSV formats, aliases, limits and malformed files", () => {
  const csv =
    '\ufeffVeículo; MARCA ;COR;Observações\r\n"A, B";Fiat;Prata;"frase; ""um""\r\ndois"\r\n\r\n';
  const [row] = parseCsv(bytes(csv));
  assert.equal(row.cells.description, 'frase; "um"\r\ndois');
  assert.equal(row.number, 2);
  for (const text of [
    "name,brand\nx,y",
    "name,modelo,brand,color\na,b,c,d",
    "name,brand,color,id\na,b,c,d",
    'name,brand,color\n"a,b,c',
    "name,brand,color\na,b,c,d",
    "name,brand,color\n",
  ])
    assert.throws(() => parseCsv(bytes(text)));
  assert.throws(() => parseCsv(bytes(csv), 1));
  assert.throws(() =>
    parseCsv(bytes("name,brand,color\na,b,c\na,b,c"), 999, 1),
  );
  assert.throws(() => parseCsv(Uint8Array.of(0xff)));
});
test("classifies every valid, incomplete, invalid and duplicate row", () => {
  const source = "name,brand,color,plate,year\n";
  const inputs = [
    "A,ford,prata,ABC1234,2020",
    "B,ford,prata,,2020",
    "C,ford,prata,ABC1235,",
    "D,ford,prata,,",
    ",ford,prata,,",
    "E,,prata,,",
    "F,ford,,,",
    "G,ford,prata,---,",
    "H,ford,prata,,bad",
  ];
  const batch = {
    sources: parseCsv(bytes(source + inputs.join("\n"))),
    done: {},
  };
  const rows = review(batch, []).rows;
  assert.deepEqual(
    rows.map((r) => r.status),
    [
      "incomplete",
      "incomplete",
      "incomplete",
      "incomplete",
      ...Array(5).fill("invalid"),
    ],
  );
  assert.equal(rows[0].normalized.brand, "Ford");
  const existing = {
    ...rows[0].normalized,
    id: "test",
    departure: "2020-01-01",
  };
  assert.equal(
    review(batch, [existing]).rows[0].status,
    "duplicate_plate_database",
  );
  batch.sources = parseCsv(
    bytes(source + "A,Ford,Azul,abc-1234,\nB,Ford,Azul,ABC1234,"),
  );
  assert.ok(
    review(batch, []).rows.every((r) => r.status === "duplicate_plate_file"),
  );
  assert.equal(review(batch, [], [batch.sources[0].id]).rows[0].eligible, true);
});
const db = new PGlite({ extensions: { unaccent } });
let api, base, server;
before(async () => {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls",
  );
  const dir = new URL("../supabase/migrations/", import.meta.url);
  // PGlite does not provision Supabase Storage's object catalog.
  await db.exec("create schema storage; create table storage.objects(bucket_id text, name text)");
  for (const name of (await readdir(dir)).sort())
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  await db.exec("set role service_role");
  const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].result;
  const repo = {
    batch: ({ p_id, p_hash, p_sources, p_version }) =>
      rpc("select public.vm_import_batch($1,$2,$3,$4) result", [
        p_id ?? null,
        p_hash ?? null,
        p_sources ? JSON.stringify(p_sources) : null,
        p_version ?? null,
      ]),
    confirm: (p, rows) =>
      rpc("select public.vm_import_confirm($1,$2,$3,$4) result", [
        p.importId,
        p.idempotencyKey,
        JSON.stringify(p),
        rows ? JSON.stringify(rows) : null,
      ]),
  };
  api = new VehicleImports(repo, {
    fetchAll: async () =>
      (await db.query("select * from vehicle_manager.vehicles")).rows,
  });
  server = vehicleServer({}, "http://localhost:5173", api);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port + "/vehicles/import/";
});
after(async () => {
  await new Promise((r) => server.close(r));
  await db.close();
});
test("HTTP preview, correction, partial confirmation, retries, deletion and transaction rechecks", async () => {
  const csv =
    "name,brand,color,plate\nDemo,Ford,Preto,\nDemo,Ford,Preto,\nOther,Ford,Preto,TST1234";
  const response = await fetch(base + "preview", {
    method: "POST",
    body: csv,
    headers: { "content-type": "text/csv" },
  });
  assert.equal(response.status, 200);
  const p = await response.json(),
    ids = p.rows.map((r) => r.id);
  assert.equal(p.summary.possibleDuplicates, 2);
  assert.equal(
    (await db.query("select count(*)::int n from vehicle_manager.vehicles"))
      .rows[0].n,
    0,
  );
  const corrected = await api.review({
    importId: p.importId,
    version: 1,
    edit: { id: ids[2], cells: { ...p.rows[2].cells, plate: "fix-1234" } },
  });
  const payload = {
    importId: p.importId,
    version: corrected.version,
    selectedRowIds: ids,
    acknowledgedPossibleDuplicates: [],
    idempotencyKey: randomUUID(),
  };
  await assert.rejects(
    api.confirm({ ...payload, version: 1 }),
    /desatualizada/,
  );
  const confirm = async () => {
    const res = await fetch(base + "confirm", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  const [a, b] = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(a, b);
  assert.equal(a.imported, 1);
  assert.equal(a.skipped, 2);
  await assert.rejects(
    api.confirm({ ...payload, selectedRowIds: [ids[1]] }),
    /reutilizada/,
  );
  const retried = await api.confirm({
    ...payload,
    idempotencyKey: randomUUID(),
    selectedRowIds: ids.slice(0, 2),
    acknowledgedPossibleDuplicates: ids.slice(0, 2),
  });
  assert.equal(retried.imported, 2);
  await db.exec("delete from vehicle_manager.vehicles");
  assert.ok(
    (await api.preview(bytes(csv))).rows.every(
      (r) => r.status === "already_imported",
    ),
  );
  assert.deepEqual(await confirm(), a);
  const vehicle = {
    id: randomUUID(),
    name: "Race",
    brand: "Fiat",
    color: "Preto",
    description: "",
    plate: "NEW1234",
    year: null,
  };
  const pending = await api.preview(
    bytes("name,brand,color,plate\nRace,Fiat,Preto,NEW1234"),
  );
  await db.query(
    "insert into vehicle_manager.vehicles(id,name,brand,color,plate,arrival,departure) values(gen_random_uuid(),'Other','Fiat','Preto','NEW1234',now(),now())",
  );
  const request = {
    ...payload,
    importId: pending.importId,
    version: 1,
    idempotencyKey: randomUUID(),
    selectedRowIds: [pending.rows[0].id],
  };
  const { rows } = await db.query(
    "select vm_import_confirm($1,$2,$3,$4) result",
    [
      request.importId,
      request.idempotencyKey,
      JSON.stringify(request),
      JSON.stringify([
        {
          id: request.selectedRowIds[0],
          status: "ready",
          vehicle,
          number: 2,
          data: pending.rows[0].cells,
        },
      ]),
    ],
  );
  assert.equal(rows[0].result[0].status, "rejected");
});

test("import controls are private and confirmations are atomic on unexpected failure",async()=>{
  for(const role of ["anon","authenticated"]){
    const {rows}=await db.query("select has_function_privilege($1,'public.vm_import_confirm(uuid,uuid,jsonb,jsonb)','execute') allowed",[role]);
    assert.equal(rows[0].allowed,false);
  }
  const csv="name,brand,color\nAtomic,Fiat,Azul\nRollback,Ford,Azul";
  const batch=await api.preview(bytes(csv));
  const p={version:1,selectedRowIds:batch.rows.map(r=>r.id),acknowledgedPossibleDuplicates:[]};
  const rows=batch.rows.map((r,i)=>({id:r.id,number:r.number,data:r.cells,status:"ready",vehicle:{...r.normalized,id:randomUUID(),year:i?1900:null}}));
  await assert.rejects(db.query("select vm_import_confirm($1,$2,$3,$4)",[batch.importId,randomUUID(),JSON.stringify(p),JSON.stringify(rows)]),{code:"23514"});
  assert.equal((await db.query("select count(*)::int n from vehicle_manager.vehicles where name='Atomic'")).rows[0].n,0);
  assert.deepEqual((await api.preview(bytes(csv))).rows.map(r=>r.status),["incomplete","incomplete"]);
});

test("mixed CSV previews incomplete, invalid and conflicting rows over HTTP", async () => {
  await db.query("insert into vehicle_manager.vehicles(id, name, brand, color, plate, arrival) values(gen_random_uuid(),'Fixture','Fiat','Azul','SYN1234',now())");
  const body = [
    "name,brand,color,plate,year",
    "A,Fiat,Azul,SYN1235,2025", "B,Fiat,Azul,,2025",
    "C,Fiat,Azul,SYN1236,", "D,Fiat,Azul,,",
    "E,Fiat,Azul,SYN1237,2025", "F,Fiat,Azul,syn-1237,",
    "G,Fiat,Azul,syn-1234,", "H,Fiat,Azul,,errado"
  ].join("\n");
  const res = await fetch(base+"preview",{method:"POST",headers:{"content-type":"text/csv"},body});
  assert.equal(res.status,200);
  const {rows} = await res.json();
  assert.deepEqual(rows.map(r=>r.status),["incomplete","incomplete","incomplete","incomplete","duplicate_plate_file","duplicate_plate_file","duplicate_plate_database","invalid"]);
  assert.match(rows[7].issues.join(" "),/Ano/);
});

test("missing import RPC is logged with safe metadata and an actionable service error", async t => {
  const {SupabaseImports} = await import("../dist/infrastructure/imports.js");
  const log = t.mock.method(console,"error",()=>{});
  const repository = new SupabaseImports({rpc:async()=>({status:404,error:{code:"PGRST202",message:"private details"}})});
  await assert.rejects(repository.batch({}),err=>err.status===503 && /administrador/.test(err.message) && !err.message.includes("private"));
  assert.deepEqual(log.mock.calls[0].arguments,["Vehicle import database request failed",{operation:"vm_import_batch",status:404,code:"PGRST202"}]);
});
