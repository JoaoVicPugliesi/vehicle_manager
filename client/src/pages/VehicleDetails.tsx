import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { LogOut, Pencil, Trash2 } from "lucide-react";
import { useLoad, useService, NoticeContext } from "../app/context";
import { Duration, Paint } from "../components/VehicleCard";
import { fullName, inStock, formatDate, type Vehicle } from "../vehicle";
import { errorMessage, ServiceError } from "../services/service";
import s from "./Record.module.css";

import { CreateVehicle } from "./CreateVehicle";

type Action = "depart" | "delete";
export function ConfirmDialog({
  action,
  vehicle,
  close,
  confirm,
}: {
  action: Action;
  vehicle: Vehicle;
  close: () => void;
  confirm: () => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const remove = action === "delete";
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      trigger?.focus();
    };
  }, []);
  async function proceed() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailure("");
    try {
      await confirm();
    } catch (error) {
      setFailure(
        (remove
          ? "Não foi possível excluir o veículo. "
          : "Não foi possível retirar o veículo. ") + errorMessage(error),
      );
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className={s.dialog}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      {remove ? (
        <Trash2 className="danger" />
      ) : (
        <LogOut className={s.warning} />
      )}
      <h2 id="confirm-title">
        {remove
          ? "Excluir veículo permanentemente?"
          : "Retirar veículo do estoque?"}
      </h2>
      <p id="confirm-body">
        {remove
          ? "Esta ação excluirá definitivamente o registro deste veículo, incluindo suas informações de entrada e saída. Esta ação não poderá ser desfeita."
          : "O veículo permanecerá cadastrado no histórico, mas não será mais considerado parte do estoque atual. A data de saída será registrada automaticamente."}
      </p>
      <strong>
        {fullName(vehicle)} · {vehicle.plate ?? "Placa pendente"}
      </strong>
      {failure && (
        <p role="alert" className="danger">
          {failure}
        </p>
      )}
      <div className={s.dialogActions}>
        <button autoFocus disabled={busy} onClick={close}>
          Cancelar
        </button>
        <button
          disabled={busy}
          className={remove ? s.deleteConfirm : "primary"}
          onClick={proceed}
        >
          {busy
            ? "Aguarde..."
            : remove
              ? "Excluir definitivamente"
              : "Confirmar retirada"}
        </button>
      </div>
    </dialog>
  );
}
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
