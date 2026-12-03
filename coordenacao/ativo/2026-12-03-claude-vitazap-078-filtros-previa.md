# Vita Zap 0.7.78: filtros novos na Prévia e selos da lista sem cobrir a mensagem

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (extensão; o servidor foi publicado à parte em `main`, commit ef67f0f)

## Objetivo

Filtros novos na Prévia (tags com modo, última compra do CRM, grupo da Triagem, resultado de campanha anterior, faixa de dias sem
conversa, contador ao vivo, rotinas de exemplo) e ajuste visual: os selos de fase/etiquetas da lista do WhatsApp ficam numa faixa
própria, sem cobrir a prévia da mensagem.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/shared/` (filtros.ts, novo filtros-avancados.ts, rotinas.ts, exportar.ts, crm-remoto/serviço de compras novo)
- `extensoes/vita-zap/src/sidepanel/Previa.tsx` e componente novo de filtros
- `extensoes/vita-zap/src/content/crm/` (estilo.ts, linha-extra.ts)
- `extensoes/vita-zap/tests/`, `README.md`, `package.json`, `package-lock.json`, `public/manifest.json`

**Não vou tocar em:** `server/`, `client/`, `api/` (o servidor é outra worktree, já publicada).

## Progresso

- [ ] filtros puros + testes
- [ ] interface da Prévia
- [ ] selos da lista
- [ ] portões, zip
