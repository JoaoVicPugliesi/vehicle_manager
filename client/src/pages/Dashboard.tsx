import {
  useCallback,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  Archive,
  Upload,
  CarFront,
  CircleCheck,
  Plus,
  Search,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useLoad, useService } from "../app/context";
import { VehicleCard } from "../components/VehicleCard";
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
const mobileLayout = window.matchMedia?.("(max-width: 767px)");
function subscribeLayout(onChange: () => void) {
  mobileLayout?.addEventListener("change", onChange);
  return () => mobileLayout?.removeEventListener("change", onChange);
}
function StockColumn({
  active,
  rows,
  selected,
}: {
  active: boolean;
  rows: Vehicle[];
  selected: boolean;
}) {
  const mobile = useSyncExternalStore(
    subscribeLayout,
    () => mobileLayout?.matches ?? false,
  );
  return (
    <section
      id={active ? "stock" : "history"}
      role={mobile ? "tabpanel" : undefined}
      aria-labelledby={
        mobile ? (active ? "stock-tab" : "history-tab") : undefined
      }
      aria-label={active ? "Em estoque" : "Fora do estoque"}
      className={[
        s.column,
        active ? s.active : "",
        selected ? s.selected : "",
      ].join(" ")}
    >
      <h2>
        <i />
        {active ? "Em estoque" : "Fora do estoque"}
        <small>{rows.length}</small>
      </h2>
      {rows.length ? (
        rows.map((v) => <VehicleCard key={v.id} vehicle={v} />)
      ) : (
        <p className="empty">
          {active
            ? "Nenhum veículo em estoque."
            : "Nenhum veículo fora do estoque."}
        </p>
      )}
    </section>
  );
}
export function Dashboard() {
  const service = useService();
  const { data, error, retry } = useLoad(
    useCallback(() => service.fetchAll(), [service]),
  );
  const [params, setParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const history = params.get("tab") === "history";
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const keys = ["brand", "year", "color"] as const;
  const filtered = [...keys, "q", "completeness"].some((k) => !!params.get(k));
  function clear() {
    const next = new URLSearchParams(params);
    [...keys, "q", "completeness"].forEach((k) => next.delete(k));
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
      <h1>Gestão de estoque</h1>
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
            <button
              className={s.toggle}
              aria-expanded={filtersOpen}
              aria-controls="filters"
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
              <div className={s.board}>
                <StockColumn active rows={stock} selected={!history} />
                <StockColumn active={false} rows={past} selected={history} />
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
