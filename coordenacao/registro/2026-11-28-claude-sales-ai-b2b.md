# Sal Vita Sales AI — ecossistema de vendas B2B (caixa de 10 kg)

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** 2026-11-28 BRT
- **Status:** concluído (publicado)
- **Branch:** `claude/sales-ai-b2b` (fast-forward em `main` com autorização do dono)

## Objetivo

Construir o ecossistema descrito no projeto V3.1 (documento do dono, fora do repositório):
base de empresas Premium no Radar, página `/atacado` voltada à caixa de 10 kg, vendedor
virtual no site, máquina de estados das jornadas, contrato com o Hermes e painel
"Vendas B2B" no admin da loja. Envio de e-mail comercial fica DESLIGADO (modo `DRY_RUN`,
canal desativado) até o dono escolher a caixa de envio.

## Arquivos e áreas que vou tocar

Arquivos novos (feature nova em arquivo novo):
- `shared/sales*.ts`, `server/lib/sales/**`, `server/db/salesMigrate.ts`
- `server/salesRoutes.ts` (rotas `/api/sales/*` do Hermes)
- `server/routers/sales.ts`, `server/routers/salesAgent.ts`, `server/routers/salesPublic.ts`
- `client/src/components/sales/**`, `client/src/pages/admin/sales/**`
- `shared/radarPremium.ts`, `scripts/sales/**`, `docs/CONTRATO-HERMES-VENDAS.md`, `docs/HERMES-SKILLS-VENDAS.md`
- `tests/sales-*.test.ts`

Arquivos existentes, só acréscimos:
- `server/db/schema.ts` (tabelas `sales_*` no fim), `scripts/schema-lock.mjs`, `tests/schema-version.lock.json`
- `scripts/migrate-build.ts`, `scripts/migrate-build-plan.ts`
- `api/index.ts` (registrar rotas e a migração da loja), `server/lib/schemasNecessarios.ts`,
  `server/lib/premiumSession.ts`, `server/routers/index.ts`
- `client/src/pages/Atacado.tsx`, `client/src/pages/SalVitaAdmin.tsx`
- `scripts/radar/import-receita.ts`, `server/lib/radar/*` (só para incluir o perfil Premium)

**Não vou tocar em:** checkout e pagamento, webhooks, robô SMBI, crédito, faturamento,
e-mail marketing existente, carrinho abandonado (o árbitro entra atrás de interruptor desligado).

## Progresso

- [x] Alicerce: tabelas, migração, contratos e regras puras
- [x] API do Hermes, ciclo, ponte Radar → prospecção, relatórios
- [x] Vendedor virtual
- [x] Painel "Vendas B2B"
- [x] Segmentos Premium no Radar (público ampliado: suplementos, minimercados, açougues…)
- [x] `/atacado` da caixa de 10 kg
- [x] Lado do Hermes: contrato, skills, auditoria da VPS, executor
- [x] Revisão independente + correções (16 achados)
- [x] Publicar em `main` (commit 9594cf1, autorizado pelo dono)

## Resultado

- Publicado em produção no commit `9594cf1`. Antes, a pedido do dono:
  - `salesMigrate.ts` e `b2bMigrate.ts` usam SÓ `ORDERS_DATABASE_URL`; sem ela a migração falha
    (nunca cai no banco do CRM). Teste: `tests/sales-banco-loja.test.ts`.
  - Executor: padrão `SALES_JANELA=08:00-11:00,14:00-17:00` e `SALES_CYCLE_SECONDS=900`, mínimo 600.
    O painel marca "Atrasado" após 35 min sem sinal dentro da janela.
- Portões: `npm run check` sem erros; vitest 154 arquivos / 2417 testes; executor Python 83 testes;
  build do site e da API ok. Build de produção: `[b2b-migrate] 18/18 ok`, `[sales-migrate] 38/38 ok`.

## Verificado em produção

- Deploy READY; `/atacado` e `/sal-vita-vendas` respondem 200, `/atacado` sem erro de página,
  botão "Fale com a Sal Vita" visível.
- `GET /api/sales/modo` → 503 "escopo desativado" (esperado: segredos do Hermes ainda não existem).
- Sem erros de runtime nos 30 min após o deploy.

## Não verificado / pendente

- Nada foi enviado: modo `DRY_RUN`, canal desligado, agente desligado.
- Segredos `SALES_HERMES_SECRET_*` na Vercel, executor na VPS e caixa de e-mail de prospecção ficam
  com o dono e o Hermes (roteiro entregue ao dono, fora do repositório).
- Pré-existente, não corrigido: `suppressEmailGlobal` grava `crm.suppression_list`, que não existe
  no banco do CRM (falha silenciosa, caminho secundário).

Mapa técnico em `docs/SALES-AI.md`.
