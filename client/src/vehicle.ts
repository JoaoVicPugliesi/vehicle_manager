export interface CreateVehicleInput {
  name: string;
  plate?: string | null;
  year?: number | null;
  color: string;
  description?: string;
  brand: string;
}
export type UpdateVehicleInput = Partial<CreateVehicleInput>;
export interface Vehicle extends Required<CreateVehicleInput> {
  id: string;
  arrival: string;
  departure: string | null;
}
export const brands = [
  "Audi",
  "BMW",
  "BYD",
  "Caoa Chery",
  "Chevrolet",
  "Citroën",
  "Fiat",
  "Ford",
  "GAC",
  "GWM",
  "Honda",
  "Hyundai",
  "JAC",
  "Jaguar",
  "Jeep",
  "Kia",
  "Land Rover",
  "Lexus",
  "Mercedes-Benz",
  "Mitsubishi",
  "Nissan",
  "Peugeot",
  "Porsche",
  "RAM",
  "Renault",
  "Subaru",
  "Suzuki",
  "Toyota",
  "Volkswagen",
  "Volvo",
  "Outra",
];
export const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
export const normalizePlate = (value: string) =>
  value.toUpperCase().replace(/[\s-]/g, "");
export const validPlate = (value: string) =>
  /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(normalizePlate(value));
export const isComplete = (vehicle: Vehicle) =>
  vehicle.plate !== null && vehicle.year !== null;
export const inStock = (v: Vehicle) => v.departure === null;
export const fullName = (v: Vehicle) =>
  (fold(v.name) + " ").startsWith(fold(v.brand) + " ")
    ? v.name
    : v.brand + " " + v.name;
export function summary(rows: Vehicle[]) {
  const active = rows.filter(inStock).length;
  return { total: rows.length, active, departed: rows.length - active };
}
export function calendarDate(value: string) {
  return new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T00:00:00" : value,
  );
}
export const formatDate = (value: string) =>
  calendarDate(value).toLocaleDateString("pt-BR");
function day(date: Date) {
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
  );
}
export function duration(v: Vehicle, today = new Date()) {
  return (
    day(v.departure === null ? today : calendarDate(v.departure)) -
    day(calendarDate(v.arrival))
  );
}
export function visibleVehicles(rows: Vehicle[], params: URLSearchParams) {
  const query = fold(params.get("q") || "");
  const order = params.get("order") === "old" ? 1 : -1;
  return rows
    .filter((v) => {
      const matchesText =
        fold(fullName(v)).includes(query) ||
        (normalizePlate(v.plate ?? "").includes(normalizePlate(query)) &&
          !!normalizePlate(query));
      return (
        matchesText &&
        (!params.get("completeness") ||
          params.get("completeness") ===
            (isComplete(v) ? "complete" : "incomplete")) &&
        (["brand", "color", "year"] as const).every(
          (key) =>
            !params.get(key) ||
            fold(String(v[key] ?? "unknown")) === fold(params.get(key)!),
        )
      );
    })
    .sort(
      (a, b) =>
        order *
          (calendarDate(a.arrival).getTime() -
            calendarDate(b.arrival).getTime()) || a.id.localeCompare(b.id),
    );
}
