import type { Vehicle, Registration } from "./vehicle.ts";
export interface Filters {
  brand?: string;
  color?: string;
  year?: number | null;
  completeness?: "complete" | "incomplete";
  search?: string;
  status?: "in_stock" | "out_of_stock";
  order?: "asc" | "desc";
}
export type DepartureResult = "departed" | "missing" | "already_departed";
export interface VehicleRepository {
  store(vehicle: Vehicle): Promise<Vehicle>;
  update(id: string, fields: Partial<Registration>): Promise<Vehicle | null>;
  fetchAll(filters?: Filters): Promise<Vehicle[]>;
  findById(id: string): Promise<Vehicle | null>;
  findActiveByPlate(plate: string): Promise<Vehicle | null>;
  depart(id: string, when: Date): Promise<DepartureResult>;
  delete(id: string): Promise<boolean>;
}
