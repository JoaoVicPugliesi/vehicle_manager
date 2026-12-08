import { useCallback, useContext, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { LogOut, Pencil, Trash2 } from "lucide-react";
import { useLoad, useService, NoticeContext } from "../app/context";
import { Duration, Paint } from "../components/VehicleCard";
import { fullName, inStock, formatDate, type Vehicle } from "../vehicle";
import { ServiceError } from "../services/service";
import s from "./Record.module.css";

import { ConfirmDialog, type Action } from "../components/ConfirmDialog";
import { CreateVehicle } from "./CreateVehicle";
import { VehiclePhotos } from "../components/VehiclePhotos";

export function VehicleDetails() {
  const { id = "" } = useParams(),
    service = useService(),
    navigate = useNavigate(),
    notify = useContext(NoticeContext);
  const {
    data: loaded,
    error,
    retry,
  } = useLoad(useCallback(() => service.get(id), [id, service]));
  const [saved, setSaved] = useState<Vehicle>();
  const [editing, setEditing] = useState(false);
  const v = saved?.id === id ? saved : loaded;
  const [action, setAction] = useState<Action>();
  const back = "/" + useLocation().search;
  async function confirm() {
    if (action === "depart") await service.depart(id);
    else await service.delete(id);
    notify(
      action === "depart"
        ? "Veículo retirado do estoque."
        : "Veículo excluído com sucesso.",
    );
    navigate(back);
  }
  return (
    <>
      <Link className="back" to={back}>
        ← Voltar ao estoque
      </Link>
      {error ? (
        <div className="panel" role="alert">
          {error instanceof ServiceError && error.status === 404 ? (
            "Veículo não encontrado."
          ) : (
            <>
              Não foi possível carregar o veículo.{" "}
              <button onClick={retry}>Tentar novamente</button>
            </>
          )}
        </div>
      ) : !v ? (
        <div
          className="skeleton tall"
          role="status"
          aria-label="Carregando veículo"
        />
      ) : (
        <>
          <h1>{fullName(v)}</h1>
          <div className={s.meta}>
            <span className="plate">{v.plate ?? "Placa pendente"}</span>
            <span className={inStock(v) ? s.stock : s.past}>
              {inStock(v) ? "Em estoque" : "Fora do estoque"}
            </span>
          </div>
          <div className={s.details}>
            {editing ? (
              <CreateVehicle
                key={v.id}
                vehicle={v}
                onCancel={() => setEditing(false)}
                onSaved={(row) => {
                  setSaved(row);
                  setEditing(false);
                }}
              />
            ) : (
              <section className="panel">
                <h2>Dados do veículo</h2>
                <dl>
                  <dt>Marca</dt>
                  <dd>{v.brand}</dd>
                  <dt>Ano</dt>
                  <dd>{v.year ?? "Ano não informado"}</dd>
                  <dt>Cor</dt>
                  <dd>
                    <Paint color={v.color} />
                  </dd>
                  <dt>Publicação</dt>
                  <dd>{v.is_posted ? "Publicado" : "Publicação pendente"}</dd>
                  <dt>Fotografia</dt>
                  <dd>{v.is_photographed ? "Fotografado" : "Foto pendente"}</dd>
                </dl>
                <h2>Descrição</h2>
                <p className={s.description}>
                  {v.description.trim() || "Nenhuma descrição informada."}
                </p>
              </section>
            )}
            <section className="panel">
              <h2>Informações de estoque</h2>
              <dl>
                <dt>ID</dt>
                <dd>{v.id}</dd>
                <dt>Data de entrada</dt>
                <dd>{formatDate(v.arrival)}</dd>
                <dt>Data de saída</dt>
                <dd>{v.departure === null ? "—" : formatDate(v.departure)}</dd>
                <dt>Permanência</dt>
                <dd>
                  <Duration vehicle={v} />
                </dd>
              </dl>
            </section>
          </div>
          {!editing && (
            <VehiclePhotos key={v.id} id={v.id} title={[fullName(v), v.plate].filter(Boolean).join(" - ")} />
          )}
          {!editing && (
            <div className={s.detailActions}>
              <button onClick={() => setEditing(true)}>
                <Pencil />
                Editar
              </button>
              {inStock(v) && (
                <button onClick={() => setAction("depart")}>
                  <LogOut />
                  Retirar do estoque
                </button>
              )}
              <button className={s.delete} onClick={() => setAction("delete")}>
                <Trash2 />
                Excluir veículo
              </button>
            </div>
          )}
          {action && (
            <ConfirmDialog
              vehicle={v}
              action={action}
              close={() => setAction(undefined)}
              confirm={confirm}
            />
          )}
        </>
      )}
    </>
  );
}
