# Vita Zap 0.7.67: prévia apagada e "Conferir nas conversas"

- **Agente:** claude
- **Início:** 2026-12-01
- **Status:** concluído (branch; main não tocado)
- **Branch:** `claude/magical-fermi-wrdxjy` (main não tocado)

## Objetivo
Contatos com várias mensagens do atendente ficavam fora em "só conversa minha" (prévia "Mensagem apagada" ou cliente por último). Prévia apagada deixa de
virar "cliente por último"; novo sinal persistente "conversa minha conferida" e botão "Conferir nas conversas" (só leitura) na Prévia.

## Arquivos e áreas que vou tocar
- `extensoes/vita-zap/src/shared/` (filtros, conversa-minha, previa-apagada, banco, exportar, conferir-contato)
- `extensoes/vita-zap/src/content/extrair.ts`, `selectors.ts`; `src/sidepanel/` (Previa, conferir-conversas-motor, trava-whatsapp)
- testes, README, versão 0.7.67

**Não vou tocar em:** CRM Lembretes (raiz), loja Premium, envio, lerConversa.

## Resultado
Prévia apagada ambígua = desconhecido (não "cliente por último"); "Você apagou" = minha. Sinal `conversasMinhas` (followupConfig, aditivo, no backup). Botão "Conferir nas conversas (N)" (40 por rodada, só `lerConversa`). Motivo novo `a lista não mostra mensagem sua ... — use Conferir nas conversas`.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só tests/publicacao.test.ts falha (aceito); `npm run build` ok; dist/manifest.json 0.7.67 sem localhost.

## Não verificado / pendente
WhatsApp real: seletor/ícone de prévia apagada, e se a bolha apagada por nós mantém message-out. Contatos já varridos com prévia apagada precisam de nova varredura (o texto da prévia não é guardado) ou da conferência.

## Armadilhas encontradas
Testes fixavam o texto antigo do motivo (so-conversa-minha, equipe-filtros, e2e, previa-conferir-painel) e a lista de chaves do backup: atualizados.
