import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  duration,
  formatDate,
  fullName,
  inStock,
  normalizePlate,
  summary,
  validPlate,
  visibleVehicles,
} from "../vehicle";
import { HttpVehicleService } from "../services/http";
import { MockVehicleService } from "../services/mock";
import { validate } from "../pages/CreateVehicle";
const input = {
  brand: "Citroën",
  name: "C4 Cactus",
  plate: "TST1A23",
  year: 2022,
  color: "Branco",
  description: "",
};
const first = { ...input, id: "a", arrival: "2024-02-28", departure: null, is_photographed: false, is_posted: false };
const second = {
  ...first,
  is_photographed: true,
  is_posted: true,
  id: "b",
  arrival: "2024-02-29",
  departure: "2024-03-01",
};
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());
it("derives stock and totals from departure", () => {
  expect(inStock(first)).toBe(true);
  expect(inStock(second)).toBe(false);
  expect(summary([first, second])).toEqual({
    total: 2,
    active: 1,
    departed: 1,
  });
});
it("combines accent-insensitive full names, brand, color, year and plate searches", () => {
  const params = new URLSearchParams({
    q: "CITROEN c4",
    brand: "citroen",
    year: "2022",
    color: "branco",
  });
  expect(visibleVehicles([first], params)).toEqual([first]);
  params.set("q", "tst-1 a23");
  expect(visibleVehicles([first], params)).toHaveLength(1);
  params.set("year", "2021");
  expect(visibleVehicles([first], params)).toHaveLength(0);
  expect(fullName({ ...first, name: "Citroën C4" })).toBe("Citroën C4");
});
it("sorts either direction with stable ties without modifying the input", () => {
  const rows = [first, second];
  expect(visibleVehicles(rows, new URLSearchParams())).toEqual([second, first]);
  expect(visibleVehicles(rows, new URLSearchParams("order=old"))).toEqual([
    first,
    second,
  ]);
  expect(
    visibleVehicles(
      [second, { ...first, arrival: second.arrival }],
      new URLSearchParams(),
    )[0].id,
  ).toBe("a");
  expect(rows[0]).toBe(first);
});
it("validates Brazilian plates and required form fields", () => {
  expect(normalizePlate(" tst-1234 ")).toBe("TST1234");
  expect(validPlate("TST1234")).toBe(true);
  expect(validPlate(input.plate)).toBe(true);
  expect(validPlate("TSTAB23")).toBe(false);
  expect(validate({ ...input, year: "2022", customBrand: "" })).toEqual({});
  expect(
    Object.keys(
      validate({
        brand: "Outra",
        customBrand: " ",
        year: "1900",
        name: " ",
        plate: "123",
        color: "",
        description: "",
      }),
    ),
  ).toHaveLength(5);
});
it("uses local calendar days including leap days", () => {
  expect(formatDate(first.arrival)).toBe("28/02/2024");
  expect(duration(first, new Date(2024, 1, 28, 23))).toBe(0);
  expect(duration(first, new Date(2024, 2, 1, 1))).toBe(2);
  expect(duration(second)).toBe(1);
});
it("persists the five mock operations, rejects conflicts and preserves empty inventory", async () => {
  const service = new MockVehicleService();
  const vehicle = await service.store(input);
  await expect(new MockVehicleService().get(vehicle.id)).resolves.toEqual(
    vehicle,
  );
  await expect(
    service.store({ ...input, plate: "tst-1a23" }),
  ).rejects.toMatchObject({ status: 409 });
  await service.depart(vehicle.id);
  expect(inStock(await service.get(vehicle.id))).toBe(false);
  await expect(service.depart(vehicle.id)).rejects.toMatchObject({
    status: 409,
  });
  await service.store(input);
  for (const row of await service.fetchAll()) await service.delete(row.id);
  await expect(new MockVehicleService().fetchAll()).resolves.toEqual([]);
  await expect(service.get(vehicle.id)).rejects.toMatchObject({ status: 404 });
});
it("accepts bodyless depart and delete responses and encodes the id", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  const http = new HttpVehicleService("https://example.test/api///");
  await http.depart("a/b");
  await http.delete("a/b");
  expect(
    fetcher.mock.calls.map(([url, options]) => [
      url,
      options.method,
      options.body,
    ]),
  ).toEqual([
    ["https://example.test/api/vehicles/a%2Fb/departure", "PATCH", undefined],
    ["https://example.test/api/vehicles/a%2Fb", "DELETE", undefined],
  ]);
});
it("distinguishes missing records, network failures and malformed responses", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response("missing", { status: 404 }))
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(new Response("[]"));
  vi.stubGlobal("fetch", fetcher);
  const http = new HttpVehicleService("https://example.test");
  for (const status of [404, 0, 502])
    await expect(http.get("a")).rejects.toMatchObject({ status });
});

it("combines posting and photography selections across stock states", () => {
  const pendingPost = { ...first, is_photographed: true };
  const rows = [first, second, pendingPost];
  const params = new URLSearchParams("is_posted=false&is_photographed=true");
  expect(visibleVehicles(rows, params)).toEqual([pendingPost]);
  params.append("is_posted", "true");
  expect(visibleVehicles(rows, params)).toEqual([second, pendingPost]);
  params.delete("is_posted");
  expect(visibleVehicles(rows, params)).toEqual([second, pendingPost]);
  params.set("is_photographed", "false");
  expect(visibleVehicles(rows, params)).toEqual([first]);
});

it("combines missing years and completeness without changing global counts", () => {
  const pending = {...first, plate:null, year:null};
  const unposted = { ...second, is_posted: false };
  expect(visibleVehicles([unposted], new URLSearchParams("completeness=incomplete"))).toEqual([unposted]);
  const rows = [pending,second];
  expect(visibleVehicles(rows,new URLSearchParams("year=unknown&completeness=incomplete&q=citroen"))).toEqual([pending]);
  expect(visibleVehicles(rows,new URLSearchParams("completeness=complete"))).toEqual([second]);
  expect(visibleVehicles(rows,new URLSearchParams("q=tst"))).toEqual([second]);
  expect(summary(rows)).toEqual({total:2,active:1,departed:1});
});

it("quotes CSV fields and neutralizes spreadsheet formulas", async()=>{
  const {csvField}=await import("../csv");
  expect(csvField('x,"y"')).toBe('"x,""y"""');
  for(const formula of ["=1+1"," +2","-3","@SUM","\t1","＝1"])
    expect(csvField(formula).startsWith(String.fromCharCode(34,39))).toBe(true);
});
