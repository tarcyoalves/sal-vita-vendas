# Vita Zap 0.7.70: fase do funil visível em todo lugar

- **Agente:** claude
- **Início:** 2026-12-01
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Queixa do dono: marcou a fase "Negociando" no painel Cliente e ela não aparece em lugar nenhum. Mostrar a fase na lista de conversas, no cabeçalho da conversa, na barra superior (abas com contador), no painel Cliente e num bloco "Em negociação" na aba Hoje; guardar `faseDesde`; garantir que contato com fase apareça na aba Clientes.

## Arquivos e áreas
Só `extensoes/vita-zap/` (shared: crm-tipos, crm-store, crm-clientes, backup; content/crm: barra-superior, cabecalho, painel-cliente, index, estilo, selo na lista; sidepanel: Hoje, Clientes; manifest, versão, README, testes). Servidor/CRM da raiz NÃO tocado.

## Progresso
- [ ] investigar onde a fase aparece
- [ ] implementar
- [ ] portões
