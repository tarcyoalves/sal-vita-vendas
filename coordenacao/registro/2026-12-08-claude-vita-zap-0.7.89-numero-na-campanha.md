# Vita Zap 0.7.89: a campanha lê o número de cada contato

- **Agente:** claude
- **Início:** 2026-12-08 BRT
- **Fim:** 2026-12-08 BRT
- **Status:** concluído
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido do dono ("preciso que seja tudo automatizado"): durante uma campanha a leitura automática do número ao abrir a conversa fica parada de propósito (não abre o painel no meio de um envio), então os contatos da campanha ficavam sem número.

## Arquivos e áreas que toquei

- `extensoes/vita-zap/src/sidepanel/executor.ts` (dependência `aposConcluir`, com teto de 15 s)
- `extensoes/vita-zap/src/sidepanel/equipe.ts` (`lerNumeroDepoisDoEnvio`)
- `Execucao.tsx`, `Followup.tsx`, `Reativacao.tsx` (ligação)
- `tests/numero-depois-do-envio-089.test.ts`, testes de versão; manifest e package (0.7.89)

## Resultado

Depois que cada contato fica completo (texto e anexos), com a conversa dele ainda aberta e antes do intervalo para o próximo, a campanha lê o número se ainda não for conhecido (só leitura). Cliente vai para o contato; os demais, para a memória de telefones. Falha ou demora não seguram a campanha.

## Pendente

Confirmar no WhatsApp real numa campanha.
