# Carteira do Vita Zap (servidor + tela do CRM)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** concluído (servidor e tela; a extensão é de outro agente)
- **Branch:** worktree própria (`worktree-agent-a6b9b8fb497c478fa`), publicada em `main`

## Objetivo

O que o atendente marca na extensão Vita Zap (fase do funil, etiquetas comerciais, notas, vínculo com lead) passa a ficar gravado no CRM,
e o admin vê e administra tudo numa tela ("Carteira Vita Zap"). Só entra contato com lead vinculado, OU fase, OU etiqueta comercial.
Etiqueta interna da extensão nunca sobe.

## Arquivos e áreas tocadas

- `server/db/schema.ts`, `server/db/migrate.ts` (colunas aditivas em `tags` e `zap_funil`, `ensureZapCarteira`, SCHEMA_VERSION `2026-12-03b`), `tests/schema-version.lock.json`
- `server/routers/zapCarteira.ts` (novo), `server/lib/zapCarteira.ts` (novo), `server/lib/zapCarteiraSql.ts` (novo), `server/routers/index.ts`
- `server/routers/zapFunil.ts` / `server/lib/zapFunil.ts` (só `noCarteira`; `listar` inalterado em contrato)
- `server/routers/tags.ts` (`delete` tira o id apagado dos contatos)
- `client/src/pages/CarteiraVitaZap.tsx` (novo), `client/src/App.tsx`, `client/src/components/AppShell.tsx`
- `tests/zap-carteira.test.ts` (novo), `tests/zap-backup.test.ts` (o teste fixava o texto exato do SCHEMA_VERSION; agora aceita qualquer versão)
- `api/bundle.js`, `ESTADO-DO-PROJETO.md`

Não tocado: `extensoes/vita-zap`, módulo de crédito, loja Premium.

## Decisão: zap_funil ampliado (sem tabela 1:1)

O contato já tinha chave (telefone/nomeHash igual ao opt-out), responsável, histórico e isolamento atendente×staff em `zap_funil`. Uma tabela
1:1 duplicaria a chave e exigiria JOIN em toda lista. Colunas novas (todas aditivas): `etiquetas INTEGER[] NOT NULL DEFAULT '{}'`,
`notas JSONB NOT NULL DEFAULT '[]'`, `ultima_conversa_em`, `task_id`, `cidade`, `uf`; `tags.origem TEXT NOT NULL DEFAULT 'crm'`.
"Na carteira" = `fase IS NOT NULL OR cardinality(etiquetas) > 0 OR task_id IS NOT NULL` (derivado; `server/lib/zapCarteiraSql.ts`).

## CONTRATO (tRPC, `trpc.zapCarteira.*`; datas são `Date` via superjson; todas `protectedProcedure` salvo indicação)

### `criarEtiqueta` (mutation) — qualquer atendente logado
Entrada: `{ nome: string (1..40, trim), cor?: '#RRGGBB' }` (default `#6366f1`).
Saída: `{ id, nome, cor, origem: 'crm'|'vitazap', criada: boolean }`. Idempotente por nome normalizado (sem acento, minúsculo, espaços
colapsados): se já existe devolve a existente (`criada:false`, a cor existente vence). Cria com `origem:'vitazap'`.
Erros: `BAD_REQUEST` para nome reservado ("Email Confirmado", "ativo"), catálogo cheio (500) ou cor inválida (validação zod).
Etiqueta interna da extensão NUNCA deve ser enviada. O catálogo completo (com `origem`) vem de `trpc.tags.list`.

