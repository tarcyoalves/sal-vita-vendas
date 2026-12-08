# CRM: atividade diária dos atendentes (Vita Zap) e base de transportadoras/motoristas

- **Agente:** claude
- **Início:** 2026-12-08
- **Fim:** 2026-12-08
- **Status:** parcial (na branch, aguardando revisão e publicação em main pelo dono)
- **Branch:** `claude/crm-atividade-transporte`

## Objetivo

Implementar no CRM o contrato 0786 com a extensão Vita Zap: (A) atividade diária por atendente com painel do admin/gerente e
(B) base compartilhada de transportadoras e motoristas, com tela para todos os usuários. O dono publica em main depois da revisão.

## Arquivos e áreas que vou tocar

- `server/db/schema.ts` (tabelas `zap_atividade_diaria`, `zap_transportadores`)
- `server/db/migrate.ts` (migração + `SCHEMA_VERSION`), `tests/schema-version.lock.json`
- `server/lib/zapAtividade.ts`, `server/lib/zapTransporte.ts`, `server/routers/zapAtividade.ts`, `server/routers/zapTransporte.ts`
- `server/routers/index.ts` (registro dos dois routers)
- `client/src/pages/ProdutividadeVitaZap.tsx`, `client/src/pages/Transportadoras.tsx`, `client/src/App.tsx`, `client/src/components/AppShell.tsx`
- `tests/zap-atividade.test.ts`, `tests/zap-transporte.test.ts`
- `api/bundle.js` (rebuild)

**Não vou tocar em:** `zapCarteira`, `zapFunil`, a extensão.

## Progresso

- [x] schema + migração (SCHEMA_VERSION 2026-12-08a)
- [x] routers e lib
- [x] telas e menu
- [x] testes e portões

## Resultado

Routers `zapAtividade` (registrar, painel) e `zapTransporte` (sincronizar, listar, editar, remover, exportarCsv) conforme o contrato 0786.
Telas `/admin/produtividade-vitazap` (admin/gerente) e `/transportadoras` (todo usuário logado), com itens no menu.

## Commits

Na branch `claude/crm-atividade-transporte` (ainda não em main).

## Verificado

- `npm run check` sem erros; `npm test` 2849 testes passando (inclui `schema-migrations`); `npm run build:client` e `npm run build:api` sem erro.

## Não verificado / pendente

- Nada rodou contra banco Neon real (SQL do upsert com GREATEST e filtros só conferido como texto SQL nos testes).
- Telas não foram abertas no navegador nem em 375 px.
- Depois do deploy, procurar `[migrate:build]` no log da Vercel.

## Armadilhas encontradas

- `SE` é sigla de Sergipe (UF) e da região Sudeste: o filtro `regiao` usa a sigla da região, `uf`/`interesse` usam a UF.
