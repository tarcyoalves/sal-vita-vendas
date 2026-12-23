---
name: vita-zap
description: Manutenção e evolução da extensão Vita Zap (Chrome MV3, CRM dentro do WhatsApp Web) e da integração dela com o CRM Lembretes, versão 0.7.84. Use para QUALQUER pedido sobre a extensão: print do WhatsApp Web com a barra "VZ" mostrando erro, Carteira do CRM, etiquetas e abas de etiquetas, funil e fases, campanhas e envio, varredura, prévia, follow-up, triagem, backup, telefones que não aparecem, contatos repetidos ou duplicados, "Dados do contato", lista própria, faixa do lead, autoteste ou retrato do WhatsApp.
---

# Vita Zap 0.7.84: como diagnosticar, corrigir e entregar

Responda em português do Brasil, simples e direto (o dono não é programador, sem emojis). Leia arquivos por trechos (`grep -n`, `sed -n 'A,Bp'`), nunca bundles. Contexto completo: `HANDOFF-ANTIGRAVITY.md` na raiz. Se este texto e o código discordarem, o código vence: corrija este texto.

## 0. Antes de tudo

1. **Branch:** a extensão vive em `claude/magical-fermi-wrdxjy` (`git branch --show-current`). Ela diverge de `main` e **não se mescla**. Trabalhe e commite só nela. Nunca toque em `main`.
2. **Coordenação (obrigatório, toda sessão):** leia `coordenacao/ativo/`; crie sua reivindicação `coordenacao/ativo/AAAA-MM-DD-agente-assunto.md` a partir de `coordenacao/MODELO.md` (arquivos e áreas que vai tocar, `Branch: claude/magical-fermi-wrdxjy`); **commite e publique antes de codar**; atualize o progresso; ao terminar mova para `coordenacao/registro/` com o que fez, o que ficou pendente e a versão entregue. Como a branch não vai para `main`, avise o dono a cada reivindicação e conclusão. Não edite reivindicação de outro agente.
3. **Repositório público:** nunca escreva valor de variável, senha, token, chave, e-mail, telefone, nome de cliente ou achado de segurança não corrigido em arquivo versionado. Dados de teste sempre fictícios.
4. Não altere produção, pagamento, documento fiscal, envio a terceiros, credencial, infraestrutura ou configuração persistente sem autorização explícita do dono (Tarcyo). Não rode `npm run publicar` sem aprovação dele.

## 1. Onde está cada coisa (`extensoes/vita-zap/`)

| Área | Arquivos |
|---|---|
| Seletores do WhatsApp (todos) | `src/content/selectors.ts` |
| Abrir conversa (cliques simulados, único) | `src/content/abrir-conversa.ts`; abertura estrita: `abrirConversaEstrita` em `src/content/execucao.ts` |
| Envio automático opcional (único) | `src/content/envio-humano.ts` |
| Navegação do painel, fila "Agora", nome curto, textos recolhidos (0.8.0) | `src/sidepanel/` (`abas.ts` com `AREAS`, `Navegacao.tsx`, `Agora.tsx`, `Nome.tsx`, `Grupo.tsx`, `explicacoes.ts`), `src/shared/fila-do-dia.ts`, `src/shared/nome-exibido.ts`; telas: `node dev/e2e/telas.mjs` |
| Barra VZ, faixa do lead, abas, lista própria, painéis | `src/content/crm/` (`barra-superior.ts`, `faixa-lead.ts`, `lista-propria.ts`, `painel-*.ts`, `dados-do-contato.ts`, `telefone-automatico.ts`) |
| Varredura e leitura da lista | `src/content/varredura.ts`, `extrair.ts`, `lista.ts` |
| Diagnóstico | `src/content/autoteste.ts`, `retrato.ts`, `src/shared/autoteste.ts`, `src/sidepanel/autoteste-motor.ts` |
| Painel lateral (React) | `src/sidepanel/` (`Hoje`, `Clientes`, `Funil`, `Varredura`, `Previa`, `Dados`, `CarteiraCrm`, `BuscarTelefones`, `Repetidos`...) |
| Service worker | `src/background/` (lembretes, backup no CRM, histórico, externo) |
| Regras puras (testáveis) | `src/shared/` |
| Dados locais | `src/shared/repositorio-local.ts` (único que usa `chrome.storage`), `banco.ts` (IndexedDB `vita-zap`) |
| Carteira, funil, backup | `carteira-sync.ts`, `carteira-contatos.ts`, `servico-carteira.ts`; `funil-sync.ts`, `servico-funil.ts`; `backup-crm.ts`, `servico-backup.ts` |
| Memória de contato | `memoria-contato.ts`, `sumiu-whatsapp.ts`, `duplicados.ts`, `telefone-auto.ts`, `buscar-telefones.ts` |
| Ferramentas | `dev/` (`harness.html`, `falso-whatsapp-fiel.html`, `falso-do-retrato.mjs`, `servir.mjs`, `publicar.mjs`, `zip-local.mjs`, `e2e/`) |
| Falsos para teste | `tests/ajuda/` (`chrome-falso`, `crm-falso`, `carteira-falsa`, `funil-falso`, `whatsapp-*-falso`) |

