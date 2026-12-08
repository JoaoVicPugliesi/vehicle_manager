import {
  useCallback,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  Archive,
  Upload,
  Download,
  CarFront,
  CircleCheck,
  Plus,
  Search,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { NoticeContext, useLoad, useService } from "../app/context";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { StockBoard } from "../components/StockBoard";
import { VehicleExport } from "../components/VehicleExport";
import { ServiceError } from "../services/service";
import {
  fold,
  inStock,
  summary,
  visibleVehicles,
  type Vehicle,
} from "../vehicle";
import s from "./Dashboard.module.css";

function SummaryCard({
  label,
  count,
  icon: Icon,
  tone,
}: {
  label: string;
  count?: number;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <div className={s.metric}>
      <div>
        {label}
        <Icon className={tone} />
      </div>
      {count === undefined ? (
        <span className="skeleton" />
      ) : (
        <strong className={tone}>{count}</strong>
      )}
    </div>
  );
}
const mobileQuery = "(max-width: 767px)";
function subscribeLayout(onChange: () => void) {
  const mobileLayout = window.matchMedia?.(mobileQuery);
  mobileLayout?.addEventListener("change", onChange);
  return () => mobileLayout?.removeEventListener("change", onChange);
}
export function Dashboard() {
  const service = useService();
  const { data, error, retry, refresh } = useLoad(
    useCallback(() => service.fetchAll(), [service]),
  );
  const notify = useContext(NoticeContext);
  const title = useRef<HTMLHeadingElement>(null);
  const [pending, setPending] = useState<Vehicle>();
  const outcome = useRef<"departed" | ServiceError | undefined>(undefined);
  const mobile = useSyncExternalStore(
    subscribeLayout,
    () => window.matchMedia?.(mobileQuery).matches ?? false,
  );

  function requestDeparture(vehicle: Vehicle) {
    setPending(vehicle);
  }

  async function confirmDeparture() {
    if (!pending) return;
    if (!outcome.current) {
      try {
        await service.depart(pending.id);
        outcome.current = "departed";
      } catch (error) {
        if (!(error instanceof ServiceError) || error.status !== 409) throw error;
        outcome.current = error;
      }
    }
    try {
      await refresh();
    } catch {
      const message = outcome.current === "departed"
        ? "A retirada foi registrada, mas não foi possível atualizar o estoque. Confirme novamente para tentar atualizar."
        : outcome.current.message + " Não foi possível atualizar o estoque. Confirme novamente para tentar atualizar.";
      throw new ServiceError(0, message);
    }
    notify(outcome.current === "departed"
      ? "Veículo retirado do estoque."
      : outcome.current.message);
    outcome.current = undefined;
    setPending(undefined);
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  }

  const [params, setParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const history = params.get("tab") === "history";
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const keys = ["brand", "year", "color"] as const;
  const filterKeys = [...keys, "q", "plate", "completeness", "is_posted", "is_photographed"];
  const filtered = filterKeys.some((k) => !!params.get(k));
  function clear() {
    const next = new URLSearchParams(params);
    filterKeys.forEach((k) => next.delete(k));
    setParams(next, { replace: true });
  }
  const totals = data && summary(data);
  const rows = visibleVehicles(data || [], params);
  const stock = rows.filter(inStock);
  const past = rows.filter((v) => !inStock(v));
  function tabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home" ? false : event.key === "End" ? true : !history;
    change("tab", next ? "history" : "");
    document.getElementById(next ? "history-tab" : "stock-tab")?.focus();
  }
  return (
    <>
      <h1 ref={title} tabIndex={-1}>Gestão de estoque</h1>
      <div className={s.metrics}>
        <SummaryCard
          label="Total cadastrados"
          count={totals?.total}
          icon={CarFront}
          tone=""
        />
        <SummaryCard
          label="Em estoque"
          count={totals?.active}
          icon={CircleCheck}
          tone="success"
        />
        <SummaryCard
          label="Fora do estoque"
          count={totals?.departed}
          icon={Archive}
          tone="neutral"
        />
        <div className={s.stockActions}>
          <button disabled={!!error || !data?.length} onClick={() => setExportOpen(true)}>
            <Download /> Exportar relatório
          </button>
          <Link className="button" to="/vehicles/import">
            <Upload />
            Importar CSV
          </Link>
          <Link
            to={"/vehicles/new" + (params.size ? "?" + params : "")}
            className={"primary " + s.add}
          >
            <Plus />
            Novo veículo
          </Link>
        </div>
      </div>
      {error ? (
        <div role="alert" className="panel">
          Não foi possível carregar os veículos.{" "}
          <button onClick={retry}>Tentar novamente</button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Carregando veículos" className={s.board}>
          <div className="skeleton tall" />
          <div className="skeleton tall" />
        </div>
      ) : (
        <>
          <div className={s.toolbar}>
            <label className={s.search}>
              <Search />
              <input
                aria-label="Buscar por modelo ou placa"
                placeholder="Buscar por modelo ou placa..."
                value={params.get("q") || ""}
                onChange={(e) => change("q", e.target.value)}
              />
            </label>
            <label className={`${s.search} ${s.plateSearch}`}>
              <Search />
              <input
                type="search"
                aria-label="Buscar por placa"
                placeholder="Buscar por placa..."
                value={params.get("plate") || ""}
                onChange={(e) => change("plate", e.target.value)}
              />
            </label>
            <button
              className={s.toggle}
              aria-expanded={filtersOpen}
              aria-controls="filters status-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <SlidersHorizontal />
              Filtros
            </button>
            <div
              id="filters"
              className={s.filters + " " + (filtersOpen ? s.open : "")}
            >
              {keys.map((key, index) => {
                const options = new Map<string, string>();
                data.forEach(
                  (v) =>
                    v[key] !== null &&
                    options.set(fold(String(v[key])), String(v[key])),
                );
                const entries = [...options].sort(([a], [b]) =>
                  key === "year"
                    ? Number(b) - Number(a)
                    : a.localeCompare(b, "pt-BR"),
                );
                return (
                  <select
                    key={key}
                    aria-label={["Marca", "Ano", "Cor"][index]}
                    value={params.get(key) || ""}
                    onChange={(e) => change(key, e.target.value)}
                  >
                    <option value="">
                      {
                        ["Todas as marcas", "Todos os anos", "Todas as cores"][
                          index
                        ]
                      }
                    </option>
                    {key === "year" && data.some((v) => v.year === null) && (
                      <option value="unknown">Não informado</option>
                    )}
                    {entries.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                );
              })}
              <select
                aria-label="Cadastro"
                value={params.get("completeness") || ""}
                onChange={(e) => change("completeness", e.target.value)}
              >
                <option value="">Todos</option>
                <option value="complete">Completos</option>
                <option value="incomplete">Incompletos</option>
              </select>
            </div>
            <select
              aria-label="Ordenar por entrada"
              value={params.get("order") || ""}
              onChange={(e) => change("order", e.target.value)}
            >
              <option value="">Entrada mais recente</option>
              <option value="old">Entrada mais antiga</option>
            </select>
            <div id="status-filters" className={`${s.statusFilters} ${filtersOpen ? s.open : ""}`}>
              {[
                ["is_posted", "Publicação", "Publicado", "Publicação pendente"],
                ["is_photographed", "Fotografia", "Fotografado", "Foto pendente"],
              ].map(([key, legend, yes, no]) => (
                <fieldset key={key}>
                  <legend>{legend}</legend>
                  {[["true", yes], ["false", no]].map(([value, label]) => (
                    <label key={value}>
                      <input
                        type="checkbox"
                        checked={params.getAll(key).includes(value)}
                        onChange={(event) => {
                          const next = new URLSearchParams(params);
                          if (event.target.checked) next.append(key, value);
                          else next.delete(key, value);
                          setParams(next, { replace: true });
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </div>
          {filtered && (
            <button className="textButton" onClick={clear}>
              Limpar filtros
            </button>
          )}
          {!data.length ? (
            <div className="empty panel">
              Nenhum veículo cadastrado.{" "}
              <Link to="/vehicles/new">Cadastrar primeiro veículo</Link>
            </div>
          ) : !rows.length ? (
            <p className="empty panel" role="status">
              Nenhum veículo corresponde aos filtros selecionados.
            </p>
          ) : (
            <>
              <div
                className={s.tabs}
                role="tablist"
                aria-label="Situação do estoque"
              >
                {[false, true].map((h) => (
                  <button
                    key={String(h)}
                    role="tab"
                    id={h ? "history-tab" : "stock-tab"}
                    aria-controls={h ? "history" : "stock"}
                    aria-selected={history === h}
                    tabIndex={history === h ? 0 : -1}
                    onKeyDown={tabKey}
                    onClick={() => change("tab", h ? "history" : "")}
                  >
                    {h ? "Fora do estoque" : "Em estoque"} (
                    {h ? past.length : stock.length})
                  </button>
                ))}
              </div>
              <StockBoard
                stock={stock}
                past={past}
                history={history}
                mobile={mobile}
                requestDeparture={requestDeparture}
              />
            </>
          )}
        </>
      )}
      {exportOpen && data && <VehicleExport vehicles={data} initialFilters={params}
        initialStock={mobile ? (history ? "past" : "stock") : ""} close={() => setExportOpen(false)} />}
      {pending && (
        <ConfirmDialog
          action="depart"
          vehicle={pending}
          close={() => {
            if (outcome.current) retry();
            outcome.current = undefined;
            setPending(undefined);
          }}
          confirm={confirmDeparture}
        />
      )}
    </>
  );
}
