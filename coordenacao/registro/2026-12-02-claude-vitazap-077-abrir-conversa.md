# Vita Zap 0.7.77: "Abrir conversa" do painel nao abria nada

- **Agente:** claude
- **Inicio:** 2026-12-02
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Bug urgente: "Abrir conversa" (Hoje/Em negociacao, Triagem/Sumido) nao fazia nada no WhatsApp real. Achar a causa, nunca falhar em
silencio (aviso no WhatsApp e no painel), e nao deixar a conferencia/triagem automatica atropelar o pedido.

## Arquivos e areas
So `extensoes/vita-zap/` (src/sidepanel, src/shared/crm-acoes.ts, src/content/crm/acao-pendente.ts, repositorio, testes, README, versao 0.7.77) e esta entrada.
Nada em `server/`, `client/`, `api/`, `main`.

## Progresso
- [ ] causa confirmada
- [ ] correcao + testes
- [ ] portoes, zip


## Encerrado sem alterações (2026-12-02)
Interrompido a pedido do dono antes de mexer no código. O botão "Abrir conversa" voltou a funcionar depois de o dono recarregar a aba do WhatsApp Web após atualizar a extensão (content script antigo).
