import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { App } from "../app/App";
import { ServiceContext } from "../app/context";
import { MockVehicleService } from "../services/mock";
import { ServiceError } from "../services/service";
import * as csv from "../csv";
function open(path = "/", service = new MockVehicleService()) {
  render(
    <ServiceContext.Provider value={service}>
      <RouterProvider
        router={createMemoryRouter([{ path: "*", element: <App /> }], {
          initialEntries: [path],
        })}
      />
    </ServiceContext.Provider>,
  );
}
beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const dragName = "Arrastar Nissan Kicks Advance";
const stockColumn = () => within(document.getElementById("stock")!);
const historyColumn = () => within(document.getElementById("history")!);

it("generates a PDF and keeps a download link available", async () => {
  const createObjectURL = vi.fn(() => "blob:inventory-report");
  class TestURL extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = vi.fn();
  }
  vi.stubGlobal("URL", TestURL);
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  open();
  await screen.findByText("Nissan Kicks Advance");
  fireEvent.click(screen.getByRole("button", { name: "Exportar relatório" }));
  fireEvent.click(screen.getByRole("button", { name: "Baixar PDF" }));
  const link = await screen.findByRole("link", { name: "Baixar novamente" }, { timeout: 5000 });
  expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: "application/pdf" }));
  expect(link.getAttribute("download")).toBe("estoque.pdf");
  expect(link.getAttribute("href")).toBe("blob:inventory-report");
  expect(click).toHaveBeenCalled();
});

it("exports only vehicles matching the report filters, independently of selected columns", async () => {
  const service = new MockVehicleService();
  await service.update("demo-1", { is_posted: true, is_photographed: true });
  const download = vi.spyOn(csv, "download").mockImplementation(() => {});
  open("/?is_posted=true", service);
  await screen.findByText("Nissan Kicks Advance");
  fireEvent.click(screen.getByRole("button", { name: "Exportar relatório" }));
  const report = within(screen.getByRole("dialog"));
  fireEvent.change(report.getByRole("combobox", { name: "Publicação" }), { target: { value: "false" } });
  fireEvent.change(report.getByRole("combobox", { name: "Cadastro" }), { target: { value: "incomplete" } });
  fireEvent.click(report.getByRole("checkbox", { name: "Publicado" }));
  fireEvent.click(report.getByRole("button", { name: "Baixar CSV" }));
  const contents = download.mock.calls[0][1];
  expect(contents.split("\r\n")).toHaveLength(5);
  expect(contents).toContain("Corolla XEi");
  expect(contents).not.toContain("Kicks Advance");
  expect(contents).not.toContain('"Publicado"');
});

it("saves the photography status and updates the inventory icon", async () => {
  const service = new MockVehicleService();
  open("/vehicles/demo-1", service);
  fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Veículo fotografado" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await screen.findByText("Fotografado");
  expect((await service.get("demo-1")).is_photographed).toBe(true);

  fireEvent.click(screen.getByRole("link", { name: /Voltar ao estoque/ }));
  const card = await screen.findByRole("link", { name: /Nissan Kicks Advance/ });
  expect(within(card).getByRole("img", { name: "Fotografado" })).toBeTruthy();
  expect(screen.getAllByRole("img", { name: "Foto pendente" })).toHaveLength(4);
});

