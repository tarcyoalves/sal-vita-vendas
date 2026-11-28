# Radar Premium: só a atividade principal por padrão

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** —
- **Status:** pronto no branch, aguardando autorização do dono
- **Branch:** `claude/radar-premium-filtro`

## Objetivo

Filtro do perfil premium do importador da Receita: por padrão só a atividade principal conta;
`--incluir-secundario` aceita a secundária (nunca em conservas e temperos); farmácias fora; texto do
comentário que ainda falava do banco do CRM corrigido.

## Arquivos e áreas que vou tocar

- `shared/radarPremium.ts`, `server/lib/radar/premiumImport.ts`, `scripts/radar/import-receita.ts`
- `tests/radar-premium.test.ts`, `scripts/radar/README.md`, `docs/HERMES-SKILLS-VENDAS.md`, `api/bundle.js`

**Não vou tocar em:** perfil cargas, Radar de Cargas, Sales AI.
