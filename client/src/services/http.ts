import type {
  Vehicle,
  UpdateVehicleInput,
  CreateVehicleInput,
} from "../vehicle";
import { ServiceError, type VehicleService } from "./service";
const messages: Record<number, string> = {
  400: "Os dados enviados são inválidos.",
  404: "Veículo não encontrado.",
  409: "A operação conflita com o cadastro atual.",
  422: "Revise os dados informados.",
};
function vehicle(value: unknown): Vehicle {
  if (typeof value !== "object" || !value) throw invalidResponse();
  const record = value as Record<string, unknown>;
  if (
    !["id", "name", "brand", "color", "description", "arrival"].every(
      (k) => typeof record[k] === "string",
    ) ||
    (record.plate !== null && typeof record.plate !== "string") ||
    (record.year !== null && typeof record.year !== "number") ||
    !(record.departure === null || typeof record.departure === "string")
  )
    throw invalidResponse();
  return value as Vehicle;
}
function invalidResponse() {
  return new ServiceError(502, "A API retornou uma resposta inválida.");
}
import type {
  Preview,
  Revision,
  Result,
  Selection,
} from "../../../server/src/application/import-review";
export class HttpVehicleService implements VehicleService {
  private base: string;
  constructor(base: string) {
    const invalidBase = "Configure VITE_API_BASE_URL com uma URL HTTP válida.";
    let url: URL;
    try {
      url = new URL(base);
    } catch {
      throw new Error(invalidBase);
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      throw new Error(invalidBase);
    this.base = url.href.replace(/\/+$/, "");
  }
  private async request(
    path: string,
    method = "GET",
    input?: UpdateVehicleInput,
    readBody = true,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(this.base + "/vehicles" + path, {
        method,
        headers: input ? { "Content-Type": "application/json" } : undefined,
        body: input && JSON.stringify(input),
      });
    } catch {
      throw new ServiceError(0, "Falha de conexão com a API. Tente novamente.");
    }
    if (!response.ok)
      throw new ServiceError(
        response.status,
        messages[response.status] ||
          "Falha ao concluir a operação no servidor.",
      );
    if (!readBody) return;
    try {
      return await response.json();
    } catch {
      throw invalidResponse();
    }
  }
  private async importRequest<T>(
    path: string,
    body: BodyInit,
    type: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(this.base + "/vehicles/import/" + path, {
        method: "POST",
        body,
        headers: { "Content-Type": type },
      });
    } catch {
      throw new ServiceError(0, "Falha de conexão. Tente novamente.");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok)
      throw new ServiceError(
        response.status,
        typeof data?.message === "string" && ["IMPORT_ERROR","INVALID_REQUEST","DATABASE_UNAVAILABLE","INTERNAL_SERVER_ERROR","INVALID_VEHICLE_ID","ORIGIN_DENIED"].includes(data.code)
          ? data.message
          : "O servidor não conseguiu concluir a importação (HTTP " + response.status + ").",
      );
    if (
      !data ||
      typeof data.importId !== "string" ||
      !Array.isArray(path === "confirm" ? data.results : data.rows)
    )
      throw invalidResponse();
    return data;
  }
  preview(file: File) {
    return this.importRequest<Preview>("preview", file, "text/csv");
  }
  review(input: Revision) {
    return this.importRequest<Preview>(
      "review",
      JSON.stringify(input),
      "application/json",
    );
  }
  confirm(input: Selection) {
    return this.importRequest<Result>(
      "confirm",
      JSON.stringify(input),
      "application/json",
    );
  }
  async fetchAll() {
    const rows = await this.request("");
    if (!Array.isArray(rows)) throw invalidResponse();
    return rows.map(vehicle);
  }
  async get(id: string) {
    return vehicle(await this.request("/" + encodeURIComponent(id)));
  }
  async store(input: CreateVehicleInput) {
    return vehicle(await this.request("", "POST", input));
  }
  async update(id: string, input: UpdateVehicleInput) {
    return vehicle(
      await this.request("/" + encodeURIComponent(id), "PATCH", input),
    );
  }
  async depart(id: string) {
    await this.request(
      "/" + encodeURIComponent(id) + "/departure",
      "PATCH",
      undefined,
      false,
    );
  }
  async delete(id: string) {
    await this.request(
      "/" + encodeURIComponent(id),
      "DELETE",
      undefined,
      false,
    );
  }
}
