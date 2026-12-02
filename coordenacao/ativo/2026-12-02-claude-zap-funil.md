# Funil da extensão Vita Zap no CRM (área separada)

- **Agente:** claude
- **Início:** 2026-12-02 BRT
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** worktree `worktree-agent-aa1ed33230bc96a27`, publicada em `main` por `git push origin HEAD:main`

## Objetivo

Guardar no CRM a fase do funil (novo, orcamento, negociando, fechado, perdido) de cada contato do WhatsApp, em área
separada: sem tocar em `tasks`, sem ligar a lead/tarefa/pedido/SMBI, sem valor nem toneladas. Atendente vê só os
contatos dos quais é responsável; admin/gerente veem todos. Mesma identidade de contato do `zapContatos`.

## Arquivos e áreas que vou tocar

- `server/lib/zapFunil.ts` (novo), `server/routers/zapFunil.ts` (novo)
- `server/routers/index.ts` (só registrar o router)
- `server/db/schema.ts`, `server/db/migrate.ts` (tabelas novas `zap_funil`, `zap_funil_historico`; SCHEMA_VERSION)
- `tests/zap-funil.test.ts` (novo), `tests/schema-version.lock.json`
- `api/bundle.js` (regenerado), `ESTADO-DO-PROJETO.md`

**Não vou tocar em:** `extensoes/vita-zap`, tabela `tasks`, `zapContatos`.

## Progresso

- [ ] tabelas + migração
- [ ] lib pura + router
- [ ] testes, bundle, portões
