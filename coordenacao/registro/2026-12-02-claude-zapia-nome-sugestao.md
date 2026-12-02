# zapIa.sugerirResposta: nome só com telefone não vira "número"

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído
- **Branch:** `claude/zap-ia-resposta-nome` (worktree), publicada em `main`

## Objetivo
Correção pequena no que acabei de publicar (4fc2d5a): contato salvo só com o telefone tinha o nome mascarado para "[número]" e depois reduzido
a "número", que ia ao prompt como primeiro nome. Passa a ir sem nome.

## Arquivos e áreas que vou tocar
- `server/lib/zapIaResposta.ts` (só o cálculo do primeiro nome)
- `tests/zap-ia-resposta.test.ts` (um caso)

**Não vou tocar em:** o resto do servidor, `client/`, extensão.

## Resultado
Nome do contato que traz número, `@` ou `+` vai ao prompt como "(sem nome)". Nome normal: só o primeiro nome, como antes.

## Commits
Ver `git log` de `origin/main` ("fix(zap): send no name when the contact is saved only with a phone").

## Verificado
`npm run check` 0 erros; `npm test` passando (inclui 2 casos novos em `tests/zap-ia-resposta.test.ts`); `build:api` ok.

## Não verificado / pendente
Nada além do já listado em `2026-12-02-claude-zapia-sugerir-resposta.md`.

## Armadilhas encontradas
Mascarar antes de reduzir ao primeiro nome transforma "[número]" em "número" (só letras sobram). Decidir pelo nome CRU e só então sanear.
