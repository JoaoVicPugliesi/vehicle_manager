import {
  Vehicle,
  registration,
  changes,
  validateId,
  validYear,
} from "../domain/vehicle.ts";
import { VehicleError } from "../domain/errors.ts";
import type { VehicleRepository, Filters } from "../domain/repository.ts";

function filtersFrom(input: ReadonlyArray<readonly [string, string]>): Filters {
  const filters: Filters = {};
  for (const [key, raw] of input) {
    const value = raw.trim();
    if (!value || value.includes("\0") || Object.hasOwn(filters, key))
      throw new VehicleError("INVALID_FILTERS");
    switch (key) {
      case "search":
      case "brand":
      case "color":
        filters[key] = value;
        break;
      case "completeness":
        if (value !== "complete" && value !== "incomplete")
          throw new VehicleError("INVALID_FILTERS");
        filters.completeness = value;
        break;
      case "year":
        if (value === "unknown") {
          filters.year = null;
          break;
        }
        if (!/^\d{4}$/.test(value) || !validYear(Number(value)))
          throw new VehicleError("INVALID_FILTERS");
        filters.year = Number(value);
        break;
      case "status":
        if (value !== "in_stock" && value !== "out_of_stock")
          throw new VehicleError("INVALID_FILTERS");
        filters.status = value;
        break;
      case "order":
        if (value !== "asc" && value !== "desc")
          throw new VehicleError("INVALID_FILTERS");
        filters.order = value;
        break;
      default:
        throw new VehicleError("INVALID_FILTERS");
    }
  }
  return filters;
}

export class VehicleUseCases {
  private readonly repo: VehicleRepository;
  constructor(repo: VehicleRepository) {
    this.repo = repo;
  }
  async store(input: unknown) {
    const fields = registration(input);
    if (fields.plate && (await this.repo.findActiveByPlate(fields.plate)))
      throw new VehicleError("VEHICLE_ALREADY_IN_STOCK");
    return this.repo.store(Vehicle.create(fields));
  }
  fetchAll(input: ReadonlyArray<readonly [string, string]> = []) {
    return this.repo.fetchAll(filtersFrom(input));
  }
  async get(id: string) {
    const row = await this.repo.findById(validateId(id));
    if (!row) throw new VehicleError("VEHICLE_NOT_FOUND");
    return row;
  }
  async update(id: string, input: unknown) {
    const fields = changes(input);
    const target = await this.get(id);
    if (!Object.keys(fields).length) return target;
    if (target.isInStock && fields.plate) {
      const other = await this.repo.findActiveByPlate(fields.plate);
      if (other && other.id !== id)
        throw new VehicleError("VEHICLE_ALREADY_IN_STOCK");
    }
    const row = await this.repo.update(id, fields);
    if (!row) throw new VehicleError("VEHICLE_NOT_FOUND");
    return row;
  }
  async depart(id: string) {
    const result = await this.repo.depart(validateId(id), new Date());
    if (result === "missing") throw new VehicleError("VEHICLE_NOT_FOUND");
    if (result === "already_departed")
      throw new VehicleError("VEHICLE_ALREADY_DEPARTED");
  }
  async delete(id: string) {
    if (!(await this.repo.delete(validateId(id))))
      throw new VehicleError("VEHICLE_NOT_FOUND");
  }
}
