# Buscador de Clientes: interface e carteira (auditoria P5, P1, B4, B10, B11)

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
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

- [ ] código e testes
- [ ] portões e publicação