it("filters by partial plate alongside the stock filters and clears the search", async () => {
  open();
  const plateSearch = await screen.findByRole("searchbox", { name: "Buscar por placa" });
  fireEvent.change(plateSearch, { target: { value: "lp-2a" } });
  expect(screen.getByText("Nissan Kicks Advance")).toBeTruthy();
  expect(screen.queryByText("Honda Civic Touring")).toBeNull();

  fireEvent.change(screen.getByRole("combobox", { name: "Marca" }), {
    target: { value: "honda" },
  });
  expect(screen.getByText("Nenhum veículo corresponde aos filtros selecionados.")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect((plateSearch as HTMLInputElement).value).toBe("");
  expect(screen.getByText("Honda Civic Touring")).toBeTruthy();
});

const pickup = async () => {
  const handle = await screen.findByRole("button", { name: dragName });
  handle.focus();
  fireEvent.keyDown(handle, { code: "Space" });
  await waitFor(() => expect(screen.getByText("Arraste até aqui para retirar")).toBeTruthy());
  // The keyboard sensor installs its document listener after pickup.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return handle;
};
async function keyboardDrop() {
  const handle = await pickup();
  fireEvent.keyDown(handle, { code: "ArrowRight" });
  await waitFor(() => expect(screen.getAllByText("Solte para retirar do estoque").length).toBeGreaterThan(0));
  fireEvent.keyDown(handle, { code: "Space" });
  return screen.findByRole("dialog", { name: "Retirar veículo do estoque?" });
}

it("makes only active cards draggable and keeps their links independent", async () => {
  open();
  const handle = await screen.findByRole("button", { name: dragName });
  expect(handle.closest("a")).toBeNull();
  fireEvent.click(handle);
  expect(historyColumn().queryAllByRole("button")).toHaveLength(0);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(stockColumn().getByRole("link", { name: /Nissan Kicks/ }));
  expect(await screen.findByRole("heading", { name: "Nissan Kicks Advance" })).toBeTruthy();
});

it("supports keyboard cancellation and a same-column drop without a request", async () => {
  const service = new MockVehicleService();
  const depart = vi.spyOn(service, "depart");
  open("/", service);
  let handle = await pickup();
  fireEvent.keyDown(handle, { code: "Escape" });
  expect(screen.queryByText("Arraste até aqui para retirar")).toBeNull();
  handle = await pickup();
  fireEvent.keyDown(handle, { code: "Space" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(depart).not.toHaveBeenCalled();
});

it("drops into empty history with a mouse, preserves nullable fields and cancels safely", async () => {
  const service = new MockVehicleService();
  const [vehicle] = await service.fetchAll();
  vi.spyOn(service, "fetchAll").mockResolvedValue([{
    ...vehicle, plate: null, year: null,
  }]);
  const depart = vi.spyOn(service, "depart");
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.id === "stock") return new DOMRect(0, 100, 300, 300);
    if (this.id === "history") return new DOMRect(320, 100, 300, 300);
    return new DOMRect(0, 100, 250, 200);
  });
  open("/", service);
  const handle = await screen.findByRole("button", { name: dragName });
  expect(screen.getByText("Nenhum veículo fora do estoque.")).toBeTruthy();
  expect(screen.getByText("Ano não informado")).toBeTruthy();

  function dragTo(x: number, y: number) {
    fireEvent.mouseDown(handle, { button: 0, clientX: 30, clientY: 140 });
    fireEvent.mouseMove(document, { clientX: 40, clientY: 150 });
    fireEvent.mouseMove(document, { clientX: x, clientY: y });
  }
  dragTo(700, 450);
  expect(fireEvent.click(stockColumn().getByRole("link", { name: /Nissan Kicks/ }))).toBe(false);
  expect(screen.getByRole("heading", { name: "Gestão de estoque" })).toBeTruthy();
  fireEvent.mouseUp(document);
  expect(screen.queryByRole("dialog")).toBeNull();
  dragTo(430, 220);
  expect(historyColumn().getByText("Solte para retirar do estoque")).toBeTruthy();
  fireEvent.mouseUp(document);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/Placa pendente/)).toBeTruthy();
  expect(within(dialog).getByText("Vermelho")).toBeTruthy();
  expect(within(dialog).getByText("Em estoque")).toBeTruthy();
  expect(within(dialog).getByText("Fora do estoque")).toBeTruthy();
  expect(depart).not.toHaveBeenCalled();
  // dnd-kit briefly suppresses clicks immediately after releasing a drag.
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  fireEvent.click(within(dialog).getByText("Cancelar"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(stockColumn().getByRole("link", { name: /Nissan Kicks/ })).toBeTruthy();
  expect((await service.get(vehicle.id)).departure).toBeNull();
});

