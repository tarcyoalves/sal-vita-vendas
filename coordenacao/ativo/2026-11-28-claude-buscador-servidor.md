# Buscador de Clientes: correções de servidor da auditoria

- **Agente:** claude
- **Início:** 2026-11-28
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** worktree `agent-a1a3fd6a2d0b62005`, publica em `main`

## Objetivo

Corrigir os achados de servidor da auditoria do Buscador (rota /radar-cargas): telefone compartilhado
(B1), ordenação estável (B3), tarefa cancelada (B6), herança de contato (B8), dedupe de clique (B9),
clientes ativos (B12), trava de IA por palavra inteira (B13), descarte "nao_contatar" para atendente (S1),
convert x cliente ativo (S6), teto de fila (S4), flag de corte da carteira, aviso de corte na tela (B2),
B5/B7 se seguros.

## Arquivos e áreas que vou tocar

- `server/routers/prospectingRadar.ts`, `server/lib/radar/*` (convertInsert, discardGuard, messageDraft, leads, portfolio, geo)
- `shared/radar.ts`, `shared/phone.ts` (se preciso)
- `client/src/components/radar/DiscardDialog.tsx`, restore (UI), `client/src/pages/RadarCargas.tsx` (só o aviso de corte)
- `tests/radar-*.test.ts`, `api/bundle.js`

**Não vou tocar em:** `CarteiraList.tsx`, `fmtTel`, importador da Receita (S2), S3, `shared/radarPremium.ts`.

## Progresso

- [ ] correções + testes
