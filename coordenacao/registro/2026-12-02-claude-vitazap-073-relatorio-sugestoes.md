# Vita Zap 0.7.73: relatório da campanha por contato e sugestões com um clique

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído na branch (main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
(A) Relatório por contato em cada campanha (situação em palavras simples, resumo, filtro, busca, CSV local).
(B) Sugestões com um clique na faixa do lead (regras locais, avaliadas só ao ver a conversa, nunca agem sozinhas).

## Arquivos e áreas
Só `extensoes/vita-zap/` (src/shared novos, Execucao/Dados no painel, faixa-lead, backup, testes, README, versão).
Não toca em `server/`, `client/`, `api/`, `main`, nem no envio automático.

## Resultado
(A) Botão "Relatório" na aba Envio: tabela por contato (Preparado, Enviado manual/automático, Respondeu observado, Sem resposta observada, Pulado/Fora, Revisar, Anexo N de M), resumo e taxa de resposta observada, filtro, busca, Abrir conversa e Exportar CSV local (`;`, BOM). Legenda fixa: nunca "lido"/"entregue".
(B) Sugestões com um clique: regras locais avaliadas só ao desenhar o cabeçalho da conversa aberta; cartão discreto (máx. 2) com Aplicar/Usar e Agora não (24 h); nota "Sugestão aplicada: ..."; configuração em Dados > "Sugestões com um clique"; interruptor geral DESLIGADO e 4 regras de exemplo desligadas; backup formato 2 com loja opcional `sugestoes`. README seção 3.19.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só `tests/publicacao.test.ts` falha (aceito); `npm run build` ok; dist/manifest.json 0.7.73 sem localhost; zip em /home/user/vita-zap-0.7.73-local.zip.

## Não verificado / pendente
WhatsApp Web real (seletores de mensagem, encaixe visual do cartão, execCommand), Chrome real (link blob do CSV), duas janelas gravando a configuração das sugestões ao mesmo tempo, qualidade do "Respondeu" em campanhas reais.

## Armadilhas encontradas
- `tests/envio-isolado.test.ts` proíbe "send"/"enviar" no content script fora de `envio-humano.ts`/`execucao.ts`: os arquivos novos de `content/crm/` evitam essas palavras (o texto do cartão diz "colocar na caixa").
- React restaura o valor de checkbox controlado depois do handler: ler `e.target.checked` dentro de uma função assíncrona dava o valor antigo (corrigido em `Sugestoes.tsx`; um teste cobre).
- A faixa do lead só existe com login no CRM; por isso o cartão de sugestões é um host próprio (`vita-zap-sugestao`), ancorado na faixa quando ela está na tela.
