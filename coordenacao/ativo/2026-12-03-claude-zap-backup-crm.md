# Backup automatico da extensao Vita Zap no CRM (servidor)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** (preencher)
- **Status:** em andamento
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

- [ ] migracao + schema
- [ ] router zapBackup
- [ ] tela admin
- [ ] testes e portoes
