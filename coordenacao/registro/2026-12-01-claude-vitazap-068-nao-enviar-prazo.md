# Vita Zap 0.7.68: "Não enviar mais" com prazo

- **Agente:** claude
- **Início/Fim:** 2026-12-01
- **Status:** concluído (branch `claude/magical-fermi-wrdxjy`; main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Escolher o prazo ao marcar "Não enviar mais" (30/60/90 dias, até uma data, definitivo) com observação de até 200 caracteres.

## Arquivos e áreas
`extensoes/vita-zap/src/shared/{bloqueio,banco,exportar,filtros,equipe}.ts`, `src/sidepanel/{EscolherBloqueio,Dados,Execucao,Followup,Reativacao,PedirIa,Previa,sincronia-equipe,executor,followup-motor,reativacao-motor,pedido-motor}`, testes, README. Servidor do CRM: NÃO tocado.

## Resultado
Pausa local (campo `ate`), definitivo como sempre; ver README seção 3.14. Servidor não tem campo de prazo: a pausa vale só neste computador (mudança de servidor descrita no README).

## Verificado
`npm run check` 0 erros; `npx vitest run`: só tests/publicacao.test.ts falha (aceito); `npm run build` ok; dist/manifest.json 0.7.68 sem localhost.

## Não verificado / pendente
WhatsApp real; servidor do CRM (colunas `ate`/`obs`) não alterado; `por` (quem marcou) não é preenchido pela UI.

## Armadilhas encontradas
`listarNaoEnviar` agora filtra por vigência (consumidores antigos ficam seguros); a sincronização usa `listarNaoEnviarDefinitivos`. Testes dos painéis (Pedir à IA, Reativação) passaram a clicar em "Confirmar" na escolha de prazo.
