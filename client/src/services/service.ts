import type {
  CreateVehicleInput,
  UpdateVehicleInput,
  Vehicle,
} from "../vehicle";
export interface VehicleService {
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