it("prevents duplicate confirmations and refreshes counters, filters, sorting and mock persistence", async () => {
  const service = new MockVehicleService();
  const originalDepart = service.depart.bind(service);
  let finish!: () => void;
  const departed = new Promise<void>((resolve) => { finish = resolve; });
  const depart = vi.spyOn(service, "depart").mockImplementation(async (id) => {
    await departed;
    await originalDepart(id);
  });
  for (const v of await service.fetchAll()) await service.update(v.id, { is_photographed: true, is_posted: true });
  open("/?order=old&completeness=complete", service);
  const dialog = await keyboardDrop();
  const confirm = within(dialog).getByText("Confirmar retirada") as HTMLButtonElement;
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(confirm.disabled).toBe(true);
  expect(depart).toHaveBeenCalledExactlyOnceWith("demo-1");
  expect(stockColumn().getByRole("link", { name: /Nissan Kicks/ })).toBeTruthy();
  finish();
  await screen.findByText("Veículo retirado do estoque.");
  expect(historyColumn().getAllByRole("link").map((link) => link.querySelector("h3")?.textContent))
    .toEqual(["Volkswagen T-Cross Comfortline", "Honda Civic Touring", "Nissan Kicks Advance"]);
  expect(stockColumn().queryByRole("button", { name: dragName })).toBeNull();
  expect((screen.getByLabelText("Cadastro") as HTMLSelectElement).value).toBe("complete");
  expect((screen.getByLabelText("Ordenar por entrada") as HTMLSelectElement).value).toBe("old");
  expect(screen.getAllByRole("strong").slice(0, 3).map((el) => el.textContent)).toEqual(["5", "2", "3"]);
  expect((await new MockVehicleService().get("demo-1")).departure).toBeTruthy();
});

it.each([
  new Error("network"),
  new ServiceError(404, "Veículo não encontrado."),
  new ServiceError(422, "Dados inválidos."),
  new ServiceError(500, "Erro interno."),
])("keeps stock unchanged and allows retry after a departure failure", async (error) => {
  const service = new MockVehicleService();
  const depart = vi.spyOn(service, "depart").mockRejectedValueOnce(error);
  open("/", service);
  const dialog = await keyboardDrop();
  fireEvent.click(within(dialog).getByText("Confirmar retirada"));
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Não foi possível retirar");
  expect((await service.get("demo-1")).departure).toBeNull();
  expect(stockColumn().getByRole("link", { name: /Nissan Kicks/ })).toBeTruthy();
  fireEvent.click(within(dialog).getByText("Confirmar retirada"));
  await screen.findByText("Veículo retirado do estoque.");
  expect(depart).toHaveBeenCalledTimes(2);
});

it("reconciles an already-departed conflict", async () => {
  const service = new MockVehicleService();
  open("/?q=kicks", service);
  const dialog = await keyboardDrop();
  await service.depart("demo-1");
  fireEvent.click(within(dialog).getByText("Confirmar retirada"));
  await screen.findByText("Este veículo já saiu do estoque.");
  expect(historyColumn().getByRole("link", { name: /Nissan Kicks/ })).toBeTruthy();
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("kicks");
});

it("retries only the inventory refresh after an acknowledged departure", async () => {
  const service = new MockVehicleService();
  const depart = vi.spyOn(service, "depart");
  const fetch = vi.spyOn(service, "fetchAll");
  open("/", service);
  const dialog = await keyboardDrop();
  fetch.mockRejectedValueOnce(new Error("network"));
  fireEvent.click(within(dialog).getByText("Confirmar retirada"));
  expect((await within(dialog).findByRole("alert")).textContent).toContain("A retirada foi registrada");
  fireEvent.click(within(dialog).getByText("Confirmar retirada"));
  await screen.findByText("Veículo retirado do estoque.");
  expect(depart).toHaveBeenCalledTimes(1);
});

