# Vita Zap 0.7.72: funil sincronizado com o CRM e equipe

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (main não será tocado)

## Objetivo
Sincronizar o funil da extensão (aba Funil) com o router tRPC `zapFunil` já publicado em main: salvar/listar com cache local, responsável, transferir, histórico, filtro Meus/Todos. Sem polling: chamadas só por ação do usuário.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/{funil,funil-remoto (novo),servico-crm,exportar/backup}.ts`, `src/sidepanel/{Funil.tsx,estilo.css}`, `src/content/crm/{faixa-lead,cabecalho,painel-cliente}.ts`, `tests/funil-*.test.ts(x)`, versão (package.json, lock, manifest), README.

**Não vou tocar em:** `server/`, `client/`, `api/`, campanhas, envio, follow-up, reativação.

## Progresso
- [ ] sincronização, equipe, testes, README, portões, zip
