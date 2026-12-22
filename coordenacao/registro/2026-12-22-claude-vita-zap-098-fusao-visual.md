# Vita Zap 0.7.98: fundir o visual da 0.7.97 "Astra" com a nossa 0.7.97

- **Agente:** claude
- **Início:** 2026-12-22
- **Status:** parcial (na branch, não entrou em main)
- **Branch:** claude/magical-fermi-wrdxjy (não entra em main sem o dono)
- **Arquivos e áreas:** somente `extensoes/vita-zap/**` (painel lateral, CSS, testes, README, versão). Não toca no CRM, banco nem robô.
- **Objetivo:** reimplementar no nosso código o que for melhor no visual do pacote "Astra" (tema, abas, cabeçalho, indicadores, funil, cartões, foco),
  sem perder nenhuma das funções da 0.7.97. Versão 0.7.98, sem `npm run publicar`.

## Resultado
- Visual das duas 0.7.97 unido na 0.7.98 (painel lateral e abas no WhatsApp). Nenhuma mudança de comportamento. Sem `npm run publicar`.
- O pacote "Astra" só muda aparência em relação à 0.7.96; ele força tema claro (perde o escuro) e empacota React 19.3.1 (o nosso segue no 18.3.1).
- Verificado: `tsc`, vitest 3192/3194 (falham só publicacao e pedido-painel, já falhavam), build, e2e rodar/frete/lembretes/abas/transportes/lista-negra/telefones.
- Não verificado: WhatsApp Web real e CRM real.