it("lets a mobile scroll gesture cancel pickup and accepts a deliberate touch drop", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.textContent === "Fora do estoqueArraste até aqui para retirar") {
      return new DOMRect(160, 12, 220, 66);
    }
    return new DOMRect(0, 100, 380, 300);
  });
  open();
  const handle = await screen.findByRole("button", { name: dragName });
  const touch = (clientX: number, clientY: number) => ({
    touches: [{ identifier: 1, target: handle, clientX, clientY }],
  });
  fireEvent.touchStart(handle, touch(335, 210));
  const scroll = new Event("touchmove", { bubbles: true, cancelable: true });
  Object.assign(scroll, touch(335, 180));
  fireEvent(handle, scroll);
  expect(scroll.defaultPrevented).toBe(false);
  expect(screen.queryByText("Arraste até aqui para retirar")).toBeNull();
  fireEvent.touchEnd(handle);

  fireEvent.touchStart(handle, touch(335, 210));
  await screen.findByText("Arraste até aqui para retirar");
  fireEvent.touchMove(handle, touch(260, 45));
  await waitFor(() => expect(screen.getAllByText("Solte para retirar do estoque").length).toBeGreaterThan(0));
  fireEvent.touchEnd(handle);
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(screen.getByRole("tab", { name: /Em estoque/ }).getAttribute("aria-selected")).toBe("true");
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
});
it("keeps failed fetch distinct from empty inventory and supports retry", async () => {
  const service = new MockVehicleService();
  vi.spyOn(service, "fetchAll").mockRejectedValueOnce(new Error());
  open("/", service);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Não foi possível carregar os veículos.",
  );
  expect(screen.queryByText("Nenhum veículo cadastrado.")).toBeNull();
  fireEvent.click(screen.getByText("Tentar novamente"));
  await screen.findByText("Nissan Kicks Advance");
});
it("registers, departs and deletes through confirmed navigation with fresh lists", async () => {
  open("/vehicles/new");
  fireEvent.click(screen.getByText("Cadastrar veículo"));
  await screen.findByText("Selecione uma marca da lista.");
  for (const [id, value] of Object.entries({
    brand: "Fiat",
    name: "Argo",
    plate: "tst-1234",
    year: "2024",
    color: "Prata",
  }))
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  fireEvent.click(screen.getByText("Cadastrar veículo"));
  const card = await screen.findByRole("link", { name: /Fiat Argo/ });
  expect(document.getElementById("stock")?.contains(card)).toBe(true);
  fireEvent.click(card);
  fireEvent.click(await screen.findByText("Retirar do estoque"));
  const first = screen.getByRole("dialog");
  fireEvent.click(within(first).getByText("Cancelar"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("Retirar do estoque"));
  fireEvent.click(screen.getByText("Confirmar retirada"));
  const past = await screen.findByRole("link", { name: /Fiat Argo/ });
  expect(document.getElementById("history")?.contains(past)).toBe(true);
  fireEvent.click(past);
  fireEvent.click(await screen.findByText("Excluir veículo"));
  expect(within(screen.getByRole("dialog")).getByText(/TST1234/)).toBeTruthy();
  fireEvent.click(screen.getByText("Excluir definitivamente"));
  await screen.findByText("Nissan Kicks Advance");
  expect(screen.queryByRole("link", { name: /Fiat Argo/ })).toBeNull();
});
it("preserves filters on return from a detail URL", async () => {
  open("/vehicles/demo-1?q=kicks&order=old");
  fireEvent.click(await screen.findByText("← Voltar ao estoque"));
  await screen.findByText("Nissan Kicks Advance");
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("kicks");
  expect(screen.queryByText("Honda Civic Touring")).toBeNull();
});
it("keeps the record and dialog available after a failed deletion", async () => {
  const service = new MockVehicleService();
  vi.spyOn(service, "delete").mockRejectedValueOnce(new Error());
  open("/vehicles/demo-1", service);
  fireEvent.click(await screen.findByText("Excluir veículo"));
  fireEvent.click(screen.getByText("Excluir definitivamente"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Não foi possível excluir",
  );
  expect(
    screen.getByRole("heading", { name: "Nissan Kicks Advance" }),
  ).toBeTruthy();
  expect(
    (screen.getByText("Excluir definitivamente") as HTMLButtonElement).disabled,
  ).toBe(false);
});

it("registers basic information and completes the record on its details page", async () => {
  const service = new MockVehicleService();
  const update = vi.spyOn(service, "update");
  open("/vehicles/new", service);
  for (const [id, value] of Object.entries({
    brand: "Fiat",
    name: "Uno",
    color: "Prata",
  }))
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  fireEvent.click(screen.getByText("Cadastrar veículo"));
  const card = await screen.findByRole("link", { name: /Fiat Uno/ });
  expect(card.textContent).toContain("Cadastro incompleto");
  fireEvent.change(screen.getByLabelText("Ano"), {
    target: { value: "unknown" },
  });
  fireEvent.change(screen.getByLabelText("Cadastro"), {
    target: { value: "incomplete" },
  });
  expect(screen.queryByText("Nissan Kicks Advance")).toBeNull();
  fireEvent.click(card);
  fireEvent.click(await screen.findByText("Editar"));
  fireEvent.click(screen.getByLabelText("Veículo fotografado"));
  fireEvent.click(screen.getByLabelText("Veículo publicado"));
  for (const [id, value] of Object.entries({ plate: "NEW1234", year: "2025" }))
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  fireEvent.click(screen.getByText("Salvar alterações"));
  await screen.findByText("Informações atualizadas com sucesso.");
  expect(update).toHaveBeenCalledWith(expect.any(String), {
    plate: "NEW1234",
    year: 2025,
    is_photographed: true,
    is_posted: true,
  });
  expect(screen.getByText("NEW1234")).toBeTruthy();
});

it("keeps unsaved edits after a failed save or cancelled navigation", async () => {
  const service = new MockVehicleService();
  vi.spyOn(service, "update").mockRejectedValueOnce(new Error());
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    open("/vehicles/demo-1", service);
    fireEvent.click(await screen.findByText("Editar"));
    const name = document.getElementById("name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Revisado" } });
    fireEvent.click(screen.getByText("Salvar alterações"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("← Voltar ao estoque"));
    expect(confirm).toHaveBeenCalled();
    expect(name.value).toBe("Revisado");
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText("Cancelar"));
    await screen.findByText("Editar");
    expect((await service.get("demo-1")).name).toBe("Kicks Advance");
  } finally {
    confirm.mockRestore();
  }
});

