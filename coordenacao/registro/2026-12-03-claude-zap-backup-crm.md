# Backup automatico da extensao Vita Zap no CRM (servidor)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** concluído
- **Branch:** `claude/zap-backup` (publicada em `main` ao final)

## Objetivo

Guardar no CRM 2x/dia (11:45 e 17:45, Fortaleza) uma copia compactada (gzip) dos
dados da extensao Vita Zap de cada atendente, para evitar perda de dados. Esta
parte e so o servidor e a tela do admin; a extensao e outra etapa.

## Arquivos e áreas que vou tocar

- `server/db/schema.ts`, `server/db/migrate.ts` (tabelas `zap_backups`, `zap_backup_partes`; correcao de ordem do INSERT INTO tags)
- `tests/schema-version.lock.json`
- `server/routers/zapBackup.ts` (novo), `server/routers/index.ts`
- `client/src/pages/Attendants.tsx` ou componente novo em `client/src/components/`
- `tests/zap-backup*.test.ts`, `api/bundle.js`
- `ESTADO-DO-PROJETO.md`

**Não vou tocar em:** `extensoes/vita-zap`.

## Progresso

- [x] migracao + schema
- [x] router zapBackup
- [x] tela admin
- [x] testes e portoes

## Resultado

Servidor pronto para receber o backup da extensão Vita Zap: router `zapBackup` (enviar, listarMeus, baixar, resumoEquipe),
tabelas `zap_backups`, `zap_backup_partes`, `zap_backup_limite`, seção "Backups do Vita Zap" em Atendentes (admin). Corrigida a
ordem do seed de `tags` em `migrate.ts`.

## Verificado

- `npm run check` 0 erros; `npm test` 168 arquivos / 2709 testes passando; `build:client` e `build:api` OK.
- SQL de bytea/base64, índices, contador diário e proteção da cópia mais recente executados em PGlite (Postgres em WASM).

## Não verificado / pendente

- Neon real (bytea de vários MB pelo driver HTTP, latência, CU-h); tela vista só por typecheck/build, não em navegador.
- A extensão (0.7.77) é outra etapa.

## Armadilhas encontradas

- `INSERT INTO tags ... FROM tasks` usava `tasks.tags` antes do `ADD COLUMN`; corrigido.
- Postgres `encode(..., 'base64')` quebra linha a cada 76 caracteres: o armazém remove as quebras.
