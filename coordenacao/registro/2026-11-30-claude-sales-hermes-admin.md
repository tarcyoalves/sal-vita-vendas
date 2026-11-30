# Tarefas do executor de vendas no hermes-admin

- **Agente:** claude
- **Início:** 2026-11-30 BRT
- **Fim:** 2026-11-30 BRT
- **Status:** concluído (pedido do dono, a partir do formato lido na VPS pelo Hermes)
- **Branch:** `claude/sales-hermes-admin` (merge em `main`)

## Resultado

- `scripts/sales/hermes-admin/`: tarefas `sales-executor-instalar`, `sales-executor-ativar`,
  `sales-executor-status`, funções comuns (`comum-sales.sh` → `lib-sales.sh`), `instalar-tarefas.sh` e README
  com o comando de gravar os 3 segredos por SSH (read -s, backup com data, só a contagem de caracteres).
- Nenhuma tarefa troca `SALES_DRY_RUN` para 0. Segredos fora do `hermes-admin` (ele roda sem stdin e com log).
- `worker.py` roda como `salesexec` via `systemd-run` com o `EnvironmentFile` do serviço.

## Verificado

- `bash -n` nos 5 scripts; funções de leitura/redação testadas localmente; o comando de segredos testado
  com valores falsos num arquivo temporário (grava 600 com backup; recusa curto e aspas).
- vitest 161 arquivos / 2533 testes (inclui `tests/sales-hermes-admin.test.ts`).

## Não verificado

- Nada rodou na VPS: sem systemd/hermes-admin aqui. `systemd-run --pipe --working-directory` exige systemd 240+
  (Ubuntu 22.04 tem 249). O primeiro `sales-executor-instalar` na VPS é o teste real.
