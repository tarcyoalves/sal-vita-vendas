# Vita Zap 0.7.79: lista própria nas abas por etiqueta/funil, selos na busca e auditoria funcional

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (extensão; não toca em `main`)

## Objetivo

1. Abas personalizadas (por etiqueta/fase) e abas do funil mostravam só as linhas que o WhatsApp tinha renderizadas (lista virtualizada),
   enquanto o contador contava pelos dados guardados. Passam a mostrar uma lista própria da extensão, com a mesma função de seleção do contador.
2. Selo da lista não aparecia em resultado de busca e o modo lateral era quase invisível.
3. Auditoria funcional completa com WhatsApp falso (harness Playwright) e correção dos defeitos claros.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/crm/` (index.ts, novo lista-propria.ts, linha-extra.ts, faixa-selos.ts, estilo.ts)
- `extensoes/vita-zap/src/shared/crm-abas.ts`
- `extensoes/vita-zap/tests/`, `README.md`, `package.json`, `package-lock.json`, `public/manifest.json`
- correções pontuais que a auditoria achar, dentro de `extensoes/vita-zap/`

**Não vou tocar em:** `server/`, `client/`, `api/`, `main`.

## Progresso

- [ ] lista própria + testes
- [ ] selos (busca, lateral, atraso)
- [ ] auditoria e correções
- [ ] portões, zip
