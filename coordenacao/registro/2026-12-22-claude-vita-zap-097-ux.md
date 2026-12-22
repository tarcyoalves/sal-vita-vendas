# Vita Zap 0.7.97: melhorias de visual, uso e venda

- **Agente:** claude
- **Início:** 2026-12-22
- **Status:** parcial (na branch, não entrou em main)
- **Branch:** claude/magical-fermi-wrdxjy (não entra em main sem o dono)
- **Arquivos e áreas:** somente `extensoes/vita-zap/**` (painel lateral, content script, shared, testes, README, e2e). Não toca no CRM, banco nem robô.
- **Objetivo:** margem dos cartões; avisos de CRM e textos de backup; emojis fora da interface; explicações recolhidas, login no topo e índice em Dados;
  cartão de cliente compacto, buscas padronizadas e nomes das abas de resposta; colar cotação de frete (só preenche o campo); "Lembrar de novo?",
  Adiar com opções e Desfazer; "Abrir próximo" (um clique = uma conversa, sem envio).

## Resultado
- Os 8 itens implementados; versão 0.7.97. Sem `npm run publicar`.
- Verificado: `tsc`, vitest 3192/3194 (falham só publicacao e pedido-painel, já falhavam), build, e2e rodar/frete/lembretes/abas/transportes/lista-negra/telefones.
- Não verificado: WhatsApp Web real, CRM real. e2e `previa` e `varredura-numeros` não terminam, também no código anterior.
- Armadilha: `.lista li` vence classes simples de cartão; use `.lista li.classe`.
