# Radar Premium no banco da Loja

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** 2026-11-28 BRT
- **Status:** concluído (publicado com autorização do dono)
- **Branch:** `claude/sales-radar-loja` (vai para `main` só com autorização do dono)

## Objetivo

O importador da Receita gravava o perfil Premium no banco do CRM. Passa a gravar só no banco da
Loja (`ORDERS_DATABASE_URL`), e a ponte do Sales AI passa a ler de lá. O perfil `cargas` (Radar de
Cargas) não muda.

## Arquivos e áreas que vou tocar

- `scripts/radar/import-receita.ts`, `server/lib/radar/{premiumImport,premiumCandidatos,cargoScope}.ts`
- `server/db/salesMigrate.ts` (tabela `radar_establishments` no banco da Loja), `tests/schema-version.lock.json`
- `tests/radar-premium.test.ts`, `tests/sales-banco-loja.test.ts`
- Docs: `scripts/radar/README.md`, `scripts/sales/{README.md,auditoria-vps.sh}`, `docs/SALES-AI.md`,
  `docs/HERMES-SKILLS-VENDAS.md`, `docs/CONTRATO-HERMES-VENDAS.md`; `api/bundle.js`

**Não vou tocar em:** Radar de Cargas (tela, roteador, enriquecedor), banco do CRM.

## Resultado

- Commits `cc77276` (código) e `353fa9e` (docs), merge em `main`.
- `--perfil premium` grava só com `ORDERS_DATABASE_URL`, por conexão própria (sem o atalho do
  `ordersDb.ts` para `DATABASE_URL` fora de produção). `--perfil ambos` removido.
- `listarCandidatosPremium` lê do `ordersDb`; `salesMigrate.ts` cria `radar_establishments` no banco da Loja.
- Auditoria da VPS não consulta mais o banco do CRM nem o enriquecedor do Radar de Cargas.

## Verificado

- `npm run check` sem erros; vitest 154 arquivos / 2421 testes; executor Python 83 testes; `bash -n` da auditoria.
- Postgres local: importador grava só no banco da Loja, limpeza apaga quem saiu da base, banco do CRM
  intacto, sem a variável recusa gravar, a ponte lê do banco da Loja.

## Pendente

- O Sales AI ainda lê o banco do CRM a cada envio (descadastros e histórico de campanhas). Próximo
  trabalho: cópia diária para o banco da Loja.
