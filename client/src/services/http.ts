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
    input?: UpdateVehicleInput | string[],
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
    return rows.map(value => {
      const v = vehicle(value);
      return v.cover ? { ...v, cover: this.photoPath(v.id) + "/" + encodeURIComponent(v.cover) } : v;
    });
  }
  private photoPath(id: string) { return this.base + "/vehicles/" + encodeURIComponent(id) + "/photos"; }
  async album(id: string, action: "GET" | "POST" | "DELETE") {
    const result = await this.request("/" + encodeURIComponent(id) + "/album", action) as { url: string | null };
    return result.url;
  }
  async photos(id: string): Promise<string[]> {
    const names = await this.request("/" + encodeURIComponent(id) + "/photos");
    if (!Array.isArray(names)) throw invalidResponse();
    return names.map(name => this.photoPath(id) + "/" + encodeURIComponent(name));
  }
  async reorderPhotos(id: string, photos: string[]) {
    const filenames = photos.map(url => url.slice(this.photoPath(id).length + 1));
    await this.request("/" + encodeURIComponent(id) + "/photos", "PATCH", filenames, false);
  }
  async addPhoto(id: string, file: File) {
    const path = this.photoPath(id);
    const response = await fetch(path, { method: "POST", body: file, headers: { "Content-Type": file.type } });
    if (!response.ok) throw new ServiceError(response.status, "Não foi possível enviar a foto.");
    return path + "/" + encodeURIComponent(await response.json());
  }
  async removePhoto(id: string, photo: string) {
    const name = photo.split("/").pop();
    await this.request("/" + encodeURIComponent(id) + "/photos/" + name, "DELETE", undefined, false);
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
