# Radar Premium no banco da Loja

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** —
- **Status:** em andamento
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
