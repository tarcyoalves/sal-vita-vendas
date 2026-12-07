# Handoff para o Antigravity: Vita Zap e CRM Sal Vita

Escrito em 07/12/2026, ao fim da versão 0.7.84 da extensão. Para quem continua o trabalho (Antigravity ou qualquer outra IA). Quando este arquivo e o código discordarem, o código vence: corrija este arquivo.

**O repositório é público.** Nada de valor de variável de ambiente, senha, token, chave, e-mail, telefone, nome de cliente ou nome de conta/projeto de provedor em arquivo versionado. Nome de variável (como `DATABASE_URL`) pode.

## Índice

1. [Produtos](#1-produtos)
2. [Mapa do repositório e das branches](#2-mapa-do-repositório-e-das-branches)
3. [Arquitetura da extensão](#3-arquitetura-da-extensão)
4. [O que o CRM oferece à extensão](#4-o-que-o-crm-oferece-à-extensão)
5. [Rodar, testar, gerar o zip e entregar](#5-rodar-testar-gerar-o-zip-e-entregar)
6. [Diagnóstico no WhatsApp real](#6-diagnóstico-no-whatsapp-real)
7. [Histórico de versões 0.7.64 a 0.7.84](#7-histórico-de-versões-0764-a-0784)
8. [Regras invioláveis](#8-regras-invioláveis)
9. [Coordenação entre agentes](#9-coordenação-entre-agentes)
10. [Como falar com o dono](#10-como-falar-com-o-dono)
11. [Pendências](#11-pendências)
12. [Lições (erros já cometidos)](#12-lições-erros-já-cometidos)

Skills prontas (leia a que combina com o pedido): `.agents/skills/vita-zap/SKILL.md` (extensão) e `.agents/skills/sal-vita-crm/SKILL.md` (CRM e loja). Complementares: `whatsapp-web-dom`, `wa-extension-quality-gates`, `playwright-extension-testing`.

---

## 1. Produtos

| Produto | O que é | Onde vive |
|---|---|---|
| CRM Lembretes | Gestão de vendas, tarefas e lembretes da Sal Vita (atendentes e admin) | `main`, domínio de lembretes |
| Loja Premium | Loja e landing do sal Premium, banco próprio | `main`, domínio premium |
| Vita Zap | Extensão do Chrome (Manifest V3) que põe um CRM dentro do WhatsApp Web: abas, etiquetas, funil, campanhas "uma tecla", follow-up, backup | pasta `extensoes/vita-zap/` |

A extensão conversa com o CRM Lembretes por tRPC (seção 4). A loja Premium não tem relação com ela.

## 2. Mapa do repositório e das branches

- **`main`**: CRM + Loja. **Cada push em `main` publica em produção** (deploy automático). Nunca force-push. Contém os routers do servidor que a extensão usa (`zap*`).
- **`claude/magical-fermi-wrdxjy`**: onde a extensão Vita Zap evoluiu (0.7.46 até 0.7.84). **Diverge de `main` (em 07/12/2026: 165 commits só em `main` e 100 só nela) e não deve ser mesclada nem rebaseada em `main`.** Trabalhe e commite só nela quando o assunto for a extensão. Nunca toque em `main` por causa dela.
- Nesta branch o `server/` é mais antigo que o de `main`: só tem `zapContatos`, `zapCrm` e `zapIa`. Os routers `zapCarteira`, `zapFunil` e `zapBackup`, a tela da Carteira e as migrações correspondentes só existem em `main`. Para ler o contrato do servidor: `git fetch origin main` e `git show origin/main:server/routers/zapCarteira.ts`.
- A extensão **nunca foi publicada no site** a partir desta branch. `client/public/vita-zap/` guarda uma versão antiga, e `extensoes/vita-zap/tests/publicacao.test.ts` **falha de propósito** até alguém rodar `npm run publicar`. Isso exige aprovação explícita do dono. Essa é a única falha de teste aceitável.
- Versão atual entregue: **0.7.84**, como zip local (seção 5), nunca pelo site.

Pastas que importam na extensão (`extensoes/vita-zap/`):

```
public/manifest.json      versão e permissões (a "key" fixa o ID da extensão: nunca remover)
sidepanel.html            entrada do painel lateral
src/background/           service worker: lembretes e alarmes, backup no CRM (11:45 e 17:45), histórico, mensagens externas
src/content/              roda DENTRO do WhatsApp Web
  selectors.ts            TODOS os seletores frágeis
  crm/                    barra superior, faixa do lead, abas, lista própria, painéis (Shadow DOM)
  abrir-conversa.ts       ÚNICO arquivo com cliques simulados na lista e no cabeçalho
  execucao.ts             abrir conversa (abrirConversaEstrita), colar, observar
  envio-humano.ts         único lugar do envio automático opcional
  autoteste.ts, retrato.ts   diagnóstico no WhatsApp real
src/shared/               regras puras (testáveis) e repositórios; RepositorioLocal é o ÚNICO que toca chrome.storage
src/sidepanel/            React: abas Hoje, Lembretes, Clientes, Funil, Varredura, Prévia, Envio, Dados etc.
dev/                      harness, WhatsApp falso, publicar.mjs, zip-local.mjs, e2e/
instalador/               instalador do Windows (só a publicação no site usa)
tests/                    ~187 arquivos, ~2.889 testes (vitest); tests/ajuda/ = falsos (chrome, CRM, WhatsApp)
```

## 3. Arquitetura da extensão

### 3.1 Quem fala com quem

```
WhatsApp Web (DOM)
   ^  lê / abre conversa / cola texto
content script  (src/content)  <---- chrome.runtime / tabs messages ---->  painel lateral (src/sidepanel)
   |  mensagens tipadas em src/shared/mensagens.ts                                |
   |  (não existe pedido "enviar" avulso)                                          |
   +-------------------- service worker (src/background) <-----------------------+
                              |   rede ao CRM (executarTrpc, cookie de sessão do navegador)
                              v
                     CRM Lembretes (tRPC)
```

- O **content script** é quem enxerga o WhatsApp. Ele monta a barra superior, a faixa do lead, as abas e a lista própria em Shadow DOM, e atende os pedidos do painel (varrer, abrir e colar, abrir por telefone, consultar envio, ler dados do contato).
- O **painel lateral** (React) tem os motores longos: varredura, campanha, follow-up, triagem, autoteste, "Buscar telefones". **Fechar o painel pausa tudo**: é o comportamento seguro desejado.
- O **service worker** atende o CRM (rede, fila de ações offline, sessão), alarmes locais (lembretes, backup, aviso de histórico) e a Carteira (na janela do backup).
- A sessão no CRM é o cookie do navegador; **a senha nunca é guardada** pela extensão.

### 3.2 Armazenamento

- `chrome.storage.local`, chaves `vz.*` (contatos do CRM local, etiquetas, notas, fases, lembretes, respostas rápidas, vínculos com leads, fila, config). **Só o `RepositorioLocal` (`src/shared/repositorio-local.ts`) toca nele**; `tests/arquitetura-repositorio.test.ts` reprova o resto. Existe a interface `RepositorioContatos` (`repositorio.ts`) e o adaptador `RepositorioCRM` por cima.
- IndexedDB `vita-zap` (`src/shared/banco.ts`, versão 6): contatos da varredura, campanhas, envios, "não enviar", configuração, follow-ups, reativações, julgamentos da IA, ações da IA, resultados por texto. Mudou o formato? Suba a versão do banco e faça a migração em `banco.ts`; campos opcionais novos não exigem isso.
- Identidade do contato **é o nome da conversa**. Renomear no WhatsApp cria um contato duplicado; por isso existe "Juntar" (`duplicados.ts`).

### 3.3 Sincronizações existentes (as únicas permitidas)

Regra do projeto: **nenhuma consulta periódica nova ao CRM** (o banco do CRM é serverless e suspende sem uso). Tudo é por ação do usuário ou nas duas janelas diárias do backup.

| O quê | Quando | Arquivos |
|---|---|---|
| Leads, lembretes do CRM, vínculo contato-lead | Abrir conversa, abrir painel, botão "Atualizar do CRM", login | `servico-crm.ts`, `crm-remoto.ts`, `crm-transporte.ts` |
| Backup dos dados no CRM (gzip, em partes) | Alarmes 11:45 e 17:45 e nova tentativa 10 min depois de falha; mais backup diário/semanal em arquivo | `background/backup-crm.ts`, `backup-crm.ts`, `servico-backup.ts` |
| Carteira do CRM (fase, etiquetas de cliente, notas, lead e telefone) | Ao abrir o painel, na janela do backup, e remoção após juntar contatos | `carteira-sync.ts`, `carteira-contatos.ts`, `servico-carteira.ts`, `remocao-carteira.ts` |
| Funil sincronizado e equipe (responsável, transferir, histórico) | Ao mover fase, abrir aba Funil | `funil-sync.ts`, `servico-funil.ts`, `equipe.ts`, `servico-equipe.ts` |
| "Não enviar mais" e contatos já abordados (compartilhado pela equipe) | Ao marcar, ao montar prévia | `servico-equipe.ts` |
| Agendamentos futuros, situação de lembretes, últimas compras | Ao montar prévia/reativação | `servico-agendamentos.ts`, `servico-compras.ts` |
| IA (classificar, cobrança, triagem, sugestão de resposta, pedir à IA) | Só por clique; sugestão de resposta desligada por padrão | `servico-ia.ts`, `servico-triagem.ts`, `servico-sugestao-resposta.ts` |
| Etiquetas do CRM | Ao abrir o seletor de etiquetas | `etiquetas-crm.ts` |

## 4. O que o CRM oferece à extensão

Routers tRPC em `server/routers/` (registrados em `server/routers/index.ts`). Os de nome `zap*` existem para a extensão:

| Router | Para quê | Procedimentos |
|---|---|---|
| `zapCarteira` | Carteira: etiquetas comerciais, notas, vínculo com lead; tela do admin em `/admin/carteira-vitazap` (`client/src/pages/CarteiraVitaZap.tsx`) | `criarEtiqueta`, `sincronizar`, `listar`, `remover`, `listarTudo`, `detalhe`, `buscarLeads`, `editar`, `exportarCsv` |
| `zapFunil` | Fase do funil por contato e equipe | `listar`, `salvar`, `transferir`, `atendentes`, `historico` |
| `zapBackup` | Cópias gzip por atendente, 2x/dia, sem cron | `enviar`, `listarMeus`, `baixar`, `resumoEquipe` |
| `zapIa` | IA do follow-up, triagem, sugestão de resposta (só lê texto; nunca envia) | `classificarConversas`, `gerarCobranca`, `avaliarReativacao`, `interpretarPedido`, `conferirPedido`, `sugerirResposta`, `triarConversa`, estado/definição da sugestão |
| `zapCrm` | Trava de agendamento e compras | `agendamentosFuturos`, `situacaoLembretes`, `ultimasCompras`, `registrarReativacao`, `desfazerAgendamento` |
| `zapContatos` | "Não enviar mais" e contatos abordados | `listarOptOuts`, `marcarOptOuts`, `desmarcarOptOuts`, `registrarEnvios`, `consultarContatados` |
| `tasks` | Leads | `findForWhatsapp`, `reminders`, `getById`, `update`, `create`, `acompanhando`, `toggleConverted`, `setEmailFromWhatsapp` |
| `tags`, `auth` | Etiquetas do CRM e sessão | `tags.list`, `auth.me/login/logout` |

Cada atendente vê só os próprios leads (`meusLeadsFilter` em `tasks.ts`); admin e gerente veem tudo. O ID e a origem permitida da extensão estão em `shared/extensao.ts` (origem exata, nunca curinga).

Mudou o contrato com o servidor? Isso é trabalho em `main` (seção 9 e a skill `sal-vita-crm`). Os contratos usam `.strict()`: campo novo na extensão só chega ao servidor depois do servidor aceitar. A extensão deve continuar funcionando sem o campo novo.

## 5. Rodar, testar, gerar o zip e entregar

### Portões (todos precisam passar)

Extensão (`cd extensoes/vita-zap`):

```bash
npm run check          # tsc --noEmit, zero erros
npx vitest run         # ~2.889 testes; só tests/publicacao.test.ts pode falhar
npm run build          # tsc + vite (painel e content script) em dist/
```

CRM (raiz do repositório, em `main`): `npm run check && npm test`. Coluna ou tabela nova no CRM exige, **no mesmo commit**: migração em `server/db/migrate.ts`, `SCHEMA_VERSION` maior, `npm run schema:lock` com `tests/schema-version.lock.json` commitado e `api/bundle.js` regenerado. Detalhes em `CHECKLIST-ALTERACOES.md`.

Os testes de arquitetura (`envio-isolado`, `arquitetura-repositorio`, `seletores-centralizados`, `manifesto-producao`, `*-arquitetura`) leem o código-fonte. Se algum reclamar de um arquivo novo, **ajuste o código novo, não o teste**.

### Versão nova

1. Suba a versão em `public/manifest.json`, `package.json` e `package-lock.json` (as três iguais; `tests/extensao-id.test.ts` confere o formato).
2. Atualize o README da extensão (seção do capítulo 3.x da versão).
3. Rode os portões e o build. O manifesto de produção não pode ter localhost (`dev/manifesto.mjs`); `npm run build:dev` acrescenta o que o desenvolvimento precisa.

### Zip local para o dono (sem publicar)

```bash
cd extensoes/vita-zap
npm run build
node dev/zip-local.mjs <saida.zip>        # exemplo: ../vita-zap-0.7.85.zip
```

O script usa o mesmo `criarZip` de `dev/publicar.mjs` (zip determinístico, `manifest.json` na raiz) e **não grava nada em `client/public`**. `npm run publicar` é outra coisa: publica no site e só se roda com aprovação explícita do dono.

### Testes ponta a ponta (extensão real, WhatsApp falso)

Scripts em `extensoes/vita-zap/dev/e2e/`: `rodar.mjs` (varredura, memória de contato, lista "sumiu do WhatsApp"), `telefones.mjs` ("Buscar telefones" com painel "Dados do contato" falso) e `abas.mjs` (popover de etiquetas com abas). Eles carregam o `dist/` no Chrome com `--load-extension` e servem o WhatsApp falso (`dev/harness.html` ou `dev/falso-whatsapp-fiel.html`) como `https://web.whatsapp.com/` por interceptação de rota do Playwright. Nada vai à rede.

```bash
cd extensoes/vita-zap
npm run build
npm i --no-save playwright               # ou PLAYWRIGHT_PATH=<index.mjs de uma instalação existente>
export CHROME_PATH=/usr/bin/google-chrome   # opcional; é o padrão
export SAIDA_E2E=/caminho/para/capturas     # opcional; senão usa uma pasta temporária
node dev/e2e/rodar.mjs
node dev/e2e/telefones.mjs
node dev/e2e/abas.mjs
```

Precisa de Chrome com suporte a extensão (usa `--headless=new`). Capturas de tela vão para `SAIDA_E2E`, não para o repositório. Para ver o WhatsApp falso à mão: `npm run harness` (serve na porta 5288).

### Entrega ao dono (passo a passo que você repete na mensagem)

1. Faça o **backup** na aba **Dados** do painel.
2. Copie o conteúdo do zip **por cima da MESMA pasta** da extensão (substituir tudo). **Nunca remova a extensão** do Chrome: isso apaga os dados.
3. Em `chrome://extensions`, clique em recarregar (seta circular) na extensão.
4. No WhatsApp Web, aperte **F5**.
5. Na aba Dados, clique em **"Verificar se está tudo funcionando"** e mande o resultado.

## 6. Diagnóstico no WhatsApp real

Você não enxerga o WhatsApp do dono, e o falso do harness só imita o que já se sabe. Nunca chute seletor.

Na aba **Dados** do painel:

- **"Verificar se está tudo funcionando"**: autoteste de 9 passos, **só leitura** (nada é digitado nem enviado): 1 estrutura (lista, busca, cabeçalho, rodapé), 2 leitura de 10 linhas, 3 abrir 3 conversas, 4 telefone, 5 seletores do rodapé, e os demais. Cada passo mostra OK, ATENÇÃO ou FALHOU com o motivo. Código: `src/content/autoteste.ts`, `src/shared/autoteste.ts`, `src/sidepanel/autoteste-motor.ts`.
- **"Gerar retrato do WhatsApp (para suporte)"**: grava um `.json` com a ESTRUTURA anônima do DOM (tags, `role`, `data-testid`, `data-icon`, `data-id` com dígitos zerados; todo texto vira `[txt:N]`). Sem nomes, números ou mensagens. Código: `src/content/retrato.ts`. Para reproduzir: `node dev/falso-do-retrato.mjs retrato.json falso-do-retrato.html`, que monta uma página com a mesma estrutura.

**Método quando algo falha no WhatsApp real:** (1) peça o resultado do autoteste e o retrato; (2) reproduza num teste com a estrutura do retrato (jsdom ou o falso do retrato); (3) só então corrija, em `selectors.ts` ou na regra pura; (4) acrescente alternativas de seletor, não remova as antigas; (5) rode os portões e entregue o zip.

Lição do retrato de 12/2026 (corrigida na 0.7.84, teste `tests/dados-contato-retrato-real.test.ts`):

- O cabeçalho da conversa tem `button[data-testid="conversation-info-header-button"]` transparente **por cima do nome**. Só ele abre "Dados do contato"; clicar no `span` do nome não faz nada.
- A gaveta é `data-testid="chat-info-drawer"`; o número fica em `contact-info-secondary-title` (formato "+55 34 9999-9999", às vezes dentro de spans com filhos, com marcas invisíveis e espaços especiais).
- O `data-id` das mensagens **não traz mais o telefone** (identificador sem número).

## 7. Histórico de versões 0.7.64 a 0.7.84

Uma linha por versão (detalhes: README da extensão, seções 3.10 a 3.29, e `coordenacao/registro/`).

- **0.7.64**: o envio automático nunca confunde "Programar mensagem" com Enviar.
- **0.7.65**: anexos na campanha (foto ou PDF depois do texto).
- **0.7.66**: região rigorosa (UF/DDD), "Conferir um contato" e bloco "ficaram fora por outra regra" na Prévia.
- **0.7.67**: "Conferir nas conversas" para o filtro "só minhas conversas" e prévia de mensagem apagada.
- **0.7.68**: "Não enviar mais" com prazo (30/60/90 dias, até uma data ou permanente).
- **0.7.69**: backup automático diário em arquivo, período do follow-up configurável (21 a 90 dias), "Situação agora", campanhas guardadas.
- **0.7.70**: a fase do funil aparece na lista, no cabeçalho, nas abas, no painel Cliente e na aba Hoje.
- **0.7.71**: aba Funil, quadro por etapa.
- **0.7.72**: funil sincronizado com o CRM e recursos de equipe (responsável, transferir, histórico, filtro Meus/Todos).
- **0.7.73**: relatório da campanha por contato e sugestões com um clique.
- **0.7.74**: sugestão de resposta com IA, opcional e desligada por padrão.
- **0.7.75**: Triagem depois da varredura (regras locais mais IA opcional).
- **0.7.76**: varredura mais precisa com conferência automática e várias etiquetas do CRM por contato.
- **0.7.77**: backup automático dos dados no CRM duas vezes por dia, e backup semanal em arquivo.
- **0.7.78**: filtros novos na Prévia (tags com modo, última compra, grupo da Triagem, campanha anterior, faixa de dias, contador ao vivo) e selos da lista sem cobrir a mensagem.
- **0.7.79**: lista própria da extensão nas abas por etiqueta e do funil (a lista do WhatsApp é virtualizada), selos na busca, recuperação de etiquetas perdidas de backups antigos.
- **0.7.80**: Carteira do CRM (o que se marca nos clientes sobe para o CRM), etiqueta de cliente x interna, telefone lido sozinho com pergunta "Vincular?", campanha por etiqueta, editar aba personalizada.
- **0.7.81**: abrir a conversa certa a partir da lista própria, prévia sem nomes de ícone, autoteste no WhatsApp real e retrato anônimo.
- **0.7.82**: memória permanente de contato, lista "Falei e sumiu do WhatsApp", telefone guardado antes de a conversa sumir, lembrete sugerido pelo texto, aviso de histórico ampliado.
- **0.7.83**: lead e telefone da faixa chegam à Carteira, leitura mais robusta de "Dados do contato", botão "Buscar telefones", abas de etiquetas, "Agendados", contatos repetidos com "Juntar" (e remoção do registro antigo da Carteira depois de juntar).
- **0.7.84**: "Dados do contato" abre pelo botão transparente do cabeçalho e o número é lido de `contact-info-secondary-title`; `data-id` das mensagens deixa de ser fonte de telefone.

## 8. Regras invioláveis

Da extensão:

1. **Nenhum envio automático em massa.** O envio automático existe só como opção, desligada por padrão, isolado em `src/content/envio-humano.ts`, com reconferência imediatamente antes do clique e confirmação depois. O padrão é colar o texto e o atendente apertar Enter.
2. **Sem API da Meta e sem conexão não oficial nova** com o WhatsApp. A extensão só opera a interface que o próprio atendente tem aberta.
3. **Nenhuma consulta periódica nova (polling) ao CRM.** Os testes `crm-consumo*` e `backup-crm-arquitetura` vigiam isso.
4. **LGPD:** dado de cliente não vai para serviço de terceiro novo. A IA passa pelo servidor do CRM (`zapIa`), que já existe.
5. Interface em **português, sem emojis**. Dados de teste sempre **fictícios**.
6. **Cliques simulados só em `src/content/abrir-conversa.ts`** (e o clique de envio em `envio-humano.ts`). `tests/envio-isolado.test.ts` reprova o resto e proíbe as palavras "send/enviar" em `src/content` fora de `envio-humano.ts` e `execucao.ts`: não contorne renomeando.
7. **`chrome.storage` só pelo `RepositorioLocal`.**
8. **Identidade do contato é pelo nome.** Renomear cria duplicado; existe "Juntar".
9. **Telefone lido sozinho nunca vincula lead sem perguntar** ("Vincular?" sem resposta não vira vínculo).
10. **Nunca abrir conversa errada:** toda abertura que vai ler ou escrever passa por `abrirConversaEstrita`, que confere o cabeçalho depois de abrir. "Clicou" não prova que abriu.
11. Seletores só em `selectors.ts`; falha fechada (sem seletor, a operação para com erro).
12. O manifesto de produção nunca aponta para localhost.

Gerais:

- Não altere produção, documento fiscal, pagamento, envio a terceiros, credencial, infraestrutura ou configuração persistente sem autorização explícita do dono (Tarcyo).
- Commits em inglês, descritivos. Nunca force-push em `main`. Nunca `git add .` às cegas: liste os arquivos.
- Antes de commitar: portões e `git diff --stat`.
- Não escreva segredo nem achado de segurança ainda não corrigido em arquivo do repositório.

## 9. Coordenação entre agentes

**O dono pediu destaque para isto.** Várias IAs trabalham neste repositório (Hermes/Antigravity, Claude, outras), às vezes ao mesmo tempo. O git é o único canal comum. O protocolo completo está em `coordenacao/README.md`; o modelo, em `coordenacao/MODELO.md`.

Em **toda sessão**, **antes** de alterar qualquer coisa:

1. Leia `coordenacao/ativo/` e as últimas entradas de `coordenacao/registro/`. Se alguém reivindicou arquivos que você vai tocar, não toque neles.
2. Copie `coordenacao/MODELO.md` para `coordenacao/ativo/AAAA-MM-DD-agente-assunto.md` e preencha: agente, início, objetivo, **arquivos e áreas**, **branch**.
3. **Commite e publique** a reivindicação antes de começar a codar. Reivindicação que ficou só na sua máquina não vale.
4. Durante o trabalho, atualize o progresso nesse arquivo; precisou de arquivo fora do escopo, atualize e publique antes de editar.
5. Ao terminar, preencha resultado, commits, o que foi verificado, o que não foi e as armadilhas, e **mova** o arquivo para `coordenacao/registro/` (`git mv`) com a versão entregue. Nunca deixe reivindicação esquecida em `ativo/`: se for parar no meio, registre como `parcial` ou `interrompido`.

**Trabalho na branch da extensão.** O `coordenacao/README.md` manda publicar a reivindicação em `main` e declara só a regra "declare a branch na reivindicação". Ele não trata o caso de uma branch que não vai para `main`. Procedimento adotado até aqui e recomendado:

- Registre a reivindicação **na própria branch da extensão** (é onde ficam `ativo/` e `registro/` do trabalho dela; as entradas `vitazap` e `vita-zap` de `registro/` estão assim) e escreva `Branch: claude/magical-fermi-wrdxjy` no cabeçalho.
- Quem trabalha em `main` não vê essa pasta automaticamente. Por isso, **avise o dono** a cada reivindicação e a cada conclusão, e diga quais arquivos você toca (extensão) e quais não (`server/`, `client/`, `api/`).
- Se precisar tocar em algo de `main` (por exemplo, um campo novo em `server/routers/zapCarteira.ts`), **isso é trabalho em `main`**: faça numa sessão separada, a partir de `main`, com reivindicação publicada em `main` e portões do CRM, e só com ok do dono. Não misture os dois mundos no mesmo commit.
- Antes de entregar, sempre confira se alguém publicou reivindicação em `main` que mexa em `extensoes/vita-zap/`: `git fetch origin main && git ls-tree -r --name-only origin/main coordenacao/ativo`.
- Ao registrar como concluído, diga explicitamente "só na branch, não está em `main`" (o protocolo de `coordenacao/README.md`, seção 5, existe por causa de um engano assim).

Quem já registrou nesta branch: `coordenacao/registro/2026-12-07-claude-vita-zap-0.7.82-a-0.7.84.md`.

## 10. Como falar com o dono

- O dono **não é programador**. Português simples e direto, sem jargão. Diga o que mudou na tela, não o nome do arquivo.
- **Uma versão final por rodada: um zip só.** Não mande versões intermediárias.
- **Certifique-se de que funciona antes de dizer que está pronto:** testes, WhatsApp falso (harness e e2e) e peça o autoteste no WhatsApp real. **Diga com honestidade o que não foi testado** (em geral: o WhatsApp real).
- A cada entrega, o passo a passo da seção 5 (backup na aba Dados, copiar por cima da mesma pasta, recarregar, F5, autoteste). Reforce: **nunca remover a extensão**, porque apaga os dados.
- Pergunte antes de qualquer coisa que publique, mexa em produção ou em `main`.
- Termine com: o que mudou, quantos testes passaram, o que não foi verificado e o que ele precisa fazer.

## 11. Pendências

Produto e engenharia:

- Campo `saiuDoWhatsappEm` na Carteira do CRM (opcional, lado servidor em `main`: `sincronizarInput` em `server/lib/zapCarteira.ts`, coluna e listagem). A extensão funciona sem ele. Exige migração com `SCHEMA_VERSION` (seção 5).
- Mover a etiqueta de cliente para uma aba interna: **decisão do dono**, pergunte antes.
- Na fusão de contatos ("Juntar"), follow-ups, reativações e o responsável do funil **não são juntados**.
- "Programar mensagem" nativa do WhatsApp **não conta como agendado**.
- Publicação no site (`npm run publicar`): só com aprovação do dono.
- Migração para zod 4.
- Posse de tarefa por id em vez de por nome.
- Validar a 0.7.84 no WhatsApp real: ainda falta o autoteste do dono depois de instalar o zip.

Existem também pendências de segurança e de infraestrutura. Elas estão com o dono, fora do repositório, e **não devem ser descritas em arquivo versionado**. Se você achar algo, avise o dono na conversa.

## 12. Lições (erros já cometidos)

1. **A varredura sobrescrevia a data de contato** com "sem conversa, sem data" quando a conversa saía do WhatsApp Web. Hoje a gravação funde (`memoria-contato.ts`): a última data nunca recua.
2. **O vínculo com o lead era procurado só pelo nome guardado** no contato; a faixa achava o lead pelo nome da conversa ou pelo telefone. Procure também pelos aliases, id e telefone.
3. **Clique no nome em vez do botão do cabeçalho:** no WhatsApp real só o `conversation-info-header-button` abre "Dados do contato". O falso aceitava o clique no nome e escondeu o erro. Reproduza com a estrutura do retrato.
4. **Marca de 7 dias bloqueava nova tentativa depois de uma falha** de leitura. Falha vale 1 dia; sucesso vale 7.
5. **Aba do WhatsApp com content script antigo** continua viva depois de atualizar a extensão: exige **F5**. A extensão avisa, mas lembre o dono sempre.
6. **Clique que não abre a conversa:** com a lista própria cobrindo a lista do WhatsApp, o clique caía no contêiner externo da linha e o WhatsApp ignorava. Sempre confira o cabeçalho depois de abrir.
7. **Ícone virou texto:** nome de ícone dentro de `<svg><title>` (por exemplo "wds-ic-read") apareceu na prévia. Texto de ícone nunca é conteúdo de mensagem.
8. **Remover a extensão do Chrome apaga os dados.** Atualize sempre copiando por cima da mesma pasta, depois de fazer backup.
9. **`dist/` não vai para o git** (está no `.gitignore`); o zip é gerado a partir de um build novo. Confira que o `manifest.json` do `dist` tem a versão que você espera antes de zipar.
10. **Reivindicação esquecida** em `coordenacao/ativo/` bloqueia os outros agentes: sempre mova para `registro/`.
