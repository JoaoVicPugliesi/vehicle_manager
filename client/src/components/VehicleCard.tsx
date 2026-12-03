import { CalendarDays, ChevronRight, Clock3 } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { VEHICLE_COLORS } from "../constants/colors";
import {
  duration,
  fold,
  formatDate,
  fullName,
  inStock,
  isComplete,
  type Vehicle,
} from "../vehicle";
import s from "./VehicleCard.module.css";
export function Paint({ color }: { color: string }) {
  const hex =
    VEHICLE_COLORS.find((c) => fold(c.value) === fold(color))?.hex ||
    "var(--color-inactive)";
  return (
    <span className={s.paint}>
      <i style={{ backgroundColor: hex }} />
      {color}
    </span>
  );
}
export function Duration({ vehicle }: { vehicle: Vehicle }) {
  const days = duration(vehicle);
  return (
    <>
      {days} {days === 1 ? "dia" : "dias"} {inStock(vehicle) ? "em" : "no"}{" "}
      estoque
    </>
  );
}
export function VehicleCard({ vehicle: v }: { vehicle: Vehicle }) {
  const { search } = useLocation();
  return (
    <Link
      className={s.card}
      to={"/vehicles/" + encodeURIComponent(v.id) + search}
    >
      <div className={s.row}>
        <span className={s.brand}>{v.brand}</span>
        <Paint color={v.color} />
      </div>
      <h3>{fullName(v)}</h3>
      <div className={s.spec}>
        <span className={v.plate ? "plate" : s.pending}>
          {v.plate ?? "Placa pendente"}
        </span>
        <span>{v.year ?? "Ano não informado"}</span>
        {!isComplete(v) && (
          <span className={s.incomplete}>Cadastro incompleto</span>
        )}
      </div>
      <div className={s.bottom}>
        <div>
          <span>
            <CalendarDays /> Entrada: {formatDate(v.arrival)}
          </span>
          {v.departure !== null && (
            <span>
              <CalendarDays /> Saída: {formatDate(v.departure)}
            </span>
          )}
          <span className={inStock(v) ? "success" : ""}>
            <Clock3 /> <Duration vehicle={v} />
          </span>
        </div>
        <ChevronRight />
      </div>
    </Link>
  );
}
