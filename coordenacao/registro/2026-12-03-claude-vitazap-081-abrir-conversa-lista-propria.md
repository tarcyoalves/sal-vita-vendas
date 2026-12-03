# Vita Zap 0.7.81 - abrir conversa certa a partir da lista propria + previa sem nomes de icone

- **Agente:** claude
- **Inicio:** 2026-12-03 BRT
- **Fim:** 2026-12-03 BRT
- **Status:** concluído
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Bug urgente da 0.7.80: ao clicar num contato na lista propria (aba "Negociando"), a busca do
WhatsApp e preenchida mas a conversa que fica aberta e a anterior (risco de escrever ao contato
errado). Corrigir a abertura (identidade conferida, lista sai da frente, aviso se falhar) e a
previa da ultima mensagem que mostra nomes de icones ("wds-ic-read").

## Arquivos e areas que vou tocar

- `extensoes/vita-zap/src/content/crm/lista-propria.ts`, `acao-pendente.ts`, `barra-superior.ts`
- `extensoes/vita-zap/src/content/execucao.ts`, `lista.ts`, `varredura.ts`, `abrir-conversa.ts`
- `extensoes/vita-zap/tests/`, README, package.json/lock, manifest (versao 0.7.81)

**Nao vou tocar em:** `server/`, `client/`, `api/`, `main`.

## Progresso

- [x] reproduzir (harness Playwright + vitest) - [x] corrigir abertura - [x] corrigir previa - [x] repassar abas - [x] autoteste + retrato - [x] versao 0.7.81, portoes, zip

---

## Resultado

Clicar num contato na lista propria abre a conversa certa (identidade estrita, lista sai da frente, aviso claro se falhar, busca limpa); previa sem nomes de icone; botoes "Verificar se esta tudo funcionando" e "Gerar retrato do WhatsApp (para suporte)" na aba Dados; script `dev/falso-do-retrato.mjs`.

## Verificado

- `npm run check` 0 erros; `npx vitest run`: unica falha `tests/publicacao.test.ts` (aceita); `npm run build` ok, dist 0.7.81 sem localhost.
- Harness Playwright: 0.7.80 reproduz o bug (grupo continua aberto, 2 cliques caem no conteiner externo); 0.7.81 abre a conversa certa em todas as abas.

## Nao verificado / pendente

WhatsApp Web real (so o falso fiel). Sem `npm run publicar` e sem merge em main (pedido do dono).

## Armadilhas encontradas

- `cliqueComoPessoa` clica no elemento de DENTRO da linha achado por `elementFromPoint`; com a lista propria cobrindo, cai no conteiner externo e o WhatsApp ignora. Nao confie em "clicou" sem conferir o cabecalho.
- Testes `envio-isolado` proibem as palavras send/enviar em src/content fora de envio-humano/execucao: nao tente contornar renomeando.
