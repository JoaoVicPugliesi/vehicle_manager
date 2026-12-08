import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { VehicleError } from "../domain/errors.ts";
import { photoLimit, type VehiclePhotos } from "../infrastructure/photos.ts";
import type { VehicleUseCases } from "../application/vehicles.ts";

const statusByCode = {
  INVALID_REQUEST: 400,
  INVALID_VEHICLE_ID: 400,
  INVALID_FILTERS: 400,
  INVALID_PLATE: 422,
  VEHICLE_NOT_FOUND: 404,
  VEHICLE_ALREADY_IN_STOCK: 409,
  VEHICLE_ALREADY_DEPARTED: 409,
  DATABASE_UNAVAILABLE: 503,
  INTERNAL_SERVER_ERROR: 500,
};
function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}
async function body(req: IncomingMessage, limit = 16384) {
  if (
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new VehicleError("INVALID_REQUEST");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new VehicleError("INVALID_REQUEST");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    throw new VehicleError("INVALID_REQUEST");
  }
}

import { maxBytes, type VehicleImports } from "../application/imports.ts";
import { ImportError } from "../application/import-review.ts";
export function vehicleServer(
  app: VehicleUseCases,
  origin: string,
  imports?: VehicleImports,
  photos?: VehiclePhotos,
) {
  return createServer(async (req, res) => {
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    try {
      if (req.headers.origin && req.headers.origin !== origin) {
        return json(res, 403, {
          code: "ORIGIN_DENIED",
          message: "Origem não permitida.",
        });
      }
      if (req.headers.origin)
        res.setHeader("Access-Control-Allow-Origin", origin);
      if (req.method === "OPTIONS") {
        res.setHeader(
          "Access-Control-Allow-Methods",
          "GET, POST, PATCH, DELETE, OPTIONS",
        );
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.writeHead(204).end();
        return;
      }
      const url = new URL(req.url || "/", "http://localhost");
      const album = /^\/vehicles\/([^/]+)\/album$/.exec(url.pathname);
      if (photos && album && (req.method === "GET" || req.method === "POST" || req.method === "DELETE")) {
        await app.get(album[1]);
        return json(res, 200, { url: await photos.album(album[1], req.method) });
      }
      const photoRoute = /^\/vehicles\/([^/]+)\/photos(?:\/(\d+-[a-f0-9-]+\.(?:jpeg|png|webp)))?$/.exec(url.pathname);
      if (photos && photoRoute) {
        const [, id, name] = photoRoute;
        await app.get(id);
        if (req.method === "GET" && name) {
          res.writeHead(302, { Location: await photos.url(id, name) }).end();
          return;
        }
        if (req.method === "GET") return json(res, 200, await photos.list(id));
        if (req.method === "PATCH" && !name) {
          await photos.reorder(id, await body(req, 1024 * 1024));
          res.writeHead(204).end();
          return;
        }
        if (req.method === "DELETE" && name) {
          await photos.remove(id, [name]);
          res.writeHead(204).end();
          return;
        }
        if (req.method === "POST" && !name) {
          let size = 0;
          const chunks: Buffer[] = [];
          for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            size += chunk.length;
            if (size > photoLimit) {
              req.resume();
              return json(res, 413, { message: "O limite por foto é 8 MB." });
            }
            chunks.push(chunk);
          }
          return json(res, 201, await photos.upload(id, Buffer.concat(chunks), req.headers["content-type"]));
        }
      }
      if (
        imports &&
        req.method === "POST" &&
        url.pathname.startsWith("/vehicles/import/")
      ) {
        if (url.pathname === "/vehicles/import/preview") {
          if (req.headers["content-type"]?.split(";")[0] !== "text/csv")
            throw new ImportError("Envie um arquivo CSV.", 415);
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            size += chunk.length;
            if (size > maxBytes) {
              req.resume();
              throw new ImportError("Arquivo muito grande.", 413);
            }
            chunks.push(chunk);
          }
          return json(res, 200, await imports.preview(Buffer.concat(chunks)));
        }
        const input = await body(req, maxBytes + 65536);
        if (!input || typeof input !== "object" || Array.isArray(input))
          throw new ImportError("Solicitação inválida.");
        if (url.pathname === "/vehicles/import/review")
          return json(res, 200, await imports.review(input));
        if (url.pathname === "/vehicles/import/confirm")
          return json(res, 200, await imports.confirm(input));
      }
      if (url.pathname === "/vehicles") {
        if (req.method === "GET") {
          const rows = await app.fetchAll([...url.searchParams]);
          if (!photos) return json(res, 200, rows);
          const covers = await photos.covers(rows.map(v => v.id));
          return json(res, 200, rows.map(v => ({ ...v, cover: covers.get(v.id) })));
        }
        if (req.method === "POST")
          return json(res, 201, await app.store(await body(req)));
      }
      const match = /^\/vehicles\/([^/]+)(\/departure)?$/.exec(url.pathname);
      if (match) {
        const [, id, departure] = match;
        if (!departure && req.method === "PATCH")
          return json(res, 200, await app.update(id, await body(req)));
        if (!departure && req.method === "GET")
          return json(res, 200, await app.get(id));
        if (
          (departure && req.method === "PATCH") ||
          (!departure && req.method === "DELETE")
        ) {
          if (
            req.headers["transfer-encoding"] ||
            Number(req.headers["content-length"] || 0) !== 0
          )
            throw new VehicleError("INVALID_REQUEST");
          if (departure) await app.depart(id);
          else {
            if (photos) {
              await app.get(id);
              await photos.remove(id, await photos.list(id));
            }
            await app.delete(id);
          }
          res.writeHead(204).end();
          return;
        }
      }
      json(res, 404, {
        code: "ROUTE_NOT_FOUND",
        message: "Rota não encontrada.",
      });
    } catch (err) {
      if (err instanceof ImportError)
        return json(res, err.status, {
          code: "IMPORT_ERROR",
          message: err.message,
        });
      if (!(err instanceof VehicleError))
        console.error(
          "Unexpected request failure",
          req.method,
          err instanceof Error ? err.name : "unknown",
        );
      const error =
        err instanceof VehicleError
          ? err
          : new VehicleError("INTERNAL_SERVER_ERROR");
      json(res, statusByCode[error.code], {
        code: error.code,
        message: error.message,
      });
    }
  });
}
