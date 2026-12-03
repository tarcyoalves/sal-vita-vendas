# Vita Zap 0.7.78: filtros novos na Prévia e selos da lista sem cobrir a mensagem

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** parcial (na branch; o site ainda publica a versão anterior até o dono aprovar)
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

- [x] filtros puros + testes
- [x] interface da Prévia
- [x] selos da lista
- [x] portões, zip

---

## Resultado

Prévia com filtros novos (tags com modo e exclusão, última compra do CRM, grupo da Triagem, campanha anterior, faixa de dias, contador ao vivo,
4 modelos de rotina) e selos da lista numa faixa própria, medida na linha, sem cobrir a prévia da mensagem. Detalhes: README, seção 3.24.

## Commits

Servidor (em `main`): `ef67f0f` — `zapCrm.ultimasCompras`. Extensão: na branch `claude/magical-fermi-wrdxjy` (ainda NÃO em `main`; `npm run publicar` não foi rodado).

## Verificado

- `npm run check` 0 erros; `npx vitest run`: 159 arquivos passando; única falha: `tests/publicacao.test.ts` (o site publica a 0.7.46).
- `npm run build`: `dist/manifest.json` 0.7.78 sem `localhost`; zip do dist em `/home/user/vita-zap-0.7.78-local.zip`.

## Não verificado / pendente

- WhatsApp Web real (medição dos selos), CRM real (`ultimasCompras` contra o Neon), Triagem/campanha com dados reais. Ver README 3.24.

## Armadilhas encontradas

- `tests/previa-etiquetas-076.test.ts` conta botões que começam com o nome da tag: os botões de exclusão ("Sem X") não podem repetir o nome no início.
- A medição dos selos só vale se a linha do WhatsApp for o bloco de posicionamento do host (como já era); jsdom não tem layout (as caixas são simuladas nos testes).
