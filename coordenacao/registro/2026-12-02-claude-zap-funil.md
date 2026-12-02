# Funil da extensão Vita Zap no CRM (área separada)

- **Agente:** claude
- **Início:** 2026-12-02 BRT
- **Fim:** 2026-12-02 BRT
- **Status:** concluído (código em `main`; só testado com banco mockado, ver "Não verificado")
- **Branch:** worktree `worktree-agent-aa1ed33230bc96a27`, publicada em `main` por `git push origin HEAD:main`

## Objetivo

Guardar no CRM a fase do funil (novo, orcamento, negociando, fechado, perdido) de cada contato do WhatsApp, em área
separada: sem tocar em `tasks`, sem ligar a lead/tarefa/pedido/SMBI, sem valor nem toneladas.

## Arquivos

- `server/lib/zapFunil.ts` (lógica pura + zod), `server/routers/zapFunil.ts`, registro em `server/routers/index.ts`
- `server/db/schema.ts` + `server/db/migrate.ts` (`zap_funil`, `zap_funil_historico`; `SCHEMA_VERSION = 2026-12-02a`; também em `ensureRecentSchema`)
- `tests/zap-funil.test.ts`, `tests/schema-version.lock.json`, `api/bundle.js`

## Decisões

- **Único por identidade (`chave`)**: um contato, um responsável; quem marca primeiro vira responsável.
- **Identidade = a do opt-out** (`telefone` canônico sem o 9 extra + `nomeHash`; `chave` = telefone ou `n:<hash>`). Casa com `mesmoContato`.
- **Nunca apaga**: `fase: null` deixa a linha, zera a fase (contato fica livre; o ex-responsável continua registrado e vê a remoção no `desde`).
- **Staff** = `admin` e `manager`. Staff que altera contato de outro muda só a fase; o responsável continua (trocar = `transferir`).
- Sem rate limit próprio: o repo não tem padrão de rate limit para procedures tRPC (só login); limites de tamanho: lote 200, lista 2000, obs 200, histórico 100.
- Log: só a mensagem de erro (`[zap-funil] histórico falhou: ...`), nunca telefone, nome nem hash.

## Impacto nos limites (Neon Free)

Nenhum cron, nenhum polling, nenhuma consulta periódica. Só roda quando a extensão chama (abrir painel, mudar fase,
transferir). Por chamada: `listar` = 1 SELECT indexado + 1 SELECT de nomes; `salvar` (lote até 200) = 1 SELECT de
existentes + 1 de nomes + 1 INSERT em lote + 1 UPDATE por contato alterado + 1 INSERT de histórico;
`transferir` = 3 SELECTs + 1 UPDATE + 1 INSERT. Duas tabelas pequenas (linhas curtas, sem texto de mensagem). Cada chamada
acorda o compute do Neon como qualquer outra procedure.

## O que NÃO foi medido

Latência e consumo de compute reais no Neon; comportamento do índice com milhares de contatos; contenção (duas pessoas
marcando o mesmo contato no mesmo segundo foi só raciocinada: o UNIQUE em `chave` + `ON CONFLICT DO NOTHING` e o `WHERE` do
UPDATE protegem, mas não houve teste concorrente); a migração rodando em banco real (só o teste estático `schema-migrations`).

## Contrato (tRPC, namespace `zapFunil`; datas chegam como `Date` por superjson)

Identidade do contato nos inputs: `{ telefone?: string (até 40, qualquer formato; o servidor normaliza), nomeHash: string (hex 16 a 64) }`,
a mesma que a extensão manda ao `zapContatos`. Fases: `novo | orcamento | negociando | fechado | perdido`.

- `listar` (query) input `{ desde?: Date } | undefined` → `{ itens: [{ telefone, nomeHash, nome, fase|null, faseDesde, atualizadoEm, responsavelUserId, responsavelNome, meu }], truncado, consultadoEm }`.
  Sem `desde`: só quem está no funil. Com `desde`: tudo alterado desde então, inclusive `fase: null` (saiu do funil; apague do cache).
  Limite 2000 (mais recentes primeiro). Atendente: só os dele; staff: todos.
- `salvar` (mutation) input `{ itens: [{ telefone?, nomeHash, nome? (até 200), fase: Fase|null, faseDesde?: Date }] (1 a 200) }` (estrito: campo extra = BAD_REQUEST)
  → `{ itens: [{ i, status: 'ok'|'recusado', motivo?, fase, faseDesde, responsavelUserId, responsavelNome }], gravados }`.
  Recusado: `"já é acompanhado por FULANO"` (atendente em contato de outro; não sobrescreve), ou texto de corrida ("acabou de ser marcado por outra pessoa", "mudou de responsável agora há pouco").
- `transferir` (mutation) input `{ telefone?, nomeHash, paraUserId: int, obs?: até 200 }` → `{ ok: true, responsavelUserId, responsavelNome }`.
  Erros: NOT_FOUND (fora do funil/inexistente), FORBIDDEN (não é o responsável nem staff), BAD_REQUEST (destino inválido/inativo, ou já é dessa pessoa), CONFLICT (mudou durante a chamada).
- `atendentes` (query) sem input → `{ itens: [{ id, nome }] }` (atendentes ativos + admin/gerente; `id` é o `paraUserId`).
- `historico` (query) input `{ telefone?, nomeHash, limite?: 1 a 100 (padrão 50) }` → `{ itens: [{ tipo: 'fase'|'transferencia', faseDe, fasePara, deUserId, deNome, paraUserId, paraNome, obs, autorUserId, autorNome, quando }] }`; mais novo primeiro; vazio se o contato não existe ou não é visível.
- Todas: `UNAUTHORIZED` sem login; `BAD_REQUEST` para validação zod.

## Verificado

- `npm run check` 0 erros; `npm test` 162 arquivos / 2553 testes verdes (inclui `tests/zap-funil.test.ts`, 20 testes, e `schema-migrations`); `npm run build:api` ok.

## Não verificado / pendente

Tudo contra banco real (migração, queries, concorrência); a extensão ainda não consome o router.

## Armadilhas

- O worktree veio sem `pdfkit` em `node_modules` (7 suítes de crédito falhavam); `npm install` resolveu.
- O `desde` não avisa quem PERDEU um contato (outro assumiu/transferiu): a extensão deve fazer um `listar` completo ao abrir o painel.
