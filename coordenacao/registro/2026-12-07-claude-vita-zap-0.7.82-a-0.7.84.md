# Vita Zap 0.7.82 a 0.7.84: memória de contato, telefones, abas de etiquetas, contatos repetidos e correção do "Dados do contato"

- **Agente:** claude
- **Início:** 2026-12-07 BRT
- **Fim:** 2026-12-07 BRT
- **Status:** parcial (tudo entregue em zip local na branch; nada publicado no site nem em `main`, por decisão do dono)
- **Branch:** `claude/magical-fermi-wrdxjy` (diverge de `main`; não mesclar)

## Objetivo

Três rodadas pedidas pelo dono, cada uma terminando num zip único para ele copiar por cima da pasta da extensão:

1. 0.7.82: a extensão não pode "esquecer" quem já teve conversa só porque o WhatsApp Web deixou de mostrá-la.
2. 0.7.83: o lead e o telefone que a faixa conhece precisam chegar à Carteira do CRM; achar telefones faltantes; abas de etiquetas; "Agendados"; contatos repetidos.
3. 0.7.84: no WhatsApp real o autoteste e o retrato mostraram que "Dados do contato" não abria; corrigir com a estrutura real do retrato.

## Arquivos e áreas que toquei

- `extensoes/vita-zap/src/**` e `extensoes/vita-zap/tests/**` (versão 0.7.82, 0.7.83, 0.7.84 em `public/manifest.json`, `package.json`, `package-lock.json`, README).
- Não toquei em `server/`, `client/`, `api/` nem em `main`.

## Progresso

- [x] 0.7.82 memória permanente de contato, lista "Falei e sumiu do WhatsApp", telefone guardado antes de a conversa sumir, lembrete sugerido pelo texto, aviso de histórico ampliado
- [x] 0.7.83 lead e telefone da faixa para a Carteira, leitura robusta de "Dados do contato", botão "Buscar telefones", abas de etiquetas, "Agendados", contatos repetidos com "Juntar"
- [x] 0.7.83b remover da Carteira do CRM o registro antigo depois de juntar contatos repetidos
- [x] 0.7.84 abrir "Dados do contato" pelo botão transparente do cabeçalho; ler o número em `contact-info-secondary-title`; `data-id` das mensagens não traz mais telefone
- [ ] Publicar no site (`npm run publicar`): depende de aprovação explícita do dono

---

## Resultado

- **0.7.82:** `src/shared/memoria-contato.ts` funde o que a varredura lê com o que já estava guardado (a última data nunca recua nem some; marca `saiuDoWhatsappEm` só com prova). "Limpar lista" preserva a memória. Lista "Falei e sumiu do WhatsApp" na aba Hoje. Sugestão de lembrete pelo texto do cliente (`retorno-sugerido.ts`, regra pura e local).
- **0.7.83:** a Carteira passa a achar o vínculo do lead também pelos aliases do contato; o telefone do lead vinculado vai ao contato; botão "Buscar telefones dos clientes sem número"; abas de etiquetas (Cliente, Corretor de sal, Transportadoras, Outras, personalizadas); quem tem retorno futuro sai de "Em negociação" e vai para "Agendados"; aviso de contato repetido com "Juntar" só por clique e "Não são a mesma pessoa" gravado.
- **0.7.84:** o botão `conversation-info-header-button` (transparente, por cima do nome) é o único que abre "Dados do contato"; o número fica em `contact-info-secondary-title`. Teste novo `tests/dados-contato-retrato-real.test.ts`, escrito a partir do retrato anônimo do WhatsApp real.

## Commits (todos só na branch)

- `097b45eb` 0.7.82
- `177f16fa` 0.7.83
- `8239cf8a` remoção do registro antigo da Carteira após a fusão
- `54b20d85` texto do aviso de fusão
- `8cd046db` 0.7.84

Não estão em `main` e não devem estar: confira com `git merge-base --is-ancestor <hash> origin/main` (resposta esperada: não).

## Verificado

- `npm run check` na extensão: 0 erros.
- `npx vitest run` na extensão: 2.889 testes, 2.888 passando; a única falha é `tests/publicacao.test.ts`, de propósito (o site não recebeu a 0.7.84).
- Ponta a ponta com a extensão real no Chrome contra o WhatsApp falso do harness (scripts em `extensoes/vita-zap/dev/e2e/`): varredura com e sem a conversa (data preservada, marca, lista), botão "Buscar telefones" com painel de dados falso, popover de etiquetas com abas e nome longo.

## Não verificado / pendente

- **WhatsApp Web real:** a 0.7.84 foi escrita a partir do retrato do dono, mas o dono ainda precisa rodar "Verificar se está tudo funcionando" depois de instalar o zip e mandar o resultado. Os passos 3 e 4 do autoteste (abrir conversas e ler o telefone) eram os que falhavam.
- Campo `saiuDoWhatsappEm` na Carteira do CRM (opcional, lado servidor, em `main`): a extensão funciona sem ele.
- Mover a etiqueta de cliente para uma aba interna: decisão do dono.
- Na fusão de contatos, follow-ups, reativações e responsável do funil não são juntados.
- "Programar mensagem" nativa do WhatsApp não conta como agendado.
- Publicação no site, migração para zod 4 e posse de tarefa por id em vez de nome.

## Armadilhas encontradas

- O WhatsApp real mudou o cabeçalho: o nome é um `span` e o clique nele não faz nada; só o botão transparente por cima abre a gaveta. O WhatsApp falso antigo aceitava o clique no nome, por isso os testes passavam e o real falhava. Reproduza sempre com a estrutura do retrato.
- O `data-id` das mensagens passou a usar identificador sem telefone: não use mais como fonte do número.
- Marca de leitura "falhou há 7 dias" bloqueava nova tentativa depois de uma falha: falha vale 1 dia, sucesso vale 7.
- Aba do WhatsApp aberta com o content script antigo precisa de F5 depois de atualizar a extensão.
- Esta branch não tem os routers `zapCarteira`, `zapFunil` e `zapBackup` do servidor: eles só existem em `main`. Para ler o contrato do servidor use `git show origin/main:server/routers/<arquivo>.ts`.
