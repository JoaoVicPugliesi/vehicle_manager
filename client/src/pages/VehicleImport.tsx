import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Upload } from "lucide-react";
import { useService } from "../app/context";
import {
  columns,
  type Cells,
  type Preview,
  type Result,
  type Selection,
} from "../../../server/src/application/import-review";
import s from "./Import.module.css";

const names = {
  name: "Modelo",
  brand: "Marca",
  color: "Cor",
  plate: "Placa",
  year: "Ano",
  description: "Descrição",
};
const states: Record<string, string> = {
  valid: "Válido",
  incomplete: "Dados pendentes",
  possible_duplicate: "Possível duplicidade",
  duplicate_plate_file: "Placa repetida no arquivo",
  duplicate_plate_database: "Placa já cadastrada",
  invalid: "Inválido",
  already_imported: "Já importado",
};
const template =
  "name,brand,color,plate,year,description\r\nModelo fictício A,Marca fictícia,Prata,,,Exemplo fictício\r\nModelo fictício B,Marca fictícia,Azul,,2024,\r\n";
export function csvField(value: string) {
  const safe = /^\s*[=+@\-]|^[\t\r\n]/.test(value.normalize("NFKC"))
    ? "'" + value
    : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
function download(name: string, csv: string) {
  const url = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function VehicleImport() {
  const service = useService();
  const [file, setFile] = useState<File>(),
    [preview, setPreview] = useState<Preview>(),
    [result, setResult] = useState<Result>();
  const [selected, select] = useState<string[]>([]),
    [ack, setAck] = useState<string[]>([]),
    [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<{ id: string; cells: Cells }>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    dialog = useRef<HTMLDialogElement>(null);
  const storage =
    "vehicle-import-confirm." +
    import.meta.env.VITE_USE_MOCK_API +
    "." +
    import.meta.env.VITE_API_BASE_URL;
  const [pending, setPending] = useState<Selection | undefined>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storage) ?? "null") ?? undefined;
    } catch {
      return undefined;
    }
  });
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na importação.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function choose(f?: File) {
    setError("");
    setFile(undefined);
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) {
      setError("Selecione um arquivo .csv.");
      return;
    }
    setFile(f);
  }
  async function apply(p: Preview, ids?: string[]) {
    setPreview(p);
    select(
      p.rows
        .filter(
          (r) =>
            r.eligible &&
            (ids ? ids.includes(r.id) : !r.requiresAcknowledgment),
        )
        .map((r) => r.id),
    );
    setAck([]);
    setEdit(undefined);
  }
  async function recheck(ids: string[], correction?: typeof edit) {
    if (!preview) return;
    await run(async () =>
      apply(
        await service.review({
          importId: preview.importId,
          version: preview.version,
          selectedRowIds: ids,
          edit: correction,
        }),
        ids,
      ),
    );
  }
  async function confirm(payload: Selection) {
    await run(async () => {
      sessionStorage.setItem(storage, JSON.stringify(payload));
      setPending(payload);
      const response = await service.confirm(payload);
      setResult(response);
      setPreview(undefined);
    });
  }
  const allowed =
    preview?.rows.filter((r) => r.eligible && selected.includes(r.id)) ?? [];
  const ready =
    allowed.length > 0 &&
    allowed.every((r) => !r.requiresAcknowledgment || ack.includes(r.id));
  function toggle(id: string) {
    void recheck(
      selected.includes(id)
        ? selected.filter((k) => k !== id)
        : [...selected, id],
    );
  }
  function correct(e: FormEvent) {
    e.preventDefault();
    if (edit) void recheck(selected, edit);
  }
  return (
    <div className={s.page}>
      <Link className="back" to="/">
        ← Voltar ao estoque
      </Link>
      <h1>Importar CSV</h1>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
      {busy && <p role="status">Processando…</p>}
      <fieldset disabled={busy} className={s.stage}>
        {result ? (
          <section className="panel">
            <h2>Resultado da importação</h2>
            <p>
              Veículos importados: {result.imported} · Veículos ignorados:{" "}
              {result.skipped} · Veículos rejeitados: {result.rejected} ·
              Importados com informações pendentes: {result.incomplete}
            </p>
            {result.results.map((r) => (
              <p key={r.id}>
                Registro {r.number} · {r.data.name} · {r.reason}
              </p>
            ))}
            {result.skipped + result.rejected > 0 && (
              <button
                onClick={() =>
                  download(
                    "registros-pendentes.csv",
                    [
                      columns.join(",") + ",motivo",
                      ...result.results
                        .filter((r) => r.status !== "imported")
                        .map((r) =>
                          [...columns.map((k) => r.data[k]), r.reason]
                            .map(csvField)
                            .join(","),
                        ),
                    ].join("\r\n"),
                  )
                }
              >
                Baixar registros pendentes
              </button>
            )}
            <Link
              className="button"
              to="/"
              onClick={() => sessionStorage.removeItem(storage)}
            >
              Voltar ao estoque
            </Link>
          </section>
        ) : pending ? (
          <section className="panel">
            <h2>Confirmação registrada neste navegador</h2>
            <button onClick={() => confirm(pending)}>
              Recuperar resultado ou repetir confirmação
            </button>
            <button
              onClick={() => {
                sessionStorage.removeItem(storage);
                setPending(undefined);
                setPreview(undefined);
              }}
            >
              Selecionar arquivo novamente
            </button>
          </section>
        ) : !preview ? (
          <section className="panel">
            <h2>Selecionar arquivo</h2>
            <p>
              Marca, modelo e cor são obrigatórios. Placa e ano podem ser
              preenchidos posteriormente.
            </p>
            <label
              className={s.drop}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!busy) choose(e.dataTransfer.files[0]);
              }}
            >
              <Upload />
              Arraste o CSV ou selecione um arquivo
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => choose(e.target.files?.[0])}
              />
            </label>
            <p>
              CSV UTF-8, separado por vírgula ou ponto e vírgula. Limites padrão
              de 5 MB e 1.000 registros.
            </p>
            {file && (
              <p>
                {file.name} · {Math.ceil(file.size / 1024)} KB
              </p>
            )}
            <p>Nenhum veículo será cadastrado antes da confirmação.</p>
            <div className={s.actions}>
              <button onClick={() => download("modelo-veiculos.csv", template)}>
                Baixar modelo CSV
              </button>
              <Link className="button" to="/">
                Cancelar
              </Link>
              <button
                className="primary"
                disabled={!file}
                onClick={() =>
                  run(async () => apply(await service.preview(file!)))
                }
              >
                Revisar registros
              </button>
            </div>
          </section>
        ) : (
          <section className="panel">
            <h2>Revisar registros</h2>
            <p>
              Total de registros: {preview.summary.total} · Válidos:{" "}
              {preview.summary.valid} · Dados pendentes:{" "}
              {preview.summary.incomplete} · Possíveis duplicidades:{" "}
              {preview.summary.possibleDuplicates} · Bloqueados:{" "}
              {preview.summary.blocked}
            </p>
            <div className={s.actions}>
              <select
                aria-label="Filtrar registros"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                {[
                  ["", "Todos"],
                  ["valid", "Válidos"],
                  ["incomplete", "Dados pendentes"],
                  ["possible_duplicate", "Possíveis duplicidades"],
                  ["blocked", "Bloqueados"],
                ].map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  recheck(
                    preview.rows.filter((r) => r.eligible).map((r) => r.id),
                  )
                }
              >
                Selecionar elegíveis
              </button>
              <button onClick={() => recheck([])}>Desmarcar todos</button>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Registro</th>
                  <th>Veículo</th>
                  <th>Placa / Ano</th>
                  <th>Validação</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows
                  .filter(
                    (r) =>
                      !filter ||
                      filter === r.status ||
                      (filter === "blocked" && !r.eligible),
                  )
                  .map((r) => (
                    <tr key={r.id}>
                      <td>
                        <label>
                          <input
                            type="checkbox"
                            disabled={!r.eligible}
                            checked={selected.includes(r.id)}
                            onChange={() => toggle(r.id)}
                          />{" "}
                          Registro {r.number}
                        </label>
                      </td>
                      <td>
                        {r.cells.brand} {r.cells.name}
                        <br />
                        {r.cells.color}
                      </td>
                      <td>
                        {r.cells.plate || "Placa pendente"} ·{" "}
                        {r.cells.year || "Ano não informado"}
                      </td>
                      <td>
                        <strong
                          className={
                            r.eligible
                              ? r.status === "valid"
                                ? "success"
                                : s.warning
                              : "danger"
                          }
                        >
                          {states[r.status]}
                        </strong>
                        {r.issues.map((msg) => (
                          <div key={msg}>{msg}</div>
                        ))}
                        {r.matches.map((m, i) => (
                          <small key={i}>{m}</small>
                        ))}
                        {r.requiresAcknowledgment &&
                          r.eligible &&
                          selected.includes(r.id) && (
                            <label>
                              <input
                                type="checkbox"
                                checked={ack.includes(r.id)}
                                onChange={() =>
                                  setAck(
                                    ack.includes(r.id)
                                      ? ack.filter((k) => k !== r.id)
                                      : [...ack, r.id],
                                  )
                                }
                              />
                              Confirmo que é outro veículo
                            </label>
                          )}
                        {r.status === "duplicate_plate_file" && (
                          <button
                            onClick={() =>
                              recheck([
                                ...selected.filter(
                                  (k) =>
                                    preview.rows.find((v) => v.id === k)
                                      ?.normalized?.plate !==
                                    r.normalized?.plate,
                                ),
                                r.id,
                              ])
                            }
                          >
                            Revalidar somente esta ocorrência
                          </button>
                        )}
                        {r.status !== "already_imported" && (
                          <button
                            onClick={() =>
                              setEdit({ id: r.id, cells: { ...r.cells } })
                            }
                          >
                            Corrigir registro {r.number}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {edit && (
              <form onSubmit={correct}>
                <h3>Corrigir registro</h3>
                {columns.map((k) => (
                  <label key={k}>
                    {names[k]}
                    <textarea
                      rows={k === "description" ? 3 : 1}
                      value={edit.cells[k]}
                      onChange={(e) =>
                        setEdit({
                          ...edit,
                          cells: { ...edit.cells, [k]: e.target.value },
                        })
                      }
                    />
                  </label>
                ))}
                <button>Revalidar correção</button>
                <button type="button" onClick={() => setEdit(undefined)}>
                  Cancelar correção
                </button>
              </form>
            )}
            <div className={s.actions}>
              <Link className="button" to="/">
                Cancelar
              </Link>
              <button
                className="primary"
                disabled={!ready || !!edit}
                onClick={() => dialog.current?.showModal()}
              >
                Importar {allowed.length} veículos
              </button>
            </div>
            <dialog ref={dialog} aria-labelledby="import-confirm-title">
              <h2 id="import-confirm-title">
                Confirmar importação de {allowed.length} veículos?
              </h2>
              <p>
                Os registros selecionados serão adicionados ao estoque ativo.
              </p>
              <button autoFocus onClick={() => dialog.current?.close()}>
                Cancelar
              </button>
              <button
                className="primary"
                onClick={() => {
                  dialog.current?.close();
                  void confirm({
                    importId: preview.importId,
                    version: preview.version,
                    selectedRowIds: selected,
                    acknowledgedPossibleDuplicates: ack,
                    idempotencyKey: crypto.randomUUID(),
                  });
                }}
              >
                Confirmar importação
              </button>
            </dialog>
          </section>
        )}
      </fieldset>
    </div>
  );
}
