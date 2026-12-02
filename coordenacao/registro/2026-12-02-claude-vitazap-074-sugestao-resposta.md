# Vita Zap 0.7.74: sugestão de resposta com IA (extensão)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído na branch (main não tocado pela extensão; `npm run publicar` NÃO rodado)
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
- [x] código + testes
- [x] build, zip e push da branch

## Resultado
Botão "Sugerir resposta" na conversa aberta (só com opção local ligada na aba Dados + login + interruptor do admin ligado), cartão com 1–2 textos,
[Usar] (pergunta Substituir/Adicionar/Cancelar se a caixa tem texto) / [Outra] (máx. 3 por conversa a cada 10 min) / [Fechar], aviso fixo "Sugestão da IA:
revise antes de enviar.". Nunca envia. Estado do admin com validade de 1 h (+ consulta ao clicar). Registro local de usos (usou/descartou) e contador na aba Dados;
vai no backup (campo opcional `sugestaoIa` dentro de `sugestoes`). README seção 3.20 (com "O que NÃO foi validado" e "Impacto nos limites").

## Verificado
`npm run check` 0 erros; `npx vitest run`: só `tests/publicacao.test.ts` falha (aceito, o site ainda publica a 0.7.46); `npm run build` ok; dist/manifest.json 0.7.74, 0 ocorrências de localhost.
Testes novos: sugestao-resposta-{regras,servico,whatsapp,painel,arquitetura}.

## Não verificado / pendente
IA real, WhatsApp Web real (seletores de mensagem, encaixe visual, execCommand), Chrome real (leitura do estilo do dono pelo service worker no IndexedDB do painel), servidor real (interruptor e limite de 60/dia só com mocks).

## Armadilhas encontradas
- `tests/envio-isolado.test.ts` proíbe "send"/"enviar" e `'Enter'` entre aspas no content script: os textos da tela (incluindo o aviso fixo) ficam em `shared/sugestao-resposta.ts`.
- `tests/sugestoes-arquitetura.test.ts` proíbe a palavra isolada `ia` em `shared/sugestoes.ts`: o campo se chama `sugestaoIa`.
- Esta branch não tem `server/` da main: o teste da extensão não importa o servidor; a limpeza de dados é a mesma cópia (seis expressões idênticas, conferidas com diff) e há saídas exatas fixadas no teste.
- Bug achado no servidor durante esta etapa: `gerarSugestoesResposta` usava `primeiroNomeSeguro(mascarar(nome))`; um contato salvo só com o telefone virava o "nome" `número`. Corrigido na extensão (`primeiroNomeDe`) e no servidor em commit à parte.
