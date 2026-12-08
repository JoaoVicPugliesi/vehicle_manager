import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { VehicleError } from "../domain/errors.ts";

export const photoLimit = 8 * 1024 * 1024;
export class VehiclePhotos {
  private readonly db: SupabaseClient;
  constructor(db: SupabaseClient) { this.db = db; }
  private get bucket() { return this.db.storage.from("vehicle-photos"); }
  async album(id: string, action: "GET" | "POST" | "DELETE") {
    const table = this.db.from("vehicle_album_links");
    if (action === "DELETE") {
      const { error } = await table.delete().eq("vehicle_id", id);
      if (error) throw error;
      return null;
    }
    if (action === "POST") {
      if (!(await this.list(id)).length) throw new VehicleError("INVALID_REQUEST");
      const { error } = await table.upsert({ vehicle_id: id }, { ignoreDuplicates: true });
      if (error) throw error;
    }
    const { data, error } = await table.select("token").eq("vehicle_id", id).maybeSingle();
    if (error) throw error;
    return data ? "https://alencar-motors-albuns.littlemetal6.chatgpt.site/#" + data.token : null;
  }

  async covers(ids: string[]) {
    const covers = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await this.db.from("vehicle_photo_covers")
        .select("vehicle_id,filename").in("vehicle_id", ids.slice(i, i + 100));
      if (error) throw error;
      for (const row of data) covers.set(row.vehicle_id, row.filename);
    }
    return covers;
  }
  async list(id: string) {
    const names: string[] = [];
    for (;;) {
      const { data, error } = await this.bucket.list(id, {
        limit: 100, offset: names.length, sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;
      names.push(...data.map(file => file.name));
      if (data.length < 100) break;
    }
    if (names.length < 2) return names;
    const { data, error } = await this.db.from("vehicle_photo_order")
      .select("filenames").eq("vehicle_id", id).maybeSingle();
    if (error) throw error;
    const remaining = new Set(names);
    const ordered = (data?.filenames ?? []).filter((name: string) => remaining.delete(name));
    return [...ordered, ...remaining] as string[];
  }
  async reorder(id: string, names: unknown) {
    if (!Array.isArray(names) || !names.every(name => typeof name === "string"))
      throw new VehicleError("INVALID_REQUEST");
    const current = new Set(await this.list(id));
    if (names.length !== current.size || !names.every(name => current.delete(name)))
      throw new VehicleError("INVALID_REQUEST");
    const { error } = await this.db.from("vehicle_photo_order").upsert({ vehicle_id: id, filenames: names });
    if (error) throw error;
  }
  async upload(id: string, bytes: Buffer, type: string | undefined) {
    const jpg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    const webp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    const ext = jpg ? "jpeg" : png ? "png" : webp ? "webp" : "";
    if (!ext || type !== "image/" + ext) throw new VehicleError("INVALID_REQUEST");
    const name = Date.now() + "-" + randomUUID() + "." + ext;
    const { error } = await this.bucket.upload(id + "/" + name, bytes, { contentType: type });
    if (error) throw error;
    return name;
  }
  async url(id: string, name: string) {
    const { data, error } = await this.bucket.createSignedUrl(id + "/" + name, 300);
    if (error) throw error;
    return data.signedUrl;
  }
  async remove(id: string, names: string[]) {
    for (let i = 0; i < names.length; i += 100) {
      const { error } = await this.bucket.remove(names.slice(i, i + 100).map(name => id + "/" + name));
      if (error) throw error;
    }
  }
}
