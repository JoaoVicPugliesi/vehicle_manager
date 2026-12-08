import type { SupabaseClient, PostgrestError } from "@supabase/supabase-js";
import { Vehicle, type Registration } from "../domain/vehicle.ts";
import { VehicleError } from "../domain/errors.ts";
import type {
  VehicleRepository,
  Filters,
  DepartureResult,
} from "../domain/repository.ts";

interface Row extends Registration {
  id: string;
  arrival: string;
  departure: string | null;
}
function restore(row: Row) {
  return Vehicle.restore({
    ...row,
    arrival: new Date(row.arrival),
    departure: row.departure === null ? null : new Date(row.departure),
  });
}

function check(response: { error: PostgrestError | null; status: number }) {
  const { error, status } = response;
  if (!error) return;
  if (
    error.code === "23505" &&
    error.message.includes('"vehicles_active_plate_unique"')
  )
    throw new VehicleError("VEHICLE_ALREADY_IN_STOCK");
  // Raw PostgREST diagnostics can contain request data.
  console.error("Supabase request failed", {
    status,
    code: /^[A-Z0-9]{1,12}$/.test(error.code) ? error.code : "transport",
  });
  if (
    [0, 502, 503, 504].includes(status) ||
    /^(08|53|57P0[123]|PGRST00[0-3])/.test(error.code)
  )
    throw new VehicleError("DATABASE_UNAVAILABLE");
  throw new VehicleError("INTERNAL_SERVER_ERROR");
}

export class SupabaseVehicleRepository implements VehicleRepository {
  private readonly db: SupabaseClient;
  constructor(db: SupabaseClient) {
    this.db = db;
  }
  async store(vehicle: Vehicle) {
    const result = await this.db
      .from("vehicle_manager_inventory")
      .insert({ ...vehicle, arrival: vehicle.arrival.toISOString() })
      .select()
      .single();
    check(result);
    return restore(result.data);
  }
  async update(id: string, fields: Partial<Registration>) {
    const result = await this.db
      .from("vehicle_manager_inventory")
      .update(fields)
      .eq("id", id)
      .select()
      .maybeSingle();
    check(result);
    return result.data ? restore(result.data) : null;
  }
  async findById(id: string) {
    const result = await this.db
      .from("vehicle_manager_inventory")
      .select()
      .eq("id", id)
      .maybeSingle();
    check(result);
    return result.data ? restore(result.data) : null;
  }
  async findActiveByPlate(plate: string) {
    const result = await this.db
      .from("vehicle_manager_inventory")
      .select()
      .eq("plate", plate)
      .is("departure", null)
      .maybeSingle();
    check(result);
    return result.data ? restore(result.data) : null;
  }
  async fetchAll(filters: Filters = {}) {
    const rows: Vehicle[] = [];
    const ascending = filters.order === "asc";
    let cursor: Row | undefined;
    for (;;) {
      let query = this.db
        .rpc("fetch_vehicle_manager_inventory", {
          p_brand: filters.brand,
          p_color: filters.color,
          p_year: filters.year,
          p_search: filters.search,
          p_status: filters.status,
          p_ascending: ascending,
          p_after_arrival: cursor?.arrival,
          p_after_id: cursor?.id,
        })
        .order("arrival", { ascending })
        .order("id", { ascending })
        .limit(500);
      if (filters.year === null) query = query.is("year", null);
      if (filters.completeness === "complete")
        query = query.not("plate", "is", null).not("year", "is", null).eq("is_photographed", true).eq("is_posted", true);
      if (filters.completeness === "incomplete")
        query = query.or("plate.is.null,year.is.null,is_photographed.eq.false,is_posted.eq.false");
      const result = await query;
      check(result);
      const page: Row[] = result.data;
      if (!page.length) return rows;
      rows.push(...page.map(restore));
      cursor = page[page.length - 1];
    }
  }
  async depart(id: string, when: Date): Promise<DepartureResult> {
    const result = await this.db
      .from("vehicle_manager_inventory")
      .update({ departure: when.toISOString() })
      .eq("id", id)
      .is("departure", null)
      .select("id");
    check(result);
    if (result.data?.length) return "departed";
    return (await this.findById(id)) ? "already_departed" : "missing";
  }
  async delete(id: string) {
    const result = await this.db
      .from("vehicle_manager_inventory")
      .delete()
      .eq("id", id)
      .select("id");
    check(result);
    return result.data?.length === 1;
  }
}
