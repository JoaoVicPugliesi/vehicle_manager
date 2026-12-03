import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { App } from "../app/App";
import { ServiceContext } from "../app/context";
import { MockVehicleService } from "../services/mock";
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
afterEach(cleanup);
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
  for (const [id, value] of Object.entries({ plate: "NEW1234", year: "2025" }))
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  fireEvent.click(screen.getByText("Salvar alterações"));
  await screen.findByText("Informações atualizadas com sucesso.");
  expect(update).toHaveBeenCalledWith(expect.any(String), {
    plate: "NEW1234",
    year: 2025,
  });
  expect(screen.getByText("NEW1234")).toBeTruthy();
});

it("keeps unsaved edits after a failed save or cancelled navigation", async () => {
  const service = new MockVehicleService();
  vi.spyOn(service,"update").mockRejectedValueOnce(new Error());
  const confirm = vi.spyOn(window,"confirm").mockReturnValue(false);
  try {
    open("/vehicles/demo-1",service);
    fireEvent.click(await screen.findByText("Editar"));
    const name = document.getElementById("name") as HTMLInputElement;
    fireEvent.change(name,{target:{value:"Revisado"}});
    fireEvent.click(screen.getByText("Salvar alterações"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("← Voltar ao estoque"));
    expect(confirm).toHaveBeenCalled();
    expect(name.value).toBe("Revisado");
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText("Cancelar"));
    await screen.findByText("Editar");
    expect((await service.get("demo-1")).name).toBe("Kicks Advance");
  } finally { confirm.mockRestore(); }
});
