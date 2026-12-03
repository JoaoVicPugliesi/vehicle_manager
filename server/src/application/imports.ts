import { createHash } from "node:crypto";
import { Vehicle, validateId } from "../domain/vehicle.ts";
import type { VehicleRepository } from "../domain/repository.ts";
import {
  ImportError,
  parseCsv,
  review,
  revise,
  validateSelection,
  totals,
  type Batch,
  type Cells,
  type Selection,
  type Outcome,
  type Source,
} from "./import-review.ts";
export interface ImportRepository {
  batch(args: {
    p_id?: string;
    p_hash?: string;
    p_sources?: Source[];
    p_version?: number;
  }): Promise<Batch>;
  confirm(payload: Selection, rows: unknown): Promise<Outcome[] | null>;
}
function limit(name: string, fallback: number) {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n < 1)
    throw new Error("Limite inválido: " + name);
  return n;
}
export const maxBytes = limit("CSV_MAX_BYTES", 5242880);
const maxRows = limit("CSV_MAX_ROWS", 1000);
export class VehicleImports {
  private imports: ImportRepository;
  private vehicles: VehicleRepository;
  constructor(imports: ImportRepository, vehicles: VehicleRepository) {
    this.imports = imports;
    this.vehicles = vehicles;
  }
  async preview(bytes: Uint8Array) {
    const sources = parseCsv(bytes, maxBytes, maxRows);
    const batch = await this.imports.batch({
      p_hash: createHash("sha256").update(bytes).digest("hex"),
      p_sources: sources,
    });
    return review(batch, await this.vehicles.fetchAll());
  }
  async review(input: {
    importId: string;
    version: number;
    selectedRowIds?: string[];
    edit?: { id: string; cells: Cells };
  }) {
    let batch = await this.imports.batch({ p_id: validateId(input.importId) });
    if (input.version !== batch.version)
      throw new ImportError(
        "Prévia desatualizada. Selecione o arquivo novamente.",
        409,
      );
    if (input.selectedRowIds !== undefined) validateSelection(batch, input.selectedRowIds);
    if (input.edit)
      batch = await this.imports.batch({
        p_id: batch.importId,
        p_version: batch.version,
        p_sources: revise(batch, input.edit.id, input.edit.cells),
      });
    return review(batch, await this.vehicles.fetchAll(), input.selectedRowIds);
  }
  async confirm(input: Selection) {
    validateId(input.importId);
    validateId(input.idempotencyKey);
    if (
      Object.keys(input).some(
        (k) =>
          ![
            "version",
            "importId",
            "selectedRowIds",
            "acknowledgedPossibleDuplicates",
            "idempotencyKey",
          ].includes(k),
      )
    )
      throw new ImportError("Confirmação inválida.");
    const batch = await this.imports.batch({ p_id: input.importId });
    validateSelection(batch, input.selectedRowIds);
    validateSelection(batch, input.acknowledgedPossibleDuplicates);
    if (
      !input.selectedRowIds.length ||
      input.acknowledgedPossibleDuplicates.some(
        (k) => !input.selectedRowIds.includes(k),
      )
    )
      throw new ImportError("Seleção inválida.");
    const payload = {
      ...input,
      selectedRowIds: [...input.selectedRowIds].sort(),
      acknowledgedPossibleDuplicates: [
        ...input.acknowledgedPossibleDuplicates,
      ].sort(),
    };
    const previous = await this.imports.confirm(payload, null);
    if (previous) return totals(batch.importId, previous);
    if (batch.version !== input.version)
      throw new ImportError("Prévia desatualizada.", 409);
    const preview = review(
      batch,
      await this.vehicles.fetchAll(),
      input.selectedRowIds,
    );
    const rows = preview.rows
      .filter((r) => input.selectedRowIds.includes(r.id))
      .map((r) => {
        const ready =
          r.eligible &&
          (!r.requiresAcknowledgment ||
            input.acknowledgedPossibleDuplicates.includes(r.id));
        return {
          id: r.id,
          number: r.number,
          data: r.cells,
          vehicle: ready ? Vehicle.create(r.normalized!) : null,
          status: ready
            ? "ready"
            : r.status === "already_imported" ||
                r.status === "possible_duplicate"
              ? "skipped"
              : "rejected",
          reason: r.issues.join(" "),
        };
      });
    const results = await this.imports.confirm(payload, rows);
    if (!results) throw new Error("Missing confirmation result");
    return totals(batch.importId, results);
  }
}
