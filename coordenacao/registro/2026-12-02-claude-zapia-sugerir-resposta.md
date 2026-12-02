# Vita Zap: sugestão de resposta com IA (servidor)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído
- **Branch:** `claude/zap-ia-resposta` (worktree), publicada em `main`

## Objetivo
Procedimento `zapIa.sugerirResposta` (só sugere texto, nunca envia), interruptor do admin
(`zapIa.estadoSugestaoResposta` / `definirSugestaoResposta`, padrão DESLIGADO, guardado em `app_settings`),
máscara de dados pessoais no servidor, trava de termos proibidos já existente e limite diário por usuário.

## Arquivos e áreas que vou tocar
- `server/routers/zapIa.ts` (procedimentos novos no fim do router)
- `server/lib/zapIaResposta.ts` (novo)
- `client/src/pages/AiSettings.tsx` (só um card novo com o interruptor)
- `tests/zap-ia-resposta.test.ts` (novo)
- `api/bundle.js` (regenerado), `ESTADO-DO-PROJETO.md`, `docs/COTAS-E-LIMITES.md` (nota)

**Não vou tocar em:** schema/migração (usa `app_settings`), `server/lib/zapIa.ts` (só importo), `zapFunil`, `client/` fora do card acima.

## Progresso
- [x] servidor + testes
- [x] publicado em main

## Resultado
`zapIa.sugerirResposta` (1–2 sugestões, nunca envia), `estadoSugestaoResposta` e `definirSugestaoResposta` (admin). Interruptor em
`app_settings` (`zap_ia_sugestao_resposta`), padrão desligado, com card em `/ai-settings`. Máscara no servidor, trava de termos proibidos
existente + regras extras, prazo 25 s, 60 pedidos/dia por usuário (memória por instância).

## Commits
Ver `git log` de `origin/main` (commit "feat(zap): AI reply suggestion procedure...").

## Verificado
`npm run check` 0 erros; `npm test` 163 arquivos / 2600 testes passando (inclui `tests/zap-ia-resposta.test.ts`); `npm run build:client` e `build:api` ok.

## Não verificado / pendente
IA real (qualidade, taxa de reprovação pela trava, latência), banco real (leitura/gravação de `app_settings` só com mock), o card em `/ai-settings` não foi visto renderizado no celular, contador entre várias instâncias.

## Armadilhas encontradas
- Não existe `server/lib/aiChain.ts`; a cadeia é `server/lib/llm.ts` (`completeWithFallback`), cujo `timeoutMs` é POR provedor: o prazo total de 25 s é um `Promise.race` em `zapIaResposta.ts`.
- Não há tabela de uso de IA: só uma linha de log com metadados.
- A trava `textoSugeridoSeguro` já recusa "R$", "%" e termos de saúde/aditivo/natural; por isso a sugestão nunca cita preço em reais.
