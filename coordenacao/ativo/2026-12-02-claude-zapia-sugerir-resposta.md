# Vita Zap: sugestão de resposta com IA (servidor)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** `claude/zap-ia-resposta` (worktree), publicada em `main`

## Objetivo
Procedimento `zapIa.sugerirResposta` (só sugere texto, nunca envia), interruptor do admin
(`zapIa.estadoSugestaoResposta` / `definirSugestaoResposta`, padrão DESLIGADO, guardado em `app_settings`),
máscara de dados pessoais no servidor, trava de termos proibidos já existente e limite diário por usuário.

## Arquivos e áreas que vou tocar
- `server/routers/zapIa.ts` (procedimentos novos no fim do router)
- `server/lib/zapIaResposta.ts` (novo)
- `tests/zap-ia-resposta.test.ts` (novo)
- `api/bundle.js` (regenerado), `ESTADO-DO-PROJETO.md`, `docs/COTAS-E-LIMITES.md` (nota)

**Não vou tocar em:** schema/migração (usa `app_settings`), `server/lib/zapIa.ts` (só importo), `zapFunil`, `client/`.

## Progresso
- [ ] servidor + testes
- [ ] publicado em main
