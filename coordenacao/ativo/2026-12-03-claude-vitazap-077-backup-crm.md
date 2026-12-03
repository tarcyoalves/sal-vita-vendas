# Vita Zap 0.7.77: backup automatico no CRM (extensao)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (nao vai para `main` sem o dono; o servidor `zapBackup` ja esta em `main`, commit dcc9c17)

## Objetivo

A extensao envia sozinha, 2x/dia (11:45 e 17:45, Fortaleza), uma copia compactada dos dados ao CRM (router `zapBackup`), mostra
na aba Dados e restaura com um clique. O backup em arquivo no PC passa a ser semanal por padrao.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/` (src/shared/backup-crm*.ts, servico-backup*.ts, backup-automatico.ts, leads.ts, servico-crm.ts, banco.ts,
  src/background/backup-crm.ts e service-worker.ts, src/sidepanel/Dados.tsx, CartaoVazio.tsx, App.tsx, tests/, README, manifest, package*.json)

**Não vou tocar em:** `server/`, `client/`, `api/` (servidor ja publicado em main).

## Progresso

- [ ] modulos puros e orquestrador
- [ ] alarmes no service worker
- [ ] aba Dados e cartao vazio
- [ ] testes, build, zip
