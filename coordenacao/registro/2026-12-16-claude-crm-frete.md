# Tabela de frete do Vita Zap (CRM: servidor + tela admin)

- **Agente:** claude
- **Início:** 2026-12-16
- **Fim:** 2026-12-16
- **Status:** parcial (só na branch `claude/crm-frete`; falta revisão e merge em main)
- **Branch:** `claude/crm-frete` (sem push em main, sem PR)

## Objetivo

Guardar no CRM a tabela de frete (prazos, adicionais, embalagens) em `app_settings` chave `vitazap.frete`,
expor `zapFrete.obter` / `zapFrete.salvar` e uma tela admin com simulador. Nenhum valor de negócio no código.

## Arquivos e áreas que vou tocar

- `shared/zapFrete.ts` (zod + calcularFrete, usado por servidor e tela; `server/lib/zapFrete.ts` reexporta)
- `server/lib/zapFrete.ts`, `server/routers/zapFrete.ts`, `server/routers/index.ts`
- `client/src/pages/FreteVitaZap.tsx`, `client/src/App.tsx`, `client/src/components/AppShell.tsx`
- `tests/zap-frete.test.ts`, `api/bundle.js`

**Não vou tocar em:** extensão Vita Zap, schema/migrate (sem tabela nova).

## Progresso

- [x] servidor
- [x] tela
- [x] testes e portões

## Resultado

Nova tela admin/gerente "Tabela de frete do Vita Zap" (`/admin/frete-vitazap`) com simulador, e `zapFrete.obter` (logado) /
`zapFrete.salvar` (staff) gravando JSON em `app_settings` chave `vitazap.frete`. Sem valores de negócio no código.

## Commits

Ver `git log claude/crm-frete`. Não está em `main`.

## Verificado

- `npm run check` 0 erros; `npm test` 180 arquivos / 2927 testes passando (16 novos em `tests/zap-frete.test.ts`)
- `npm run build:client` e `npm run build:api` ok (`api/bundle.js` regenerado)

## Não verificado / pendente

- Tela não foi aberta no navegador; router testado com banco mockado, não contra o Neon.
- Extensão Vita Zap (consumo do `obter`) fica para outra sessão.

## Armadilhas encontradas

- Worktree novo vinha sem `pdfkit`/`dompurify` em `node_modules`: rode `npm install` antes dos portões.
