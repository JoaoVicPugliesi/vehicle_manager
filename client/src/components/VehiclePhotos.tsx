import { useCallback, useEffect, useState } from "react";
import { useLoad, useService } from "../app/context";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, SortableContext, useSortable } from "@dnd-kit/sortable";
import { GripVertical, ImagePlus, FileDown, Trash2 } from "lucide-react";
import s from "../pages/Record.module.css";
import { AlbumLink } from "./AlbumLink";

function PhotoTile({ url, index, busy, movable, remove }: {
  url: string; index: number; busy: boolean; movable: boolean; remove: () => void;
}) {
  const drag = useSortable({ id: index, disabled: busy || !movable });
  const offset = drag.transform;
  return (
    <figure ref={drag.setNodeRef} className={drag.isDragging ? s.draggingPhoto : undefined}
      style={{ transform: offset ? `translate3d(${offset.x}px,${offset.y}px,0)` : undefined, transition: drag.transition }}>
      <a href={url} target="_blank" rel="noreferrer" draggable={false}>
        <img src={url} draggable={false} alt={index === 0 ? "Foto de capa do veículo" : "Foto " + (index + 1)} loading="lazy" />
      </a>
      <figcaption>
        <button ref={drag.setActivatorNodeRef} {...drag.attributes} {...drag.listeners}
          className={s.photoGrip} disabled={busy || !movable} aria-label={`Mover foto ${index + 1}`} title="Arrastar para reordenar">
          <GripVertical size={18} />
        </button>
        <span>{index === 0 ? "1 · Capa" : "Foto " + (index + 1)}</span>
        <button disabled={busy} className={s.removePhoto} onClick={remove} aria-label={`Excluir foto ${index + 1}`} title="Excluir foto"><Trash2 size={16} /></button>
      </figcaption>
    </figure>
  );
}

export function VehiclePhotos({ id, title }: { id: string; title: string }) {
  const service = useService();
  const { data, error, retry, refresh } = useLoad(useCallback(() => service.photos(id), [id, service]));
  const [busy, setBusy] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState("");
  const [report, setReport] = useState<{ file: File; url: string }>();
  useEffect(() => () => { if (report) URL.revokeObjectURL(report.url); }, [report]);
  async function generate() {
    if (!data?.length) return;
    setBusy(true);
    setMessage("");
    try {
      const { photoPdf } = await import("../photoPdf");
      const file = await photoPdf(title, data, n => setProgress(`Preparando foto ${n} de ${data.length}…`));
      setReport({ file, url: URL.createObjectURL(file) });
    } catch {
      setMessage("Não foi possível gerar o PDF. Confira a conexão e tente novamente.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function change(action: () => Promise<unknown>) {
    setReport(undefined);
    setBusy(true);
    setMessage("");
    try {
      await action();
      await refresh();
    } catch {
      setMessage("Não foi possível concluir a operação. Confira as fotos e tente novamente.");
      retry();
    } finally {
      setBusy(false);
      setProgress("");
    }
  }
  return (
    <section className={`panel ${s.photoPanel}`}>
      <h2>Fotos do veículo</h2>
      {service.album && <AlbumLink id={id} service={service} hasPhotos={!!data?.length} />}
      <div className={s.photoActions}>
      <label className={`button ${s.photoUpload}`}>
        <ImagePlus /> Adicionar fotos
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy || !data}
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (!files.length) return;
            void change(async () => {
              const failed: string[] = [];
              for (const [index, file] of files.entries()) {
                setProgress(`Enviando foto ${index + 1} de ${files.length}…`);
                if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
                  failed.push(file.name + " (formato ou tamanho inválido)");
                  continue;
                }
                try {
                  await service.addPhoto(id, file);
                } catch {
                  failed.push(file.name);
                }
              }
              if (failed.length) setMessage("Fotos não enviadas: " + failed.join(", "));
            });
          }} />
      </label>
      {!!data?.length && !report && <button disabled={busy} onClick={generate}><FileDown /> Gerar PDF das fotos</button>}
      </div>
      <small className={s.photoHint}>JPEG, PNG ou WebP · Até 8 MB por foto</small>
      {busy && <p role="status">{progress || "Atualizando fotos…"}</p>}
      {message && <p role="alert">{message}</p>}
      {!!error && <p role="alert">Erro ao carregar fotos. <button onClick={retry}>Tentar novamente</button></p>}
      {report && <div className={s.photoActions}>
        <a className="button" href={report.url} download={report.file.name}>Baixar PDF das fotos</a>
        {navigator.canShare?.({ files: [report.file] }) && <button onClick={async () => {
          try { await navigator.share({ files: [report.file], title }); }
          catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError"))
              setMessage("Use Baixar PDF das fotos para enviar o arquivo.");
          }
        }}>Compartilhar PDF</button>}
      </div>}
      {!!data?.length && <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
        if (!busy && over && active.id !== over.id)
          void change(() => service.reorderPhotos(id, arrayMove(data, Number(active.id), Number(over.id))));
      }}>
        <SortableContext items={data.map((_, i) => i)} strategy={rectSortingStrategy}>
          <div className={s.photoGallery}>
            {data.map((url, i) => <PhotoTile key={url + i} index={i} url={url} busy={busy} movable={data.length > 1}
              remove={() => { if (window.confirm("Excluir esta foto?")) void change(() => service.removePhoto(id, url)); }} />)}
          </div>
        </SortableContext>
      </DndContext>}
    </section>
  );
}
