# Vehicle Manager · Alencar Motors

Frontend independente em React, TypeScript e Vite. Execute os comandos a partir de `web/`, com Node.js 22.12+ e npm.

```sh
npm ci
npm run dev
```

Abra o endereço exibido pelo Vite. O arquivo `.env` incluído seleciona explicitamente o modo demonstração. Para alterar a configuração local, copie `.env.example` para `.env.local`, edite os valores e reinicie o Vite.

| Verificação | Comando |
| --- | --- |
| Tipagem estrita | `npm run typecheck` |
| Testes de lógica, serviços e navegação | `npm run test` |
| Build de produção em `dist/` | `npm run build` |

## Demonstração

`VITE_USE_MOCK_API=true` ativa o adaptador local e o indicador “Modo demonstração”. Os cinco veículos iniciais são fictícios. O adaptador usa a chave `alencar-motors.vehicle-manager.demo.v1` no localStorage da origem atual. Os exemplos são inseridos somente quando a chave está ausente. Excluir o último veículo mantém o estoque vazio. O mock simula identificadores, datas automáticas, conflito de placa ativa e rejeição de retirada repetida. O backend poderá aplicar regras diferentes.

## Integração HTTP proposta

Defina `VITE_USE_MOCK_API=false` e `VITE_API_BASE_URL=http://localhost:3000` (ou a base HTTP/HTTPS da API). Uma falha aparece na interface e permite nova tentativa. Todas as variáveis `VITE_` são públicas e incorporadas ao build. Mantenha credenciais fora dessas variáveis.

| Operação | Método e caminho relativos à base | Corpo de sucesso |
| --- | --- | --- |
| Listar estoque completo e histórico | GET /vehicles | Array de veículos, sem paginação nem envelope |
| Consultar registro | GET /vehicles/:id | Um veículo |
| Cadastrar | POST /vehicles | Veículo persistido |
| Registrar saída | PATCH /vehicles/:id/departure | Opcional, ignorado |
| Excluir | DELETE /vehicles/:id | Opcional, ignorado |

O POST exige nome, marca e cor. Placa, ano e descrição são opcionais. A API retorna `null` para placa ou ano ausente. A edição envia somente os campos alterados para `PATCH /vehicles/:id`. A placa vai em maiúsculas, sem espaços nem hífens. Uma descrição ausente no formulário é enviada como string vazia. O registro retornado acrescenta `id: string` estável e único, `arrival: string` e `departure: string | null`. O identificador é uma proposta para a API. A API atribui o identificador, a entrada e a saída inicial nula. A retirada envia um PATCH sem corpo. A API atribui a data de saída. Somente `departure === null` indica estoque ativo.

O adaptador interpreta 400 e 422 como dados inválidos, 404 como registro ausente e 409 como conflito. No cadastro, 409 é interpretado como conflito de placa. Falhas de rede e demais erros do servidor têm mensagens em português. O tratamento independe do formato do corpo de erro. Ajuste caminhos, decodificação e mapeamento de erros em `src/services/http.ts` quando o contrato real estiver disponível. A API deverá permitir a origem do frontend quando hospedada em outra origem. O servidor de arquivos estáticos deverá encaminhar rotas de navegação para `index.html`.

## Datas e apresentação

Datas simples (YYYY-MM-DD) representam o dia civil informado. Timestamps ISO com fuso são exibidos no fuso local do navegador, em DD/MM/AAAA. A permanência compara os dias do calendário, ignorando as horas e mudanças no horário de verão. Entrada e saída no mesmo dia contam como zero. O cálculo usa a data de hoje para veículos ativos e a data de saída para os demais.

O painel filtra localmente os resultados e mantém a busca, os filtros, a ordenação e a aba móvel na URL. Os totais usam a lista completa. As páginas de detalhes consultam diretamente o serviço pelo identificador.
