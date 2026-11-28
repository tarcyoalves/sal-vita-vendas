# Radar Premium: só a atividade principal por padrão

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** 2026-11-28 BRT
- **Status:** concluído (publicado; dono autorizou concluir tudo)
- **Branch:** `claude/radar-premium-filtro`

## Objetivo

Filtro do perfil premium do importador da Receita: por padrão só a atividade principal conta;
`--incluir-secundario` aceita a secundária (nunca em conservas e temperos); farmácias fora; texto do
comentário que ainda falava do banco do CRM corrigido.

## Arquivos e áreas que vou tocar

- `shared/radarPremium.ts`, `server/lib/radar/premiumImport.ts`, `scripts/radar/import-receita.ts`
- `tests/radar-premium.test.ts`, `scripts/radar/README.md`, `docs/HERMES-SKILLS-VENDAS.md`, `api/bundle.js`

**Não vou tocar em:** perfil cargas, Radar de Cargas, Sales AI.

## Resultado

- Commit `6752581`, merge em `main`. Padrão: só `cnae_principal`; `--incluir-secundario` aceita a
  secundária, nunca em conservas e temperos (`somentePrincipal`); farmácias (4771701/02/03) nunca.
- Rótulo do arquivo filtrado com versão da regra (`premium@2`): arquivo da regra antiga é recusado.
- Comentário de `import-receita.ts` que falava do CRM corrigido.

## Verificado

- `npm run check`; vitest 155 arquivos / 2443 testes. Script: arquivo filtrado antigo recusado;
  `--incluir-secundario` com `--perfil cargas` recusado.

## Não verificado

- A contagem real com a base da Receita: o Hermes precisa refazer a simulação (o arquivo dele é da regra antiga).
