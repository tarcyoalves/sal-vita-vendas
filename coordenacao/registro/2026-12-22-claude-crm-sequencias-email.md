# Sequências de e-mail do CRM: falha não avança, sem reenvio incerto, CAS

- **Agente:** claude
- **Início:** 2026-12-22
- **Fim:** 2026-12-22
- **Status:** parcial (commit local, sem push)
- **Branch:** `claude/aud-email`

## Arquivos
- `server/email/automations.ts`
- `tests/email-sequence-delivery.test.ts`

## Resultado
- Recusa do provedor: o passo não avança; até 3 tentativas, depois a inscrição é pausada.
- Rede/timeout/gateway ou execução interrompida: envio marcado `uncertain`, inscrição pausada, sem reenvio. Retomar pula o passo.
- Cancelamento/pausa/descadastro concorrente vence (CAS e revalidação antes do envio).
- Sem mudança de schema (o índice único de inscrição já existia).

## Verificado
- `npm run check` sem erros; `npm test` 2957 testes passando.
- Conferência pontual em Postgres 16 local (não versionada).

## Não verificado / pendente
- Produção, banco real e provedores de e-mail. `api/bundle.js` não reconstruído.
- Problemas antigos vistos e não alterados: passo seguinte pode sair antes do prazo; concluir pelo último envio não dispara `sequence_completed` nem o loop.
