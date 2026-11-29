# Premium: webmail da Receita com o nome da empresa

- **Agente:** claude
- **Início:** 2026-11-29 BRT
- **Fim:** 2026-11-29 BRT
- **Status:** concluído (publicado com autorização do dono)
- **Branch:** `claude/premium-webmail-nome`

## Objetivo

Aceitar Gmail/Hotmail do cadastro da Receita (já conferido como `receita_unica`) quando o endereço traz
uma palavra própria do nome da empresa; nome de pessoa, termo genérico e razão social de MEI não contam.

## Arquivos e áreas que vou tocar

- novo `server/lib/sales/nomeEmpresaEmail.ts`; `server/lib/sales/{elegibilidade,operacoesPuro,consultas,ponte}.ts`
- `scripts/radar/import-receita.ts` (resumo do dry-run), testes, `docs/SALES-AI.md`, `scripts/radar/README.md`, `api/bundle.js`

**Não vou tocar em:** banco (sem migração), importação gravada, envio.

## Resultado

- Commit `4b69dcf`, merge em `main`. `emailTemNomeDaEmpresa` (nomeEmpresaEmail.ts): palavra própria do nome
  fantasia ou da razão social no endereço; nomes/sobrenomes comuns, termos genéricos e razão social de MEI
  (CPF no fim) não contam. Vale só para `receita_unica`. Versão `eleg-2026-11-29b`. Sem migração.

## Verificado

- `npm run check`; vitest 160 arquivos / 2524 testes. Postgres local: webmail com o nome da empresa elegível;
  contador e compartilhado continuam recusados.

## Não verificado

- Número real: o Hermes precisa rodar a simulação a partir do arquivo filtrado de novembro.
