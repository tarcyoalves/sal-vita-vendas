# Premium: webmail da Receita com o nome da empresa

- **Agente:** claude
- **Início:** 2026-11-29 BRT
- **Fim:** —
- **Status:** pronto no branch, aguardando autorização do dono para publicar
- **Branch:** `claude/premium-webmail-nome`

## Objetivo

Aceitar Gmail/Hotmail do cadastro da Receita (já conferido como `receita_unica`) quando o endereço traz
uma palavra própria do nome da empresa; nome de pessoa, termo genérico e razão social de MEI não contam.

## Arquivos e áreas que vou tocar

- novo `server/lib/sales/nomeEmpresaEmail.ts`; `server/lib/sales/{elegibilidade,operacoesPuro,consultas,ponte}.ts`
- `scripts/radar/import-receita.ts` (resumo do dry-run), testes, `docs/SALES-AI.md`, `scripts/radar/README.md`, `api/bundle.js`

**Não vou tocar em:** banco (sem migração), importação gravada, envio.
