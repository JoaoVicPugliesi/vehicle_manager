import { useEffect, useRef, useState } from "react";
import { csvField, download } from "../csv";
import { duration, formatDate, inStock, isComplete, visibleVehicles, type Vehicle } from "../vehicle";
import s from "../pages/Record.module.css";

const columns: Record<string, (v: Vehicle) => string> = {
  Marca: v => v.brand,
  Modelo: v => v.name,
  Placa: v => v.plate ?? "",
  Ano: v => String(v.year ?? ""),
  Cor: v => v.color,
  Fotografado: v => v.is_photographed ? "Sim" : "Não",
  Publicado: v => v.is_posted ? "Sim" : "Não",
  Cadastro: v => isComplete(v) ? "Completo" : "Incompleto",
  Situação: v => inStock(v) ? "Em estoque" : "Fora do estoque",
  Entrada: v => formatDate(v.arrival),
  Saída: v => v.departure ? formatDate(v.departure) : "",
  "Dias em estoque": v => String(duration(v)),
  Descrição: v => v.description,
  ID: v => v.id,
};
const headers = Object.keys(columns);

const reportFilters = [
  ["is_posted", "Publicação", "true", "Publicado", "false", "Publicação pendente"],
  ["completeness", "Cadastro", "complete", "Completo", "incomplete", "Incompleto"],
  ["is_photographed", "Fotografia", "true", "Fotografado", "false", "Foto pendente"],
  ["stock", "Situação", "stock", "Em estoque", "past", "Fora do estoque"],
] as const;

export function VehicleExport({ vehicles, initialFilters, initialStock, close }: {
  vehicles: Vehicle[];
  initialFilters: URLSearchParams;
  initialStock: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [pdfFile, setPdfFile] = useState<{ url: string; name: string }>();
  const downloadLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!pdfFile) return;
    downloadLink.current?.click();
    return () => URL.revokeObjectURL(pdfFile.url);
  }, [pdfFile]);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(headers);
  const [filters, setFilters] = useState(() => {
    const initial = new URLSearchParams(initialFilters);
    if (initialStock) initial.set("stock", initialStock);
    for (const key of ["is_posted", "is_photographed"]) {
      if (initial.getAll(key).length > 1) initial.delete(key);
    }
    return initial;
  });
  const stock = filters.get("stock");
  const rows = visibleVehicles(vehicles, filters).filter(v => !stock || inStock(v) === (stock === "stock"));
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function save(format: "csv" | "pdf") {
    const fields = headers.filter(field => selected.includes(field));
    const lines = [fields, ...rows.map(v => fields.map(field => columns[field](v)))];
    const filename = title.trim().replace(/[<>:"/\\|?*]/g, "-").replace(/[. ]+$/, "") || "estoque";
    if (format === "pdf") {
      setBusy(true);
      setError("");
      try {
        const { inventoryPdf } = await import("../inventoryPdf");
        const labels: string[] = reportFilters.flatMap(([key, , yes, yesLabel, no, noLabel]) => {
          const value = filters.get(key);
          return value === yes ? [yesLabel] : value === no ? [noLabel] : [];
        });
        for (const [key, label] of [["q", "Busca"], ["plate", "Placa"], ["brand", "Marca"], ["year", "Ano"], ["color", "Cor"]]) {
          const value = filters.get(key);
          if (value) labels.push(label + ": " + (value === "unknown" ? "Não informado" : value));
        }
        const pdf = inventoryPdf(title.trim() || "Relatório de estoque", fields, lines.slice(1), labels);
        setPdfFile({ url: URL.createObjectURL(pdf.output("blob")), name: filename + ".pdf" });
        setBusy(false);
        return;
      } catch {
        setError("Não foi possível gerar o PDF. Tente novamente.");
        setBusy(false);
        return;
      }
    } else {
      download(filename + ".csv", lines.map(line => line.map(csvField).join(",")).join("\r\n"));
    }
    close();
  }

  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby="export-heading" onCancel={close}>
      <h2 id="export-heading">Exportar relatório</h2>
      {pdfFile ? (
        <>
          <p role="status">PDF pronto: {pdfFile.name}</p>
          <div className={s.dialogActions}>
            <button onClick={close}>Fechar</button>
            <a className="button" href={pdfFile.url} target="_blank" rel="noopener noreferrer">Abrir PDF</a>
            <a className="primary" ref={downloadLink} href={pdfFile.url} download={pdfFile.name}>Baixar novamente</a>
          </div>
        </>
      ) : (
        <>
      <fieldset className={s.exportColumns}>
        <legend>Veículos a exportar</legend>
        {reportFilters.map(([key, label, yes, yesLabel, no, noLabel]) => (
          <label key={key} className={s.field}>
            {label}
            <select value={filters.get(key) || ""} onChange={e => {
              const next = new URLSearchParams(filters);
              if (e.target.value) next.set(key, e.target.value);
              else next.delete(key);
              setFilters(next);
            }}>
              <option value="">Todos</option>
              <option value={yes}>{yesLabel}</option>
              <option value={no}>{noLabel}</option>
            </select>
          </label>
        ))}
      </fieldset>
      <p role="status">{rows.length} {rows.length === 1 ? "veículo selecionado" : "veículos selecionados"} para exportação.</p>
      <label className={s.field}>
        Título do arquivo (opcional)
        <input value={title} maxLength={120} placeholder="estoque" onChange={e => setTitle(e.target.value)} />
      </label>
      <fieldset className={s.exportColumns}>
        <legend>Campos do relatório</legend>
        {headers.map(field => (
          <label key={field} className={s.photographed}>
            <input type="checkbox" checked={selected.includes(field)} onChange={e => {
              const checked = e.target.checked;
              setSelected(current => checked ? [...current, field] : current.filter(item => item !== field));
            }} />
            {field}
          </label>
        ))}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className={s.dialogActions}>
        <button disabled={busy} onClick={close}>Cancelar</button>
        <button disabled={busy || !selected.length || !rows.length} onClick={() => save("csv")}>Baixar CSV</button>
        <button className="primary" disabled={busy || !selected.length || !rows.length} onClick={() => save("pdf")}>{busy ? "Gerando PDF..." : "Baixar PDF"}</button>
      </div>
        </>
      )}
    </dialog>
  );
}
