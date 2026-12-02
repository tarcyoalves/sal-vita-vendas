# Vita Zap 0.7.75 (servidor): situação dos lembretes e triagem de conversa com IA

- **Agente:** claude
- **Início:** 2026-12-02
- **Status:** concluído
- **Branch:** `claude/zap-triagem` (worktree separada; publica em `main` com `git push origin HEAD:main`)

## Objetivo
Dar à "Triagem" da extensão Vita Zap (depois da varredura): (1) `zapCrm.situacaoLembretes`, uma consulta só com os lembretes FUTUROS e VENCIDOS dos
leads do próprio atendente; (2) `zapIa.triarConversa`, classificação de UMA conversa sob pedido (mesmas proteções da `sugerirResposta`).
Só aditivo: `agendamentosFuturos` e os demais procedimentos não mudam (extensão já instalada continua funcionando).

## Arquivos e áreas que vou tocar
- `server/routers/zapCrm.ts`, `server/lib/zapAgendamentos.ts` (só acrescentar)
- `server/routers/zapIa.ts`, `server/lib/zapIaTriagem.ts` (novo)
- `tests/zap-crm.test.ts`, `tests/zap-ia-triagem.test.ts` (novo), `api/bundle.js`, `ESTADO-DO-PROJETO.md`

**Não vou tocar em:** schema/migrações, `tasks.ts`, `client/`, `extensoes/`.

## Progresso
- [x] código + testes + bundle
- [x] publicado em main

## Resultado
`zapCrm.situacaoLembretes` e `zapIa.triarConversa` (ver ESTADO 12b). Só aditivo.

## Verificado
`npm run check` 0 erros; `npm test` 164 arquivos / 2618 testes; `npm run build:api` ok (api/bundle.js commitado).

## Não verificado / pendente
Consulta no Neon real; IA real.

## Armadilhas encontradas
`avaliarReativacao` não serve para triagem (rebaixa para "delicado" toda conversa em que o cliente falou por último). `agendamentosFuturos` usa `userTaskFilter` (admin vê tudo); a nova usa `meusLeadsFilter`.
