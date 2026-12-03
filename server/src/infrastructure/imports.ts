import type { SupabaseClient } from "@supabase/supabase-js";
import type { ImportRepository } from "../application/imports.ts";
import {
  ImportError,
  type Selection,
  type Batch,
  type Outcome,
} from "../application/import-review.ts";
export class SupabaseImports implements ImportRepository {
  private db: SupabaseClient;
  constructor(db: SupabaseClient) {
    this.db = db;
  }
  private async rpc<T>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    const { data, error, status } = await this.db.rpc(name, args);
    if (error) {
      if (error.code === "PT404")
        throw new ImportError("Importação não encontrada.", 404);
      if (error.code === "PT409")
        throw new ImportError(
          error.message === "Chave de confirmação reutilizada."
            ? "Chave de confirmação reutilizada."
            : "Prévia desatualizada. Selecione o arquivo novamente.",
          409,
        );
      // Raw diagnostics can include uploaded data. Log only operation and codes.
      const code = /^[A-Z0-9]{1,12}$/.test(error.code) ? error.code : "transport";
      console.error("Vehicle import database request failed", { operation: name, status, code });
      if (["PGRST202", "42883", "42P01", "42501"].includes(code))
        throw new ImportError(
          "A importação está indisponível. Peça ao administrador para verificar a configuração do serviço.",
          503,
        );
      throw new ImportError(
        "O serviço de importação está temporariamente indisponível. Tente novamente.",
        503,
      );
    }
    return data as T;
  }
  batch(args: Parameters<ImportRepository["batch"]>[0]) {
    return this.rpc<Batch>("vm_import_batch", args);
  }
  confirm(payload: Selection, rows: unknown) {
    return this.rpc<Outcome[] | null>("vm_import_confirm", {
      p_id: payload.importId,
      p_key: payload.idempotencyKey,
      p_payload: payload,
      p_rows: rows,
    });
  }
}
