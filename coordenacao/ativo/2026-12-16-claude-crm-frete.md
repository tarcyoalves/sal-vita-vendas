# Tabela de frete do Vita Zap (CRM: servidor + tela admin)

- **Agente:** claude
- **Início:** 2026-12-16
- **Fim:** <preencha ao concluir>
- **Status:** em andamento
- **Branch:** `claude/crm-frete` (sem push em main, sem PR)

## Objetivo

Guardar no CRM a tabela de frete (prazos, adicionais, embalagens) em `app_settings` chave `vitazap.frete`,
expor `zapFrete.obter` / `zapFrete.salvar` e uma tela admin com simulador. Nenhum valor de negócio no código.

## Arquivos e áreas que vou tocar

- `shared/zapFrete.ts` (zod + calcularFrete, usado por servidor e tela)
- `server/lib/zapFrete.ts`, `server/routers/zapFrete.ts`, `server/routers/index.ts`
- `client/src/pages/FreteVitaZap.tsx`, `client/src/App.tsx`, `client/src/components/AppShell.tsx`
- `tests/zap-frete.test.ts`, `api/bundle.js`

**Não vou tocar em:** extensão Vita Zap, schema/migrate (sem tabela nova).

## Progresso

- [ ] servidor
- [ ] tela
- [ ] testes e portões
