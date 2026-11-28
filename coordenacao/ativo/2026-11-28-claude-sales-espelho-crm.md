# Sales AI: cópia diária do CRM no banco da Loja

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** —
- **Status:** em andamento
- **Branch:** `claude/sales-espelho-crm` (vai para `main` só com autorização do dono)

## Objetivo

O Sales AI consultava o banco do CRM a cada envio (descadastros e último e-mail de campanha), o que
mantém o Neon do CRM acordado a janela inteira. Passa a usar uma cópia diária no banco da Loja, feita
no ciclo do começo da janela. Cópia com mais de 24 h bloqueia o envio. A tarefa no CRM para o
atendente (`ciclo.ts`, saída CRM) não muda.

## Arquivos e áreas que vou tocar

- `server/lib/sales/consultas.ts`, `server/lib/sales/ciclo.ts`, novo `server/lib/sales/espelhoCrm*.ts`
- `server/db/schema.ts` (tabela `sales_crm_espelho` no fim), `server/db/salesMigrate.ts`, `tests/schema-version.lock.json`
- `tests/sales-espelho-crm.test.ts` (novo), docs do Sales AI, `api/bundle.js`

**Não vou tocar em:** banco do CRM (só leitura, uma vez por dia), executor, envio.
