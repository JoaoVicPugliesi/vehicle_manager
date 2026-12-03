import {
  inStock,
  normalizePlate,
  validPlate,
  type UpdateVehicleInput,
  type CreateVehicleInput,
  type Vehicle,
} from "../vehicle";
import { ServiceError, type VehicleService } from "./service";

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
    if (value !== null) return JSON.parse(value);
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
      }),
    );
    this.save(rows);
    return rows;
  }
  private save(rows: Vehicle[]) {
    localStorage.setItem(key, JSON.stringify(rows));
  }
  private find(rows: Vehicle[], id: string) {
    const vehicle = rows.find((v) => v.id === id);
    if (!vehicle) throw new ServiceError(404, "Veículo não encontrado.");
    return vehicle;
  }
  async fetchAll() {
    return this.read();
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
          !["name", "brand", "color", "plate", "year", "description"].includes(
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
  }
}
