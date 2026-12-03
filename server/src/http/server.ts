import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { VehicleError } from "../domain/errors.ts";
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
        if (req.method === "GET")
          return json(res, 200, await app.fetchAll([...url.searchParams]));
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
          else await app.delete(id);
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
