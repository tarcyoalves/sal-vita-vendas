# Vita Zap 0.7.86: atividade do atendente e base de transportadoras e motoristas

- **Agente:** claude
- **Início:** 2026-12-08
- **Fim:** (preencha ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Lado da extensão do contrato 0.7.86: (A) contadores diários de atividade do atendente enviados ao CRM
(`zapAtividade.registrar`) e mostrados na aba Hoje; (C) detecção de transportadoras e motoristas pelo nome;
(B) base local e envio ao CRM (`zapTransporte.sincronizar`), marcação manual no popover do contato;
aba "Transportes" no painel lateral; backup com os dados novos. O servidor é feito em paralelo por outro
agente, em `main`; não toco nele. Nenhum envio automático novo, nenhum polling.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/shared/` (atividade, transporte, regiao, backup, servicos novos)
- `extensoes/vita-zap/src/content/` (observador de mensagens, popover do contato)
- `extensoes/vita-zap/src/sidepanel/` (Hoje, Dados, nova aba Transportes, App)
- `extensoes/vita-zap/src/background/` (gatilhos do backup)
- `extensoes/vita-zap/tests/`, `README.md`, manifest, package.json, package-lock.json
- `coordenacao/`

**Não vou tocar em:** `server/`, `client/`, `api/` e qualquer coisa fora de `extensoes/vita-zap` e `coordenacao/`.

## Progresso

- [ ] atividade (A)
- [ ] detector (C)
- [ ] base e envio (B)
- [ ] aba Transportes
- [ ] backup, testes, e2e, build, zip