### `sincronizar` (mutation) — lote de 1 a 200
Entrada: `{ itens: [{ telefone?, nomeHash, nome?, etiquetas?: number[], notas?: [{id, texto, criadoEm?}], notasRemovidas?: string[],
ultimaConversaEm?: Date, taskId?: number|null, fase?: 'novo'|'orcamento'|'negociando'|'fechado'|'perdido'|null, faseDesde?: Date,
cidade?: string(80), uf?: string(2) }] }` (`.strict()`: campo desconhecido é erro de validação).
- `telefone`/`nomeHash`: a MESMA identidade do opt-out/funil (hash hex 16..64).
- `etiquetas`: lista COMPLETA de ids do catálogo (substitui); ausente = não mexe; `[]` = limpa. Máx. 30. Id fora do catálogo recusa o contato.
- `notas`: só as novas/alteradas. `id` ESTÁVEL gerado na extensão (`[A-Za-z0-9_.:-]{6,64}`): mesmo id = mesma nota (texto novo atualiza; autor e data
  originais ficam). Texto até 2000 caracteres (acima: a nota é ignorada com aviso, o resto vale); máx. 50 por contato (excesso: aviso). `notasRemovidas` apaga por id.
- `taskId`: lead do PRÓPRIO atendente (staff pode vincular qualquer um); `null` desfaz; lead inexistente/alheio: aviso, vínculo ignorado.
- `fase`: ausente = não mexe; `null` = tira do funil (o contato fica na carteira se tiver etiqueta/lead).
- `ultimaConversaEm` nunca anda para trás; no futuro vira agora.
Saída: `{ gravados: number, itens: [{ i, status: 'ok'|'recusado'|'ignorado', codigo?, motivo?, avisos: string[], contato: {telefone, nomeHash, nome, fase, faseDesde, etiquetas: number[], notasTotal, taskId, responsavelUserId, responsavelNome, naCarteira} | null }] }`.
- `ok` = gravado (ou já estava igual). `recusado` + `codigo`: `ja_acompanhado` (contato de outro responsável; atendente só; motivo "já é acompanhado por FULANO"; também em corrida de insert), `etiqueta_inexistente`, `carteira_cheia` (20.000 contatos; só contato NOVO).
- `ignorado` + `codigo:'sem_criterio'` = sem fase, etiqueta comercial nem lead: nada foi gravado (ex.: contato só com etiqueta interna).
- Responsável: quem coloca um contato LIVRE (sem linha, fora da carteira ou sem dono) na carteira vira o dono; staff atualizando contato alheio não toma o dono.
- Espelho: com `taskId` de lead do próprio atendente e contato dele, as etiquetas vão para `tasks.tags` por nome, mantendo as tags do lead; o que a extensão tirou sai do lead.
  Não dispara automação de e-mail "tag adicionada".
- Erros HTTP: `BAD_REQUEST` (validação zod), `UNAUTHORIZED`.

### `listar` (query) — a extensão puxa o que mudou no CRM
Entrada (opcional): `{ desde?: Date, depois?: number, limite?: 1..500 (padrão 300), somenteMeus?: boolean }`.
Atendente: só os contatos DELE. Staff: todos, ou só os dele com `somenteMeus:true` (a extensão de um admin deve mandar `true`).
Sem `desde`: só quem está na carteira. Com `desde`: tudo que mudou (`atualizado_em >= desde`), INCLUSIVE quem saiu da carteira (`naCarteira:false`, para a extensão apagar as marcas).
Saída: `{ itens: [{ telefone, nomeHash, nome, fase, faseDesde, etiquetas: number[], notas: [{id, texto, autorNome, criadoEm (ISO)}], ultimaConversaEm, taskId, cidade, uf, responsavelUserId, responsavelNome, meu, naCarteira, atualizadoEm }], proximo: number|null, consultadoEm }`.
Paginação por id: se `proximo` não for null, chame de novo com `depois: proximo` (mesmo `desde`). Use o `consultadoEm` da PRIMEIRA página como próximo `desde`.

### `remover` (mutation)
Entrada: `{ telefone?, nomeHash }`. Zera fase, etiquetas e vínculo (lead/tarefa NÃO são apagados; as notas e a linha ficam). Só o responsável ou staff.
Saída: `{ ok: true, removido: boolean }` (`false` = não estava na carteira). Erros: `FORBIDDEN` (contato de outro), `CONFLICT` (mudou durante a gravação).
Atenção: depois de remover, a extensão não deve reenviar as marcas antigas (o próximo `listar` traz o contato com `naCarteira:false`).

