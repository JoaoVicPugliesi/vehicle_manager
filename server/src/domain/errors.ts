const messages = {
  INVALID_REQUEST: "Os dados enviados são inválidos.",
  INVALID_VEHICLE_ID: "Identificador de veículo inválido.",
  INVALID_PLATE: "Placa inválida.",
  INVALID_FILTERS: "Filtros inválidos.",
  VEHICLE_NOT_FOUND: "Veículo não encontrado.",
  VEHICLE_ALREADY_IN_STOCK: "Já existe um veículo em estoque com esta placa.",
  VEHICLE_ALREADY_DEPARTED: "Este veículo já saiu do estoque.",
  DATABASE_UNAVAILABLE: "Banco de dados temporariamente indisponível.",
  INTERNAL_SERVER_ERROR: "Falha interna no servidor.",
};
export class VehicleError extends Error {
  readonly code: keyof typeof messages;
  constructor(code: keyof typeof messages) {
    super(messages[code]);
    this.code = code;
  }
}
