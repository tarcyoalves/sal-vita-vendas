# Buscador de Clientes: correções de servidor da auditoria

- **Agente:** claude
- **Início:** 2026-11-28
- **Fim:** 2026-11-28
- **Status:** parcial (itens não feitos listados abaixo)
- **Branch:** worktree `agent-a1a3fd6a2d0b62005`, publicado em `main`

## Objetivo

Corrigir os achados de servidor da auditoria do Buscador (rota /radar-cargas).

## Arquivos e áreas tocados

- `server/routers/prospectingRadar.ts`; `server/lib/radar/` (`crmMatch.ts` novo, `clientesAtivos.ts`, `convertInsert.ts`, `discardGuard.ts`, `geo.ts`, `messageDraft.ts`)
- `shared/radar.ts`; `client/src/components/radar/` (`DiscardDialog.tsx`, `RestoreButton.tsx` novo, `LeadCard.tsx` só para trocar o botão Restaurar); `client/src/pages/RadarCargas.tsx` (só o aviso de corte)
- `tests/radar-buscador-servidor.test.ts`, `tests/radar-buscador-fiacao.test.ts`, `tests/lote4a-pure.test.ts`; `api/bundle.js`

Não toquei em `CarteiraList.tsx`, `fmtTel`, importador da Receita, schema (sem migração).

## Resultado

- B1: telefone compartilhado (`compartilhadoPor >= 4`) não casa com tarefa, exclusão, cliente ativo nem dá CONFLICT; o CNPJ casa sempre.
- B2: aviso de corte na tela agora aparece com `truncated && !hasMore`.
- B3: `ORDER BY` da busca desempata por CNPJ.
- B6: tarefa `cancelled` não bloqueia o lead (busca, convert, INSERT condicional) e sai da carteira se nunca foi convertida.
- B8: conversão só herda data/contagem de contato do próprio atendente (contagem = eventos dele).
- B9: clique do mesmo atendente na mesma empresa em menos de 10 min é ignorado (não soma, não troca canal, não entra no histórico).
- B12: `clients` com status `active` entram no cliente ativo, por telefone próprio.
- B13: trava de IA casa por palavra inteira para "cura"/"puro" (e início de palavra para os demais).
- S1: atendente pode descartar com "pediu para não ser contatado"; restore desse motivo só admin e com `confirmNaoContatar`; UI com confirmação (`RestoreButton`).
- S6: `convert` recusa cliente ativo para quem não é staff.
- S4: teto de 30 "Varrer agora" pendentes por atendente (conta `radar_enrichment`, sem infraestrutura nova).
- B7: `normalizeName` trata hífen/apóstrofo/ponto como espaço.
- Carteira: `ORDER BY id DESC` + `limit(20000)` em cada fonte e campo novo `dbTruncated?: boolean` em `RadarCarteiraResult`.

## Verificado

- `npm run check` 0 erros; `npm test` 157 arquivos, 2478 testes passando; `npm run build:api` regenerado.

## Não verificado / pendente

- Nada foi rodado contra banco real (router depende de banco; só testes puros e de fiação por texto do código-fonte).
- B5 (celular sem o 9): não feito. Mexe em `phoneOptions.ts` (cliente) e no casamento de telefone de 10 vs 11 dígitos; o comportamento do WhatsApp não foi confirmado.
- S2 (CPF na razão social de MEI) e S3: não feitos (importador; decisão do dono).
- Cliente da carteira (`CarteiraList.tsx`) deve mostrar aviso quando `dbTruncated` vier `true` (outro agente).
- S4 conta pedidos pendentes por usuário; o limitador por minuto continua em memória por instância.

## Armadilhas encontradas

- `tasks.status` cancelado não é o mesmo que tarefa excluída (essa some e vai para `task_deletion_logs`).
- Convertida e depois cancelada continua cliente ativo (`convertedAt` vale por si).
- O restore de `nao_contatar` não desfaz a supressão do e-mail, de propósito.
