import { createClient } from "@supabase/supabase-js";
import { VehicleUseCases } from "./application/vehicles.ts";
import { SupabaseVehicleRepository } from "./infrastructure/supabase.ts";
import { vehicleServer } from "./http/server.ts";
import { VehiclePhotos } from "./infrastructure/photos.ts";

const {
  SUPABASE_URL,
  HOST = "127.0.0.1",
  PORT = "3000",
  CLIENT_ORIGIN = "http://localhost:5173",
} = process.env;
const SUPABASE_SECRET_KEY =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY)
  throw new Error(
    "Configure SUPABASE_URL and SUPABASE_SECRET_KEY in server/.env.",
  );
if (
  !URL.canParse(SUPABASE_URL) ||
  !/^https?:\/\//.test(SUPABASE_URL) ||
  new URL(SUPABASE_URL).origin !== SUPABASE_URL.replace(/\/$/, "")
)
  throw new Error("Invalid SUPABASE_URL. Use the project's API origin.");
if (!/^\d+$/.test(PORT) || Number(PORT) < 1 || Number(PORT) > 65535)
  throw new Error("Invalid PORT");
if (
  !URL.canParse(CLIENT_ORIGIN) ||
  new URL(CLIENT_ORIGIN).origin !== CLIENT_ORIGIN ||
  !/^https?:\/\//.test(CLIENT_ORIGIN)
)
  throw new Error("Invalid CLIENT_ORIGIN");
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});
const probe = await db.from("vehicle_manager_inventory").select("id").limit(1);
if (probe.status === 401 || probe.status === 403)
  throw new Error(
    "Supabase rejected server access. Check the project URL, server key and vehicles grants.",
  );
if (probe.error)
  throw new Error(
    "Cannot read vehicles. Check Supabase connectivity, Data API configuration and migration.",
  );
import { VehicleImports } from "./application/imports.ts";
import { SupabaseImports } from "./infrastructure/imports.ts";
const vehicles = new SupabaseVehicleRepository(db);
vehicleServer(
  new VehicleUseCases(vehicles),
  CLIENT_ORIGIN,
  new VehicleImports(new SupabaseImports(db), vehicles),
  new VehiclePhotos(db),
).listen(Number(PORT), HOST, () =>
  console.log(`Vehicle API listening on http://${HOST}:${PORT}`),
);