it("uploads, reviews, acknowledges warnings and imports selected rows into the dashboard", async () => {
  sessionStorage.clear();
  const service = new MockVehicleService();
  open("/vehicles/import", service);
  const csv =
    "name,brand,color,plate\nExemplar,Fiat,Azul,\nExemplar,Fiat,Azul,\nBloqueado,Ford,Preto,abc-1d23\nCorrigir,Ford,Verde,erro";
  const file = new File([csv], "teste.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new TextEncoder().encode(csv).buffer,
  });
  fireEvent.change(document.querySelector("input[type=file]")!, {
    target: { files: [file] },
  });
  fireEvent.click(screen.getByText("Revisar registros"));
  await screen.findByText(/Total de registros: 4/);
  expect(
    (screen.getByLabelText("Registro 4") as HTMLInputElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByText("Corrigir registro 5"));
  fireEvent.change(screen.getByLabelText("Placa"), { target: { value: "" } });
  fireEvent.click(screen.getByText("Revalidar correção"));
  await screen.findByText(/Bloqueados: 1/);
  fireEvent.click(screen.getByText("Selecionar elegíveis"));
  const acknowledgments = await screen.findAllByLabelText(
    "Confirmo que é outro veículo",
  );
  acknowledgments.forEach((box) => fireEvent.click(box));
  fireEvent.click(screen.getByText("Importar 3 veículos"));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByText("Confirmar importação"),
  );
  await screen.findByText(/Veículos importados: 3/);
  fireEvent.click(screen.getByText("Voltar ao estoque"));
  await screen.findByText("Ford Corrigir");
  expect(await service.fetchAll()).toHaveLength(8);
});

it("recovers a committed import after the confirmation response is lost",async()=>{
  sessionStorage.clear();
  const service=new MockVehicleService();
  open("/vehicles/import",service);
  const file=new File([""],"retry.csv",{type:"text/csv"});
  Object.defineProperty(file,"arrayBuffer",{value:async()=>new TextEncoder().encode("name,brand,color\nRecuperado,Fiat,Azul").buffer});
  fireEvent.change(document.querySelector("input[type=file]")!,{target:{files:[file]}});
  fireEvent.click(screen.getByText("Revisar registros"));
  fireEvent.click(await screen.findByText("Importar 1 veículos"));
  const commit=service.confirm.bind(service);
  vi.spyOn(service,"confirm").mockImplementationOnce(async request=>{await commit(request);throw new Error("Conexão interrompida.")});
  fireEvent.click(screen.getByText("Confirmar importação"));
  expect((await screen.findByRole("alert")).textContent).toContain("Conexão interrompida");
  cleanup();
  open("/vehicles/import",new MockVehicleService());
  fireEvent.click(screen.getByText("Recuperar resultado ou repetir confirmação"));
  await screen.findByText(/Veículos importados: 1/);
  expect((await service.fetchAll()).filter(v=>v.name==="Recuperado")).toHaveLength(1);
  sessionStorage.clear();
});
