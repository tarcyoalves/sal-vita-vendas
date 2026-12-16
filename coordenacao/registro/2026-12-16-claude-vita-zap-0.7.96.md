# Vita Zap 0.7.96: pilha de avisos de lembrete e desvincular lead

- **Agente:** claude
- **Início:** 2026-12-16 BRT
- **Fim:** 2026-12-16 BRT
- **Status:** concluído (na branch; não vai para `main`)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido do dono: (1) os avisos de lembrete vencido no WhatsApp Web apareciam um por cima do outro, ilegíveis; fazer uma pilha organizada (máx. 3 + "e mais N"), sem repetir. (2) Permitir desvincular um lead vinculado por engano ao contato.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/crm/` (`popover.ts`, `estilo.ts`, `index.ts`, `faixa-lead.ts`, novo módulo de avisos de lembrete)
- `extensoes/vita-zap/src/shared/` (vínculos, recusa, `carteira-remoto.ts`, `alinhar-etiquetas.ts` se preciso)
- `extensoes/vita-zap/src/background/lembretes.ts` (campo extra na mensagem)
- `extensoes/vita-zap/tests/`, README, manifest/package/package-lock (0.7.96)
- `coordenacao/`

**Não vou tocar em:** servidor (`server/`, `main`).

## Progresso

- [x] Pilha de avisos e testes
- [x] Desvincular lead e testes
- [x] Versão, build, zip, screenshot

---

## Resultado

1. Avisos de lembrete vencido: pilha organizada (um embaixo do outro, no máximo 3 + "e mais N lembretes" que abre a aba Lembretes do painel), cada cartão com "Abrir conversa" e fechar, ícone de relógio em SVG; mesmo lembrete não duplica e, fechado, só volta em disparo novo (`disparadoEm`). Os avisos comuns (`mostrarAviso`) também empilham em vez de se sobrepor.
2. "Desvincular lead" na faixa do lead, com confirmação. Remove todas as chaves do contato (id, telefone, nome, aliases) em `vz.crm.vinculos`, grava a recusa em `vz.crm.desvinculos` (o mesmo lead não volta sozinho nem como sugestão; outros leads sim), manda `taskId: null` à Carteira (o servidor já aceita), tira o telefone que só veio do lead (origem `lead`), faixa volta a "Vincular a um lead / Criar lead".

## Commits

Ver `git log` da branch `claude/magical-fermi-wrdxjy` (feat(vita-zap): bump to 0.7.96 ...). Não estão em `main`.

## Verificado

- `npm run check`: 0 erros. `npx vitest run`: 3170 passam; falham só `tests/publicacao.test.ts` (esperado) e `tests/pedido-painel.test.ts` (pré-existente, mensagem de aviso diferente; não mexi).
- E2E `dev/e2e/lembretes.mjs` (extensão real + WhatsApp falso): 3 cartões sem sobreposição + "e mais 2 lembretes".

## Não verificado / pendente

- WhatsApp real; CRM real (contra o servidor só o falso). Pendência de servidor: nenhuma (`zapCarteira.sincronizar` já aceita `taskId: null`).

## Armadilhas

- O telefone achando o lead de novo VINCULAVA sozinho (contato com telefone manual/antigo): sem a recusa persistente o desvínculo não valia.
- Só se manda "sem lead" à Carteira se houver recusa gravada pelo usuário; vínculo que sumiu do armazenamento por outro motivo nunca apaga o do CRM.
