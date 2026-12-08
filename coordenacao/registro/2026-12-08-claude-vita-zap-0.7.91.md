# Vita Zap 0.7.91: bloqueio permanente de envios (lista negra) na aba Clientes

- **Agente:** claude
- **Início:** 2026-12-08 18:10 BRT
- **Fim:** 2026-12-08 (BRT)
- **Status:** concluído (zip local; nada publicado no site)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido do dono: na aba Clientes, opção de bloqueio permanente de envios (lista negra), com possibilidade de reverter. Reaproveita o "Não enviar mais" (0.7.68): `shared/bloqueio.ts`, `EscolherBloqueio`, loja `naoEnviar`, sincronia com a equipe/CRM. Sem mudar quem é respeitado pelos envios.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/sidepanel/Clientes.tsx` (botão, selo, filtro "Bloqueados")
- `extensoes/vita-zap/src/sidepanel/Transportes.tsx`, `src/shared/transporte.ts`, `transporte-base.ts`, `zap-extras.ts`, `servico-transporte.ts`, `servico-crm.ts`, `leads.ts` (item extra: "Retirar" na aba Transportes)
- `extensoes/vita-zap/src/sidepanel/EscolherBloqueio.tsx`, `src/shared/bloqueio.ts` (só se preciso)
- testes novos em `extensoes/vita-zap/tests/`
- versão 0.7.91 (manifest, package.json, package-lock.json, testes de versão)

**Não vou tocar em:** servidor/CRM (`main`), regras de envio, `src/content`.

## Resultado

- Aba Clientes: "Bloquear envios" em cada cartão (escolha com "Nunca mais (lista negra)" primeiro, prazos como alternativa, confirmação antes de gravar, grava pelo mesmo caminho do "Não enviar mais"); selo "Bloqueado: nunca enviar" / "Pausado até DD/MM"; "Desbloquear" pelo `equipe.desmarcar` (aqui e no CRM; a mensagem do CRM aparece como está); filtro "Bloqueados (N)" com TODOS os registros vigentes (prazo, motivo, origem, quando, observação). Regras de quem é respeitado no envio não mudaram.
- Aba Transportes (item extra do coordenador): "Retirar (não é transporte)" com confirmação (mesma exclusão do popover; não volta na varredura), nome completo do WhatsApp e "detectado por: PALAVRA" em cada item, visão "Retirados (N)" com "Desfazer". Item já enviado ao CRM: admin/gerente também remove na base da empresa (`zapTransporte.listar` com busca + `zapTransporte.remover`, só no clique); os demais recebem o aviso. "Base da empresa" ganha "Retirar" para staff.
- Campos novos só acrescentados: `Transportador.detectadoPor` e `EstadoTransporte.retirados` (opcionais, não vão ao CRM); método novo `transporteRemover` no service worker.

## Verificado

- `npm run check` sem erros; `npx vitest run`: tudo passa exceto `tests/publicacao.test.ts` (esperado). Testes novos: `lista-negra-clientes-091`, `transportes-retirar-091`.
- E2E `dev/e2e/lista-negra.mjs` (extensão real, painel): bloquear, selo, filtro, desbloquear, sem erros de página.

## Não verificado / pendente

- Nada no WhatsApp real. Retirar na base da empresa só testado com CRM falso (o servidor real `zapTransporte.remover` é `staffProcedure`: admin e manager). Desbloquear com o CRM real fora do ar só pelo comportamento já existente do `desmarcarNaEquipe`.

## Armadilhas encontradas

- O CRM não devolve `nomeHash` em `zapTransporte.listar`: o casamento é por telefone ou pelo hash do nome completo.
- A lista "Bloqueados" não mostra pausas vencidas (não bloqueiam mais); elas continuam na aba Dados.
