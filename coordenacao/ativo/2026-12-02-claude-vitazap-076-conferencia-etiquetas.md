# Vita Zap 0.7.76: varredura mais precisa (conferência automática) e várias etiquetas do CRM no contato

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (main não é tocado; `npm run publicar` NÃO será rodado)

## Objetivo
Pedido do dono: com "Só contatos com conversa já feita por mim", 39 contatos ficaram fora e 38 de 38 tinham mensagem dele.
(A) sinais extras sem abrir conversa, "a conferir" em vez de FORA, conferência automática depois da varredura completa, pausa menor, parada na
primeira mensagem nossa, nova tentativa, resumo, triagem usa os sinais. (B) várias etiquetas do CRM no contato (painel Cliente, lista, filtros,
backup), sincronizando com o lead pelo procedimento que a extensão já usa.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/{filtros,conversa-minha,triagem,servico-crm,etiquetas*,exportar,banco}.ts`, `src/sidepanel/{conferir-conversas-motor,Previa,Varredura,Hoje,Funil,preferencias}.ts(x)`,
`src/content/crm/{painel-cliente,faixa-lead}.ts`, `src/content/*` (selo na lista), testes, README, versão 0.7.76.

**Não vou tocar em:** `server/`, `client/`, `api/`, `main`, a pasta `dist` publicada.

## Progresso
- [ ] reivindicação publicada
- [ ] A) conferência
- [ ] B) etiquetas
- [ ] testes, build, zip
