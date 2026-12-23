# Vita Zap 0.8.0: painel objetivo (redesign) e correções

- Agente: Claude Code
- Início: 2026-12-23
- Branch: feat/vita-zap-0.8-visual (a partir de claude/magical-fermi-wrdxjy, 0.7.98)
- Objetivo: pedido do dono. Menos leitura e menos coisas misturadas no painel; corrigir o que não funciona.
- Arquivos: extensoes/vita-zap/src/sidepanel/**, src/shared (fila do dia, nome para exibir, crm-clientes), aviso de lembrete em src/content/crm, dev/e2e, tests, README, versão.
- Fora do escopo: servidor, envio automático, `npm run publicar`, `main`.

## Resultado (0.8.0)

- Painel em 7 áreas (as 14 abas continuam), fila "Agora" no topo da aba Hoje, textos recolhidos com "?", aba Dados em grupos, etiquetas suaves, nome curto do cliente.
- Correções: "Última conversa" igual em Hoje, Clientes e Funil; concluir lembrete do CRM avisa que ele segue aberto no CRM; numeração dobrada em Automáticos; aviso de lembrete sem documento, telefone e e-mail; testes que venciam com a data, falhavam no Windows ou com a máquina carregada.
- Verificado: tsc; vitest 3211 passam e 1 falha esperada (`publicacao.test.ts`, só resolve com `npm run publicar`, não autorizado); build; E2E telas (400 px, 360 px, escuro, cliques reais), rodar, previa, transportes, telefones, varredura-numeros, lista-negra, frete, lembretes, abas.
- Não verificado: WhatsApp Web e CRM reais.
- Não publicado no site; `main` não foi tocada.
