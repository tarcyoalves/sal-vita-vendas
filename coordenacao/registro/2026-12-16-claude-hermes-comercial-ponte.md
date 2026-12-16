# 2026-12-16 — Claude: ponte Hermes comercial → CRM (F1–F4 + fila de atendentes)

- Rotas `/api/hermes/*` (lead, tarefa, interacao, tags, followups, vendas). Contrato: `docs/CONTRATO-HERMES-COMERCIAL.md`.
- Migração: tabela `hermes_idempotencia` (schema `2026-12-15a`).
- Desligado até existir `HERMES_COMERCIAL_SECRET` na Vercel (sem ele, 503). Kill-switch `HERMES_COMERCIAL_DESLIGADO=1`.
- Fila única aleatória entre `sellers` ativos (decisão do dono 16/12); `HERMES_FILA_ATENDENTES` opcional.
- Follow-up e recompra em simulação até `HERMES_FOLLOWUP_ATIVO=1` / `HERMES_RECOMPRA_CRIAR=1`.
- Push autorizado pelo dono em 16/12/2026.
