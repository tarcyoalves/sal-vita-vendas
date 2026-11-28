# Buscador de Clientes: interface e carteira (auditoria P5, P1, B4, B10, B11)

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** 2026-11-28
- **Status:** concluído
- **Branch:** `main`

## Objetivo

Corrigir os achados de interface/carteira da auditoria do Buscador: filtro e ordenação por
última compra na carteira (P5), WhatsApp/Ligar na carteira registrando contato na tarefa
vinculada (P1), telefone fixo formatado errado (B4), refetch após converter só na página 0
(B10) e resultados apagados ao mexer no formulário (B11).

## Arquivos e áreas que vou tocar

- `client/src/components/radar/CarteiraList.tsx`
- `client/src/components/radar/carteiraLogic.ts` (novo, funções puras)
- `client/src/components/radar/LeadCard.tsx` (só o callback de conversão, B10)
- `client/src/pages/RadarCargas.tsx` (só B10/B11; sem o aviso de corte da busca)
- `tests/radar-carteira-ui.test.ts` (novo)

**Não vou tocar em:** `server/routers/prospectingRadar.ts`, discardGuard, convert,
DiscardDialog, aviso de corte da busca (outro agente). Sem mexer no servidor.

## Progresso

- [x] código e testes
- [x] portões e publicação

---

## Resultado

Carteira: chips 30+/60+/90+ dias sem comprar e ordenação "comprou há mais tempo"; quem nunca comprou fica em grupo à parte.
WhatsApp/Ligar anota o contato na primeira tarefa vinculada (tasks.getById + tasks.update, sem mexer no servidor; janela de 10 min por tarefa).
fmtTel corrigido (fixo de 10 dígitos, DDI 55). Converter agora só atualiza o cartão em todas as páginas. Mexer no formulário não apaga a lista (aviso "filtros alterados").

## Verificado

- `npm run check` 0 erros; `npm test` 156 arquivos / 2462 testes (os 7 arquivos de crédito só rodam com pdfkit instalado no worktree).

## Não verificado / pendente

- Não testado no navegador. A carteira ainda não recebe flag de corte do servidor (`truncated` já existe e é exibido); nenhum campo novo foi inventado.
- Contato da carteira: leitura+gravação das notas (mesma corrida teórica do "Registrar contato").

## Armadilhas encontradas

- `convert` não grava `convertedAt`; o cartão convertido vira `no_crm` com `converted: false`.
