# Premium: e-mail da Receita com travas (caminho 1)

- **Agente:** claude
- **Início:** 2026-11-29 BRT
- **Fim:** 2026-11-29 BRT
- **Status:** concluído (publicado com autorização do dono)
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

## Resultado

- Commit `ec53dcd`, merge em `main`. Fonte nova `receita_unica` (contagem 1 na base inteira das UFs,
  e-mail e release batendo); `receita` continua recusada. Motivo novo `email_de_contador`. Tabela
  `sales_radar_email_receita` no banco da Loja. Regra do arquivo filtrado `premium@3`.

## Verificado

- `npm run check`; vitest 159 arquivos / 2512 testes. Postgres local: simulação e gravação com 4 empresas
  de exemplo; só a de e-mail limpo saiu elegível (compartilhado, webmail e contador recusados).

## Não verificado

- Números reais: o Hermes precisa refazer a simulação de novembro (o arquivo `premium@2` é recusado) e regravar.
