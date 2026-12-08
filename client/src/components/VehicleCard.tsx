import { CalendarDays, Camera, CameraOff, ChevronRight, Clock3, Globe, GlobeLock } from "lucide-react";
import type { ReactNode } from "react";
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
export function VehicleCard({
  vehicle: v,
  overlay = false,
  handle,
}: {
  vehicle: Vehicle;
  overlay?: boolean;
  handle?: ReactNode;
}) {
  const { search } = useLocation();
  const PhotoIcon = v.is_photographed ? Camera : CameraOff;
  const PostingIcon = v.is_posted ? Globe : GlobeLock;
  const photoStatus = v.is_photographed ? "Fotografado" : "Foto pendente";
  const content = (
    <>
      {v.cover && <img className={s.cover} src={v.cover} alt="" loading="lazy" />}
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
        <span className={v.is_photographed ? "success" : s.photoPending} title={photoStatus}>
          <PhotoIcon role="img" aria-label={photoStatus} />
        </span>
        <span className={`${s.posting} ${v.is_posted ? "success" : s.photoPending}`}>
          <PostingIcon aria-hidden="true" />
          {v.is_posted ? "Publicado" : "Publicação pendente"}
        </span>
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
    </>
  );
  return overlay ? (
    <div className={s.card + " " + s.withHandle} aria-hidden="true">
      {content}
    </div>
  ) : (
    <div className={s.frame}>
      <Link
        className={s.card + (handle ? " " + s.withHandle : "")}
        draggable={false}
        to={"/vehicles/" + encodeURIComponent(v.id) + search}
      >
        {content}
      </Link>
      {handle}
    </div>
  );
}
