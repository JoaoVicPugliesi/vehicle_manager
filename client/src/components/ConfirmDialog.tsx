import { useEffect, useRef, useState } from "react";
import { LogOut, Trash2 } from "lucide-react";
import { Paint } from "./VehicleCard";
import { fullName, type Vehicle } from "../vehicle";
import { errorMessage } from "../services/service";
import s from "../pages/Record.module.css";

export type Action = "depart" | "delete";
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
          : "A data de saída será registrada automaticamente. O veículo permanecerá cadastrado no histórico."}
      </p>
      <strong>
        {fullName(vehicle)} · {vehicle.plate ?? "Placa pendente"}
      </strong>
      {!remove && (
        <dl className={s.departureSummary}>
          <dt>Cor</dt>
          <dd><Paint color={vehicle.color} /></dd>
          <dt>Situação atual</dt>
          <dd>Em estoque</dd>
          <dt>Destino</dt>
          <dd>Fora do estoque</dd>
        </dl>
      )}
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
