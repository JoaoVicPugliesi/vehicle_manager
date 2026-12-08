import { randomUUID } from "node:crypto";
import type { Registration } from "./validation.ts";
export * from "./validation.ts";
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
  declare readonly is_photographed: boolean;
  declare readonly is_posted: boolean;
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
