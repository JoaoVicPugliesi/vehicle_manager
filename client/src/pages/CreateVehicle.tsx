import {
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useBlocker, useLocation, useNavigate } from "react-router-dom";
import { Info, Plus, Save } from "lucide-react";
import { NoticeContext, useService } from "../app/context";
import {
  type Vehicle,
  type UpdateVehicleInput,
  brands,
  fold,
  normalizePlate,
  validPlate,
} from "../vehicle";
import { VEHICLE_COLORS } from "../constants/colors";
import { Paint } from "../components/VehicleCard";
import { errorMessage, ServiceError } from "../services/service";
import s from "./Record.module.css";

const initial = {
  brand: "",
  customBrand: "",
  name: "",
  plate: "",
  year: "",
  color: "",
  description: "",
};
type Fields = typeof initial;
export function validate(fields: Fields, original?: Vehicle) {
  const errors: Partial<Fields> = {};
  if (!brands.some((b) => fold(b) === fold(fields.brand)))
    errors.brand = "Selecione uma marca da lista.";
  if (fold(fields.brand) === "outra" && !fields.customBrand.trim())
    errors.customBrand = "Informe a marca.";
  if (!fields.name.trim()) errors.name = "Informe o nome ou modelo.";
  if (fields.plate.trim() && !validPlate(fields.plate))
    errors.plate = "Informe uma placa válida, como ABC1234 ou ABC1D23.";
  if (
    fields.year.trim() &&
    (!Number.isInteger(Number(fields.year)) ||
      +fields.year < 1950 ||
      +fields.year > new Date().getFullYear() + 2)
  )
    errors.year = "Selecione um ano válido.";
  if (
    fields.color !== original?.color &&
    !VEHICLE_COLORS.some((c) => c.value === fields.color)
  )
    errors.color = "Selecione a cor.";
  return errors;
}
function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label}{" "}
        {id !== "plate" && id !== "year" && <span aria-hidden="true">*</span>}
      </label>
      {children}
      {error && (
        <small className="danger" id={id + "-error"}>
          {error}
        </small>
      )}
    </div>
  );
}
type FormProps = {
  vehicle?: Vehicle;
  onSaved?: (v: Vehicle) => void;
  onCancel?: () => void;
};
export function CreateVehicle({ vehicle, onSaved, onCancel }: FormProps) {
  const custom =
    vehicle && (!brands.includes(vehicle.brand) || vehicle.brand === "Outra");
  const starting = vehicle
    ? {
        brand: custom ? "Outra" : vehicle.brand,
        customBrand: custom ? vehicle.brand : "",
        name: vehicle.name,
        color: vehicle.color,
        plate: vehicle.plate ?? "",
        year: String(vehicle.year ?? ""),
        description: vehicle.description,
      }
    : initial;
  const [fields, setFields] = useState(starting);
  const [photographed, setPhotographed] = useState(vehicle?.is_photographed ?? false);
  const [posted, setPosted] = useState(vehicle?.is_posted ?? false);
  const dirty =
    !!vehicle &&
    (posted !== (vehicle.is_posted ?? false) ||
      photographed !== (vehicle.is_photographed ?? false) ||
      Object.keys(initial).some(
        (k) => fields[k as keyof Fields] !== starting[k as keyof Fields],
      ));
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm("Descartar alterações não salvas?")) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const [errors, setErrors] = useState<Partial<Fields>>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const service = useService(),
    notify = useContext(NoticeContext),
    navigate = useNavigate();
  const back = "/" + useLocation().search;
  const maxYear = new Date().getFullYear() + 2;
  function props(id: keyof Fields) {
    return {
      id,
      required: id !== "plate" && id !== "year",
      value: fields[id],
      "aria-invalid": !!errors[id],
      "aria-describedby": errors[id] ? id + "-error" : undefined,
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
      ) => {
        const value = e.target.value;
        setFields((f) => ({
          ...f,
          [id]: id === "plate" ? normalizePlate(value) : value,
        }));
        setErrors((previous) => ({ ...previous, [id]: undefined }));
      },
    };
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const invalid = validate(fields, vehicle);
    setErrors(invalid);
    setFailure("");
    const first = Object.keys(invalid)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const brand = brands.find((b) => fold(b) === fold(fields.brand))!;
      const input = {
        brand: brand === "Outra" ? fields.customBrand.trim() : brand,
        name: fields.name.trim(),
        plate: fields.plate.trim() ? normalizePlate(fields.plate) : null,
        year: fields.year ? Number(fields.year) : null,
        color: fields.color,
        description: fields.description.trim(),
      };
      if (vehicle) {
        const patch: UpdateVehicleInput = Object.fromEntries(
          Object.entries(input).filter(
            ([k, v]) => v !== vehicle[k as keyof typeof input],
          ),
        );
        if (photographed !== (vehicle.is_photographed ?? false)) {
          patch.is_photographed = photographed;
        }
        if (posted !== (vehicle.is_posted ?? false)) patch.is_posted = posted;
        const updated = await service.update(vehicle.id, patch);
        onSaved?.(updated);
        notify("Informações atualizadas com sucesso.");
        return;
      }
      await service.store({ ...input, is_photographed: photographed, is_posted: posted });
      notify("Veículo cadastrado com sucesso.");
      navigate(back);
    } catch (error) {
      if (error instanceof ServiceError && error.status === 409) {
        setErrors({ plate: "Já existe um cadastro com esta placa." });
        document.getElementById("plate")?.focus();
      } else
        setFailure(
          (vehicle
            ? "Não foi possível salvar as alterações. "
            : "Não foi possível cadastrar o veículo. ") + errorMessage(error),
        );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className={s.formPage}>
      {!vehicle && (
        <>
          <Link className="back" to={back}>
            ← Voltar ao estoque
          </Link>
          <h1>Adicionar veículo</h1>
          <p className="subtitle">Cadastre um novo veículo no estoque.</p>
        </>
      )}
      <form className={"panel " + s.form} onSubmit={submit} noValidate>
        <h2 className={s.wide}>Informações básicas</h2>
        <Field id="brand" label="Marca" error={errors.brand}>
          <input
            {...props("brand")}
            list="brands"
            placeholder="Selecione a marca"
            autoComplete="off"
          />
          <datalist id="brands">
            {brands.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </Field>
        <Field id="name" label="Nome / Modelo" error={errors.name}>
          <input
            {...props("name")}
            maxLength={100}
            placeholder="Ex.: Kicks Advance"
          />
        </Field>
        {fold(fields.brand) === "outra" && (
          <div className={s.wide}>
            <Field
              id="customBrand"
              label="Nome da marca"
              error={errors.customBrand}
            >
              <input {...props("customBrand")} />
            </Field>
          </div>
        )}
        <Field id="color" label="Cor" error={errors.color}>
          <select {...props("color")}>
            <option value="">Selecione a cor</option>
            {vehicle &&
              !VEHICLE_COLORS.some((c) => c.value === vehicle.color) && (
                <option>{vehicle.color}</option>
              )}
            {VEHICLE_COLORS.map((c) => (
              <option key={c.value}>{c.value}</option>
            ))}
          </select>
          {fields.color && <Paint color={fields.color} />}
        </Field>
        <h2 className={s.wide}>Informações complementares</h2>
        <p className={s.info}>
          <Info />A placa e o ano poderão ser informados posteriormente.
        </p>
        <Field id="plate" label="Placa" error={errors.plate}>
          <input
            {...props("plate")}
            placeholder="ABC1D23"
            autoCapitalize="characters"
          />
        </Field>
        <Field id="year" label="Ano" error={errors.year}>
          <select {...props("year")}>
            <option value="">Não informado</option>
            {Array.from({ length: maxYear - 1949 }, (_, i) => (
              <option key={i}>{maxYear - i}</option>
            ))}
          </select>
        </Field>
        <label className={s.photographed}>
          <input
            type="checkbox"
            checked={photographed}
            onChange={(e) => setPhotographed(e.target.checked)}
          />
          Veículo fotografado
        </label>
        <label className={s.photographed}>
          <input type="checkbox" checked={posted} onChange={(e) => setPosted(e.target.checked)} />
          Veículo publicado
        </label>
        <div className={s.wide + " " + s.field}>
          <label htmlFor="description">Descrição</label>
          <textarea
            id="description"
            rows={4}
            maxLength={1000}
            placeholder="Observações adicionais sobre o veículo..."
            value={fields.description}
            onChange={(e) =>
              setFields({ ...fields, description: e.target.value })
            }
          />
          <small className={s.counter}>{fields.description.length}/1000</small>
        </div>
        {!vehicle && (
          <p className={s.info}>
            <Info />A data de entrada será registrada automaticamente ao
            cadastrar o veículo.
          </p>
        )}
        {failure && (
          <p className={"danger " + s.wide} role="alert">
            {failure}
          </p>
        )}
        <div className={s.actions}>
          {vehicle ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  !dirty ||
                  window.confirm("Descartar alterações não salvas?")
                )
                  onCancel?.();
              }}
            >
              Cancelar
            </button>
          ) : busy ? (
            <button disabled>Cancelar</button>
          ) : (
            <Link className="button" to={back}>
              Cancelar
            </Link>
          )}
          <button className="primary" disabled={busy}>
            {vehicle ? <Save /> : <Plus />}
            {vehicle
              ? busy
                ? "Salvando..."
                : "Salvar alterações"
              : busy
                ? "Cadastrando..."
                : "Cadastrar veículo"}
          </button>
        </div>
      </form>
    </div>
  );
}
