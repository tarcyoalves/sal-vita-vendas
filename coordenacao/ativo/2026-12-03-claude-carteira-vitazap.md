# Carteira do Vita Zap (servidor + tela do CRM)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** (ao concluir)
- **Status:** em andamento
- **Branch:** worktree própria (`worktree-agent-a6b9b8fb497c478fa`), publicada em `main`

## Objetivo

O que o atendente marca na extensão Vita Zap (fase do funil, etiquetas comerciais, notas, vínculo com lead) passa a ficar gravado no CRM,
e o admin vê e administra tudo numa tela ("Carteira Vita Zap"). Só entra contato com lead vinculado, OU fase, OU etiqueta comercial.
Etiqueta interna da extensão nunca sobe. SÓ servidor + tela do CRM; a extensão é de outro agente.

## Arquivos e áreas que vou tocar

- `server/db/schema.ts`, `server/db/migrate.ts` (colunas aditivas em `tags` e `zap_funil`; SCHEMA_VERSION), `tests/schema-version.lock.json`
- `server/routers/zapCarteira.ts` (novo), `server/lib/zapCarteira.ts` (novo), `server/routers/index.ts` (registro)
- `server/routers/zapFunil.ts` / `server/lib/zapFunil.ts` (mudanças mínimas: `listar` continua só com fase; salvar/transferir tolerando linha sem fase)
- `server/routers/tags.ts` (só se preciso para `origem`)
- `client/src/pages/CarteiraVitaZap.tsx` (novo), `client/src/App.tsx`, `client/src/components/AppShell.tsx` (rota + menu)
- `tests/zap-carteira*.test.ts` (novos), `api/bundle.js`, `ESTADO-DO-PROJETO.md`

**Não vou tocar em:** `extensoes/vita-zap`, módulo de crédito, loja Premium.

## Progresso

- [ ] migração + schema
- [ ] lógica pura + router + testes
- [ ] tela
- [ ] portões e publicação
