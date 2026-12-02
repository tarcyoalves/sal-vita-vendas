# zapIa.sugerirResposta: nome só com telefone não vira "número"

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** `claude/zap-ia-resposta-nome` (worktree), publicada em `main`

## Objetivo
Correção pequena no que acabei de publicar (4fc2d5a): contato salvo só com o telefone tinha o nome mascarado para "[número]" e depois reduzido
a "número", que ia ao prompt como primeiro nome. Passa a ir sem nome.

## Arquivos e áreas que vou tocar
- `server/lib/zapIaResposta.ts` (só o cálculo do primeiro nome)
- `tests/zap-ia-resposta.test.ts` (um caso)

**Não vou tocar em:** o resto do servidor, `client/`, extensão.
