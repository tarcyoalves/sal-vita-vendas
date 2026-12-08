# CRM: atividade diária dos atendentes (Vita Zap) e base de transportadoras/motoristas

- **Agente:** claude
- **Início:** 2026-12-08
- **Fim:** <preencha ao concluir>
- **Status:** em andamento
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

- [ ] schema + migração
- [ ] routers e lib
- [ ] telas e menu
- [ ] testes e portões
