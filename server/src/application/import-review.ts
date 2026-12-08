import { parse } from "csv-parse/browser/esm/sync";
import {
  changes,
  registration,
  type Registration,
} from "../domain/validation.ts";

export const columns = [
  "name",
  "brand",
  "color",
  "plate",
  "year",
  "description",
] as const;
type Field = (typeof columns)[number];
export type Cells = Record<Field, string>;
export type Source = { id: string; number: number; cells: Cells };
export type Batch = {
  importId: string;
  version: number;
  sources: Source[];
  done: Record<string, string>;
};
export type Selection = {
  importId: string;
  version: number;
  selectedRowIds: string[];
  acknowledgedPossibleDuplicates: string[];
  idempotencyKey: string;
};
export type Outcome = {
  id: string;
  number: number;
  data: Cells;
  status: "imported" | "skipped" | "rejected";
  reason: string;
  vehicleId?: string;
};
export function totals(importId: string, results: Outcome[]) {
  return {
    importId,
    totalSelected: results.length,
    results,
    imported: results.filter((r) => r.status === "imported").length,
    incomplete: results.filter(
      (r) => r.status === "imported",
    ).length,
    skipped: results.filter((r) => r.status === "skipped").length,
    rejected: results.filter((r) => r.status === "rejected").length,
  };
}
export type Result = ReturnType<typeof totals>;
export class ImportError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
const aliases: Record<string, Field> = {
  nome: "name",
  modelo: "name",
  veiculo: "name",
  marca: "brand",
  cor: "color",
  placa: "plate",
  ano: "year",
  descricao: "description",
  observacoes: "description",
};
export function parseCsv(
  bytes: Uint8Array,
  maxBytes = 5 * 1024 * 1024,
  maxRows = 1000,
): Source[] {
  if (bytes.length > maxBytes)
    throw new ImportError("Arquivo excede o tamanho permitido.", 413);
  let csv: string;
  try {
    csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ImportError("Use a codificação UTF-8.");
  }
  if (csv.includes("\0")) throw new ImportError("Formato de arquivo inválido.");
  for (const delimiter of [",", ";"]) {
    let header: string[];
    try {
      header =
        parse(csv, { delimiter, to: 1, skip_empty_lines: true })[0] ?? [];
    } catch {
      continue;
    }
    if (header.length < 2) continue;
    const keys = header.map((h) => {
      const k = fold(h);
      return Object.hasOwn(aliases, k) ? aliases[k] : k;
    });
    if (
      keys.some((k) => !columns.includes(k as Field)) ||
      new Set(keys).size !== keys.length ||
      ["name", "brand", "color"].some((k) => !keys.includes(k))
    )
      throw new ImportError(
        "Cabeçalho inválido. Inclua modelo, marca e cor, sem colunas desconhecidas ou repetidas.",
      );
    let rows: string[][];
    try {
      rows = parse(csv, { delimiter, skip_empty_lines: true, to: maxRows + 2 });
    } catch {
      throw new ImportError(
        "CSV malformado. Confira aspas e quantidade de colunas.",
      );
    }
    if (rows.length < 2 || rows.length > maxRows + 1)
      throw new ImportError(
        "Quantidade de registros deve estar entre 1 e " + maxRows + ".",
      );
    return rows
      .slice(1)
      .map((values, i) => ({
        id: crypto.randomUUID(),
        number: i + 2,
        cells: Object.fromEntries(
          columns.map((k) => [k, values[keys.indexOf(k)] ?? ""]),
        ) as Cells,
      }));
  }
  throw new ImportError(
    "Use um CSV com cabeçalho separado por vírgula ou ponto e vírgula.",
  );
}
type Inventory = Registration & { id: string; departure: unknown };
const labels: Record<Field, string> = {
  name: "Modelo",
  brand: "Marca",
  color: "Cor",
  plate: "Placa",
  year: "Ano",
  description: "Descrição",
};
const catalog = {
  brand:
    "Audi|BMW|BYD|Caoa Chery|Chevrolet|Citroën|Fiat|Ford|GAC|GWM|Honda|Hyundai|JAC|Jaguar|Jeep|Kia|Land Rover|Lexus|Mercedes-Benz|Mitsubishi|Nissan|Peugeot|Porsche|RAM|Renault|Subaru|Suzuki|Toyota|Volkswagen|Volvo|Outra".split(
      "|",
    ),
  color:
    "Branco Preto Prata Cinza Vermelho Azul Verde Marrom Bege Amarelo Laranja Dourado Roxo Rosa Vinho Outra".split(
      " ",
    ),
};
function inspect(source: Source) {
  const data = { ...source.cells },
    issues: string[] = [];
  const fields: Partial<Registration> = {};
  for (const key of columns) {
    let value = data[key].trim();
    if (["brand", "color", "name"].includes(key))
      value = value.replace(/\s+/g, " ");
    if (key === "brand" || key === "color")
      value = catalog[key].find((v) => fold(v) === fold(value)) ?? value;
    data[key] = value;
    try {
      Object.assign(
        fields,
        changes({
          [key]:
            key === "year" && /^\d{4}$/.test(value) ? Number(value) : value,
        }),
      );
    } catch {
      issues.push(labels[key] + ": valor inválido.");
    }
  }
  return {
    ...source,
    cells: data,
    fields,
    normalized: issues.length ? null : registration(fields),
    issues,
  };
}
const keyOf = (v: Partial<Registration>) =>
  JSON.stringify([v.brand, v.name, v.color].map((s) => fold(s ?? "")));
