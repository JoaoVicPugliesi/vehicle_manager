import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
Deno.serve(async req => {
  const reply = (status: number, body: unknown) => Response.json(body, {status, headers});
  if (req.method !== "GET") return reply(405, {});
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(token)) return reply(404, {});
  const { data, error } = await db.rpc("read_vehicle_album", { album_token: token });
  if (error) return reply(503, {});
  if (!data?.length) return reply(404, {});
  const paths = data.map((row: { path: string }) => row.path);
  const signed = await db.storage.from("vehicle-photos").createSignedUrls(paths, 300);
  if (signed.error || signed.data.some(photo => !photo.signedUrl)) return reply(503, {});
  const { brand, model } = data[0];
  return reply(200, { title: model.toLowerCase().startsWith(brand.toLowerCase() + " ") ? model : brand + " " + model,
    photos: signed.data.map(photo => photo.signedUrl) });
});
