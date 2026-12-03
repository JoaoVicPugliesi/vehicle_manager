import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { VehicleUseCases } from "../dist/application/vehicles.js";
import { Vehicle } from "../dist/domain/vehicle.js";
import { VehicleError } from "../dist/domain/errors.js";
import { vehicleServer } from "../dist/http/server.js";

const input = {
  brand: " Citroën ",
  name: " C4 ",
  year: 2024,
  color: " Prata ",
  plate: " abc-1d 23 ",
};
class MemoryRepository {
  rows = new Map();
  async findActiveByPlate(plate) {
    return [...this.rows.values()].find(
      (v) => v.plate === plate && v.isInStock,
    );
  }
  async findById(id) {
    return this.rows.get(id);
  }
  async store(v) {
    this.rows.set(v.id, v);
    return v;
  }
  async update(id, fields) {
    const row = this.rows.get(id);
    return row && this.store(Vehicle.restore({ ...row, ...fields }));
  }
  async fetchAll() {
    return [...this.rows.values()];
  }
  async depart(id, when) {
    const row = this.rows.get(id);
    if (!row) return "missing";
    if (!row.isInStock) return "already_departed";
    this.rows.set(id, Vehicle.restore({ ...row, departure: when }));
    return "departed";
  }
  async delete(id) {
    return this.rows.delete(id);
  }
}
test("registration, historical lookup, re-entry and deletion of either status", async () => {
  const app = new VehicleUseCases(new MemoryRepository());
  const v = await app.store(input);
  assert.deepEqual(
    [v.name, v.brand, v.color, v.plate, v.description],
    ["C4", "Citroën", "Prata", "ABC1D23", ""],
  );
  assert.deepEqual(await app.get(v.id), v);
  await assert.rejects(app.store(input), { code: "VEHICLE_ALREADY_IN_STOCK" });
  const departures = await Promise.allSettled([
    app.depart(v.id),
    app.depart(v.id),
  ]);
  assert.equal(departures[1].reason.code, "VEHICLE_ALREADY_DEPARTED");
  const past = await app.get(v.id);
  assert.deepEqual({ ...past, departure: null }, { ...v });
  const next = await app.store(input);
  assert.notEqual(next.id, v.id);
  assert.deepEqual(await app.get(v.id), past);
  assert.equal((await app.fetchAll()).length, 2);
  for (const id of [next.id, past.id]) await app.delete(id);
  for (const method of ["get", "depart", "delete"]) {
    await assert.rejects(app[method](randomUUID()), {
      code: "VEHICLE_NOT_FOUND",
    });
    await assert.rejects(app[method]("bad"), { code: "INVALID_VEHICLE_ID" });
  }
});
test("rejects malformed fields and server-controlled properties", async () => {
  const app = new VehicleUseCases(new MemoryRepository());
  for (const patch of [
    { year: 1949 },
    { year: new Date().getFullYear() + 3 },
    { year: 2020.1 },
    { year: "2020" },
    { name: " " },
    { brand: undefined },
    { color: "x".repeat(101) },
    { description: "x".repeat(1001) },
    { id: randomUUID() },
    { arrival: "today" },
    { departure: null },
    { unknown: 1 },
  ])
    await assert.rejects(app.store({ ...input, ...patch }), {
      code: "INVALID_REQUEST",
    });
  for (const value of [[], null, 7, {}])
    await assert.rejects(app.store(value), { code: "INVALID_REQUEST" });
  await assert.rejects(app.store({ ...input, plate: "AAA#123" }), {
    code: "INVALID_PLATE",
  });
});
test("HTTP lifecycle, response shapes, CORS, validation and safe database failure", async (t) => {
  const repo = new MemoryRepository();
  const origin = "http://localhost:5173";
  const server = vehicleServer(new VehicleUseCases(repo), origin);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port + "/vehicles";
  const request = (path = "", method = "GET", fields) =>
    fetch(base + path, {
      method,
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(fields),
    });
  const created = await request("", "POST", input);
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("access-control-allow-origin"), origin);
  const v = await created.json();
  assert.equal(new Date(v.arrival).toISOString(), v.arrival);
  assert.deepEqual(await (await request()).json(), [v]);
  assert.deepEqual(await (await request("/" + v.id)).json(), v);
  const dup = await request("", "POST", input);
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).code, "VEHICLE_ALREADY_IN_STOCK");
  for (const q of [
    "?year=foo",
    "?brand=",
    "?status=no",
    "?order=asc&order=desc",
    "?other=a",
  ]) {
    const res = await request(q);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "INVALID_FILTERS");
  }
  assert.equal((await request("/bad")).status, 400);
  assert.equal((await request("/" + randomUUID())).status, 404);
  const malformed = await fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  const oversized = await request("", "POST", {
    ...input,
    description: "x".repeat(20000),
  });
  assert.equal(oversized.status, 400);
  assert.equal((await oversized.json()).code, "INVALID_REQUEST");
  const denied = await fetch(base, {
    headers: { origin: "https://example.org" },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("access-control-allow-origin"), false);
  const options = await request("", "OPTIONS");
  assert.equal(options.status, 204);
  assert.match(options.headers.get("access-control-allow-methods"), /PATCH/);
  const path = "/" + v.id;
  const basic = { name: "Onix", brand: "Chevrolet", color: "Prata" };
  for (const fields of [
    {},
    { year: 2025 },
    { plate: "ALT1234" },
    { plate: " ", year: "" },
  ]) {
    const response = await request("", "POST", { ...basic, ...fields });
    assert.equal(response.status, 201);
    const row = await response.json();
    assert.equal(row.plate, fields.plate?.trim() || null);
    assert.equal(row.year, fields.year || null);
  }
  for (const key of ["id", "arrival", "departure", "name", "brand", "color"]) {
    assert.equal((await request(path, "PATCH", { [key]: null })).status, 400);
  }
  assert.equal(
    (await request(path, "PATCH", { plate: "ALT1234" })).status,
    409,
  );
  assert.equal((await request(path, "PATCH", { plate: "bad" })).status, 422);
  assert.equal((await request(path, "PATCH", { year: 0 })).status, 400);
  assert.equal(
    (await request("/" + randomUUID(), "PATCH", { name: "A" })).status,
    404,
  );
  const cleared = await request(path, "PATCH", { plate: null, year: null });
  assert.equal(cleared.status, 200);
  assert.deepEqual(await cleared.json(), { ...v, plate: null, year: null });
  assert.deepEqual(
    await (
      await request(path, "PATCH", { plate: "abc-1d23", year: 2025 })
    ).json(),
    { ...v, year: 2025 },
  );
  assert.equal(
    (await request("?year=unknown&completeness=incomplete")).status,
    200,
  );
  assert.equal((await request("?completeness=other")).status, 400);
  assert.equal(
    (await request(path + "/departure", "PATCH", { departure: 1 })).status,
    400,
  );
  for (const [suffix, method] of [
    ["/departure", "PATCH"],
    ["", "DELETE"],
  ]) {
    const res = await request(path + suffix, method);
    assert.equal(res.status, 204);
    assert.equal(await res.text(), "");
    if (suffix) {
      const past = await (
        await request(path, "PATCH", { plate: "ALT1234" })
      ).json();
      assert.ok(past.departure);
      assert.equal(past.plate, "ALT1234");
    }
    assert.equal(
      (await request(path + suffix, method)).status,
      method === "PATCH" ? 409 : 404,
    );
  }
  for (const [error, status] of [
    [new VehicleError("DATABASE_UNAVAILABLE"), 503],
    [new Error("sensitive"), 500],
  ]) {
    repo.fetchAll = async () => {
      throw error;
    };
    const res = await request();
    assert.equal(res.status, status);
    assert.doesNotMatch(await res.text(), /sensitive/);
  }
});
