import { useCallback, useState } from "react";
import { useLoad } from "../app/context";
import type { VehicleService } from "../services/service";
import s from "../pages/Record.module.css";

export function AlbumLink({ id, service, hasPhotos }: { id: string; service: VehicleService; hasPhotos: boolean }) {
  const load = useLoad(useCallback(() => service.album!(id, "GET"), [id, service]));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function change(action: "POST" | "DELETE") {
    setBusy(true);
    setMessage("");
    try {
      await service.album!(id, action);
      await load.refresh();
    } catch {
      setMessage("Não foi possível atualizar o link. Tente novamente.");
      load.retry();
    } finally { setBusy(false); }
  }
  return <div className={s.photoActions}>
    {load.error ? <button onClick={load.retry}>Recarregar link do álbum</button> : load.data ? <>
      <a className="button" href={"https://wa.me/?text=" + encodeURIComponent(load.data)} target="_blank" rel="noreferrer">Enviar pelo WhatsApp</a>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(load.data!); setMessage("Link copiado."); }
        catch { setMessage(load.data!); }
      }}>Copiar link</button>
      <a href={load.data} target="_blank" rel="noreferrer">Ver álbum</a>
      <button disabled={busy} onClick={() => { if (window.confirm("Desativar o link deste álbum?")) void change("DELETE"); }}>Desativar link</button>
    </> : <button disabled={busy || load.data === undefined || !hasPhotos} onClick={() => change("POST")}>Criar link do álbum</button>}
    {message && <span role="status">{message}</span>}
  </div>;
}