export function review(
  batch: Batch,
  inventory: Inventory[],
  selection?: string[],
) {
  const inspected = batch.sources.map(inspect);
  const selected = new Set(selection ?? inspected.map((r) => r.id));
  const candidates = inspected.filter(
    (r) => selected.has(r.id) && !batch.done[r.id],
  );
  function group<T>(items: T[], key: (item: T) => string | null | undefined) {
    const groups = new Map<string, T[]>();
    for (const item of items) {
      const value = key(item);
      if (value) {
        const bucket = groups.get(value);
        if (bucket) bucket.push(item);
        else groups.set(value, [item]);
      }
    }
    return groups;
  }
  const fileKeys = group(candidates, (r) => keyOf(r.fields));
  const inventoryKeys = group(
    inventory.filter((v) => v.departure === null),
    keyOf,
  );
  const filePlates = group(candidates, (r) => r.fields.plate);
  const inventoryPlates = group(inventory, (v) => v.plate);
  const rows = inspected.map((r) => {
    const issues = [...r.issues],
      matches: string[] = [];
    let status = "valid";
    const { fields: f } = r;
    if (f.plate == null || f.year == null || !f.is_photographed || !f.is_posted) {
      status = "incomplete";
      issues.push(
        "Cadastro incompleto — informações poderão ser preenchidas posteriormente.",
      );
    }
    const possible = (v: Partial<Registration>) =>
      (!v.plate || !f.plate) &&
      (v.year == null || f.year == null || v.year === f.year);
    const signature = keyOf(f);
    const peers = (fileKeys.get(signature) ?? []).filter((v) => v.id !== r.id);
    const describe = (v: Inventory) =>
      v.name +
      " · " +
      (v.plate ?? "Placa pendente") +
      " · " +
      (v.departure === null ? "Em estoque" : "Histórico");
    const warnings = [
      ...(inventoryKeys.get(signature) ?? [])
        .filter(possible)
        .slice(0, 8)
        .map(describe),
      ...peers
        .filter((v) => possible(v.fields))
        .slice(0, 8)
        .map((v) => "Registro " + v.number),
    ];
    if (warnings.length) {
      status = "possible_duplicate";
      issues.push("Possível duplicidade. Confirme que são veículos distintos.");
      matches.push(...warnings.slice(0, 8));
    }
    const repeats = (filePlates.get(f.plate ?? "") ?? []).filter(
      (v) => v.id !== r.id,
    );
    if (repeats.length) {
      status = "duplicate_plate_file";
      issues.push("Placa repetida no arquivo.");
      matches.push(...repeats.slice(0, 8).map((v) => "Registro " + v.number));
    }
    const known = inventoryPlates.get(f.plate ?? "") ?? [];
    if (known.length) {
      status = "duplicate_plate_database";
      issues.push("Já existe um veículo cadastrado com esta placa.");
      matches.push(...known.slice(0, 8).map(describe));
    }
    if (!r.normalized) status = "invalid";
    if (batch.done[r.id]) {
      status = "already_imported";
      issues.push("Registro já importado.");
    }
    return {
      id: r.id,
      number: r.number,
      cells: r.cells,
      normalized: r.normalized,
      status,
      issues,
      matches,
      eligible: ["valid", "incomplete", "possible_duplicate"].includes(status),
      requiresAcknowledgment: warnings.length > 0,
    };
  });
  return {
    importId: batch.importId,
    version: batch.version,
    rows,
    summary: {
      total: rows.length,
      valid: rows.filter((r) => r.status === "valid").length,
      incomplete: rows.filter((r) => r.status === "incomplete").length,
      possibleDuplicates: rows.filter((r) => r.status === "possible_duplicate")
        .length,
      blocked: rows.filter((r) => !r.eligible).length,
    },
  };
}
export type Preview = ReturnType<typeof review>;
export function validateSelection(
  batch: Batch,
  ids: unknown,
): asserts ids is string[] {
  if (
    !Array.isArray(ids) ||
    ids.some(
      (id) => typeof id !== "string" || !batch.sources.some((r) => r.id === id),
    ) ||
    new Set(ids).size !== ids.length
  )
    throw new ImportError("Seleção de registros inválida.");
}
export function revise(batch: Batch, id: string, cells: Cells) {
  if (
    !batch.sources.some((r) => r.id === id) ||
    batch.done[id] ||
    !cells ||
    Object.keys(cells).length !== columns.length ||
    columns.some((k) => typeof cells[k] !== "string" || cells[k].includes("\0"))
  )
    throw new ImportError("Correção inválida.");
  return batch.sources.map((r) => (r.id === id ? { ...r, cells } : r));
}

export type Revision = {
  importId: string;
  version: number;
  selectedRowIds?: string[];
  edit?: { id: string; cells: Cells };
};
