import { useEffect, useState } from "react";
import { Link, Outlet, Route, Routes } from "react-router-dom";
import { CarFront, FlaskConical, X } from "lucide-react";
import { NoticeContext } from "./context";
import { VehicleImport } from "../pages/VehicleImport";
import { Dashboard } from "../pages/Dashboard";
import { CreateVehicle } from "../pages/CreateVehicle";
import { VehicleDetails } from "../pages/VehicleDetails";
import { demo } from "../services/factory";
import s from "./Layout.module.css";
function AppHeader() {
  return (
    <header className={s.header}>
      <div>
        <Link className={s.identity} to="/">
          <span className={s.mark}>
            <CarFront size={24} />
          </span>
          <span>
            <b>Vehicle Manager</b>
            <small>Alencar Motors</small>
          </span>
        </Link>
        {demo && (
          <span className={s.demo}>
            <FlaskConical size={14} />
            Modo demonstração
          </span>
        )}
      </div>
    </header>
  );
}
function Layout() {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(""), 5500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  return (
    <NoticeContext.Provider value={setNotice}>
      <AppHeader />
      <main>
        <Outlet />
      </main>
      <div className={s.notifications} role="status">
        {notice && (
          <div>
            {notice}
            <button aria-label="Fechar aviso" onClick={() => setNotice("")}>
              <X />
            </button>
          </div>
        )}
      </div>
    </NoticeContext.Provider>
  );
}
export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="vehicles/import" element={<VehicleImport />} />
        <Route path="vehicles/new" element={<CreateVehicle />} />
        <Route path="vehicles/:id" element={<VehicleDetails />} />
        <Route
          path="*"
          element={
            <>
              <h1>Página não encontrada.</h1>
              <Link className="button" to="/">
                Voltar ao estoque
              </Link>
            </>
          }
        />
      </Route>
    </Routes>
  );
}