Servidor (CRM) está em `main`, não nesta branch: `git fetch origin main` e `git show origin/main:server/routers/zapCarteira.ts` (idem `zapFunil`, `zapBackup`, `zapIa`, `zapCrm`, `zapContatos`, `tasks`). Routers `zap*` usados: Carteira (`sincronizar`, `listar`, `remover`, `criarEtiqueta`), Funil (`listar`, `salvar`, `transferir`, `historico`, `atendentes`), Backup (`enviar`, `listarMeus`, `baixar`), IA, Crm (agendamentos, compras), Contatos (opt-out). Contratos usam `.strict()`: campo novo só passa depois que o servidor o aceitar, e a extensão precisa funcionar sem ele.

Fluxo: WhatsApp Web (DOM) <-> content script <-> painel lateral (motores longos; fechar o painel pausa tudo) <-> service worker <-> CRM (tRPC, sessão por cookie do navegador, senha nunca guardada).

## 2. Procedimento para uma correção típica

1. **Entenda o sintoma** (print, texto do dono). Procure na tabela da seção 3.
2. **Reivindique** (seção 0) e publique.
3. **Se o problema só acontece no WhatsApp real,** peça o **autoteste** (aba Dados, "Verificar se está tudo funcionando") e o **retrato** ("Gerar retrato do WhatsApp (para suporte)"). Nunca chute seletor. Veja seção 5.
4. **Reproduza num teste primeiro** (vitest, jsdom, com a estrutura do retrato ou HTML reduzido; dados fictícios). O teste tem de falhar do jeito que o dono viu.
5. **Corrija** o mínimo: seletor novo vai em `selectors.ts` como alternativa a mais (não remova as antigas); regra de negócio em `src/shared/` (pura); o painel e o content só chamam.
6. **Rode os portões** (seção 4). Se um teste de arquitetura reclamar, ajuste o código novo, nunca o teste.
7. **Prove ponta a ponta** quando mexer em tela ou no DOM: `node dev/e2e/rodar.mjs` (e `telefones.mjs`, `abas.mjs`) com o `dist/` recém-construído.
8. **Suba a versão** (manifest, package.json, package-lock.json, mesma versão) e acrescente a seção no README (`3.x`).
9. **Gere o zip local** (seção 4) e **commite** só os arquivos da mudança (`git diff --stat`; nada de `git add .`).
10. **Feche a coordenação:** `git mv` da reivindicação para `registro/` (resultado, commits, verificado, não verificado, armadilhas) e publique na branch: `git push -u origin claude/magical-fermi-wrdxjy`.
11. **Responda ao dono** (seção 6).

## 3. Sintoma, onde olhar

