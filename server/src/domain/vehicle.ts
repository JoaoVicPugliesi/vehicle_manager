import { randomUUID } from "node:crypto";
import { VehicleError } from "./errors.ts";

export interface Registration {
  name: string;
  plate: string | null;
  year: number | null;
  color: string;
  description: string;
  brand: string;
}
export interface VehicleProps extends Registration {
  id: string;
  arrival: Date;
  departure: Date | null;
}
export class Vehicle implements VehicleProps {
  declare readonly id: string;
  declare readonly name: string;
  declare readonly plate: string | null;
  declare readonly year: number | null;
  declare readonly color: string;
  declare readonly description: string;
  declare readonly brand: string;
  declare readonly arrival: Date;
  declare readonly departure: Date | null;

  private constructor(props: VehicleProps) {
    Object.assign(this, props);
  }
  static create(fields: Registration) {
    return new Vehicle({
      ...fields,
      id: randomUUID(),
      arrival: new Date(),
      departure: null,
    });
  }
  static restore(props: VehicleProps) {
    return new Vehicle(props);
  }
  get isInStock() {
    return this.departure === null;
  }
}
export const validYear = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1950 &&
  value <= new Date().getFullYear() + 2;

export function validateId(value: string) {
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value))
    throw new VehicleError("INVALID_VEHICLE_ID");
  return value;
}

export function changes(value: unknown): Partial<Registration> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new VehicleError("INVALID_REQUEST");
  const result: Partial<Registration> = {};
  for (const [key, raw] of Object.entries(value)) {
    const empty = raw == null || (typeof raw === "string" && !raw.trim());
    if (key === "year") {
      if (!empty && !validYear(raw)) throw new VehicleError("INVALID_REQUEST");
      result.year = empty ? null : (raw as number);
    } else if (key === "plate") {
      if (empty) result.plate = null;
      else {
        const plate =
          typeof raw === "string"
            ? raw.replace(/[\s-]/g, "").toUpperCase()
            : "";
        if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(plate))
          throw new VehicleError("INVALID_PLATE");
        result.plate = plate;
      }
    } else if (
      key === "name" ||
      key === "brand" ||
      key === "color" ||
      key === "description"
    ) {
      if (typeof raw !== "string" || raw.includes("\0"))
        throw new VehicleError("INVALID_REQUEST");
      const text = raw.trim();
      if (
        (!text && key !== "description") ||
        [...text].length > (key === "description" ? 1000 : 100)
      )
        throw new VehicleError("INVALID_REQUEST");
      result[key] = text;
    } else throw new VehicleError("INVALID_REQUEST");
  }
  return result;
}

export function registration(value: unknown): Registration {
  const fields = changes(value);
  const { name, brand, color } = fields;
  if (!name || !brand || !color) throw new VehicleError("INVALID_REQUEST");
  return {
    plate: null,
    year: null,
    description: "",
    ...fields,
    name,
    brand,
    color,
  };
}
