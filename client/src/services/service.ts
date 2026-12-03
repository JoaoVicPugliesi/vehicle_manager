import type {
  CreateVehicleInput,
  UpdateVehicleInput,
  Vehicle,
} from "../vehicle";
import type {
  Preview,
  Revision,
  Result,
  Selection,
} from "../../../server/src/application/import-review";
export interface VehicleService {
  preview(file: File): Promise<Preview>;
  review(input: Revision): Promise<Preview>;
  confirm(input: Selection): Promise<Result>;
  fetchAll(): Promise<Vehicle[]>;
  get(id: string): Promise<Vehicle>;
  store(input: CreateVehicleInput): Promise<Vehicle>;
  update(id: string, input: UpdateVehicleInput): Promise<Vehicle>;
  depart(id: string): Promise<void>;
  delete(id: string): Promise<void>;
}
export class ServiceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function errorMessage(error: unknown) {
  return error instanceof ServiceError
    ? error.message
    : "Não foi possível concluir a operação. Tente novamente.";
}