| Sintoma | Onde olhar / causa provável |
|---|---|
| Clicar num contato da aba (Negociando, etiqueta) deixa a conversa errada aberta | `lista-propria.ts`, `abrirConversaEstrita`, `abrir-conversa.ts`. Clique no contêiner externo da linha é ignorado pelo WhatsApp; confira o cabeçalho depois de abrir (0.7.81) |
| "Dados do contato" não abre; telefone não é lido; "Lead -" e "Telefone -" na Carteira | `src/content/crm/dados-do-contato.ts`, `selectors.ts` (`botaoDadosContato`, gaveta `chat-info-drawer`, `contact-info-secondary-title`). Só o botão `conversation-info-header-button` abre; `data-id` das mensagens não traz telefone. Teste `dados-contato-retrato-real` (0.7.84) |
| Lead não aparece vinculado na Carteira, mas a faixa acha | `servico-carteira.ts`/`carteira-contatos.ts`: vínculo por id, telefone, `nome` **e aliases** (0.7.83) |
| Cliente com conversa antiga sumiu das listas | `memoria-contato.ts` (`fundirContato`): a data nunca recua; marca `saiuDoWhatsappEm`; lista "Falei e sumiu do WhatsApp" na aba Hoje (0.7.82) |
| Contatos repetidos (mesma pessoa, dois nomes) | `duplicados.ts`, `Repetidos.tsx`: aviso, "Juntar" só por clique, "Não são a mesma pessoa". Follow-ups, reativações e responsável do funil não são juntados (pendência) |
| Contato sem telefone | "Ler telefone desta conversa" na faixa; "Buscar telefones" na aba Dados (`buscar-telefones.ts`, `buscar-telefone.ts`). Telefone lido sozinho nunca vincula lead sem perguntar |
| "Dados do contato" falhou e não tenta de novo | Falha vale 1 dia, sucesso 7 (0.7.84). Procure a marca em `telefone-conhecido.ts`/`telefone-automatico.ts` |
| Aviso "A extensão não respondeu", barra duplicada, versão antiga | Aba com content script antigo: **F5** no WhatsApp depois de recarregar a extensão |
| Prévia mostra "wds-ic-read" ou nome de ícone | `previa-icones.ts`, `SELETORES.elementoDeIcone` (0.7.81) |
| "Não encontrei a caixa de busca" | `SELETORES.caixaBusca` (o `aria-label` some com texto; use `data-tab="3"`) |
| Etiquetas: aba errada, nome longo, etiqueta de cliente | `grupos-etiqueta.ts`, `etiqueta-cliente.ts`, `popover.ts`; abas Cliente, Corretor de sal, Transportadoras, Outras (0.7.83) |
| Quem tem retorno marcado ainda está em "Em negociação" | `agendados.ts`: lembrete local, do lead ou do CRM em cache move para "Agendados" |
| Campanha não cola / abre conversa errada | `execucao.ts`, `conversa-estrita`, `classificarConversa` (grupo x individual); abertura estrita por identidade, nunca por aproximação |
| Auto-envio apertou "Programar mensagem" | `envio-humano.ts` (0.7.64): nunca confunda os botões |
| Funil não sincroniza / fase voltou | `funil-sync.ts`, `servico-funil.ts`: marcas pendentes, recusa do servidor reverte, primeira sincronização funde |
| Backup não chega ao CRM | `background/backup-crm.ts` (alarmes 11:45 e 17:45), `backup-crm.ts`; sem login ou sem a Carteira no servidor, nenhuma chamada é feita |
| Contagem de dias errada | `datas.ts` (fuso de Fortaleza), `memoria-contato.ts` (quem saiu do WhatsApp conta pela data guardada) |
| Teste `publicacao.test.ts` falha | **Esperado.** Só se resolve com `npm run publicar`, e só com aprovação do dono |

## 4. Portões, build e zip

```bash
cd extensoes/vita-zap
npm run check            # tsc --noEmit, zero erros
npx vitest run           # ~2.889 testes; só tests/publicacao.test.ts pode falhar
npm run build            # dist/ (painel + content script); manifesto de produção sem localhost
node dev/zip-local.mjs ../vita-zap-<versao>.zip    # zip local; NÃO publica nada
```

- Conferir antes de zipar: `grep '"version"' dist/manifest.json`.
- E2E: `npm i --no-save playwright`, depois `node dev/e2e/rodar.mjs` / `telefones.mjs` / `abas.mjs` (Chrome com `--load-extension=dist`, WhatsApp falso servido como `https://web.whatsapp.com/`; variáveis opcionais `PLAYWRIGHT_PATH`, `CHROME_PATH`, `SAIDA_E2E`).
- `npm run publicar` publica no site: **proibido sem aprovação explícita do dono**.
- Se tocar no CRM (isso é `main`, sessão separada, skill `sal-vita-crm`): `npm run check && npm test`; coluna nova exige `SCHEMA_VERSION` + `npm run schema:lock` + `api/bundle.js` regenerado no mesmo commit.
- Commit em inglês, terminando com as linhas de autoria exigidas pela sessão. Nunca force-push; nunca `main`.

## 5. Diagnóstico no WhatsApp real

Você não vê o WhatsApp do dono. Peça, na aba **Dados**:

- **"Verificar se está tudo funcionando"**: autoteste de 9 passos, só leitura. Cada passo dá OK, ATENÇÃO ou FALHOU com motivo. Peça o resultado (print ou texto).
- **"Gerar retrato do WhatsApp (para suporte)"**: grava um `.json` anônimo da estrutura do DOM (sem nomes, números nem mensagens). Reproduza: `node dev/falso-do-retrato.mjs retrato.json falso.html` e construa o teste a partir dessa estrutura.

