# Premium: e-mail da Receita com travas (caminho 1)

- **Agente:** claude
- **Início:** 2026-11-29 BRT
- **Fim:** —
- **Status:** pronto no branch, aguardando autorização do dono para publicar
- **Branch:** `claude/premium-email-receita`

## Objetivo

Aceitar o e-mail do cadastro da Receita na prospecção do Premium só quando uma única empresa o usa na
base inteira da Receita das UFs, sem cara de contador, pessoa ou webmail (decisão do dono, 29/11/2026).

## Arquivos e áreas que vou tocar

- `scripts/radar/import-receita.ts`, `server/lib/radar/{receitaParse,premiumImport,premiumCandidatos}.ts`
- `server/lib/sales/{elegibilidade,operacoesPuro,ponte}.ts`, `client/src/pages/admin/sales/motivos.ts`
- `server/db/schema.ts` + `salesMigrate.ts` (tabela `sales_radar_email_receita`, banco da Loja)
- testes, docs do Sales AI e do importador, `api/bundle.js`

**Não vou tocar em:** perfil cargas, banco do CRM, envio.
