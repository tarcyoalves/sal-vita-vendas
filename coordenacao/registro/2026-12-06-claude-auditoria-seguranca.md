# Auditoria de segurança somente leitura + patches propostos (branch separada)

- **Agente:** claude
- **Início:** 2026-12-06
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/auditoria-seguranca-2026-12` (NUNCA main, sem PR, sem deploy)

## Objetivo

Auditoria de segurança do CRM Lembretes e da loja Premium pedida pelo dono. O relatório fica fora do repositório.
Aqui entram só correções pequenas e de baixo risco, propostas nesta branch para o dono decidir se vai para `main`.

## Arquivos e áreas que vou tocar

- `server/lib/apiSemCache.ts` (novo) e a linha que o liga em `api/index.ts`; `api/bundle.js` (regenerado)
- `shared/csvSeguro.ts` (novo) e os 4 exports CSV de `client/src/pages/AdminDashboard.tsx`,
  `client/src/pages/EmailMarketing.tsx`, `client/src/components/faturamento/BillingReport.tsx`
- `package.json` / `package-lock.json` (só `dompurify`)
- `tests/` (testes novos, um por achado)

**Não vou tocar em:** `main`, a loja Premium (fora o cabeçalho de cache da API), `extensoes/vita-zap`, schema do banco.

## Progresso

- [x] Leitura do código e do histórico
- [ ] Patches com teste


## Aplicado em main (06/12/2026)
O dono autorizou aplicar as correções de baixo risco: no-store na API, CSV sem fórmula, dompurify 3.5.1 e secret-scan no portão. Demais achados seguem só no relatório.