Lição do retrato de 12/2026: o cabeçalho da conversa tem `button[data-testid="conversation-info-header-button"]` transparente por cima do nome (só ele abre "Dados do contato"); gaveta `data-testid="chat-info-drawer"`; número em `contact-info-secondary-title`; `data-id` das mensagens não traz mais telefone.

**Regra:** quando algo falha no WhatsApp real, peça autoteste e retrato, **reproduza em teste com a estrutura do retrato, só então corrija**. Peça também a versão em `chrome://extensions`. Não coloque o retrato do dono no repositório.

## 6. Entregar ao dono

Mensagem curta, em português simples: o que mudou na tela; quantos testes passaram; **o que não foi testado** (em geral, o WhatsApp real); o que ele faz:

1. Backup na aba **Dados**.
2. Copiar o conteúdo do zip **por cima da MESMA pasta** da extensão. **Nunca remover a extensão** do Chrome (apaga os dados).
3. Em `chrome://extensions`, recarregar a extensão.
4. **F5** na aba do WhatsApp Web.
5. Aba Dados, "Verificar se está tudo funcionando", e mandar o resultado.

**Um zip só por rodada**, versão final. Só diga que está pronto depois de testes, WhatsApp falso e autoteste real pedido.

## 7. Regras que nunca se quebram

- **Nunca retire nem esconda uma funcionalidade já aprovada pelo dono** (botão, filtro, opção, etapa) sem ele pedir. Ao acrescentar uma etapa automática a um fluxo, os controles que ele já usa (Pausar, Parar) continuam visíveis durante a etapa nova. Reorganizar tela é permitido; sumir com controle, não. Confira com teste de interface. (Erro real: a 0.7.87 escondeu "Pausar varredura" durante a busca de números; corrigido na 0.7.88.)

1. **Nenhum envio automático em massa.** O envio automático é opcional, desligado por padrão, só em `envio-humano.ts`, com reconferência antes do clique. O padrão é colar o texto e o atendente apertar Enter.
2. Sem API da Meta e sem conexão não oficial nova.
3. **Nenhuma consulta periódica nova (polling) ao CRM.** Consulta só por ação do usuário e nas duas janelas do backup (`crm-consumo*`, `backup-crm-arquitetura`).
4. **LGPD:** dado de cliente não vai para serviço de terceiro novo (a IA passa pelo `zapIa` do CRM).
5. Interface em português, **sem emojis**; dados de teste fictícios.
6. **Cliques simulados só em `src/content/abrir-conversa.ts`** (envio em `envio-humano.ts`). `tests/envio-isolado.test.ts` proíbe as palavras "send/enviar" em `src/content` fora de `envio-humano.ts` e `execucao.ts`: não contorne renomeando.
7. **`chrome.storage` só pelo `RepositorioLocal`.**
8. **Identidade do contato é pelo nome**; renomear cria duplicado (existe "Juntar").
9. **Telefone lido sozinho nunca vincula lead sem perguntar.**
10. **Nunca abrir conversa errada:** tudo que lê ou escreve abre por `abrirConversaEstrita` e confere o cabeçalho.
11. Seletores só em `selectors.ts`, com falha fechada; manifesto de produção sem localhost; a `key` do manifesto nunca muda (define o ID da extensão).
12. Nunca remova campo existente do formato de backup ou do IndexedDB: só acrescente (campos opcionais), para backups antigos continuarem válidos.

## 8. Lições já pagas

- A varredura sobrescrevia a data de contato com "sem conversa"; hoje funde.
- O vínculo era procurado só pelo nome guardado; procure também por aliases, id e telefone.
- O clique foi dado no nome em vez do botão do cabeçalho; o falso aceitava e escondeu o erro. Reproduza com o retrato real.
- A marca de 7 dias bloqueava nova tentativa depois de uma falha.
- Aba do WhatsApp com content script antigo exige F5 depois de atualizar.
- "Clicou" não prova que abriu a conversa certa; confira o cabeçalho.

## 9. Pendências conhecidas (só engenharia)

Campo `saiuDoWhatsappEm` na Carteira do CRM (servidor, `main`, opcional); mover etiqueta de cliente para aba interna (decisão do dono); fusão de contatos não junta follow-ups, reativações nem responsável do funil; "Programar mensagem" nativa não conta como agendado; publicação no site só com aprovação; migração para zod 4; posse de tarefa por id em vez de nome. Pendências de segurança e infraestrutura existem e estão com o dono, fora do repositório: não as descreva em arquivo versionado.
