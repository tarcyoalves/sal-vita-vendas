# Vita Zap 0.7.77: backup automatico no CRM (extensao)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** parcial (a extensao esta so na branch `claude/magical-fermi-wrdxjy`; o servidor ja esta em `main`)
- **Branch:** `claude/magical-fermi-wrdxjy` (nao vai para `main` sem o dono; o servidor `zapBackup` ja esta em `main`, commit dcc9c17)

## Objetivo

A extensao envia sozinha, 2x/dia (11:45 e 17:45, Fortaleza), uma copia compactada dos dados ao CRM (router `zapBackup`), mostra
na aba Dados e restaura com um clique. O backup em arquivo no PC passa a ser semanal por padrao.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/` (src/shared/backup-crm*.ts, servico-backup*.ts, backup-automatico.ts, leads.ts, servico-crm.ts, banco.ts,
  src/background/backup-crm.ts e service-worker.ts, src/sidepanel/Dados.tsx, CartaoVazio.tsx, App.tsx, tests/, README, manifest, package*.json)

**Não vou tocar em:** `server/`, `client/`, `api/` (servidor ja publicado em main).

## Progresso

- [x] modulos puros e orquestrador
- [x] alarmes no service worker
- [x] aba Dados e cartao vazio
- [x] testes, build, zip

## Resultado

Vita Zap 0.7.77: backup automatico no CRM 2x/dia (alarmes 11:45 e 17:45 de Fortaleza no service worker, sem painel), recuperacao se o
PC estava desligado (janela passada e ultimo backup > 6 h), pendente sem login, uma nova tentativa em 10 min, nunca envia vazio; aba
Dados com situacao, "Fazer backup no CRM agora", lista e "Restaurar este" (confirma, baixa copia de protecao antes); cartao de
extensao vazia oferece o backup do CRM; backup em arquivo passa a semanal (sexta) com opcao diaria.

## Verificado

- `npm run check` 0 erros; `npx vitest run` 2465 de 2466 (a unica falha e `tests/publicacao.test.ts`, esperada: o publicado em
  `dist-publicado` e de versao antiga e `npm run publicar` NAO foi rodado); `npm run build` ok; dist/manifest.json 0.7.77 sem `localhost`.
- O CRM falso dos testes espelha as regras do servidor `zapBackup` (copia em `tests/ajuda/servidor-backup-falso.ts`, de `server/lib/zapBackup.ts`
  no commit dcc9c17 de `main`).

## Não verificado / pendente

- Chrome real (alarmes com painel fechado, suspensao do PC, service worker morto no meio do envio), CRM e Neon reais.
- A branch NAO foi mesclada em `main` (ela diverge de `main`: 78 commits a frente, 152 atras, com conflitos add/add em `server/` e `tests/zap-*`).
  Nao rode `npm run publicar` sem o dono.

## Armadilhas encontradas

- `git merge origin/main` nesta branch da conflito (arquivos `server/routers/zap*.ts`, `server/db/migrate.ts`...): as duas linhagens tem o
  mesmo trabalho do servidor do Vita Zap. Por isso os testes da extensao usam uma COPIA do espelho do servidor, nao importam `server/`.
- O service worker nao pode conhecer o funil (teste de arquitetura): o backup feito la nao espelha as pendencias do funil (so o painel faz).