### Para a tela (também chamáveis pelo atendente, restritas ao que é dele)
- `listarTudo({ pagina?, responsavelUserId?, fase?: fase|'sem_fase', etiquetaIds?, etiquetaModo?: 'qualquer'|'todas', semCompraHaDias?, comLead?, busca?, ordenar?: 'ultimaConversa'|'ultimaCompra'|'nome', direcao? })` → `{ itens, total, pagina, porPagina: 50, paginas, comprasParciais }`. Atendente: o filtro de responsável é ignorado (vê só a própria carteira).
- `detalhe({ id })` → contato completo (+ `telefoneWhatsapp`), `historico`, `lead`, `compras`, `campanhas`, `optOut`, `ultimoBackup`. `NOT_FOUND` se não existe ou não é do atendente.
- `editar({ id, fase?, etiquetas?, responsavelUserId?, notaAdicionar?, notaRemover?, vincularTaskId?, cidade?, uf? })` → `{ ok, alterado, contato }`. Staff: qualquer contato; atendente: só os dele (inclusive transferir). Erros: `NOT_FOUND`, `FORBIDDEN`, `BAD_REQUEST` (etiqueta inexistente, lead inválido, destino inativo, 50 notas).
- `buscarLeads({ q })` → leads para vincular (staff: todos; atendente: os dele; até 15).
- `exportarCsv(filtros)` (**staffProcedure**) → `{ csv, total, truncado, comprasParciais }`; UTF-8 BOM, `;`, CRLF, células com `=`/`+`/`-`/`@` no início ganham apóstrofo.

## Tela

`/admin/carteira-vitazap` — `client/src/pages/CarteiraVitaZap.tsx`, item "Carteira Vita Zap" no menu (admin, gerente e atendente). Filtros: busca (nome/telefone/cidade),
responsável (staff), fase/sem fase, etiquetas (qualquer/todas), sem comprar há N dias, com/sem lead, ordenação. Colunas: nome, telefone, cidade/UF, responsável,
fase, etiquetas, última conversa, última compra, lead (link `/tasks?tarefa=ID`), nº de notas; celular vira cartões. Clique abre painel lateral com tudo
(responsável, fase, etiquetas, lead com lembrete/status, última compra e pedidos, notas, campanhas, opt-out, histórico, último backup do responsável) e edição,
botão "Abrir no WhatsApp" (wa.me) e "Remover da carteira". Vazio explicado. "Exportar CSV" só para admin/gerente.

## Verificado

- `npm run check` 0 erros; `npm test` verde (170 arquivos); `npm run build:client` e `npm run build:api` OK.
- `tests/zap-carteira.test.ts` (58 testes, dados fictícios): regras de posse/recusa, etiqueta inexistente, espelho no lead, notas (limites, ids estáveis), listar/desde,
  filtros do `listarTudo` (SQL gerado), detalhe, editar, CSV, permissões atendente×staff, `zapFunil.listar` inalterado.

## Não verificado / pendente

- Nada contra o Neon real (banco mockado; SQL de filtros conferido no texto gerado). Migração em banco real, concorrência real, latência/CU-h.
- A tela não foi aberta no navegador (só `tsc` e build); layout a 375 px não conferido visualmente.
- A extensão (outro agente) ainda não usa o contrato.

## Armadilhas encontradas

- `tests/zap-backup.test.ts` fixava `SCHEMA_VERSION = '2026-12-03a'`; qualquer migração nova quebrava o teste. Agora aceita qualquer versão.
- `zapFunil.podeAlterarLinha` tratava "fase nula" como "livre": com a carteira, contato só com etiqueta/lead (sem fase) seria tomado por outro atendente. Corrigido com `noCarteira`.
- Respostas do `Promise.all` no mock de banco dependem da ordem de agendamento; o teste enfileira por tabela.
