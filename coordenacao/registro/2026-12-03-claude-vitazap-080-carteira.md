# Vita Zap 0.7.80: Carteira do CRM, etiqueta de cliente x interna, telefone automático, campanha por etiqueta e editar aba

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** concluído na branch (nada publicado; sem merge em `main`)
- **Branch:** `claude/magical-fermi-wrdxjy` (extensão; não toca em `main`, `server/`, `client/`, `api/`)

## Objetivo

A extensão passa a usar `trpc.zapCarteira.*` (já em `main`, commit 44512b4): o que o atendente marca nos clientes (fase, etiquetas de cliente, notas, lead, telefone)
fica gravado no CRM. Junto: etiqueta de cliente x interna, telefone lido sozinho com a pergunta "Vincular?", campanha por etiqueta e editar aba personalizada.

## Arquivos e áreas tocadas

- `extensoes/vita-zap/` (src/shared, src/content, src/sidepanel, src/background, tests, README.md, package.json, package-lock.json, public/manifest.json)

Não tocado: `server/`, `client/`, `api/`, `main`.

## Resultado

Ver `extensoes/vita-zap/README.md`, seção 3.26 (inclui "Impacto nos limites" com as chamadas ao CRM por ação e "O que NÃO foi validado").

- Etiqueta de cliente (tem `crmId`) x interna (só neste computador), tipo perguntado ao criar, "Tornar etiqueta de cliente".
- Carteira: foto confirmada por contato (pendente = diferença), envio 3 s depois da marcação / ao abrir o painel / janela do backup, puxar do CRM (10 min, botão), recusas sem insistir, fase com fonte única (`zapCarteira` por baixo do funil; `zapFunil` só como reserva, transferir e histórico).
- Telefone automático (`data-id`; Dados do contato 1x/7 dias, só parado e sem digitação) e "Lead encontrado. Vincular?" (nunca vincula sozinho).
- Nova campanha por etiqueta (na aba 2. Prévia), editar/ordenar/colorir aba personalizada, backup com `lojas.carteira` opcional.

## Verificado

- `npm run check` 0 erros; `npx vitest run`: única falha `tests/publicacao.test.ts` (o site publica 0.7.46); `npm run build`.
- Roteiro Playwright com WhatsApp falso e CRM falso: 15 de 15 passos.

## Não verificado / pendente

CRM real (Neon, migração, concorrência), WhatsApp Web real (encaixe da faixa "Lead encontrado", painel Cliente novo), espelho das etiquetas no lead feito pelo servidor (não simulado).

## Armadilhas encontradas

- Testes antigos dependiam de o lead ser vinculado sozinho com o telefone lido da conversa: ganharam `contatoLegado` (telefone sem origem continua vinculando como antes).
- O teste de arquitetura do content script proíbe `keydown` em qualquer arquivo: a detecção de "digitando" usa o evento `input`.
- `listar` do servidor sem `desde` só traz quem está na Carteira: a primeira puxada pede `desde` de 2000 para saber também quem já saiu.
- `sincronizar` com fase `null` num contato fora da Carteira volta como `ignorado` (`sem_criterio`): para o funil isso significa "tirar deu certo".
