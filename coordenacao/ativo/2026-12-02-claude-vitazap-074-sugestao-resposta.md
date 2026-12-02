# Vita Zap 0.7.74: sugestão de resposta com IA (extensão)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** (preencher)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (main não é tocado; `npm run publicar` NÃO será rodado)

## Objetivo
Botão "Sugerir resposta" na conversa aberta (só com o interruptor do admin ligado no servidor E a opção local ligada na aba Dados),
que manda um trecho limpo da conversa à IA do CRM (`zapIa.sugerirResposta`, já em main, commit 4fc2d5a) e mostra 1 a 2 textos para
[Usar] / [Outra] / [Fechar]. Nunca envia; o atendente revisa.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/sugestao-resposta.ts` (novo), `src/shared/servico-sugestao-resposta.ts` (novo), `servico-crm.ts`,
`leads.ts`, `sugestoes.ts` (campo opcional `ia`), `src/content/crm/sugestao-resposta*.ts` (novos), `src/content/crm/index.ts`,
`src/background/crm-sync.ts`, `src/sidepanel/SugestaoRespostaIa.tsx` (novo) e `Dados.tsx`, testes, README, versão 0.7.74.

**Não vou tocar em:** `server/`, `client/`, `api/`, o envio automático, nem a pasta `dist` publicada.

## Progresso
- [ ] código + testes
- [ ] build, zip e push da branch
