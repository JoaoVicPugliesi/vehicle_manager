import {
  inStock,
  normalizePlate,
  validPlate,
  type UpdateVehicleInput,
  type CreateVehicleInput,
  type Vehicle,
} from "../vehicle";
import { ServiceError, type VehicleService } from "./service";

import {
  review,
  parseCsv,
  revise,
  validateSelection,
  totals,
  type Batch,
  type Revision,
  type Result,
  type Outcome,
  type Selection,
} from "../../../server/src/application/import-review";
type History = {
  batches: Record<string, Batch>;
  confirmations: Record<string, { payload: string; result: Result }>;
};
const key = "alencar-motors.vehicle-manager.demo.v1";
const samples = [
  ["Nissan", "Kicks Advance", "QLP2A31", 2026, "Vermelho", "2026-09-21", null],
  ["Toyota", "Corolla XEi", "ABC1D23", 2025, "Branco", "2026-09-18", null],
  ["Jeep", "Compass Limited", "JEP8C12", 2024, "Cinza", "2026-09-12", null],
  [
    "Honda",
    "Civic Touring",
    "WTS2J11",
    2026,
    "Marrom",
    "2026-09-15",
    "2026-11-01",
  ],
  [
    "Volkswagen",
    "T-Cross Comfortline",
    "VWK4B28",
    2025,
    "Prata",
    "2026-08-20",
    "2026-09-12",
  ],
] as const;
export class MockVehicleService implements VehicleService {
  private read(): Vehicle[] {
    const value = localStorage.getItem(key);
    if (value !== null) {
      const saved = JSON.parse(value);
      const rows: Vehicle[] = Array.isArray(saved) ? saved : saved.rows;
      return rows.map((row) => ({ ...row, is_photographed: row.is_photographed ?? false, is_posted: row.is_posted ?? false }));
    }
    const rows = samples.map(
      ([brand, name, plate, year, color, arrival, departure], index) => ({
        id: "demo-" + (index + 1),
        brand,
        name,
        plate,
        year,
        color,
        arrival,
        departure,
        description: "",
        is_photographed: false,
        is_posted: false,
      }),
    );
    this.save(rows);
    return rows;
  }
  private history(): History {
    return (
      JSON.parse(localStorage.getItem(key) ?? "null")?.history ?? {
        batches: {},
        confirmations: {},
      }
    );
  }
  private save(rows: Vehicle[], history = this.history()) {
    localStorage.setItem(key, JSON.stringify({ rows, history }));
  }
  private find(rows: Vehicle[], id: string) {
    const vehicle = rows.find((v) => v.id === id);
    if (!vehicle) throw new ServiceError(404, "Veículo não encontrado.");
    return vehicle;
  }
  async preview(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sources = parseCsv(bytes);
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const rows = this.read(),
      history = this.history();
    const batch = (history.batches[hash] ??= {
      importId: crypto.randomUUID(),
      sources,
      done: {},
      version: 1,
    });
    this.save(rows, history);
    return review(batch, rows);
  }
  private batch(history: History, input: Revision) {
    const batch = Object.values(history.batches).find(
      (b) => b.importId === input.importId,
    );
    if (!batch || batch.version !== input.version)
      throw new ServiceError(409, "Prévia desatualizada.");
    return batch;
  }
  async review(input: Revision) {
    const rows = this.read(),
      history = this.history(),
      batch = this.batch(history, input);
    if (input.selectedRowIds !== undefined) validateSelection(batch, input.selectedRowIds);
    if (input.edit) {
      batch.sources = revise(batch, input.edit.id, input.edit.cells);
      batch.version++;
      this.save(rows, history);
    }
    return review(batch, rows, input.selectedRowIds);
  }
  async confirm(input: Selection) {
    const rows = this.read(),
      history = this.history(),
      prior = history.confirmations[input.idempotencyKey];
    const payload = JSON.stringify({
      ...input,
      selectedRowIds: [...input.selectedRowIds].sort(),
      acknowledgedPossibleDuplicates: [
        ...input.acknowledgedPossibleDuplicates,
      ].sort(),
    });
    if (prior) {
      if (payload !== prior.payload)
        throw new ServiceError(409, "Chave reutilizada.");
      return prior.result;
    }
    const batch = this.batch(history, input);
    validateSelection(batch, input.selectedRowIds);
    const results: Outcome[] = [];
    for (const r of review(batch, rows, input.selectedRowIds).rows.filter((r) =>
      input.selectedRowIds.includes(r.id),
    )) {
      const outcome: Outcome = {
        id: r.id,
        number: r.number,
        data: r.cells,
        status: "rejected",
        reason: r.issues.join(" "),
      };
      if (
        r.status === "already_imported" ||
        (r.requiresAcknowledgment &&
          !input.acknowledgedPossibleDuplicates.includes(r.id))
      )
        outcome.status = "skipped";
      else if (r.eligible && r.normalized) {
        const vehicle = {
          ...r.normalized,
          id: crypto.randomUUID(),
          arrival: new Date().toISOString(),
          departure: null,
        };
        rows.push(vehicle);
        batch.done[r.id] = vehicle.id;
        Object.assign(outcome, {
          status: "imported",
          vehicleId: vehicle.id,
          reason: "Veículo importado.",
        });
      }
      results.push(outcome);
    }
    const result = totals(input.importId, results);
    history.confirmations[input.idempotencyKey] = { payload, result };
    this.save(rows, history);
    return result;
  }
  async fetchAll() {
    return Promise.all(this.read().map(async v => ({ ...v, cover: (await this.photos(v.id))[0] })));
  }
  async photos(id: string): Promise<string[]> {
    return JSON.parse(localStorage.getItem(key + ".photos." + id) || "[]");
  }
  async reorderPhotos(id: string, photos: string[]) {
    localStorage.setItem(key + ".photos." + id, JSON.stringify(photos));
  }
  async addPhoto(id: string, file: File) {
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const images = await this.photos(id);
    images.push(url);
    localStorage.setItem(key + ".photos." + id, JSON.stringify(images));
    return url;
  }
  async removePhoto(id: string, photo: string) {
    const images = await this.photos(id);
    const index = images.indexOf(photo);
    if (index >= 0) images.splice(index, 1);
    localStorage.setItem(key + ".photos." + id, JSON.stringify(images));
  }
  async get(id: string) {
    return this.find(this.read(), id);
  }
  async store(input: CreateVehicleInput) {
    const rows = this.read();
    const vehicle = {
      ...this.normalize(input),
      id: crypto.randomUUID(),
      arrival: new Date().toISOString(),
      departure: null,
    };
    this.checkPlate(rows, vehicle);
    this.save([...rows, vehicle]);
    return vehicle;
  }
  private normalize(input: CreateVehicleInput): Required<CreateVehicleInput> {
    const plate = input.plate?.trim() ? normalizePlate(input.plate) : null;
    if (input.plate?.trim() && (!plate || !validPlate(plate)))
      throw new ServiceError(422, "Placa inválida.");
    const year =
      input.year == null || String(input.year).trim() === ""
        ? null
        : input.year;
    if (
      year !== null &&
      (!Number.isInteger(year) ||
        year < 1950 ||
        year > new Date().getFullYear() + 2)
    )
      throw new ServiceError(400, "Ano inválido.");
    const { name, brand, color } = input;
    if (
      [name, brand, color].some(
        (v) => !v?.trim() || [...v.trim()].length > 100,
      ) ||
      [...(input.description ?? "").trim()].length > 1000
    )
      throw new ServiceError(400, "Os dados enviados são inválidos.");
    return {
      name: name.trim(),
      brand: brand.trim(),
      color: color.trim(),
      plate,
      year,
      description: input.description?.trim() ?? "",
      is_photographed: input.is_photographed ?? false,
      is_posted: input.is_posted ?? false,
    };
  }
  private checkPlate(rows: Vehicle[], vehicle: Vehicle) {
    if (
      vehicle.plate &&
      inStock(vehicle) &&
      rows.some(
        (v) => v.id !== vehicle.id && inStock(v) && v.plate === vehicle.plate,
      )
    )
      throw new ServiceError(
        409,
        "Já existe um veículo em estoque com esta placa.",
      );
  }
  async update(id: string, input: UpdateVehicleInput) {
    const rows = this.read();
    const vehicle = this.find(rows, id);
    if (
      Object.keys(input).some(
        (k) =>
          !["name", "brand", "color", "plate", "year", "description", "is_photographed", "is_posted"].includes(
            k,
          ),
      )
    )
      throw new ServiceError(400, "Os dados enviados são inválidos.");
    const updated = { ...vehicle, ...this.normalize({ ...vehicle, ...input }) };
    this.checkPlate(rows, updated);
    Object.assign(vehicle, updated);
    this.save(rows);
    return vehicle;
  }
  async depart(id: string) {
    const rows = this.read();
    const vehicle = this.find(rows, id);
    if (!inStock(vehicle))
      throw new ServiceError(409, "Este veículo já saiu do estoque.");
    vehicle.departure = new Date().toISOString();
    this.save(rows);
  }
  async delete(id: string) {
    const rows = this.read();
    this.find(rows, id);
    this.save(rows.filter((v) => v.id !== id));
    localStorage.removeItem(key + ".photos." + id);
  }
}
