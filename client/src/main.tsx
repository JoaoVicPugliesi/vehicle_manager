import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { ServiceContext } from "./app/context";
import { App } from "./app/App";
import { createService } from "./services/factory";
import "./styles/global.css";
const root = createRoot(document.getElementById("root")!);
try {
  const service = createService();
  root.render(
    <ServiceContext.Provider value={service}>
      <RouterProvider
        router={createBrowserRouter([{ path: "*", element: <App /> }])}
      />
    </ServiceContext.Provider>,
  );
} catch (error) {
  root.render(
    <main role="alert">
      <h1>Erro de configuração</h1>
      <p>
        {error instanceof Error
          ? error.message
          : "Verifique as configurações da API."}
      </p>
    </main>,
  );
}
