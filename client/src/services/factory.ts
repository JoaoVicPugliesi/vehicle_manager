import { HttpVehicleService } from "./http";
import { MockVehicleService } from "./mock";
import type { VehicleService } from "./service";
export const demo = import.meta.env.VITE_USE_MOCK_API === "true";
export function createService(): VehicleService {
  if (demo) return new MockVehicleService();
  if (import.meta.env.VITE_USE_MOCK_API !== "false")
    throw new Error("Defina VITE_USE_MOCK_API como true ou false.");
  return new HttpVehicleService(import.meta.env.VITE_API_BASE_URL || "");
}
