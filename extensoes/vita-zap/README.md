# Vita Zap — extensão do Chrome para o WhatsApp Web (v0.7.87: filtros da Prévia em seções recolhíveis com resumo de uma linha, busca dos números que faltam no fim da varredura, backup no CRM mais frequente e sem arquivo no computador, restauração automática quando a extensão abre vazia (seção 3.31); v0.7.86: atividade do atendente no CRM, base de transportadoras e motoristas com aba Transportes (seção 3.30); v0.7.83: o lead e o telefone que a faixa conhece chegam à Carteira do CRM, leitura do painel "Dados do contato" mais robusta (falha não bloqueia por 7 dias), botão "Buscar telefones dos clientes sem número", abas de etiquetas, "Agendados" no cartão Em negociação e juntar contatos repetidos (seção 3.29); v0.7.82: memória permanente de contato (quem já teve conversa nunca se perde, mesmo quando o WhatsApp Web deixa de mostrá-la), lista "Falei e sumiu do WhatsApp", telefone guardado antes de a conversa sumir, lembrete sugerido pelo texto e aviso de histórico sumindo ampliado (seção 3.28); v0.7.81: clicar num contato da lista própria abre a conversa CERTA (e avisa se não abrir), prévia sem nomes de ícone, botão "Verificar se está tudo funcionando" e retrato anônimo do WhatsApp para o suporte (seção 3.27); v0.7.80: Carteira do CRM (o que você marca nos clientes sobe para o CRM), etiqueta de cliente x interna, telefone lido sozinho com pergunta "Vincular?", campanha por etiqueta e editar aba personalizada (seção 3.26); v0.7.79: abas por etiqueta e do funil com lista própria da extensão (a lista do WhatsApp é virtualizada), selo também em resultado de busca, bolinhas no modo lateral e auditoria funcional (seção 3.25); v0.7.78: filtros novos na Prévia (tags com modo, última compra do CRM, grupo da Triagem, campanha anterior, faixa de dias, contador ao vivo, 4 modelos de rotina) e selos da lista sem cobrir a mensagem (seção 3.24); v0.7.77: backup automático dos dados no CRM, 2 vezes por dia, e backup em arquivo semanal (seção 3.23); v0.7.76: varredura mais precisa, com conferência automática, e várias etiquetas do CRM no contato (seção 3.22); v0.7.75: Triagem depois da varredura, na aba Hoje (seção 3.21); v0.7.74: sugestão de resposta com IA, opcional e desligada por padrão (seção 3.20); v0.7.73: relatório da campanha por contato e sugestões com um clique (seção 3.19); v0.7.72: funil sincronizado com o CRM e equipe (seção 3.18); v0.7.71: aba Funil, o quadro por etapa no painel lateral (seção 3.17); v0.7.70: a fase do funil aparece na lista, no cabeçalho, nas abas, no painel Cliente e na aba Hoje (seção 3.16); v0.7.69: backup automático diário em arquivo, período do follow-up de 21 a 90 dias, "Situação agora" e campanhas guardadas (seção 3.15); v0.7.68: "Não enviar mais" com prazo (seção 3.14); v0.7.67: "Conferir nas conversas" e prévia de mensagem apagada (seção 3.13); v0.7.66: região rigorosa, "Conferir um contato" e bloco "ficaram fora por outra regra" na Prévia (seção 3.12); v0.7.65: anexos na campanha, foto ou PDF depois do texto (seção 3.11); v0.7.64: o envio automático nunca confunde "Programar mensagem" com Enviar (seção 3.10); v0.7.63: filtro mais preciso, "Palavra inteira" nos termos do nome e região por UF ou DDD (seção 3.9); v0.7.60: "não enviar mais" e contato registrado compartilhados pela equipe (CRM como fonte), tela Hoje e resultado por texto (seção 3.8); v0.7.59: modo Observação + placar da IA, releitura antes de enviar, prioridade da fila, aviso do histórico sumindo e "O que a IA fez" com Desfazer (seção 3.7); v0.7.56: reativação por inatividade 25/30/40 dias + trava de agendamento do CRM (seção 3.5); v0.7.55: o dono escreve a mensagem de cobrança (seção 3.4); 0.7.54: follow-up com IA no painel; antes, v0.7.36: Bloqueio seguro de tela com vidro embaçado + CRM na barra superior + integração com o CRM Lembretes + campanhas "uma tecla" com envio manual por padrão e envio automático opcional, sem IA)

Copiloto comercial que vive num **painel lateral** ao lado do WhatsApp Web. Ele acha os
contatos nas suas conversas, monta a lista, escreve a mensagem e abre cada conversa com o
texto pronto. **Por padrão quem envia é você, apertando Enter**; o envio automático é uma opção das campanhas, desligada de fábrica (seção 3.2.1). Especificação completa:
[`docs/PLANO-CAMPANHAS-WHATSAPP.md`](../../docs/PLANO-CAMPANHAS-WHATSAPP.md).

Desde a v0.4 ela também é um **CRM dentro do WhatsApp Web**: abas de triagem (quem espera
resposta sua e quem não responde você), lembretes de follow-up, notas, etiquetas, fase do funil e
respostas rápidas. Tudo local (`chrome.storage.local`), lido só do HTML do WhatsApp Web, sem
servidor e sem login. Desde a v0.5 há um **login opcional no CRM Lembretes** (seção 3.3): sem entrar,
nada muda. Especificação do CRM: [`docs/VITA-ZAP-SPEC-CRM.md`](../../docs/VITA-ZAP-SPEC-CRM.md).

Projeto **separado do CRM**: tem `package.json`, dependências e testes próprios. Não usa
banco, servidor nem chave de IA. O build e os testes do CRM (raiz do repositório) ignoram
esta pasta.

> ## ⚠️ Envio manual por padrão; envio automático opcional (e arriscado)
>
> Enviar mensagens automaticamente pelo WhatsApp Web (extensão clicando sozinha, robôs,
> Baileys/Evolution) **viola os Termos de Serviço do WhatsApp** e pode levar ao **banimento
> do número** — e com ele vai o histórico com todos os clientes. Por isso o **padrão é o envio
> manual**: a extensão cola o texto e para, e você aperta Enter. O **envio automático** (caixa
> "Envio automático (opcional)" na aba Execução) vem **desligado** a cada vez que o painel abre;
> quem liga assume o risco. Ele existe a pedido do dono e mora isolado em
> `src/content/envio-humano.ts`; um teste automático (`tests/envio-isolado.test.ts`) reprova o
> build se aparecer clique no botão de enviar ou evento de teclado em qualquer outro lugar (e o
> Enter sintético não existe mais). O CRM (abas, lembretes, notas, respostas rápidas) **nunca**
> envia. A política de proteção abaixo **reduz** o risco; ela **não garante** que o número não
> será restringido.

---

## 1. Gerar o build

Pré-requisito: Node.js 20 ou mais novo.

```bash
cd extensoes/vita-zap
npm install
npm test          # testes da extensão
npm run build     # typecheck + build → pasta dist/
```

O resultado fica em `extensoes/vita-zap/dist/` (manifest.json, sidepanel.html, background.js,
content.js, assets/).

## 2. Carregar no Chrome

1. Abra `chrome://extensions`.
2. Ligue o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha a pasta `extensoes/vita-zap/dist`.
4. Abra (ou **recarregue com F5**) a aba `https://web.whatsapp.com`. A aba precisa ser
   recarregada sempre que a extensão for instalada ou atualizada.
5. Clique no ícone do Vita Zap na barra do Chrome: o painel lateral abre.

Para atualizar depois de mudar o código: `npm run build`, botão ↻ da extensão em
`chrome://extensions`, e F5 na aba do WhatsApp Web.

Requer Chrome 116 ou mais novo (API de painel lateral).

### 2.1 Distribuição pelo CRM (v0.7)

O Chrome não deixa um site instalar extensão sem compactação, então o caminho é: página **/vita-zap** do CRM
(status detectado, botão de baixar, passo a passo) + instalador de Windows + aviso de versão nova.

- `npm run publicar`: faz o build e gera, em `client/public/vita-zap/`, `vita-zap.zip` (o conteúdo do dist),
  `versao.json` (`{versao, data}`) e as cópias de `instalador/`. Versione os arquivos junto com a mudança
  (o teste `tests/publicacao.test.ts` reprova se o publicado ficou para trás da versão do manifest).
- `instalador/Instalar-VitaZap.cmd` + `Atualizar-VitaZap.ps1` (PowerShell 5.1, sem admin): extrai em
  `%LOCALAPPDATA%\VitaZap\extensao`, cria um atalho na pasta Inicializar e, a cada logon, só baixa se o
  `versao.json` for maior que o `manifest.json` local (confere o ID, troca a pasta por renomeação e mantém a
  antiga se falhar; log em `atualizador.log`). Testes: `Invoke-Pester .\instalador`.
- O site pergunta `{tipo:'ping'}` à extensão (`externally_connectable`, só a origem do CRM): ela responde apenas
  versão, `conectadoAoCrm` e `temPermissao`, nunca dado pessoal.
- Login automático: quem já está logado no site fica logado na extensão (mesmo cookie), sem senha. A permissão do
  domínio do CRM é pedida uma vez, no clique em **Conectar ao CRM**; o e-mail e a senha só aparecem se o site
  disser que não há sessão.
- Aviso de versão: ao abrir o painel (no máximo 1 vez a cada 6 h) lê o `versao.json` estático do site.

## 3. Como usar

### 3.0 Barra superior do CRM (v0.6)

Desde a v0.6 as abas e os atalhos moram numa **barra de largura total (48 px) acima de todo o WhatsApp Web**
(Shadow DOM, tema claro e escuro). O contêiner raiz do WhatsApp (`#app`) ganha altura `calc(100vh - 48px)` e é
empurrado para baixo; ao desligar, a altura e a margem originais voltam. Se o seletor `raizApp` falhar, a barra
flutua por cima com sombra e há um único `console.warn`.

- **Esquerda:** logo "VZ", abas *Todas | Não lidas | Aguardando resposta | Precisa de resposta* com contadores
  (aba ativa verde com sublinhado; ponto verde quando a aba cresceu desde o último clique), abas de funil
  (Novo, Orçamento, Negociando, Fechado, Perdido; desde a 0.7.70 "Negociando" aparece sempre e as outras só quando têm conversas; ocultáveis), abas personalizadas criadas no **"+"** (por
  etiqueta ou fase) e o ícone de **ajustes** (dias sem resposta 1/3/7/15, ocultar grupos, abas visíveis).
  Rola na horizontal quando não cabe.
- **Direita:** Respostas rápidas, sino com selo de vencidos (central Vencidos/Hoje/Próximos), Clientes (abre o
  painel lateral), "Conectar ao CRM" ou as iniciais com "CRM ✓" (login ou Sair) e "?" de ajuda.
- A barra antiga de abas acima da lista some (sem duplicar); sobra só a linha de chips ("Etiquetas" com a mesma
  pílula dos chips nativos).
- Na caixa de digitação, à esquerda do microfone: ícone de **lembrete de follow-up** e de **respostas rápidas**.
  Só colam texto ou agendam; nunca enviam.
- A faixa do lead e as notas usam cartões brancos (raio 8 px, verde `#00a884`).
- Painel lateral, aba **Dados**: "Mostrar barra superior" (padrão ligado). Desligada, volta o layout antigo.
- Nenhuma consulta periódica ao CRM: a barra só usa o que já está em memória/cache (testes `crm-consumo*`).

**Manifesto de produção × desenvolvimento.** `public/manifest.json` (o que vai no `dist/` e no zip) **não tem** `localhost`
nem `127.0.0.1` em lugar nenhum: o build de produção falha (plugin em `vite.config.ts` + `dev/manifesto.mjs`) e o teste
`tests/manifesto-producao.test.ts` reprova se aparecer. Para desenvolver contra um CRM local rode `npm run build:dev`
(`--mode development`): `dev/manifest.dev.json` acrescenta `http://localhost/*` em `optional_host_permissions` e
`http://localhost:5173/*` em `externally_connectable`, marca o nome como "Vita Zap (dev)" e liga a origem de dev em
`background/externo.ts`. Esse `dist/` é só para a sua máquina; **`npm run publicar` usa sempre o build de produção.**

**Painel que não abre.** Se o painel falhar ao carregar, aparece uma tela simples com o botão **Recarregar painel**
(clique, Enter ou Espaço) e um código de suporte curto (`VZ-XXXXXX`); o detalhe do erro vai só para o console. A tela é
montada sem HTML inline (a CSP das extensões bloqueia `onclick=`); `tests/painel-recarregar.test.ts` confere.

**Harness visual** (sem o WhatsApp real): `npm run harness` faz o build e serve em http://localhost:5288/ uma
página estática que imita a estrutura do WhatsApp Web e carrega `dist/content.js` com um `chrome.*` falso.
Adicione `?crm=1` para simular login e um lead na conversa aberta. Serve para ver layout, tema e rolagem; **não
substitui** o checklist da seção 7 no WhatsApp real.

### 3.1 CRM dentro do WhatsApp Web (v0.4)

Abra o WhatsApp Web com a extensão carregada. Nada para configurar: a barra aparece sozinha.
Tudo isso **só lê a tela e anota no seu navegador**; nada manda mensagem. Onde há texto pronto
(lembrete, resposta rápida) a extensão **cola na caixa e para**: você confere e aperta Enter.

1. **Abas de triagem** (barra acima da lista de conversas, com contadores):
   - **Todas** / **Não lidas**;
   - **Precisa de resposta**: a última mensagem **não** foi sua (conversas individuais; grupos e
     arquivadas ficam fora). Cada linha ganha o botão **dispensar** (para o "obrigado" final):
     ela some da aba até chegar mensagem nova daquele contato. Também dá para dispensar e
     reativar pelo painel do cliente;
   - **Aguardando resposta**: a última mensagem foi **sua**; a linha mostra há quanto tempo.

   Clicar numa aba **esconde as linhas que não batem** (não reordena nada do WhatsApp).
   Com a busca do WhatsApp preenchida ou na pasta "Arquivadas" o filtro fica desligado.

   > **A lista do WhatsApp é virtualizada** (só as conversas perto da tela existem no HTML). Os
   > contadores valem para as **conversas já vistas** pela extensão (estado guardado conforme
   > as linhas aparecem). A barra diz isso e tem o link **ler a lista toda**, que rola a lista
   > devagar (só leitura) para contar todas. A aba **Clientes** do painel lateral lista tudo
   > o que já foi visto, inclusive o que não está na janela da lista.
2. **Sem resposta há X dias**: na aba Aguardando resposta, escolha 1, 3, 7 ou 15 dias (dias de
   calendário desde a última mensagem sua, no fuso de Fortaleza).
3. **Lembretes de follow-up**: botão de relógio no cabeçalho da conversa aberta → **amanhã 9h**,
   **em 3 dias**, **em 1 semana** (sempre às 9h) ou data/hora **personalizada**, mais um
   **rascunho opcional** (aceita `{primeiro_nome}` e `{nome}`). Na hora marcada o Chrome mostra
   uma notificação; **clicar nela abre o WhatsApp Web na conversa e cola o rascunho** (se a
   caixa já tiver texto seu, não mexe). O ícone da extensão mostra um **selo vermelho** com os
   lembretes vencidos. A **central** (sino na barra de abas e aba **Lembretes** do painel lateral)
   separa **Vencidos / Hoje / Próximos**, com Abrir, Concluir, Adiar (amanhã 9h) e Excluir.
   Lembrete vencido com o Chrome fechado aparece como vencido ao abrir.
4. **Notas, etiquetas e fase**: botão de etiqueta no cabeçalho da conversa abre o painel do
   cliente: **fase do funil** (Novo, Orçamento, Negociando, Fechado, Perdido), **etiquetas com
   cor** (crie ali mesmo) e **notas** (salvar, editar, excluir). O chip **Etiquetas** da barra
   filtra a lista por etiqueta ou fase (junto com a aba escolhida). Renomear, recolorir e
   excluir etiquetas: aba **Clientes** do painel lateral.
5. **Respostas rápidas**: botão **Respostas** junto à caixa de digitação (ou digite **`/atalho`**
   na caixa). Modelos com título, atalho e texto; variáveis **`{nome}`** e **`{primeiro_nome}`**.
   **Inserir** só cola o texto; se a caixa já tem texto, pergunta Substituir / Adicionar /
   Cancelar. Crie, edite e exclua modelos no próprio menu.
6. **Aba Clientes** (painel lateral): contatos com fase, etiquetas, última interação e próximo
   lembrete; **busca**, filtros por fase/etiqueta e ordenação, por padrão **mais tempo sem
   contato**. O botão Abrir leva ao WhatsApp Web na conversa.

**Quem é o contato.** Cada contato tem um **id interno** (não é o nome nem o telefone), o **nome
exibido**, o **telefone** e os nomes (aliases) pelos quais já foi visto. O telefone é guardado
**só com dígitos e com DDI 55** (`84 99999-0000` → `5584999990000`) e é lido do HTML quando dá:
nome exibido que é um número (contato não salvo), id das mensagens da conversa (`...@c.us`), o painel
"Dados do contato" aberto, o **telefone memorizado** (conversa aberta pelo telefone ou por lembrete/cliente do
CRM) e o índice local de contatos. No WhatsApp de 10/2026 o `data-id` das mensagens **não traz o número** e o
contato salvo mostra só o nome; por isso, ao abrir **Criar lead** sem telefone, a extensão **abre sozinha o
painel "Dados do contato"** (clique no nome do cabeçalho da conversa, só leitura de dados), lê o "+55 ...",
**fecha o painel** (clique no X dele) e preenche o campo com o aviso "Telefone lido dos dados do contato —
confira". Se não achar, o campo fica vazio com uma dica. Em grupo não faz nada. O WhatsApp mostra números antigos sem o 9 extra do celular;
a comparação trata as duas formas como a mesma linha. Se o contato for renomeado no WhatsApp,
o telefone mantém as notas e os lembretes no mesmo registro. Dois contatos com o mesmo nome e
telefones diferentes são pessoas diferentes. No painel do cliente, **Vincular telefone** grava o
telefone e, se já existir outro registro com ele, **junta os dois** (notas, etiquetas, lembretes).
**Dados** → *CRM: backup (JSON)*: exportar e importar (mesclar ou substituir) contatos, notas,
etiquetas, fases, lembretes e respostas rápidas.

### 3.2 Campanhas "uma tecla" (varredura → prévia → envio)

**Antes da primeira campanha:** aba **Dados** → marque "Este número tem mais de 30 dias de uso"
e salve. Sem isso nenhuma campanha roda. Confira também se o WhatsApp Web está em
**português** (as datas da lista são lidas como dia/mês).

1. **Varredura** — digite o termo (ex.: `CLIENTE`) e clique em *Varrer conversas*. A extensão
   escreve o termo na busca do WhatsApp, rola a lista com pausas e lê nome + data da última
   mensagem. Só leitura: não abre conversa nem escreve mensagem.
   - **"Só contatos com conversa já feita por mim (atendente)"** (v0.7.21): campo **marcado por padrão**; a
     escolha fica salva. Marcado, a prévia só inclui quem tem **algum** destes sinais de que você já mandou
     mensagem: (a) a última mensagem da linha da lista é sua (✓, ✓✓, relógio, ou o prefixo "Você:"); (b) o contato
     está no histórico de envios da extensão; (c) o contato tem registro seu no CRM da extensão (nota, fase do
     funil ou conversão). Quem não tem nenhum sinal aparece na prévia em **Fora da campanha** com o motivo
     "sem mensagem sua", com o botão **Incluir mesmo assim**. Desmarcado, tudo volta a ser como antes.
     **Limites:** se o cliente respondeu por último e você não tem envio, nota nem fase registrados, a lista não
     mostra nada seu e o contato fica de fora; o "lead vinculado no CRM" só conta quando virou nota/fase/conversão
     no CRM da extensão (a extensão não consulta o CRM Lembretes na prévia, por causa do banco grátis);
     contatos varridos antes da 0.7.21 não têm o sinal (a): varra de novo.
2. **Prévia** — ajuste os filtros (nome contém / não contém, última conversa antes de / depois
   de, dias sem repetir), escreva o texto base com `{primeiroNome}` e até 3 variações. Clique
   em *Gerar prévia*: cada contato aparece com o motivo de inclusão e o texto sorteado. Remova
   quem quiser, corrija o primeiro nome se preciso e clique em **Aprovar**.
   - **Palavra inteira e Região (v0.7.63).** **"Palavra inteira"** (ligada por padrão nos filtros novos do painel): os
     termos de "Nome contém" e "Nome NÃO contém" casam por PALAVRA do nome (sem acento nem maiúscula; separadores:
     espaço, hífen, barra, parênteses, vírgula, ponto...). `PR` casa com "CLIENTE (PR)", "X-PR" e "PR.", mas não com
     "COMPRAS" nem "PRECISA"; "salto do lontra" casa como sequência de palavras. Desligada, volta a casar por pedaço.
     **Região (UF ou DDD, separados por vírgula)**, ex.: `PR, 41, 45, 46`: o contato atende se o nome tem a UF como
     palavra inteira **ou** se o telefone que a extensão já conhece dele (CRM da extensão: contato ou conversa vista;
     com ou sem o 9º dígito) tem um dos DDDs. Item que não é UF nem DDD do Brasil aparece como erro ao lado do campo e
     trava o *Gerar prévia* (nada é ignorado em silêncio). Sem a UF no nome e sem telefone conhecido, o contato vai
     para **Revisar** ("sem telefone conhecido para conferir o DDD"); nunca entra sozinho nem some. O atalho "+ incluir
     os DDDs de PR" completa o campo. Motivos na prévia: "UF PR no nome", "DDD 45", "fora da região (DDD 11)".
   - **Revisar**: contatos com data incerta ("segunda-feira" ambígua, formato desconhecido) ou
     nome repetido em duas conversas ou **possível grupo** (v0.7.29: a prévia da linha começa com
     "Fulano:", assim o WhatsApp mostra a última mensagem de um grupo, também o que tem foto e por isso
     não tem o ícone padrão). **Nunca entram sozinhos.** Data incerta pode ser incluída à mão; nome
     repetido não (não dá para saber qual conversa abrir); possível grupo só um a um (fora do "Incluir
     todos"), e mesmo assim a conversa é conferida de novo ao abrir (3.2.2).
   - **Achados da seção "Mensagens" da busca** (v0.7.29): a varredura lê também essa seção (é onde aparecem
     números não salvos e chats sem o termo no nome), mas marca as linhas como *achado em mensagem*: a data e o
     ícone delas são os da mensagem achada, não os da última mensagem do chat. Elas não viram "nome repetido"
     do chat que já está em "Conversas", não emprestam data nem "última é minha" e, se aparecem sozinhas,
     ficam sem data (motivo: "achado dentro de uma mensagem").
3. **Envio** — clique em *Iniciar*. Para cada contato a extensão:
   1. procura o nome na busca, abre a conversa e confere o nome no cabeçalho;
   2. confere que é conversa individual (não grupo/transmissão) por **sinal positivo** (ver 3.2.2);
   3. cola o texto na caixa de mensagem. **Caixa vazia** → cola. **Exatamente o texto da campanha** (mesma normalização de
      espaços, quebras de linha e emoji de sempre) → já está pronto, não reescreve. **Qualquer outra coisa** (texto a meio,
      texto a mais, texto diferente) é rascunho seu: **não mexe**, o painel mostra "Já há um texto na caixa" e pergunta
      **Manter o rascunho** (o contato vai para "revisar", sem contar no freio) ou **Substituir pelo texto da campanha**
      (só com o seu clique; só escreve na caixa, nunca clica em enviar). No **envio automático** nunca substitui: o contato
      vai para "revisar" e a campanha segue. Os lembretes seguem a mesma regra (`abrirEPrepararRascunho`);
   3b. ao **Pausar/Pular**, só apaga da caixa o texto que a PRÓPRIA extensão colou, se a conversa aberta ainda é a da colagem e
      o texto continua intacto (o content script guarda o que colou e em qual conversa). Rascunho seu, texto editado depois ou
      outra conversa: não apaga nada;
   4. **para e espera**. Você clica na caixa do WhatsApp, confere e aperta **Enter** (com o envio automático
      desligado, que é o padrão; ver 3.2.1);
   5. percebe a mensagem nova no chat, registra o envio, espera 60–120 s e abre o próximo.

   Botões durante a espera: **Pular**, **Não é cliente**, **Problema**, **Não enviar mais**,
   **Pausar**. Pular/Pausar tiram da caixa o texto colado (se você não o editou).
   Enter dentro do painel não aciona botão — o Enter é para o WhatsApp.

**Feche o painel = campanha pausada.** A lógica roda no painel; ao reabrir, use *Retomar*.

#### 3.2.1 Envio automático (opcional, desligado por padrão) — v0.7.22

Caixa **"Envio automático (opcional)"** na aba Execução. Desligada, nada muda: a extensão cola e você aperta Enter.
Ligada, para cada contato:

1. **Janela de conferência** de 2,2 a 3,8 s depois de colar (use *Pular* ou *Pausar* para impedir);
2. **Reconferência imediatamente antes do clique** (de novo, logo depois do tempo de pressão do mouse): o título da
   conversa é exatamente o nome do item; é conversa individual pelo **mesmo critério** de 3.2.2; a caixa contém
   **exatamente** o texto colado (normalizado, emoji incluído) e não está vazia; nenhum aviso/janela do WhatsApp
   aberto; o painel deu sinal de vida nos últimos 45 s. Se algo falhar: **não clica**, apaga a caixa se o texto ainda é
   o nosso, marca o item como *problema* com o motivo e **pausa** a campanha;
3. **Botão Enviar**: só dentro de `#main footer`, só com a caixa **não vazia** (vazia, o botão ali é o microfone) e só
   por `aria-label` "Enviar"/"Send" ou ícone `send`/`wds-ic-send-filled`. O seletor amplo `*="end"` e o "último botão
   à direita" foram removidos; o **microfone nunca é clicado**. Sem botão: erro `botao_enviar_ausente`, nada clicado,
   campanha pausada. **Não há envio pelo teclado** (o Enter sintético foi removido: sem botão confiável, cancela);
4. **Confirmação**: depois do clique o detector tem **20 s** para ver a mensagem sair. Não viu: evento
   `envio_nao_confirmado` ao painel, o item vira **revisar** (pode ter saído; nunca é reenviado sozinho), conta no
   freio e a campanha pausa. Um clique só, sem repetir.

**Marcador "em voo".** Antes de colar, o painel grava na campanha (IndexedDB) o contato, o texto e, assim que a
conversa abre, a foto dos ids das mensagens. Se o painel fechar ou travar com o marcador presente, ao reabrir
(ou em *Retomar*) a extensão **não cola de novo**: consulta a conversa; se há mensagem **nossa** nova com o texto,
registra como enviado; senão marca **revisar** ("o painel fechou com esta mensagem em andamento; não reenviei").
Se o WhatsApp não estiver aberto, a campanha não anda e avisa. O marcador só some quando o desfecho é conhecido
(envio detectado, decisão sua, caixa limpa de fato).

**Painel some = nada é clicado.** Fechar ou esconder o painel (`pagehide`/`visibilitychange`) pausa a campanha. Além
disso o painel manda um *batimento* ao content script a cada 10 s; **sem batimento por 45 s o content script não
clica** (cobre painel travado ou fechado sem conseguir pausar).

**Detecção de envio** (vale para os dois modos): só conta como nossa a mensagem que tenha sinal de ser **minha**
(ícone de status ✓/✓✓/relógio, `<svg><title>` equivalente, `.message-out` ou `data-id` com `true_`) **e** texto igual
ao colado **e** id novo (fora da foto tirada antes de colar). Mensagem recebida com o mesmo texto não conta. Se você
editar o texto antes de enviar na mão, o envio não é reconhecido: após 30 min o observador emite
`observacaoExpirada` e o item vai para **revisar** (antes ele desistia em silêncio).

#### 3.2.2 Conversa individual exige sinal positivo — v0.7.22

Com JID no `data-id` (`@c.us`/`@lid` = individual; `@g.us`/`@broadcast`/`@newsletter` = grupo) vale o JID. **Sem JID**
(o WhatsApp de 10/2026 usa hashes) "tem mensagens" não basta: é **individual** só se **não há sinal de grupo** E (os
autores das mensagens recebidas, lidos do `data-pre-plain-text`, são só o título da conversa, OU só há mensagens
minhas). Sinais de grupo: ícone `default-group`/`default-community` no cabeçalho ou na linha da lista, id `@g.us` na
linha, subtítulo do cabeçalho com lista de nomes / "participantes" / "dados do grupo", elemento de autor dentro das
mensagens, mais de um autor do outro lado, autor diferente do título. Na dúvida o resultado é `desconhecido`: **não
cola**, o item vai para **revisar** e **não conta** no freio. Um item em *revisar* só volta à fila pelo botão
**"Conferi: não saiu"**.

### 3.3 Conectar ao CRM Lembretes (v0.5)

Opcional. **Sem login tudo funciona como na v0.4** (dados só neste navegador). Com login, a extensão
usa o mesmo cadastro do CRM (`lembretes.salvitarn.com.br`): cada conversa mostra o lead (task) do CRM e
os lembretes do CRM aparecem na central e nos alarmes. **O CRM nunca envia mensagem de WhatsApp**: continua
valendo "você aperta o Enter" (o envio automático é só das campanhas, opcional, ver 3.2.1).

**Abrir conversa de lembrete do CRM (v0.7.21).** O botão **Abrir conversa** (aba Lembretes, central do
WhatsApp, clique na notificação) **não recarrega mais o WhatsApp Web**: o painel/service worker pede ao content
script, que digita o telefone na busca da lista (com DDI 55, sem DDI, com/sem o 9 extra, últimos 9 e 8 dígitos),
espera os resultados assentarem, abre quando há **um** contato individual (ou um único cujo nome bate com o do
lead), confere o cabeçalho e limpa a busca. Só se a busca **não achar nada**, achar **mais de um contato** ou a
página **não responder** ele usa o endereço `/send?phone=` (que recarrega a página) e o painel avisa: "Não achei
pela busca; abrindo pelo endereço do WhatsApp (recarrega a página)." Formatos curtos (últimos 8/9 dígitos) só
abrem se o nome do contato bate com o do lead (evita abrir outra pessoa com o mesmo final de número).

**Vincular lead (v0.7.21).** Na busca de **Vincular a um lead**, o **admin** vê **todos** os leads do CRM e o
**Responsável** de cada um; os demais usuários continuam vendo só os próprios. A faixa do lead (consulta por
telefone) e os lembretes seguem individuais, inclusive para o admin.

**Acompanhar (v0.7.23).** Para o cliente que está **prestes a fechar** e **não pode ser esquecido**:

- **Botão "Acompanhar"** na faixa do lead (ao lado de Registrar contato, Reagendar lembrete, Etiquetas e Marcar
  convertido). Um clique põe a etiqueta **"Acompanhar"** no lead do CRM, pelo mesmo `alterarEtiquetas` das
  Etiquetas (não há rota nova para isso). A faixa mostra o selo **"Em acompanhamento"** e o botão vira
  **"Parar de acompanhar"** (tira só essa etiqueta). Só o clique chama o CRM.
- **"Marcar convertido" tira a etiqueta** "Acompanhar" na mesma chamada (`tasks.toggleConverted` do servidor
  passou a tirá-la junto com a conversão). Se o servidor for de uma versão anterior e a etiqueta sobrar, a
  extensão faz **uma** segunda chamada só nesse caso.
- **Aba "Acompanhar" no painel lateral** (ao lado de Lembretes e Clientes): nome, próximo lembrete, último contato
  e **"há N dias sem falar"**, ordenados por **lembrete vencido primeiro** e depois **mais dias sem contato**
  (quem nunca teve contato registrado fica no topo do grupo). Ações: **Abrir conversa** (busca por telefone, **sem
  recarregar** o WhatsApp Web, como na 0.7.21), **Registrar contato** e **Reagendar**, sem sair do painel.
- **Aba "Acompanhar" na barra superior do WhatsApp**: filtra a lista de conversas só pelos clientes em
  acompanhamento, até o fechamento. Só aparece com login no CRM. Os dois lugares têm **contador** e, havendo lembrete
  vencido, o contador/aba fica **em vermelho**.
- **Consumo do CRM (Neon):** a lista vem do **cache local** (todo lead visto ou alterado pela extensão) e de **1
  consulta** `tasks.acompanhando` quando você **abre a aba** (no máximo **1 a cada 15 min**, contando também as que
  falharam) ou clica **Atualizar** (sempre consulta). **Não há polling**: abrir conversa, o ciclo de 30 s e o foco
  da janela só leem o cache. Falhou (sem rede, servidor antigo)? Mostra a lista guardada com o aviso.
- **Servidor:** `tasks.acompanhando` (só leitura, `meusLeadsFilter`: só os leads do próprio atendente, inclusive
  admin; pendentes, não convertidos, com a etiqueta; até 100) e `toggleConverted` tirando "Acompanhar". É a única
  mudança no servidor; o `api/bundle.js` foi refeito. A extensão funciona com o servidor antigo, só sem buscar do
  CRM leads etiquetados fora dela.
- Limite conhecido: a lista da aba da barra superior casa as conversas do WhatsApp com os leads pelo vínculo
  (telefone ou nome) já feito pela extensão; um lead etiquetado só no site, sem conversa vinculada, conta no número
  mas não acende nenhuma linha até a conversa dele ser aberta uma vez.

**Entrar:** painel lateral → **Dados** → **CRM Lembretes**. Digite o e-mail e a senha do CRM e clique
em **Entrar**. Na primeira vez o Chrome pede permissão para acessar o endereço do CRM (aceite; é
permissão opcional, pedida só aqui). A **senha não é guardada**: só a sessão do CRM (cookie de 7 dias do
próprio navegador). O mesmo bloco mostra "Conectado como …", **Sincronizar lembretes agora**, **Sair**,
as ações que estão esperando a internet e as que o CRM recusou. O endereço do CRM é editável (só
`https://`, ou `http://localhost` só em build de desenvolvimento, ver abaixo); trocar o endereço derruba a sessão.

**Faixa do lead** (logo abaixo do cabeçalho da conversa aberta, só com login):

- a extensão procura o lead pelo **telefone** da conversa (`tasks.findForWhatsapp`, vale com ou sem o
  9 extra e com ou sem DDI; só os seus leads, a mesma regra do CRM). Achou: mostra **status**,
  **etiquetas**, **próximo lembrete**, **último contato** e a **última nota**; o vínculo conversa→lead
  fica guardado neste navegador;
- não achou: **Vincular a um lead** (busca pelo nome) ou **Criar lead** (nome + telefone; o CRM exige
  data de lembrete, então nasce com lembrete para amanhã às 9h). Telefone com mais de um lead: você
  escolhe;
- **Registrar contato**: anexa às notas do lead uma linha `[21/10/2026 14:30] texto` (fuso de Fortaleza).
  Como no CRM, nota nova com mais de 15 caracteres conta como contato (data do último contato e
  contador). Se as notas passarem de 5000 caracteres, saem do início **linhas inteiras** (as mais antigas; nunca
  uma linha cortada no meio). **Risco:** o CRM só aceita as notas inteiras, então registrar contato é ler → anexar →
  gravar; se outra pessoa editar as notas dessa task entre a leitura e a gravação, a edição dela é sobrescrita;
- **Reagendar lembrete** (amanhã 9h, 3 dias, 1 semana ou data/hora), **Etiquetas** (adicionar/tirar;
  `ativo` e `Email Confirmado` são do CRM e não mudam aqui) e **Marcar convertido** (valor do pedido
  opcional).

**Lembretes do CRM** (`tasks.reminders`: de ontem até 7 dias; buscados só por uso, ver "Consumo do banco"
abaixo, e guardados em cache): entram na central (Vencidos / Hoje / Próximos), no selo do ícone e nos alarmes, junto com os lembretes locais.
Cada lembrete avisa **uma vez** (a chave é a task + o horário; se o horário mudar no CRM, avisa de novo).
Os que já estavam vencidos há mais de 15 minutos quando aparecem pela primeira vez entram como vencidos,
**sem** notificação (para não despejar dezenas de avisos ao entrar). **Clicar** na notificação (ou em
**Abrir**) leva a aba do WhatsApp Web a `web.whatsapp.com/send?phone=<telefone>` (recarrega a aba; sem
texto, nada é enviado). Concluir/Excluir um lembrete do CRM só o esconde na extensão (no CRM os lembretes
são recorrentes); **Adiar** muda a data no CRM.

**Sem internet, ou sessão caída:** a ação (contato, reagendar, etiqueta, convertido) vai para uma **fila
local** e a faixa já mostra o resultado esperado com o aviso "guardada". A fila é reenviada quando você
faz outra ação, ao entrar de novo, em "Atualizar do CRM" ou em "Reenviar agora" (nunca por timer), sempre na ordem; a mesma linha de
contato nunca é duplicada. O que o CRM recusar de vez (lead apagado, sem permissão) sai da fila e aparece
em Dados com o resumo, para você refazer. O texto que você digitou **não se perde**: em erro de validação
ele continua no campo. A fila é de cada usuário (não é enviada com a sessão de outro).

**Consumo do banco: só consulta quando você usa.** O banco do CRM é um Neon no plano grátis: o compute
suspende depois de ~5 minutos sem consultas e as horas de compute por mês são limitadas, então qualquer consulta
periódica o manteria ligado o dia todo. Por isso, **desde a v0.5.1 a extensão não consulta o CRM por timer nem ao
acordar** (o alarme `vzcrm-sync` de 5 min da v0.5.0 foi removido e é limpo na atualização). O CRM só é consultado
(1) no **login**; (2) ao **abrir o painel lateral** e (3) quando a **aba do WhatsApp Web carrega**, para os
lembretes, no máximo **1 vez por hora** (a hora da última busca bem-sucedida fica no `chrome.storage`, então
vale mesmo com o service worker dormindo); (4) no botão **Atualizar do CRM** (central de lembretes, painel e
WhatsApp, com o texto "atualizado há X min"), que ignora esse intervalo; (5) ao **abrir uma conversa** cujo
lead não está em cache há mais de **30 minutos** (abrir a mesma conversa de novo antes disso não consulta nada;
o ciclo de 30 s da página e as mudanças da tela só redesenham, nunca fazem rede); e (6) nas **ações que você
faz** (registrar contato, reagendar, etiquetas, convertido, vincular, criar lead, adiar lembrete), que atualizam
o cache com a resposta da própria ação. As notificações continuam saindo na hora certa: são `chrome.alarms`
**locais**, criados a partir da lista em cache, sem ir ao servidor. Para auditar, abra o console do service
worker (`chrome://extensions` → Vita Zap → service worker) e veja as linhas `[Vita Zap] CRM consulta ... | motivo: ...`.
Estimativa para um vendedor: ~40 conversas e 10 aberturas do painel por dia dão cerca de 60 a 90 consultas por dia (~50 de lead, até ~9 de lembretes e 1 a 2 por ação)
(contra ~290 só dos lembretes por timer na v0.5.0, sem contar o lead), todas disparadas por uso e nenhuma com o computador parado.

**Erros que a extensão explica:** senha errada; muitas tentativas (429); sem conexão; sessão expirada ou
**IP não liberado** (o CRM trata IP restrito como "não logado": a mensagem cita as duas causas); servidor
que ainda não conhece esta extensão (403 "origem").

**Como funciona por baixo:** só o service worker fala com o CRM (`fetch` com `credentials: 'include'`,
tRPC + superjson em `/api/trpc`); o WhatsApp Web e o painel chamam o service worker por mensagem
(`src/shared/crm-transporte.ts`). `RepositorioCRM` (`src/shared/repositorio-crm.ts`) implementa a mesma
interface `RepositorioContatos`: o que não é do CRM cai no `RepositorioLocal`; o que está em
`chrome.storage` (chaves `vz.crm.*`: conta, vínculos, cache de leads, fila, lembretes, avisados) é só
cache. O servidor aceita a origem `chrome-extension://anlifdaoagpcbdjpbflodkcialbdbghh` (ID fixo, vindo da
chave pública `key` do manifest; a chave privada **não** está no repositório).

### 3.4 Follow-up com IA (v0.7.54)

Aba **Follow-up** do painel. Depois de um disparo, a extensão lê (só leitura) as conversas e a IA do **CRM** entende quem precisa de atenção.
Decisão do dono (17/11/2026), detalhes em [`docs/PLANO-CAMPANHAS-WHATSAPP.md`](../../docs/PLANO-CAMPANHAS-WHATSAPP.md), seção 10.

- **Quem não respondeu** em X dias (padrão 3; 1 a 30) é **cobrado sozinho**, no máximo **2 vezes** por contato por campanha, com X dias entre as
  cobranças. O envio é feito pelo **mesmo Executor das campanhas** (envio automático): teto diário compartilhado com as campanhas, horário comercial,
  intervalo de 60 a 120 s, freio, "Não enviar mais", conversa conferida antes do clique. Desde a 0.7.55 a mensagem é **do dono** (ver abaixo): não há mais modelos genéricos de envio.
- **Quem respondeu** e precisa de atenção (pediu preço, interesse, reclamação, vai comprar depois, tem estoque, pergunta) vai para **Precisa de você**,
  com resumo, resposta sugerida editável e **Abrir e colar**: só cola o texto; **você** aperta Enter. Nada disso sai sozinho. `compra depois`/`tem estoque`
  com prazo criam um lembrete (9h de Fortaleza).
- **Pediu para sair** ("não, obrigado", "pare", "me tira da lista") → **Não enviar mais** automático e registro na lista "Pediram para sair".
- **Resolvido:** sem assunto comercial (só emoji/"ok"), você já respondeu, ou sem resposta depois de 2 cobranças.
- **Falha fechada → "revisar"** (dentro de Precisa de você): grupo, nome repetido, identidade da conversa que não confere, mensagem do disparo que não
  aparece na conversa, IA sem classificação válida. Nunca cobra na dúvida.
- Botões: **Verificar respostas agora** (lê também disparos de 2 h para cima e ignora o intervalo de 12 h entre leituras), **Pausar/Retomar follow-up**, **Parar agora**.
  Pausa por freio ou erro exige "Conferi o WhatsApp: retomar"; pausa por horário/teto/painel escondido volta sozinha.
- **Liga/desliga e X dias:** no próprio cartão. A cobrança automática vem **desligada** e só liga depois de uma confirmação do risco.
- ⚠️ **Risco:** o envio automático viola os Termos do WhatsApp e pode bloquear ou banir o número. Os limites **reduzem** o risco, não o eliminam.
- O painel precisa ficar **aberto** (a lógica roda nele): fechar ou esconder o painel pausa tudo. Só acompanha disparos dos últimos 21 dias (configurável desde a 0.7.69: 21, 45, 60 ou 90; seção 3.15).
  Cada conversa é lida no máximo 1 vez a cada 12 h; cobrança preparada há mais de 12 h é lida de novo antes de enviar.

**Configuração no CRM (servidor, só os nomes; o repositório é público):** a IA roda no servidor do CRM (Vercel), nunca na extensão, pela cadeia
`server/lib/llm.ts`. Configure ao menos **um** provedor: `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY` ou `NVIDIA_API_KEY`; ou as **três**
`ANTIGRAVITY_BASE_URL`, `ANTIGRAVITY_API_KEY` e `ANTIGRAVITY_MODEL` (o endpoint precisa falar o formato OpenAI `/chat/completions`; não foi verificado se o
do dono, com a chave Gemini, é compatível). Sem nenhuma, a aba Follow-up avisa "A IA não respondeu" e **nada é inventado**: as respostas continuam
esperando e a cobrança usa os modelos locais. Procedures: `zapIa.classificarConversas` e `zapIa.gerarCobranca` (login do CRM, 300 usos por usuário por dia).
A extensão precisa do CRM atualizado com `zapIa` (servidor antigo → erro claro, sem quebrar o resto).

**LGPD:** para a IA vai só o primeiro nome, o texto do disparo e as últimas 12 mensagens (sem telefone, CPF nem e-mail; o servidor remove de novo).
Nada do conteúdo é logado.

**Não verificado no WhatsApp real:** a leitura da conversa (`lerConversa`: autor, carimbo `data-pre-plain-text`, mensagens só com mídia) e o efeito das
cobranças automáticas no número. A IA só foi testada com LLM simulado.

**Sua mensagem de cobrança (v0.7.55).** Cartão no topo da aba Follow-up:
- *Usar os meus textos* (padrão): variações da 1ª (1 a 10) e da 2ª cobrança, com `{nome}` se quiser o primeiro nome (opcional: a mensagem é livre); o app sorteia uma por contato, sem repetir a mesma em sequência. Sem IA.
- *IA escreve no meu estilo*: "Como devo escrever" (até 500 caracteres) + seus textos como exemplos; se a IA falhar, sai um texto seu.
- Sem pelo menos 1 texto da 1ª cobrança a cobrança automática **não liga**. Texto com link, preço, termo proibido ou chave quebrada (`{nome` sem fechar: "marcador incompleto") não salva; sem `{nome}` salva normalmente. Contato sem primeiro nome só recebe textos que não usam `{nome}`; se não houver nenhum, vai para "escreva você". "Ver exemplo" mostra o resultado com um nome fictício.
- Mudou texto, modo ou estilo: quem já está na fila tem o texto refeito antes do envio; a fila mostra "seu texto" ou "IA no seu estilo". Lógica em `src/shared/followup-estilo.ts`, tela em `src/sidepanel/MensagemCobranca.tsx`.

### Dados e backup

Campanhas: tudo fica **só neste navegador** (IndexedDB da extensão): contatos varridos, campanhas,
envios e a lista "Não enviar mais". O CRM usa `chrome.storage.local` (chaves `vz.*`). A extensão
só guarda telefone de contato **não salvo** (o próprio número que aparece como nome) ou quando o
WhatsApp o expõe no HTML da lista. Na aba **Dados**:
exportar backup (JSON), importar (mesclar ou substituir) e exportar campanhas em CSV
(separador `;`, abre no Excel em português). Desde a 0.7.69 há também o **backup automático em arquivo** (seção 3.15; desde a 0.7.77 é **semanal**, e o backup principal é o **automático no CRM, 2 vezes por dia**, seção 3.23).


### 3.24 Filtros novos na Prévia e selos da lista sem cobrir a mensagem (v0.7.78)

**Onde ficam.** Aba **Prévia**, cartão **Filtros**. Todos são opcionais, combináveis e cada contato que fica de fora mostra o **motivo** na lista de motivos (e em "Por que nenhum contato entrou"). Quando não dá para decidir, o contato vai para **para revisar** e nunca entra sozinho.
- **Contador ao vivo**, logo abaixo do título "Filtros": **"Com estes filtros: N entram · M para revisar"**. Atualiza 300 ms depois da última mudança (não a cada tecla) e só usa o que já está em memória: **nenhuma chamada ao CRM** ao mexer nos filtros.
- **Tags com modo** (depois das etiquetas): **Tem qualquer uma** (como sempre foi), **Tem todas**, e a lista **Não tem nenhuma destas** (botões "Sem X"; quem tem qualquer uma delas fica fora, com o nome da tag no motivo). Usa o catálogo único de etiquetas (CRM + locais) da 0.7.76.
- **Mais filtros (opcional)**:
  - **Última compra (CRM):** "Comprou há mais de N dias" (30, 45, 60, 90 ou outro prazo), "Comprou nos últimos N dias" e "Nunca comprou". Os dados vêm de **`zapCrm.ultimasCompras`** (servidor em `main`, commit `ef67f0f`): uma linha por telefone dos **seus** leads, com a última compra **faturada** (pedido "estimado" não conta). **Casa só pelo telefone** (o 9 extra do celular é ignorado). Contato sem telefone conhecido fica de fora com o motivo "sem telefone para conferir compras"; a opção "Mostrar para revisar quem não tem telefone conhecido" o leva para "revisar". "Nunca comprou" só afirma quando o telefone é de um lead seu no CRM sem compras; telefone que não está entre os seus leads vai para "revisar" (não dá para afirmar). **Sem login no CRM o filtro fica desabilitado**, com a explicação, e não restringe nada.
  - **Grupo da Triagem** (multiescolha): Esperando resposta, Lembrete vencido, Negociação parada, Já agendado, Sumido, Em dia. É o **mesmo `triar()`** da aba Hoje, com os mesmos limiares e a última consulta do CRM guardada; só os dois filtros rápidos da tela de Triagem (nome e região) não entram. Quem a Triagem não considera (sem conversa, só número, grupo) fica de fora com o motivo.
  - **Resultado de campanha anterior:** escolha "A última campanha com envios" ou uma campanha e **Não respondeu (sem resposta observada)**, **Respondeu** ou **Recebeu a mensagem**, pelo mesmo cálculo do Relatório da campanha. **"Não respondeu" só vale quando a extensão observou** (olhou a conversa e não viu resposta); quem recebeu mas ainda não foi observado vai para "revisar". A tela diz isso.
  - **Tempo sem conversa:** "entre X e Y dias" (qualquer dos dois pode ficar vazio). Vale **junto** com as datas de "Última conversa": se as duas forem usadas, o contato precisa atender às duas.
- **Consulta das compras (a única chamada nova ao CRM).** **Uma** chamada por vez, só em duas situações: ao clicar em **Gerar prévia** com o filtro "Última compra" ligado e no botão **Consultar compras**/**Atualizar compras** do próprio filtro. Mais nenhuma. O resultado fica **30 minutos em memória do painel** (não vai para o banco nem para o backup): gerar a prévia de novo, mudar prazo ou outros filtros e o contador só leem esse cache. Antes de consultar, o contador diz "as compras do CRM ainda não foram consultadas" e quem depende delas aparece em "para revisar". Sem polling, sem cron, sem timer.
- **Salvar como rotina** guarda os filtros novos junto (campo opcional `extras` da rotina, só no armazenamento do painel). A rotina com filtros novos, ao ser aberta, **só carrega os filtros e o texto** (nunca gera a prévia nem envia; pode precisar consultar o CRM): o atendente confere e clica em Gerar prévia.
- **Modelos de exemplo** (grupo recolhido "Modelos de exemplo", abaixo das rotinas): "Reposição: sem comprar há 45+ dias" (precisa de login), "Sumidos sem os perdidos" (Triagem Sumido + Não tem a tag "Cliente perdido"; troque o nome da tag se a sua for outra), "Segundo toque: não responderam à última campanha" e "Negociação parada". Vêm prontos, sem emoji, e **nunca fazem nada sozinhos**. O número ao lado é "—" quando falta o dado (compras ainda não consultadas, grupos ou campanha ainda não carregados).
- **Backup/exportação:** os campos novos do filtro da campanha (`tagsModo`, `tagsExcluir`, `ultimaCompra`, `gruposTriagem`, `campanhaAnterior`, `diasSemConversaDe/Ate`) são **opcionais** no esquema; backup antigo continua valendo e valor fora do formato é recusado.

**Selos da lista de conversas (ajuste visual pedido pelo dono).** Os selos de fase e etiquetas (0.7.70/0.7.76) ficavam por cima da prévia da mensagem ("Negociando", "Cliente compr...", "Sal Refinado B..." cobrindo "Amanhã vou ver se consigo coisa boa"). Agora ficam numa **faixa própria, abaixo da prévia**, medida na própria linha:
- **Técnica:** em vez de adivinhar o layout do WhatsApp, `src/content/crm/faixa-selos.ts` **mede uma vez por selo criado** a caixa da linha e a borda de baixo do último texto dela (prévia ou contador de não lidas) e escolhe o modo pelo espaço que sobra: **normal** (folga de 18 px ou mais: faixa de 16 px logo abaixo do texto), **compacta** (12 a 17 px: faixa menor e fonte menor) e **lateral** (sem folga, ou linha ainda sem layout: sem texto, só bolinhas de cor de 8 px na margem esquerda da linha desde a 0.7.79, antes barras de 4 px quase invisíveis; o nome inteiro fica no `title`). A linha do WhatsApp **não cresce** (a lista é virtualizada, altura fixa): ninguém salta ou se sobrepõe. A faixa começa na coluna do texto e **reserva 56 px à direita** (contador de não lidas e alfinete); conteúdo que passa disso é cortado com reticências, nome inteiro no `title`. No máximo **fase + 2 etiquetas + "+N"**.
- **Seletor:** `[data-vita-zap-linha]` (host em Shadow DOM, filho da linha) `> shadow > .linha[data-faixa-selos]`, com as variáveis CSS `--vz-esq`, `--vz-dir`, `--vz-baixo` e `--vz-alt` e a classe `modo-normal | modo-compacta | modo-lateral` (atributo `data-modo`). O CSS fica em `src/content/crm/estilo.ts` (bloco "Selo dentro de uma linha da lista"); a posição fixa antiga (`right: 8px; bottom: 5px`) saiu.
- **Sem loop de mutação:** a medição só **lê** layout; tudo que escrevemos fica dentro do Shadow DOM do nosso host, que o filtro de mutações já ignora (`data-vita-zap-linha`). Um ciclo sem mudança não toca em nada; linha ainda sem layout é medida de novo no ciclo seguinte (sem recriar o selo). "idade" e "dispensar" (abas Precisa de resposta/Aguardando) ficam na mesma faixa, à direita, e nunca vão para o modo lateral (precisam de texto).

**Impacto nos limites.** CRM/Neon: 3 `SELECT` curtos por consulta de compras (vendedor, leads, pedidos; sem ler os itens dos pedidos), só ao gerar a prévia com o filtro ligado ou no botão; no máximo uma a cada 30 minutos por painel aberto. Resposta de até 5.000 linhas (centenas de KB no pior caso). Nenhuma permissão nova no Chrome, nenhum domínio novo, nenhum timer novo (só o atraso de 300 ms do contador).

**Arquivos:** `shared/{filtros-avancados,servico-compras}.ts`, `sidepanel/{FiltrosAvancados.tsx,compras-motor.ts,previa-fontes.ts}`, `content/crm/faixa-selos.ts` (novos); `shared/{filtros,exportar,rotinas,leads,servico-crm}.ts`, `sidepanel/{Previa.tsx,preferencias.ts}`, `content/crm/{linha-extra,estilo}.ts` (alterados).

**Testes** (dados fictícios): `filtros-avancados-078` (cada filtro, motivos, combinações, rotinas de exemplo), `filtros-backup-078` (ida e volta e backup antigo), `compras-servico-078` (ServicoCrm contra o CRM falso que espelha o servidor, cache de 30 min), `previa-filtros-078` (painel: contador com atraso, nenhuma chamada ao mexer nos filtros, uma só ao gerar a prévia, sem login, tags, Triagem, campanha, modelos), `selos-faixa-078` (geometria, sem sobreposição no layout simulado) e `filtros-078-arquitetura` (código-fonte: onde o CRM é chamado, nenhum timer novo, versão e permissões). Os testes da extensão usam o CRM falso (`tests/ajuda/crm-falso.ts`) e **não importam o `server/` de `main`** (o servidor desta linhagem diverge).

**O que NÃO foi validado (0.7.78)**
- **WhatsApp Web real:** a medição da linha (a prévia, o contador e o alfinete) e as três alturas de faixa só foram exercitadas com caixas **simuladas** (jsdom não tem layout). Se a linha real tiver menos de 18 px livres abaixo do texto, a faixa cai para compacta ou lateral (barras de cor) em vez de cobrir o texto, mas o aspecto real não foi visto. Tema escuro, zoom do navegador e linha de resultados de busca também não.
- **CRM real:** uma chamada de verdade a `zapCrm.ultimasCompras` (o servidor foi testado com banco simulado e SQL conferido; latência, volume real de pedidos por vendedor e o casamento por telefone com dados reais não foram vistos). Telefones com formatos fora do comum (ramal, 0800, sem DDD) não casam.
- **Triagem e campanha com dados reais:** os grupos e o "sem resposta observada" só foram testados com dados fictícios.
- As compras valem **só para os leads do próprio atendente** (inclusive para o admin) e pelo telefone gravado no lead; cliente que comprou por outro vendedor ou sem lead com telefone aparece como "sem compra registrada".


### 3.25 Lista própria nas abas por etiqueta e do funil, selos na busca e auditoria funcional (v0.7.79)

**O bug (print do dono).** A aba personalizada "CORRETORES DE SAL" mostrava **12** no contador, mas, ao clicar, a lista do WhatsApp mostrava **1** contato. **Causa confirmada no código:** `filtro-lista.ts` filtrava **escondendo linhas** (`display:none`) da lista de conversas do WhatsApp, que é **virtualizada** (só as conversas perto da janela de rolagem existem no HTML). Só as linhas renderizadas naquele instante podiam aparecer; as demais nunca surgiam. O contador, por outro lado, contava pelas conversas guardadas pela extensão. Dois números de fontes diferentes.

**A correção.** As abas cujo filtro depende de **dados da extensão** (fase do funil, etiqueta, lead acompanhado) passam a mostrar uma **lista própria** (`src/content/crm/lista-propria.ts`), sobreposta à lista de conversas, com a mesma largura e posição: avatar com iniciais, nome, última mensagem lida, "há N dias" da última conversa conhecida, selos de fase e **todas** as etiquetas, rolável, em lotes de 200 ("Mostrar mais") para não travar com milhares. Clicar numa linha **só abre a conversa** (o mesmo `abrirConversaComRascunho` dos lembretes, sem rascunho, nada é digitado nem enviado); se a abertura falhar, aparece o aviso "Não consegui abrir a conversa de X. Procure o nome na busca do WhatsApp." dentro da lista. O botão **Voltar para Todas** volta para a lista do WhatsApp e desliga o chip "Etiquetas". Enquanto o usuário usa a **busca do WhatsApp**, a lista própria sai da frente para os resultados aparecerem.
- **Contador e lista batem por construção:** os dois usam a mesma função pura, `selecionarDaAba` (`shared/crm-abas.ts`); o teste `lista-propria-079` confere isso com grupos ocultos, arquivadas e contatos sem conversa.
- **Entram:** as conversas guardadas cujo contato tem a fase/etiqueta **e** os contatos com a fase/etiqueta que **ainda não têm nenhuma conversa guardada** (caso típico: etiqueta marcada no painel Cliente a partir de um resultado de busca, como o "Alcivan" do dono). Os contatos de uma aba são os mesmos nos dois lugares. Arquivadas nunca; grupos só se não estiverem ocultos.
- **A lista nativa não é mais mexida** nessas abas (nenhuma linha escondida): a abertura da conversa usa a busca dela por baixo da lista própria. O host da lista própria fica **ao lado da lista nativa, dentro da coluna do WhatsApp** (gavetas e janelas do WhatsApp continuam por cima), e copia a posição e o tamanho da lista nativa (medidos).

**Como cada aba da barra funciona agora.**

| Aba | Lista que o usuário vê | Por quê |
|---|---|---|
| Todas | a do WhatsApp, sem filtro | nada a filtrar |
| Não lidas | a do WhatsApp, filtrada escondendo linhas | depende do **estado da lista** (selo de não lida, ícone de "minha mensagem") lido ao vivo; os dados guardados podem estar velhos |
| Aguardando resposta | a do WhatsApp, filtrada | idem (você falou por último, "sem resposta há X dias") |
| Precisa de resposta | a do WhatsApp, filtrada | idem (o cliente falou por último) |
| Acompanhar | **própria** (os leads do CRM com a etiqueta Acompanhar, o vencido primeiro) | depende do CRM, não do WhatsApp; o contador já era a quantidade de leads |
| Fases do funil (Novo, Orçamento, Negociando, Fechado, Perdido) | **própria** | depende da fase guardada pela extensão |
| Abas personalizadas | **própria** | depende de etiqueta/fase guardada pela extensão |
| Chip "Etiquetas" (com qualquer aba) | **própria** (o filtro da aba escolhida sobre as conversas guardadas, mais a etiqueta) | depende de etiqueta guardada |

As três abas que continuam na lista nativa têm a **mesma limitação de antes**: só mostram as linhas que o WhatsApp renderizou (o botão "ler a lista toda" rola a lista para renderizar e guardar tudo). Não foram migradas porque os dados guardados podem estar desatualizados (uma conversa já respondida ainda apareceria em "Precisa de resposta"). Decisão do dono: ver a lista de pendências ao fim desta seção.

**Etiquetas perdidas: o que a 0.7.79 muda (relato do dono: "clientes sem lead no CRM perderam as etiquetas").**
- **Investigação.** Foram lidos todos os caminhos que escrevem `contato.etiquetas` ou o catálogo (`vz.etiquetas`): marcar/desmarcar, juntar contatos (soma), excluir etiqueta (botão com confirmação), sincronizar o catálogo do CRM (só renomeia/recolore e adota `crmId`, nunca remove), mesclar e substituir backup, saneamento ao ler, sincronização do funil e selos. **Nenhum caminho automático remove etiqueta de contato por ausência no catálogo ou por falta de lead** (guarda nos testes: `recuperar-etiquetas-079`). A causa **não foi reproduzida** no código; o que foi achado: (1) o seletor "+ tag" da Prévia, ao escolher uma etiqueta que o contato já tinha (mostrada com ✓), a **removia** sem avisar (agora só adiciona; remover é no painel Cliente); (2) **os backups completos (arquivo diário/semanal e CRM) nunca levaram as anotações do CRM da extensão** (contatos com etiquetas, notas e fase, catálogo de etiquetas, lembretes, respostas rápidas): elas moram no `chrome.storage` e só saíam no arquivo "Exportar dados do CRM". Por isso os arquivos diários antigos (`vita-zap-backup-seg|ter|qua|qui.json`) **não têm as etiquetas dos contatos** e não podem devolvê-las.
- **O backup completo passou a levar as anotações** (`lojas.anotacoesCrm`, opcional; backup antigo continua valendo; a restauração comum não as toca). A partir daí o backup no CRM e o arquivo semanal permitem recuperar.
- **Aba Dados, cartão "Recuperar etiquetas perdidas":** escolha **um ou vários** arquivos .json (`Exportar dados do CRM`, ou backup completo da 0.7.79 em diante) e/ou **Procurar nos backups do CRM** (os 8 mais recentes). Mostra, **por arquivo** (com a data) e no total, "N contatos, M etiquetas a recuperar" e a lista por contato; pede confirmação; **só adiciona** (nunca remove etiqueta nem contato). O contato é achado pelo id, telefone ou nome; a etiqueta, pelo id, `crmId` ou **nome normalizado**; se a etiqueta não existe mais, é recriada com o nome e a cor do backup. Arquivo sem etiquetas de contato é listado como tal.
- **Arquivos diários antigos:** o semanal grava em `vita-zap-backup-semanal.json` e a cópia de proteção da restauração em `antes-de-restaurar-...json`; nenhum dos dois usa o nome de `seg/ter/qua/qui/sex/sab/dom` (teste). O backup no CRM não grava arquivo local.
- **Se o dono só tem backups anteriores à 0.7.79 sem o arquivo "Exportar dados do CRM":** não há de onde recuperar automaticamente; o caminho é reaplicar as etiquetas (o WhatsApp Web e o CRM seguem com os contatos).

**Selos da lista (investigação do "Alcivan sem selo").**
- **Causa real (confirmada com o WhatsApp falso):** o resultado de **busca** de um contato que a extensão **nunca viu na lista de conversas** não tem conversa guardada (a leitura da lista é suspensa durante a busca), e o selo só era desenhado quando havia conversa guardada. O "Mateus", que já estava guardado, mostrava o selo; o "Alcivan", não. Agora, sem conversa guardada, o selo vem do **contato anotado**, achado pelo nome (ou telefone) da linha, pela mesma regra do painel Cliente. Nesse caso não há "idade" nem "dispensar".
- **Modo lateral:** as barras de 4 px (quase invisíveis) viraram **bolinhas de 8 px** com contorno claro e o nome no `title` (aceitam o mouse para o tooltip). O selo de etiqueta com a faixa normal passou de 92 para 150 px de largura máxima ("CORRETOR DE SAL" aparecia como "CORRETOR ...").
- **Atraso depois de marcar a etiqueta:** não encontrado. Marcar no painel redesenha a linha em menos de 1 s (teste novo). Chave de contato diferente entre painel e linha (nome com/sem telefone): não é a causa neste caso (os dois usam o mesmo índice por telefone, depois nome), mas dois contatos com o **mesmo nome** e nenhum telefone deixam a linha sem selo de propósito (ambíguo).
- **Painel Cliente:** o campo de telefone aparecia vazio mesmo com o telefone lido da conversa (id das mensagens); agora vem preenchido.

**Auditoria funcional** (WhatsApp falso com 60 conversas e lista virtualizada de 12 linhas, CRM falso, extensão carregada do `dist/` no Chromium): relatório com a tabela completa fora do repositório (scratchpad da sessão); resumo e pendências na seção do registro `coordenacao/registro/2026-12-03-claude-vitazap-079-lista-propria-auditoria.md`.

**Arquivos:** `content/crm/lista-propria.ts`, `shared/lista-propria.ts`, `shared/recuperar-etiquetas.ts`, `sidepanel/RecuperarEtiquetas.tsx` (novos); `shared/{banco,exportar,repositorio,repositorio-local}.ts`, `sidepanel/{Dados,Previa}.tsx` (alterados); `shared/crm-abas.ts` (`selecionarDaAba`, `usaListaPropria`, `contarAbas` com contatos), `content/crm/{index,estilo,painel-cliente}.ts` (alterados).

**Testes:** `lista-propria-079` (bug dos 12 e 1 com lista virtualizada, contador igual à lista, contato sem conversa, abrir/aviso de falha/voltar, busca, lotes, quais abas usam qual lista, selo em resultado de busca, selo logo após marcar, bolinhas de 8 px, telefone no painel Cliente); `crm-barra-superior`, `crm-acompanhar-injecao`, `crm-cliente-injecao` e `fase-visivel` foram ajustados para ler a lista própria nas abas que a usam.

**O que NÃO foi validado (0.7.79)**
- **WhatsApp Web real:** o posicionamento da lista própria sobre a lista nativa (cópia da posição e do tamanho medidos de `#pane-side`), a convivência com as gavetas do WhatsApp (nova conversa, perfil) e o aspecto das bolinhas laterais só foram vistos no WhatsApp **falso**. Se a lista própria não cobrir bem, o botão **Voltar para Todas** sempre desfaz.
- A abertura da conversa pela lista própria usa a busca do WhatsApp real (a mesma dos lembretes): não foi vista funcionando lá.
- **Recuperação de etiquetas:** testada só com dados fictícios; a causa da perda relatada pelo dono não foi reproduzida (ver acima).
- Contatos com a mesma etiqueta que **nunca foram vistos** na lista nem marcados pelo painel não existem para a extensão (só aparecem depois de "ler a lista toda" ou de abrir a conversa).


### 3.26 Carteira do CRM, etiqueta de cliente x interna, telefone automático, campanha por etiqueta e editar aba (v0.7.80)

O que o atendente marca nos clientes (fase, **etiquetas de cliente**, notas, vínculo com lead, telefone) passa a ficar **gravado no CRM**, e o admin vê e administra tudo na tela **Carteira Vita Zap** (servidor e tela já estão em `main`, commit `44512b4`; contrato lido em `server/routers/zapCarteira.ts`, `server/lib/zapCarteira.ts` e no registro `coordenacao/registro/2026-12-03-claude-carteira-vitazap.md`). Nada de texto de mensagem sobe. **Sem login ou com o CRM sem a Carteira, tudo funciona só neste computador, como antes.**

**1. Etiqueta de cliente x interna**
- Ao criar uma etiqueta (painel Cliente, botão **Nova**), o atendente **escolhe o tipo** (sem escolher, não cria): **"De cliente (vai para o CRM)"** ou **"Interna (só neste computador)"**. De cliente: `zapCarteira.criarEtiqueta` (idempotente por nome; a mesma etiqueta nunca é criada duas vezes; nasce com origem `vitazap`) e a etiqueta local guarda o `crmId`. Só nasce com login e com a Carteira no servidor; senão a tela explica e oferece criar como interna.
- **Regra única:** etiqueta **de cliente = tem `crmId`** (as do catálogo do CRM e as criadas como de cliente); **interna = sem `crmId`** (todas as locais antigas viram internas, nada muda para elas). `shared/carteira-remoto.ts` (`origemDaEtiqueta`).
- **"Tornar etiqueta de cliente (enviar ao CRM)"** em cada etiqueta interna, no painel Cliente e na aba **Dados** (cartão Carteira do CRM): cria (ou acha pelo nome) no CRM e adota o id; os contatos que já a tinham passam a enviá-la.
- **Visual (painel Cliente):** cada linha da lista diz **De cliente** ou **Interna**; o chip da etiqueta marcada tem tracejado quando é interna (`data-origem`). Etiqueta interna **nunca sobe**: o envio só leva ids do catálogo do CRM (teste de arquitetura).

**2. Sincronização da carteira (sem polling)**
- **Entra na Carteira** o contato que tem **fase, etiqueta de cliente ou lead vinculado**. Só etiqueta interna: "ficou só aqui".
- **O que é pendente:** cada contato guarda a **foto do que o CRM já confirmou** (`contato.carteira.enviado`); pendente = a diferença entre a foto e o contato de agora. Não há marca nem fila de eventos (nunca existe "mudei e esqueci de marcar"). Falha de rede = continua pendente. Só vai o que mudou: lista completa de etiquetas de cliente (ids do CRM, só quando mudou), notas novas/alteradas (**id estável**) e `notasRemovidas`, `taskId` (lead), telefone, `ultimaConversaEm` (só junto com outra mudança, nunca sozinho) e UF (pelo DDD, só no primeiro envio). Desvincular o lead aqui **não** o desfaz no CRM (decisão do admin).
- **Quando sobe:** (a) **3 s depois da última marcação** do usuário (etiqueta, nota, fase, telefone digitado, vínculo com lead; várias marcações seguidas viram um lote só, até 200 por chamada); (b) **ao abrir o painel lateral**; (c) na **janela do backup (11:45 e 17:45)**, na mesma acordada do alarme que já existia (nenhum alarme novo). Ler a lista do WhatsApp, o backup e as respostas do CRM **não** disparam envio.
- **Recusas:** "já é acompanhado por X" mostra o motivo no cartão da aba Dados e **não insiste** (nem com conteúdo novo) até o CRM mostrar que o contato passou a ser seu. `etiqueta_inexistente`: recarrega o catálogo (1 `tags.list`) e tenta **uma vez**; se recusar de novo, guarda a recusa e só tenta de novo quando o conteúdo mudar. `carteira_cheia`: guarda e não insiste.
- **Puxar do CRM** (o que o admin mudou): `listar({ desde, somenteMeus: true })` **ao abrir o painel, no máximo 1 vez a cada 10 min**, e no botão **Atualizar do CRM** (aba Dados). A primeira puxada pede tudo desde 2000 (para saber também quem já saiu da Carteira); as seguintes, só o que mudou (`consultadoEm` da primeira página vira o próximo `desde`). Aplica: etiquetas de cliente (mapeadas pelo `crmId`; etiqueta nova do CRM vira etiqueta local de cliente com o nome do CRM), notas (as do admin trazem o autor), responsável, e a **fase pelo mesmo caminho do funil** (o que o usuário mudou e ainda não subiu nunca é sobrescrito). **Nunca apaga etiqueta interna.** `naCarteira: false` limpa **só** o que veio do CRM (etiquetas de cliente e fase), **nunca** etiqueta interna nem notas.
- **Primeira sincronização:** envia o que já existia (lotes de 200) e mostra o resumo na aba Dados: "**N contatos enviados à Carteira do CRM, M ficaram só aqui (só etiquetas internas)**".
- **Outro usuário no mesmo computador:** as fotos confirmadas do anterior são esquecidas e tudo sobe de novo para o novo usuário.
- **Fonte única da fase (unificado com o funil da 0.7.72):** com a Carteira disponível, o funil **grava e lista a fase pelo `zapCarteira`** (`servico-carteira.ts: salvarFasesPelaCarteira / listarFunilPelaCarteira`; mesma tabela do servidor), e a puxada aplica a fase pelo mesmo `planejarMescla`/`aplicarFunil`: não há duas fontes brigando. O `zapFunil` continua funcionando como **reserva** (servidor sem a Carteira, "esse servidor não tem" vale 24 h e depois tenta de novo) e para **transferir, histórico e atendentes**, que a Carteira não tem.
- **Uma porta só:** `zapCarteira.` só existe em `shared/servico-carteira.ts`; as chamadas passam pelo `ServicoCrm` (uma de cada vez, com o motivo no registro `console.debug`).

**3. Telefone automático**
- Ao abrir uma conversa individual, o número vem (a) do **`data-id` das mensagens** (`...@c.us`; `@lid` e grupos `@g.us` são ignorados) e, (b) se não houver, de **"Dados do contato"**: clique no cabeçalho, lê o número e fecha — **no máximo 1 vez por contato a cada 7 dias**, só com a conversa parada (a operação do WhatsApp usada por campanha, varredura, conferência ou triagem espera, e por 3 minutos depois; o painel avisa pela chave `travaPainel`), **só se o atendente não estiver digitando** (texto na caixa ou digitação nos últimos 5 s) e só para contato "CLIENTE" ou que ele já anotou (conversa pessoal nunca é aberta por isto: decisão desta versão, igual à regra da faixa do lead). O clique continua centralizado em `abrir-conversa.ts`.
- Guardado no contato (mesmo campo do "Vincular telefone") com `telefoneOrigem: 'automatico'`; o digitado vira `'manual'`. Vai para a Carteira.
- **Lead:** com telefone novo, a faixa procura o lead (`tasks.findForWhatsapp`, caminho que já existia, cache de 30 min) e, se acha **exatamente 1**, mostra **"Lead encontrado: TÍTULO. Vincular?" [Vincular] [Não]**. **Nunca vincula sozinho.** "Não" não pergunta de novo (guardado). Nenhum lead: "Criar lead" já com o telefone preenchido. Quem já tinha o telefone **de antes da 0.7.80** (sem origem) ou digitado à mão continua vinculando como antes (para não mudar o que já funcionava).

**4. Campanha por etiqueta** (botão **Nova campanha por etiqueta** no topo da aba **2. Prévia**, onde a lista, o texto, os anexos e a prévia são montados; o envio, manual por padrão ou automático, segue na aba 3. Envio)
- Escolha 1 ou mais etiquetas (internas ou de cliente, com o tipo e a quantidade de contatos), o modo (**tem pelo menos uma** ou **só quem tem todas**) e, se quiser, etiquetas que o contato **não pode ter**.
- A lista é de **todos os contatos anotados** com elas, **mesmo os que a varredura nunca viu** (pelo nome e telefone guardados); se a varredura já viu, vale o registro varrido (grupo, "possível grupo", data). **Para esta campanha** não valem os filtros de nome, região, data, "só conversa minha", aguardando resposta e dias sem conversa; as **preferências da Prévia normal não são alteradas** (nada é gravado; "Voltar à Prévia normal" restaura). Continuam valendo **todas as travas**: "não enviar mais" e pausa, campanha recente (piso de 14 dias), agendamento no CRM, grupo e possível grupo.
- Prévia com **entram / fora / revisar e o motivo** de cada um, texto com variações, anexos (0.7.65) e o resto da Prévia como sempre; o nome sugerido é "Etiqueta Quente 03/12". A campanha fica no histórico e no Relatório como qualquer outra.

**5. Editar aba personalizada** (pendente da auditoria da 0.7.79): no mesmo painel de **Nova aba** (botão "+"), cada aba tem **Editar** (nome, etiquetas, fases e **cor**; Salvar alterações / Cancelar edição), **Subir** e **Descer** (ordem na barra) e Excluir. A cor aparece como selinho na aba. O nome só não pode repetir o de outra aba (a própria pode mantê-lo).

**6. Backup:** o backup completo ganhou `lojas.carteira` (**opcional**, schema compatível; backup antigo continua valendo; a importação não toca nesse dado): o **tipo de cada etiqueta** (cliente/interna, com `crmId`) e os **contatos com envio pendente**. Os contatos já levam a foto confirmada (`carteira`), a origem do telefone e o autor da nota; ao restaurar, a pendência volta a ser calculada sozinha.

**7. Arquitetura:** nenhum timer, alarme ou consulta periódica nova; o único `setTimeout` do módulo é o disparo de 3 s depois de uma marcação do usuário (rearmado a cada marcação); o único gatilho de fundo é a janela do backup que já existia. Teste `carteira-arquitetura-080` varre o código.

**Impacto nos limites (chamadas ao CRM por ação)** — Neon Free: nada periódico; cada chamada abaixo acorda o banco como qualquer outra.

| Ação do usuário | Chamadas ao CRM |
|---|---|
| Marcar etiqueta de cliente, nota ou lead (uma ou várias seguidas) | 1 `zapCarteira.sincronizar` 3 s depois da última marcação (1 por 200 contatos); etiqueta **interna**: 0 |
| Mudar a fase (painel Cliente ou aba Funil) | 1 `sincronizar` (o caminho do funil, agora pela Carteira) e, se também houver etiqueta/nota pendente, +1 três segundos depois |
| Criar etiqueta de cliente / "Tornar de cliente" | 1 `zapCarteira.criarEtiqueta` (interna: 0) |
| Abrir o painel lateral, tudo em dia e última puxada há menos de 10 min | 0 |
| Abrir o painel (primeira vez ou há 10 min ou mais) | 1 `listar` por página de 500 contatos (+1 `sincronizar` se houver pendente; +1 `tags.list` só se o catálogo guardado tiver mais de 1 h) |
| Botão "Atualizar do CRM" | igual à linha acima, sem o limite de 10 min |
| Janela do backup (11:45 / 17:45) | 0 se nada pendente; senão 1 `sincronizar` por 200 contatos (não puxa) |
| `etiqueta_inexistente` | +1 `tags.list` e +1 `sincronizar` (uma vez) |
| Abrir conversa (telefone lido do `data-id` ou dos Dados) | 0 por si; a faixa do lead faz a mesma 1 consulta de antes (`tasks.findForWhatsapp`, cache de 30 min) |
| Nova campanha por etiqueta, editar/ordenar aba | 0 novas (a Prévia faz as mesmas consultas de equipe e agendamento de sempre) |
| Aba Funil: abrir (10 min) / mover | igual à 0.7.72, mas lido e gravado por `zapCarteira.listar` / `sincronizar` quando a Carteira existe |
| Sem login, ou servidor sem a Carteira (24 h) | 0 |

**Arquivos:** `shared/{carteira-remoto,carteira-contatos,carteira-sync,servico-carteira,etiqueta-cliente,telefone-auto,campanha-etiqueta}.ts`, `content/ocupacao.ts`, `content/crm/telefone-automatico.ts`, `sidepanel/{CarteiraCrm,CampanhaPorEtiqueta}.tsx`, `sidepanel/carteira.ts` (novos); `shared/{crm-tipos,crm-store,crm-contatos,crm-abas,crm-remoto,leads,servico-crm,repositorio,repositorio-local,repositorio-crm,exportar,banco}.ts`, `content/crm/{painel-cliente,painel-abas,faixa-lead,barra-superior,index,estilo}.ts`, `background/{backup-crm,service-worker}.ts`, `sidepanel/{App,Dados,Previa}.tsx` (alterados).

**Testes** (dados fictícios; o CRM falso `tests/ajuda/carteira-falsa.ts` espelha o contrato do `zapCarteira` sobre as mesmas linhas do funil falso): `carteira-nucleo-080` (criar etiqueta idempotente, envio só do que mudou, lotes de 200, offline, recusas, nova tentativa, puxar, "saiu da Carteira", fonte única da fase, 10 min, debounce de 3 s, troca de usuário), `etiqueta-cliente-080`, `telefone-auto-080`, `campanha-etiqueta-080`, `aba-editar-080`, `carteira-painel-080`, `carteira-backup-080` e `carteira-arquitetura-080`. Alguns testes antigos que dependiam de vincular o lead sozinho com telefone lido ganharam um contato "de antes da 0.7.80" (`contatoLegado`), e os que criam etiqueta passaram a escolher o tipo.

**Roteiro de ponta a ponta** (Playwright, WhatsApp falso virtualizado de 60 conversas, CRM falso com a Carteira, extensão carregada do `dist/`; script e capturas fora do repositório, no scratchpad da sessão): 15 de 15 passos OK (lead sugerido e Vincular, Criar lead com telefone, etiqueta sem tipo/interna/de cliente, lista De cliente x Interna, envio de 3 s só com etiqueta de cliente, nota com id estável, admin muda e "Atualizar do CRM" traz, admin tira da Carteira, campanha por etiqueta, voltar à Prévia normal, criar/editar/ordenar aba, nenhuma chamada nova em 8 s parado).

**O que NÃO foi validado (0.7.80)**
- **Contra o CRM real:** tudo foi testado com um CRM **falso** que replica o contrato lido do código em `main`. Não foi rodado contra o servidor publicado nem contra o Neon: migração, latência, concorrência real (admin e atendente mexendo no mesmo contato no mesmo segundo), o limite de 20.000 contatos e o corte de 5000 contatos por puxada são só raciocinados. O espelho que o servidor faz das etiquetas para `tasks.tags` (contato com lead) não é simulado.
- **WhatsApp Web real:** a leitura de "Dados do contato" (abrir/ler/fechar) já existia e foi reusada, mas o **encaixe da faixa "Lead encontrado"**, o novo trecho do painel Cliente (tipo da etiqueta, "Tornar de cliente") e a conferência de "atendente digitando" só foram vistos em HTML sintético. A regra "não abrir os Dados com a trava do painel de pé" depende do painel gravar a chave `travaPainel`; se o painel fechar de repente a chave vale 2 h (e, ao fechar, é limpa).
- **Limitações assumidas:** o vínculo com lead que o **admin** faz no CRM (`taskId`) não é aplicado de volta aqui (só o que o atendente vinculou sobe); desvincular aqui não desfaz no CRM; cidade não é enviada (UF só pelo DDD do telefone); notas acima de 50 por contato (as mais novas sobem) e etiquetas acima de 30 não são enviadas; `remover` da Carteira não é usado (a tela do CRM é quem remove). Contato anotado que nunca foi visto e não tem telefone entra na campanha por etiqueta só pelo nome guardado (a abertura usa a busca do WhatsApp).
- O botão **Nova campanha por etiqueta** fica na aba **2. Prévia** (onde a lista e o texto são montados), não na aba 3. Envio, que continua sendo onde se inicia e acompanha o envio.
- Nenhuma publicação (`npm run publicar`) foi feita; o site do CRM ainda serve a versão anterior.


### 3.27 Abrir a conversa certa pela lista própria, autoteste no WhatsApp real e retrato para o suporte (v0.7.81)

**O bug da 0.7.80.** Na aba "Negociando" (lista própria), clicar em "Euzer Cliente Ibia Mg" preenchia a busca do WhatsApp, mas a conversa que ficava aberta era a ANTERIOR (um grupo). Causa (reproduzida): a lista própria cobre a lista do WhatsApp, então o clique da extensão caía no contêiner externo da linha; o WhatsApp só reage ao clique num elemento de dentro da linha, e a extensão não conferia a conversa aberta antes de dar a abertura por feita. Agora: (1) a lista própria sai da frente (invisível e sem clique) enquanto a conversa abre e volta depois, na mesma aba; (2) abrir usa o MESMO caminho estrito do envio (título do cabeçalho igual ao nome do contato, nunca grupo, com o telefone quando houver) e só dá por aberta depois de conferir o cabeçalho; (3) se não abrir, o aviso diz "Não consegui abrir a conversa de X. A conversa aberta é outra: Y." e a busca é limpa; (4) a busca do WhatsApp é sempre limpa no fim.

**Prévia sem nomes de ícone.** A linha da lista mostrava "wds-ic-read", "ic-keyboard-voice-filled"... (o nome do ícone vinha do `<svg><title>`). Agora só entra texto visível; ícone de mídia sem texto vira "Áudio", "Foto", "Documento", "Figurinha", "Vídeo" ou "Mensagens temporárias"; ícone de lida/entregue não vira texto. Dados já gravados são limpos ao carregar e ao exibir.

**Verificar se está tudo funcionando (aba Dados).** Roda no WhatsApp Web de verdade e SÓ LÊ (nada é digitado nem enviado). Você marca até 3 contatos (o painel já sugere um da aba Negociando, um com etiqueta e um achado só pela busca); o teste abre essas conversas pelo mesmo caminho da lista própria e do envio, confere cabeçalho e telefone, volta à conversa que estava aberta e mostra 9 passos com OK / ATENÇÃO / FALHOU e o motivo: 1 estrutura (lista, busca, cabeçalho, rodapé), 2 leitura de 10 linhas, 3 abrir 3 conversas, 4 telefone, 5 seletores do rodapé, 6 contador x lista de cada aba, 7 CRM (login, etiquetas, carteira, backup: só leituras), 8 selos sobre a prévia (medidos), 9 memória de contato (ensaio com contatos de mentira + conferência dos contatos guardados, sem gravar nada). Não roda junto com envio, conferência ou triagem (trava do WhatsApp). **Copiar relatório** copia um texto sem dados pessoais (nomes viram "Contato 1, 2..." e telefones saem) para colar no chat.

**Retrato do WhatsApp (para suporte).** O botão "Gerar retrato do WhatsApp (para suporte)" grava em Downloads um `.json` com a ESTRUTURA do WhatsApp Web (20 linhas da lista, cabeçalho, rodapé, trecho de mensagens, busca com resultados e gaveta de dados, se abertos): tags e atributos de estrutura (`role`, `aria-label` só se for texto de interface, `data-testid`, `data-icon`, `data-id`), sem classes. Todo texto vira `[txt:12]` (só o tamanho) e os dígitos dos ids viram 0: sem nomes, telefones, mensagens nem mídia. Para a próxima rodada de testes: `node dev/falso-do-retrato.mjs retrato.json falso.html` monta um WhatsApp falso com essa estrutura (clicar dentro de uma linha abre a conversa; no contêiner externo, não). `dev/falso-whatsapp-fiel.html` é o falso fiel usado nos testes do harness.

**Testes** (dados fictícios): `abrir-lista-propria-081` (caminho real: lista própria cobrindo, clique só no elemento interno, grupo aberto antes), `previa-icones-081`, `autoteste-081` (autoteste, motor, trava, retrato sem vazar nome/número/mensagem), `falso-do-retrato-081`.

**O que NÃO foi validado (0.7.81):** o WhatsApp Web real. O falso imita o que se sabe do real (clique só no elemento de dentro da linha, busca com seções, grupo aberto antes, ícones com `<title>`), mas a estrutura real pode diferir: rode "Verificar se está tudo funcionando" e, se algum passo falhar, "Gerar retrato" e mande o arquivo.


### 3.31 Filtros da Prévia recolhíveis, números na varredura e backup só no CRM (v0.7.87)

**Filtros da Prévia (aba 2).** No topo ficam só o essencial: "Nome contém", região (UF ou DDD), período da última conversa (com atalhos "21, 45, 60 ou 90 dias ou mais", que preenchem "Última conversa até o dia") e a regra "Só contatos com conversa já feita por mim". Logo acima há um resumo de uma linha ("Filtros: CLIENTE · PR · conversa até 14/11 · sem campanha há 14 dias") com o botão **Limpar** (tira os filtros e deixa como estão "Só conversa minha" e "Palavra inteira"). O resto fica em cinco seções recolhíveis, fechadas por padrão: **Mais filtros de nome**, **Tags e etiquetas**, **Fase e funil**, **Campanhas anteriores** e **Avançado**. Uma seção com filtro ativo mostra um selo com a quantidade e abre sozinha (ao carregar, ou quando um modelo de rotina ativa algum filtro). As explicações longas viraram uma dica de uma linha com um "?" que abre o texto completo. A lógica de quem entra na campanha não mudou (`src/shared/filtros*.ts`); os componentes novos estão em `src/sidepanel/previa/` e o resumo, os selos e o "Limpar" são regras puras em `previa/resumo-filtros.ts`. Não existe filtro de "Transporte" na Prévia (a base de Transportes tem a aba própria), por isso não há seção com esse nome.

**Números na varredura.** Na aba 1 há a opção **"Depois da varredura, buscar os números que faltam (clientes e transportes)"**, ligada por padrão. Quando a varredura termina (e depois da conferência automática, se ela rodar), a extensão abre as conversas de quem importa e ainda não tem número, SÓ PARA LER o número: contatos com etiqueta de cliente, fase ou lead vinculado e transportadoras/motoristas da base de Transportes. Reaproveita o motor do botão "Buscar telefones dos clientes sem número" (abertura estrita, "Dados do contato", pausa de 3 a 7 s, trava de ocupação) e tem botão **Parar**. No máximo **25 conversas por varredura**; o resto fica para a próxima. No fim aparece "Números: N achados, M ficaram para a próxima". O que foi achado sobe pelas portas de sempre (Carteira e Transportes). Nada é digitado nem enviado. Código: `src/shared/numeros-pos-varredura.ts` e `src/sidepanel/numeros-pos-varredura.ts`.

**Backup.** O backup é automático e fica no CRM; não é preciso salvar nada no computador.
- Horários de sempre (11:45 e 17:45) e, agora, um **backup extra junto da sincronização**: quando a Carteira sobe ao CRM (abrir o painel, marcação, botões), o painel pede ao service worker um backup extra, que só sai se o último backup no CRM tem mais de 3 horas **e** o conteúdo mudou (hash do conteúdo, sem a data de geração). **No máximo 4 envios por dia** contando as janelas (o servidor aceita 6); nenhum timer novo.
- **Depois de atualizar a extensão** (`onInstalled`, motivo `update`) sai um backup assim que houver login (mesmo teto e mesma regra do hash).
- **Restauração automática segura:** se a extensão abre VAZIA (nenhum contato, campanha, envio, "não enviar mais", follow-up ou reativação, conferido de novo na hora de aplicar), há login e o CRM tem backup, o painel restaura sozinho o mais recente (modo "mesclar") e avisa "Restaurei seus dados do backup do CRM de DD/MM às HH:MM". Não vazia: nunca restaura sozinha (o botão de 1 clique com confirmação continua).
- **Backup em arquivo no computador: desligado por padrão para todos** (inclusive quem já tinha). A opção "Também guardar uma cópia em arquivo no computador" continua na aba Dados; "Baixar backup agora" e "Exportar" continuam.
- Consumo: zero consulta periódica nova; cada backup é 1 a poucas requisições de cerca de 50 KB comprimido (estimativa por atendente/dia no relatório da versão).

### 3.30 Atividade do atendente e base de transportadoras e motoristas (v0.7.86)

**Para o dono.** (1) Cada contato feito e agendado pelos atendentes passa a contar no painel do CRM. (2) Os contatos de transportadoras e motoristas viram uma base única da empresa, com cidade, estado e regiões em que atendem.

**Atividade (contrato A, `zapAtividade.registrar`).** Contadores por dia (fuso de Fortaleza), guardados 31 dias na chave `vz.atividade`: mensagens que o atendente MANDOU em conversa individual (só as que surgem no fim da conversa aberta depois que ela abriu: as antigas que já estavam na tela e as que aparecem ao rolar para cima não contam; grupo não conta), mais as da campanha (a mesma mensagem vista pelas duas fontes conta uma vez); conversas distintas (hash do nome), quantas são de cliente (nome com "cliente", fase, lead vinculado ou etiqueta de cliente); lembretes criados e "Reagendar lembrete" do lead (agendamentos), leads criados e fases movidas (tirar da fase não conta). Nunca se guarda texto nem nome. Os totais dos últimos 7 dias sobem nos gatilhos que já existiam (o envio da Carteira: marcação, abrir o painel, "Atualizar do CRM", "Enviar agora"; a janela do backup; o fim da varredura) SÓ se mudaram desde o último envio confirmado; por marcação, no máximo 1 tentativa a cada 10 minutos. Servidor sem o router: marca indisponível por 24 h. Na aba Hoje, uma linha discreta "Hoje: N contatos feitos, N agendados" (o que o dono vê).

**Detecção (contrato C, `shared/transporte.ts`).** Só o NOME. Palavras de motorista (MOTORISTA, MOTO, CAMINHONEIRO, CARRETEIRO, CARRETA, TRUCK, AGREGADO) e de transportadora (TRANSPORTADORA, TRANSPORTES, TRANSPORTE, TRANSP, LOGISTICA, LOG, FRETES, FRETE), cada uma como palavra inteira ("Motorola" não vale); terminando com `*` vale também quando a palavra continua. A lista é editável na aba Dados (cartão "Transportadoras e motoristas"). "JULIANO MOTORISTA ARACAJU SE" vira motorista, "Juliano", Aracaju, SE. Decisões: "Fretes" sozinho é transportadora (sem nome limpo); sem UF no nome, a UF vem do DDD do telefone e não se arrisca cidade; em transportadora que começa pela palavra de tipo ("Transp Silva Fortaleza CE") a última palavra antes da UF é a cidade, em motorista é sobrenome; "MOTO" e "LOG" podem dar falso positivo ("Moto Peças"): "Não é transporte" resolve.

**Base e envio (contrato B, `zapTransporte.sincronizar`).** Fonte: nomes da varredura (inclui a seção "Contatos" da busca), conversas lidas da lista e contatos do CRM local (com o telefone conhecido, inclusive o lido sozinho). Chave `vz.transporte`: itens, exclusões, lista de palavras e a "foto" confirmada de cada item; só o que mudou sobe, em lotes de 200. No popover do contato (botão Cliente): "Transporte: Motorista · SE" quando está na base, "É transportadora/motorista" (tipo e estados de interesse, origem 'manual', mesmo sem palavra no nome) e "Não é transporte" (persistido; o que já está no CRM só um administrador remove). Nenhuma etiqueta é criada.

**Aba Transportes** (primeira linha de abas, depois de Clientes): visão "Neste computador" e "Base da empresa" (CRM, só no clique); filtros por tipo, estado, região (N, NE, CO, SE, S) e "Atende em"; chips de contagem por estado; busca; em cada item "Abrir conversa" (mesmo caminho estrito dos outros) e "Editar regiões". "Nova campanha para este filtro" leva os nomes filtrados à Prévia (a mesma campanha por etiqueta, agora por lista): todas as travas valem e o envio continua manual.

**Backup.** O backup completo (`lojas.atividade`, `lojas.transporte`, opcionais: backup antigo continua válido) e o "Exportar dados do CRM" levam a base, as palavras, as exclusões e os contadores; restaurar mescla (maior valor por dia; o que já existe vence; exclusões somam) ou substitui, e as fotos são esquecidas (o servidor só atualiza).

**Arquivos:** `shared/{atividade,transporte,transporte-base,zap-extras,servico-atividade,servico-transporte}.ts`, `content/crm/{atividade-conversa,painel-transporte}.ts`, `sidepanel/{Transportes,PalavrasTransporte}.tsx`; ganchos em `repositorio-local.ts`, `carteira-sync.ts`, `servico-crm.ts`, `leads.ts`, `Varredura.tsx`, `equipe.ts`, `Hoje.tsx`, `Dados.tsx`, `CampanhaPorEtiqueta.tsx`. **Testes** (dados fictícios; CRM falso `tests/ajuda/atividade-transporte-falsa.ts` espelha o contrato, com campos `.strict()`): `transporte-detector-086`, `atividade-086`, `extras-nucleo-086`, `transportes-tela-086`, `extras-arquitetura-086`.

**O que NÃO foi validado (0.7.86):** o WhatsApp real (o reconhecimento de "mensagem minha" e do carimbo de hora usa os sinais já conhecidos: `data-id` "true_", `.message-out` e os ícones de entrega) e o servidor real (só o CRM falso).

### 3.29 Carteira com o lead da faixa, telefones, abas de etiquetas, agendados e contatos repetidos (v0.7.83)

- **Causa do "Lead -" e "Telefone -" na Carteira:** a Carteira procurava o vínculo do lead só pelo id, telefone e `nome` guardados no contato (`taskIdDoContato`), enquanto a faixa acha o lead pelo nome da CONVERSA (que pode ser outro alias do contato) ou pelo telefone que só existe na memória da página. Agora a Carteira também olha os aliases, a faixa completa as chaves do vínculo (id/telefone/nome) quando acha o lead, e o telefone do lead vinculado vai para o contato sem telefone (origem `lead`). Só vínculo que já existe: "Lead encontrado. Vincular?" sem resposta nunca vira vínculo.
- **Dados do contato:** o número pode estar dentro de span com filhos, com marcas invisíveis, espaços especiais e "~", ou só em `title`/`aria-label`; painel de grupo nunca devolve número. Leitura que falha registra o motivo e tenta de novo em 1 dia (sucesso vale 7; marcas antigas valem 1). Botão "Ler telefone desta conversa" na faixa quando o telefone não é conhecido.
- **Buscar telefones dos clientes sem número** (aba Dados, em "Carteira do CRM"): abre uma conversa por vez pelo caminho estrito, só lê, fecha o painel que abriu, pausa de 3 a 7 s e sobe os achados pela sincronização que já existe.
- **Abas de etiquetas** (Cliente, Corretor de sal, Transportadoras, Outras e as personalizadas) no painel do cliente, com o mesmo agrupamento na Prévia, na campanha por etiqueta e na aba Clientes. Etiqueta de cliente só vive na aba Cliente.
- **Agendados:** quem tem retorno agendado no futuro (lembrete local, lembrete do lead, lembrete do CRM em cache) sai da lista "Em negociação" e fica em "Agendados"; a fase não muda.
- **Contatos repetidos:** o aviso "parece ser o mesmo que ..." (telefone e lead são fortes; nome que é o começo do outro é só sugestão), "Juntar" só com clique, "Não são a mesma pessoa" fica gravado, e o botão "Procurar contatos repetidos" na aba Clientes.

### 3.28 Memória permanente de contato e "Falei e sumiu do WhatsApp" (v0.7.82)

O WhatsApp Web só mostra as conversas recentes. Antes, um cliente com quem você falou há 60 dias aparecia na busca só em "Contatos", e a varredura gravava "sem conversa, sem data" por cima do registro antigo: a memória se perdia. Agora a gravação **funde** com o que já estava guardado (`src/shared/memoria-contato.ts`, `fundirContato`):

- quem já teve conversa **com data** nunca volta a "sem conversa": a última data vista fica (nunca recua, nunca vira vazia); a **primeira** data vista também fica (`primeiraConversa`); `ultimaDeMim` é a do registro com a conversa mais recente;
- quando a conversa some, o contato ganha a marca `saiuDoWhatsappEm` (data da varredura) em vez de ser apagado; se a conversa volta, a marca sai. A marca só nasce de prova: (a) varredura da **lista inteira** (sem termo, até o fim) em que o contato não apareceu, ou (b) busca com termo em que ele aparece só em "Contatos" **e** a data guardada já passou do limite do histórico (a busca com termo corta até conversas recentes);
- os campos novos são opcionais: registro e backup da 0.7.81 continuam válidos; o IndexedDB não mudou de versão (nenhuma loja nem índice novo);
- **Regra dos consumidores:** para campanha e contagem de dias, quem saiu do WhatsApp Web conta como contato com conversa, **na data guardada**. Para tudo que precisa **ler a conversa agora** (conferência, Triagem com IA, reativação, Pedir à IA) ele é "não dá para ler" e fica de fora. Na campanha ele só entra se o telefone estiver guardado; sem telefone o motivo é "a conversa saiu do WhatsApp Web e não há telefone guardado: não dá para abrir com segurança". O envio continua abrindo a conversa de forma estrita (identidade conferida), nunca por aproximação.
- **"Limpar lista"** (aba Varredura) agora **preserva** a memória de quem já teve conversa e avisa isso na confirmação; "Apagar também a memória" é um segundo botão, com confirmação que diz o que se perde.

**Lista "Falei e sumiu do WhatsApp" (aba Hoje, abaixo da Triagem):** nome, data do último contato e dias, etiquetas, fase, se há telefone, ordem por data (mais antigo ou mais recente) ou nome, e o botão "Abrir conversa pelo telefone" (o mesmo caminho do Acompanhar; só abre, não envia). Sem telefone a linha explica por que não dá para abrir. Na Prévia, em "Mais filtros", **"Conversa que saiu do WhatsApp Web"** (todos / só quem saiu / esconder quem saiu) combina com "Tempo sem conversa" (ex.: entre 45 e 90 dias).

**Telefone guardado antes de sumir:** toda leitura de conversa que a extensão já faz (conferência, Triagem com IA, follow-up, reativação, Pedir à IA, releitura antes do envio) devolve o telefone da conversa; quem ainda não tem telefone passa a ter, com origem "automatico" (mesma regra da 0.7.80: um telefone lido sozinho nunca vincula o lead sem perguntar; número que já é de outro contato não é gravado). Nenhum fluxo novo abre conversas.

**Lembrete sugerido pelo texto:** `src/shared/retorno-sugerido.ts` (regra pura, local, sem IA) acha, nas mensagens **do cliente** já lidas, pedidos como "me procura em dois meses", "volta a falar mês que vem", "depois do dia 15", "semana que vem", "daqui 30 dias", "em janeiro", e calcula a data no fuso de Fortaleza (relativa ao dia em que a mensagem foi escrita). Aparece como **sugestão** na Triagem ("Lembretes sugeridos"): você confere (ou troca) a data e clica em "Criar lembrete". Nada é criado nem enviado sozinho. Em dúvida não sugere ("depois eu falo", "não me procura mais", "a entrega é semana que vem").

**Aviso antes de sumir, ampliado:** além da reativação, o aviso diário (9h, sem abrir o WhatsApp) conta clientes (etiqueta de cliente) e negociações ativas (Orçamento, Negociando) cuja última conversa está a 7 dias ou menos do limite do histórico e que ainda não têm nota nem lembrete. O limite vem do dado real: a conversa visível mais antiga da última varredura (ignora conversa isolada, como uma fixada no topo); sem dado, 30 dias.

**Carteira do CRM:** a data de quem saiu do WhatsApp Web passa para o contato do CRM local (`ultimoContatoEm`, só avança) e segue no item da Carteira. A marca "saiu do WhatsApp Web" **não** vai ao servidor: o contrato atual (`.strict()`) não tem o campo. Falta do lado do servidor: `saiuDoWhatsappEm` (data, opcional) em `server/lib/zapCarteira.ts` (`sincronizarInput`), coluna em `zapFunil` e na listagem da Carteira. A extensão funciona bem sem isso.

**Verificado (0.7.82):** testes automáticos (`tests/memoria-contato-082`, `memoria-crm-082`, `memoria-painel-082`, `retorno-sugerido-082`) e uma rodada ponta a ponta com a extensão real no Chrome contra o WhatsApp falso do harness (varrer com a conversa, varrer de novo sem ela: data preservada, marca, lista). **Não validado:** o WhatsApp Web real (a busca com termo e a seção "Contatos" reais), o envio de campanha a quem saiu, e a abertura pelo telefone no WhatsApp real.

### 3.31 Visual do painel unificado (v0.7.98)

Junta o que ficou melhor nas duas 0.7.97 (a deste repositório e a feita por outra IA, "Astra"). Só aparência (painel lateral e abas no WhatsApp); nenhuma regra de envio, leitura ou CRM mudou.

- **Abas em trilhos:** cada uma das três linhas é uma faixa branca e a aba aberta é uma pastilha azul. Em janela larga (750 px ou mais) as linhas ficam lado a lado.
- **Hoje:** título com a data; os cinco indicadores viram uma grade (o número também abre a aba), mantendo o texto de contexto e todos os botões.
- **Funil:** título, bolinha na cor de cada etapa, escolha "Uma etapa por vez / Ver todas as colunas" em controle segmentado e topo em duas colunas na janela larga.
- **No WhatsApp:** as abas viram pílulas nas cores dos chips do próprio WhatsApp, respeitando o tema claro e o escuro.
- **Leitura:** fundo neutro, cartões mais arredondados, cores de aviso com mais contraste e contorno de foco visível no teclado. O tema escuro continua.

### 3.32 Painel objetivo (v0.8.0)

- **Agora** (topo da aba Hoje): um cliente por vez, na ordem lembrete vencido, cliente esperando resposta, negociação parada. Botões: Abrir conversa, Concluir, Adiar (ou Lembrar depois) e Pular. Nada é enviado; "Pular" vale só enquanto o painel está aberto. Regras em `src/shared/fila-do-dia.ts`.
- **Navegação em 7 áreas** com ícone (Hoje, Funil, Lembretes, Clientes, Campanha, Automação, Dados). As 14 abas continuam: aparecem embaixo da área aberta. Lembretes mostra o número de vencidos.
- **Menos leitura**: cada explicação ocupa uma linha e cada aviso, duas; um clique abre o texto, e o botão "?" do topo abre todos (a escolha fica guardada). Mensagens de erro nunca são cortadas.
- **Nome curto**: o nome do cliente aparece em destaque e o resto (cidade, documento) em segundo plano. O nome completo continua sendo a identidade do contato e aparece ao passar o mouse.
- **Dados** em grupos que abrem e fecham; os controles são os mesmos.
- **Correções**: "Última conversa" agora é a mesma em Hoje, Clientes e Funil; concluir um lembrete do CRM avisa que ele continua aberto no CRM; a numeração dobrada da fila em Automáticos saiu; o aviso de lembrete não mostra mais documento, telefone e e-mail do cliente.

## 4. Política de proteção (embutida)

| Regra | Valor | Onde |
|---|---|---|
| Público | só contato **salvo com nome** e **com conversa anterior**; grupos, transmissões, só-número e "Não enviar mais" ficam fora | `shared/filtros.ts` |
| Horário | seg–sex 08h–18h, sáb 08h–12h, **America/Fortaleza** | `shared/constantes.ts` |
| Teto diário | **30** por dia (todas as campanhas deste navegador/número). Configurável de 1 até `TETO_DIARIO_MAXIMO` (60) — nunca acima | `shared/politica.ts` |
| Intervalo | 60–120 s sorteado após cada envio. Pode ser aumentado, nunca reduzido | `shared/politica.ts` |
| Repetição | uma mensagem por contato por campanha; quem recebeu campanha há < 14 dias fica fora (piso fixo) | `shared/campanha.ts`, `shared/banco.ts` |
| Texto | sem link na 1ª mensagem (bloqueado), até 500 caracteres, só o marcador `{primeiroNome}`; sem mídia (a extensão só cola texto). **Sem** linha "responda SAIR" (decisão do dono) | `shared/texto.ts` |
| Freio | 3 problemas seguidos pausam a campanha; erro de seletor pausa na hora. No envio automático, bloqueio antes do clique e `envio_nao_confirmado` contam no freio **e** pausam na hora; "revisar" por conversa sem sinal positivo não conta | `shared/politica.ts`, `sidepanel/executor.ts` |
| Número novo | sem a confirmação "mais de 30 dias de uso", nada roda | `shared/politica.ts` |

Opt-out: botão **Não enviar mais** (e **Não é cliente**). A detecção automática de pedido
para sair nas respostas fica para a fase 2 (com IA).

## 5. Seletores do WhatsApp Web

Todos em [`src/content/selectors.ts`](src/content/selectors.ts), cada um com alternativas.
Preferência: id fixo (`#pane-side`, `#main`, `#side`) → `role`/`aria-label` → `data-*`.
Nunca classes geradas. Se nenhum bater, a operação **para com erro** (falha fechada).

Outros sinais usados (todos isolados e testados com HTML sintético):

- **Data da linha:** o primeiro texto "folha" da linha com cara de hora/data, fora do nome.
- **Posição da linha:** `transform: translateY(Npx)` da lista virtualizada — identifica o
  mesmo chat entre rolagens e detecta dois chats com o mesmo nome.
- **Grupo:** ícone padrão de grupo na linha e, ao abrir, o `data-id` das mensagens
  (`@g.us` = grupo, `@broadcast` = transmissão, `@newsletter` = canal; `@c.us`/`@lid` =
  individual). Sem JID, exige sinal positivo (3.2.2). Sem sinal → não cola (falha fechada).
- **CRM, última mensagem é minha?** A linha da lista só mostra o ícone de entrega/leitura
  (`data-icon` com `check`, `dblcheck`, `time`) quando a última mensagem foi sua. Sem esse ícone
  a conversa conta como "do cliente". Se **nenhuma** mensagem sua for reconhecida em 15+
  conversas, a barra avisa que "Precisa de resposta" pode estar inflada.
- **CRM, não lida:** selo com `aria-label` "não lida(s)". **Arquivadas:** título da coluna
  esquerda. **Tema escuro:** classe `dark` no `body`. Tudo em `selectors.ts` (seção "CRM").
- **Envio detectado:** existe mensagem **nossa** (ícone de status, `.message-out` ou `data-id` com `true_`)
  com id novo (não existia antes de colar), texto igual ao colado, e a caixa ficou vazia (3.2.1).

## 6. ⚠️ O que NÃO foi validado

**0.7.78:** a lista completa está no fim da seção 3.24 (medição dos selos em linha real do WhatsApp, chamada real a `zapCrm.ultimasCompras`, casamento por telefone com dados reais).

Esta fase foi escrita **sem acesso ao WhatsApp Web real**. Os testes automáticos cobrem a
lógica (datas, filtros, política, texto, armazenamento, executor com WhatsApp falso, leitura
de HTML **sintético**), mas **não** provam que os seletores batem com o HTML de hoje. Em
especial, não verificado:

- todos os seletores de `selectors.ts` (busca, linhas, nome, cabeçalho, caixa de mensagem);
- se a busca mostra seções "Contatos"/"Mensagens" com esse texto e se o corte funciona;
- se o clique simulado na linha abre a conversa;
- se `execCommand('insertText')` coloca o texto no editor do WhatsApp (e quebras de linha);
- o formato do `data-id` das mensagens e a detecção do envio;
- se `<html lang>` do WhatsApp Web indica o idioma.

CRM (v0.4), também **não verificado no WhatsApp real**: ícones de entrega da linha (decidem
"Precisa de resposta" x "Aguardando"), selo de não lida, nome/data/prévia da linha, ícone de
grupo (grupos com foto própria **não** são detectados como grupo: use **dispensar**), título
da visão "Arquivadas", onde a barra entra (antes de `#pane-side`), os botões no `#main header`,
o botão flutuante sobre a caixa de digitação, o recálculo do `translateY` das linhas ao filtrar
se `execCommand('insertText')` cola o rascunho/modelo no editor, e de onde sai o **telefone**
(ids `@c.us` das mensagens e o painel "Dados do contato", seletor `painelDadosContato`).

Da v0.7.21, também **não verificado no WhatsApp real** (só em HTML sintético): a busca por telefone abrir o
contato certo sem recarregar (formatos aceitos pela busca, seções "Contatos"/"Mensagens", linha única), o clique
no nome do cabeçalho abrir "Dados do contato", onde o painel mostra o "+55 ..." e o X que o fecha (seletores
`painelDadosContato` e `botaoFecharPainel`), e o ícone de entrega/"Você:" da linha como sinal do filtro
"só contatos com conversa já feita por mim".

Da v0.7.22, também **não verificado no WhatsApp real** (só em HTML sintético): o rótulo/ícone exato do botão Enviar
(`aria-label` "Enviar"/"Send", `data-icon="send"`, `<svg><title>` `send`/`wds-ic-send-filled`) e o que ele vira com a caixa
vazia; o `data-pre-plain-text` com o nome do autor nas mensagens recebidas; o elemento de autor dentro de mensagens de
grupo (`data-testid="author"`); o subtítulo do cabeçalho em conversa individual x grupo; `.message-out`; o que conta
como "aviso/janela" do WhatsApp (`role="dialog"` etc. — um falso positivo permanente bloquearia o envio automático);
emoji como `<img alt>` na caixa e nas mensagens; `visibilitychange` do painel lateral do Chrome.

Da v0.7.23, também **não verificado no WhatsApp real** (só em HTML sintético e CRM falso): o botão Acompanhar e o
selo na faixa do lead real; o filtro da lista pela aba Acompanhar (linhas do WhatsApp real com `translateY`); a procedure
`tasks.acompanhando` e a mudança em `toggleConverted` rodando contra o Postgres do Neon em produção (testadas
só por inspeção do código e pelo CRM falso); o desempenho da consulta `tags @> ARRAY['Acompanhar']` (sem índice).

Da v0.7.29, **testado só contra HTML sintético montado com o DOM real coletado em campo** (`tests/e2e-varredura-previa.test.ts`
e `tests/ajuda/whatsapp-web-2026.ts`) e **não visto no WhatsApp real**: os cabeçalhos de seção "Contatos" e "Mensagens" da busca (o
texto exato e se existem); em qual elemento fica o `data-id` (o teste usa o filho `conv-msg-<ID>`); o subtítulo do cabeçalho
da conversa (individual x grupo); o tempo de carga do histórico; `#side input[role="textbox"][data-tab="3"]` ser sempre a busca.

Da v0.7.71, também **não verificado no Chrome real** (só jsdom): o aspecto e a largura das abas das etapas, dos cartões e das cinco abas por linha da barra do painel em 360 px de verdade
(o CSS usa grade fluida e quebra de linha, sem largura fixa, mas ninguém mediu a olho); o arrastar e soltar de verdade com o mouse (os testes disparam os eventos `dragstart`/`dragover`/`drop`
à mão) e a rolagem lateral do modo "Ver todas as colunas" num painel largo; o aviso "Desfazer" fixo no pé da tela (`position: sticky`) com a rolagem do painel; o menu "Mover para…" (um
`<select>` nativo) em cada cartão; "Abrir conversa" levando ao WhatsApp Web real (usa o mesmo mecanismo da aba Clientes, que já era assim).

Da v0.7.77, também **não verificado** (a lista completa está no fim da seção 3.23): no **Chrome real**, o disparo dos alarmes das 11:45 e 17:45 com o painel fechado e a recuperação depois do computador desligado, e a restauração pela aba Dados; no **CRM real**, o envio de um backup de vários MB (o campo `bytea` pelo driver do Neon) e o tempo e as horas de compute no Neon.

Da v0.7.76, também **não verificado** (a lista completa está no fim da seção 3.22): no **WhatsApp Web real**, a leitura que para na primeira mensagem nossa, a espera extra de 3 s, a segunda tentativa e o ritmo de 0,8 a 2 s da conferência (só HTML sintético); no **Chrome real**, o painel Cliente com a lista de etiquetas, as caixas de seleção e o selo de etiquetas na linha (só jsdom); no **CRM real**, `tags.list` e `tasks.update` com `tags` (só CRM falso, sem ids reais de etiqueta); e quantos dos contatos do dono entrariam só pelos sinais extras (lead por telefone, equipe), que dependem do que a extensão já guardou.

## 6.1 Limites conhecidos (campanhas e varredura)

- **Grupo com foto não tem sinal certo na lista.** Sem o ícone padrão, só a prévia "Fulano: texto" denuncia (v0.7.29 manda
  esses para "revisar", nunca marcados). Falso positivo possível: um individual cuja última mensagem começa com uma palavra
  e dois-pontos ("Obs: ...", "Pedido: ...") também cai em revisar (o dono inclui à mão). Falso negativo possível: grupo com foto
  cuja última mensagem é **minha** ("Você: ...") parece individual na lista; a barreira, nesse caso, é só a conferência ao
  abrir (ícone/subtítulo de participantes, autores diferentes do título), que continua valendo para manual e automático.
  Prévia com número no nome do autor ("+55 84 ...: oi") também não é indício (a regra ignora dígitos).
- **A lista só mostra a última mensagem.** Se o cliente respondeu por último e você não tem envio, nota nem fase registrados
  na extensão, a linha não mostra nada seu: com "só conversa minha" marcado o contato fica fora ("sem mensagem sua").
- **Data da lista é a da última mensagem** em "Conversas"; em achados da seção "Mensagens" a data é da mensagem achada e é
  descartada. Dia da semana que coincide com hoje/ontem continua indo para "revisar".
- **Contatos varridos antes da 0.7.29** não têm o indício de grupo com foto nem a marca de achado em mensagem: varra de novo.
- **Nome repetido** (dois chats com o mesmo nome salvo) nunca entra: a busca por nome não distingue qual abrir.
- **Mensagens de sistema com `data-id`** (não observadas em campo) contariam como "recebida sem autor" e, no envio automático
  (regra estrita), deixariam a conversa em dúvida: a extensão não cola nem clica. No envio manual não atrapalham.
- **O E2E é sintético.** Ele prova a lógica contra o DOM coletado; não prova que o WhatsApp de amanhã continua igual.

**Rode o checklist abaixo antes da primeira campanha real** e a cada atualização do
WhatsApp Web. Se algo falhar, ajuste só `selectors.ts` (ou o sinal correspondente) e rode
`npm test` de novo.

## 7. Checklist de teste manual

Use uma conta real, mas teste com **2 ou 3 contatos de confiança** (ex.: você mesmo em outro
número salvo como "CLIENTE TESTE").

**Preparação**
- [ ] `npm test` e `npm run build` sem erro.
- [ ] Extensão carregada; aba do WhatsApp Web recarregada (F5); painel abre pelo ícone.
- [ ] Aba Dados: confirmar número > 30 dias; teto 30; salvar.

**Varredura**
- [ ] Termo `CLIENTE`: a busca do WhatsApp recebe o termo; a lista rola sozinha, devagar.
- [ ] O total de nomes bate com o que você vê na busca (role manualmente para conferir).
- [ ] Datas: confira 5 contatos — um de hoje (hora), um de ontem, um de dia da semana, um de
      data completa. A prévia mostra a data certa?
- [ ] Um contato **não salvo** (só número) aparece como "fora — não salvo".
- [ ] Um **grupo** com o termo no nome aparece como "fora — grupo".
- [ ] Contatos da seção "Contatos" (sem conversa) ficam fora.
- [ ] Varredura com termo vazio percorre a lista inteira e para no fim.
- [ ] Mude o WhatsApp para inglês: a varredura deve recusar (idioma). Volte para português.

**Prévia**
- [ ] Filtro "antes de" e "depois de" corta nas datas certas.
- [ ] Texto com `www.` ou `https://` é bloqueado.
- [ ] `{primeiroNome}` sai certo ("CLIENTE - JOÃO" → "João"); edite um à mão.
- [ ] Remover um contato tira ele da campanha aprovada.

**Envio (uma tecla)**
- [ ] *Iniciar*: a conversa certa abre (nome no cabeçalho) e o texto aparece na caixa.
- [ ] Com o envio automático **desligado** (padrão) a extensão **não envia sozinha** — espere 1 minuto sem apertar nada.
- [ ] Aperte Enter no WhatsApp: o painel registra "enviado" e mostra a contagem do intervalo.
- [ ] Após o intervalo, abre o próximo sozinho.
- [ ] *Pular* tira o texto da caixa e abre o próximo.
- [ ] Deixe um rascunho seu num contato da lista (prefixo, texto a mais ou diferente): a extensão não sobrescreve e pergunta *Manter o rascunho* / *Substituir pelo texto da campanha*. Com o texto idêntico ao da campanha, deixa como está.
- [ ] *Pausar* com o texto colado por ela, intacto: tira. Edite o texto (ou troque de conversa) e pause: não tira.
- [ ] *Não enviar mais*: o contato some das próximas prévias (aba Dados lista ele).
- [ ] *Pausar* e *Retomar* funcionam; fechar o painel pausa.
- [ ] Contato inexistente/renomeado 3 vezes seguidas → campanha pausa (freio).
- [ ] Fora do horário (ou mude o relógio): *Iniciar* não abre ninguém.

**CRM (v0.4)**
- [ ] A barra de abas aparece acima da lista, no tema claro e no escuro, sem quebrar a tela.
- [ ] "Precisa de resposta" mostra conversas em que o cliente falou por último; uma conversa em
      que a sua mensagem foi a última aparece em "Aguardando resposta" com o tempo certo.
- [ ] Grupos e arquivadas não entram em nenhuma das duas; **dispensar** tira a linha e ela
      volta quando o cliente escreve de novo.
- [ ] Filtro 1/3/7/15 dias bate com as datas da lista; filtro por etiqueta/fase funciona junto
      com a aba.
- [ ] Clicar numa aba não deixa buraco na lista; voltar para Todas restaura a lista; rolar a
      lista com filtro ligado não quebra.
- [ ] Lembrete para daqui a 2 minutos: notificação aparece; clicar abre a conversa e cola o
      rascunho **sem enviar**; selo do ícone conta os vencidos.
- [ ] Notas, etiquetas e fase salvam e continuam depois de recarregar a aba (F5).
- [ ] Botão "Respostas" junto à caixa; `/atalho` abre o menu; Inserir cola e para; com texto
      na caixa aparece Substituir/Adicionar/Cancelar.
- [ ] Aba Clientes lista os contatos e ordena por mais tempo sem contato.
- [ ] Se algo falhar, o WhatsApp continua normal e o console mostra **um** aviso `[Vita Zap]`.

**CRM Lembretes (v0.5, precisa do servidor com o ID da extensão: push em `main` feito)**
- [ ] Carregar a pasta `dist` e conferir em `chrome://extensions` que o **ID é `anlifdaoagpcbdjpbflodkcialbdbghh`**.
- [ ] Dados → CRM Lembretes → Entrar com um usuário **de teste**: o Chrome pede a permissão do endereço; depois
      aparece "Conectado como …". Se aparecer "sessão não reconhecida" logo após o login, ver o plano B no registro
      de coordenação (cookie SameSite=Lax ou IP restrito).
- [ ] Abrir uma conversa cujo telefone existe como lead: a faixa mostra status, etiquetas, lembrete e nota.
- [ ] Registrar contato: a linha `[data hora] texto` aparece nas notas do lead **no CRM** (abrir o lead no site).
- [ ] Reagendar, etiquetas e Marcar convertido refletem no CRM.
- [ ] Desligar o Wi-Fi, registrar contato: aviso "guardada"; religar: a nota chega ao CRM na próxima ação sua ou em "Atualizar do CRM" (não há timer).
- [ ] Lembrete do CRM para daqui a 3 minutos: **uma** notificação; clicar abre a conversa pelo telefone **sem enviar**.
- [ ] (0.7.21) Aba Lembretes → **Abrir conversa** de lembrete do CRM: a conversa abre **sem recarregar** o WhatsApp
      Web (a barra de abas não pisca e o que estava digitado em outra conversa continua lá); a busca fica limpa.
      Com um telefone que não existe: aparece "Não achei pela busca; abrindo pelo endereço do WhatsApp (recarrega a página)".
- [ ] (0.7.21) Contato salvo (só aparece o nome) → **Criar lead**: o painel "Dados do contato" abre e fecha sozinho, o
      campo Telefone vem preenchido com "Telefone lido dos dados do contato — confira" e nada foi enviado.
- [ ] (0.7.21) Como **admin**: Vincular a um lead → a busca acha leads de outros atendentes e mostra "Responsável: ...".
- [ ] (0.7.21) Aba Varredura: o campo "Só contatos com conversa já feita por mim" vem marcado; na Prévia, quem nunca
      recebeu mensagem sua aparece em *Fora da campanha* como "sem mensagem sua"; desmarcar os devolve.
- [ ] (0.7.29) Varra com o termo CLIENTE e SEM limpar a busca; na aba 3, Iniciar: a conversa abre e o texto é colado (antes
      dava "Não encontrei caixa de busca"). Um grupo **com foto** cuja prévia é "Fulano: texto" aparece em *Revisar* ('pode ser
      grupo'), não marcado; a Prévia abre com "só conversa minha" igual ao painel Varredura.
- [ ] (0.7.23) Faixa do lead → **Acompanhar**: aparece "Em acompanhamento" e o botão vira "Parar de acompanhar"; no
      CRM (site) o lead ganhou a etiqueta "Acompanhar". **Parar de acompanhar** tira só essa etiqueta.
- [ ] (0.7.23) Painel → aba **Acompanhar**: lista os leads com a etiqueta, vencidos primeiro, com "há N dias sem falar";
      **Abrir conversa** abre sem recarregar; Registrar contato e Reagendar refletem no CRM. Reabrir a aba em menos de
      15 min não consulta de novo (Atualizar consulta).
- [ ] (0.7.23) Barra superior → aba **Acompanhar** (só com login): o contador bate com o painel e a lista do WhatsApp
      mostra só esses clientes; **Marcar convertido** num deles o tira da aba.
- [ ] Sair: a faixa some e o selo/central voltam a mostrar só os lembretes locais.

**Dados**
- [ ] Exportar backup JSON, importar em outro perfil do Chrome (mesclar) — campanhas e
      "não enviar" voltam.
- [ ] Exportar CSV e abrir no Excel: acentos certos, uma linha por contato.

## 8. Estrutura

**Acesso aos dados do CRM = uma interface só.** `src/shared/repositorio.ts` define
`RepositorioContatos` (métodos assíncronos: contatos, notas, etiquetas, fase, lembretes, último
contato, respostas rápidas, backup). A implementação atual é o `RepositorioLocal`
(`src/shared/repositorio-local.ts`, `chrome.storage.local`, chaves `vz.*`) e é o **único** arquivo
que toca em `chrome.storage` (o teste `tests/arquitetura-repositorio.test.ts` garante). A tela do
WhatsApp, o painel lateral e o service worker só falam com a interface. O segundo adaptador, o
`RepositorioCRM` (`src/shared/repositorio-crm.ts`, v0.5), implementa a mesma interface por cima do local e
fala com o CRM Lembretes (seção 3.3) sem mexer na UI. Campos
já guardados com essa finalidade: `telefone` (dígitos com 55), `notas`, `etiquetas`, `fase`,
lembretes (`venceEm`), `ultimoContatoEm` (última mensagem lida da lista) e `convertidoEm`
(quando a fase virou "Fechado").

```
extensoes/vita-zap/
├── public/manifest.json        Manifest V3 (sidePanel, scripting, storage, alarms, notifications + web.whatsapp.com)
├── sidepanel.html
├── src/
│   ├── background/service-worker.ts   ícone → abre o painel; lembretes (alarmes, notificações, selo)
│   ├── background/lembretes.ts        sincroniza alarmes, dispara a notificação, clique → abrir conversa
│   ├── content/                       roda dentro do WhatsApp Web
│   │   ├── selectors.ts               TODOS os seletores
│   │   ├── extrair.ts                 leitura de uma linha da lista (puro)
│   │   ├── varredura.ts               rolagem com pausas, só leitura
│   │   ├── execucao.ts                abrir + colar + observar envio
│   │   ├── abrir-conversa.ts          único arquivo com cliques simulados (linha da lista; nome do cabeçalho e X de "Dados do contato")
│   │   ├── abrir-por-telefone.ts      abre a conversa de um telefone pela busca, sem recarregar (v0.7.21)
│   │   ├── dom.ts, lista.ts           utilidades
│   │   ├── crm/                       CRM injetado em Shadow DOM: barra superior, chips, filtro da lista,
│   │   │                              cabeçalho (lembrete/cliente), respostas rápidas, estado
│   │   └── index.ts                   recebe pedidos do painel
│   ├── shared/                        lógica pura + IndexedDB
│   │   ├── constantes.ts              política (pisos/tetos)
│   │   ├── datas.ts                   parser de datas (Fortaleza)
│   │   ├── nomes.ts, contatos.ts      normalização, dedup
│   │   ├── filtros.ts, conferir-contato.ts, politica.ts, texto.ts, campanha.ts
│   │   ├── banco.ts, exportar.ts      IndexedDB, backup JSON, CSV
│   │   ├── mensagens.ts               protocolo painel ↔ content (sem "enviar")
│   │   ├── repositorio.ts             interface única de dados (RepositorioContatos)
│   │   ├── repositorio-local.ts       implementação em chrome.storage.local (único que o usa)
│   │   ├── telefone.ts                telefone: só dígitos, DDI 55
│   │   ├── crm-acompanhar.ts          aba Acompanhar: quem entra, ordem, "há N dias sem falar" (puro, v0.7.23)
│   │   ├── crm-*.ts                   CRM: tipos, regras das abas, lembretes, contatos (id, vínculo),
│   │   │                              modelos, clientes, formato/sanitização e JSON (puros)
│   │   ├── ia.ts                      interface da fase 2 (desligada)
│   │   ├── followup.ts                regras puras do follow-up (quem cobrar, quando, máx. 2, opt-out, falha fechada) (v0.7.54)
│   │   ├── followup-estilo.ts         mensagem de cobrança do dono: validação, sorteio, assinatura, rascunho (v0.7.55)
│   │   └── servico-ia.ts              ponte para zapIa.* do CRM (só no service worker)
│   └── sidepanel/                     React: Lembretes, Acompanhar, Clientes, Varredura, Prévia, Envio, Follow-up, Dados
│       └── followup-motor.ts          lê as conversas, IA, monta a campanha de cobrança (sem caminho próprio de envio)
├── dev/                               harness visual (harness.html + servir.mjs, porta 5288)
└── tests/                             vitest (npm test)
```

## 9. Fase 2 (IA)

Desde a v0.7.54 a IA existe para o **follow-up** (seção 3.4), no servidor do CRM. A interface genérica abaixo (`ia.ts`) segue desligada.

A interface está em `src/shared/ia.ts` (`ProvedorIA`, hoje `IA_DESLIGADA`). Decisão do dono:
API **Gemini**, chamada por um **proxy no servidor**; a chave **nunca** fica na extensão. A
extensão enviará só um token pessoal revogável, o primeiro nome e o texto necessário — nunca
telefone.


### 3.5 Reativação por inatividade e trava de agendamento (v0.7.56)

Aba **Reativação** (desligada de fábrica; liga só com texto da etapa 1 e confirmação do risco). A IA lê a última conversa de quem está há 25 dias sem falar (etapas 25/30/40 configuráveis), o resumo vai para as notas do lead no CRM e ela decide: retomar agora (mensagem sua, pelo mesmo Executor das campanhas), esperar (agendamento no CRM, sem mensagem), chamar você ou opt-out. "Avaliar agora" nunca envia. **Trava:** cliente com agendamento futuro no CRM não entra em reativação, campanha nem cobrança; CRM indisponível = envio automático pausa. Detalhes em `docs/PLANO-CAMPANHAS-WHATSAPP.md`, seção 11. Arquivos: `shared/reativacao.ts`, `shared/trava-agendamento.ts`, `shared/servico-agendamentos.ts`, `sidepanel/reativacao-motor.ts`, `sidepanel/Reativacao.tsx`, `sidepanel/trava.ts`. Banco local v3 (loja `reativacoes`).

### 3.6 Pedir à IA e Orientações para a IA (v0.7.57)

Aba **Pedir à IA**: escreva em português o que quer achar ("clientes a quem perguntei sobre estoque e não responderam"). A IA mostra o **plano** (período 1–60 dias, quem falou por último, respondeu, assunto, termos do nome) para você editar; só então a extensão **lê** as conversas candidatas (só leitura) e a IA confere cada uma. O resultado é uma lista para revisão com o motivo e a confiança (baixa vem desmarcada) e a marca da trava de agendamento. Ações: Enviar mensagem (prévia obrigatória, depois campanha comum na aba 3, pelo mesmo Executor), Agendar no CRM, Não enviar mais, Ignorar. Pedidos usados ficam salvos para repetir. O WhatsApp Web só guarda ~25–40 dias de histórico.

**v0.7.58 — `{nome}` é opcional** em todos os textos do dono (cobrança, reativação, Pedir à IA): a mensagem é livre. O servidor recebe `usar_nome` (sim se algum exemplo do dono usa `{nome}`; sem exemplos, sim) e a IA só usa o nome nesse caso. Contato sem primeiro nome só recebe texto sem `{nome}`; sem nenhum, vai para "escreva você".

**Orientações para a IA** (no topo da mesma aba, até 1500 caracteres): regras fixas suas, enviadas em todas as chamadas de IA, sempre abaixo das regras de segurança/LGPD/conformidade. Detalhes em `docs/PLANO-CAMPANHAS-WHATSAPP.md` seção 12.

### 3.7 Lote 1 de segurança e confiança (v0.7.59)

Aba **Automáticos** (nova). Um modo vale para a cobrança do Follow-up e para a Reativação: **Desligado | Observação | Ligado**.

- **Observação.** Tudo roda igual (lê, classifica, decide, prepara o texto), mas **nada** é enviado, agendado no CRM nem marcado "Não enviar mais" (nem o resumo vai para as notas do lead). Cada decisão vira um item "o que a IA faria" com **Acertou** / **Errou** (motivo curto opcional e a decisão certa numa lista). O **placar** mostra acertos/total por tipo de decisão (cobrar, retomar, agendar, chamar você, resolver, sair); os últimos 200 julgamentos ficam no IndexedDB (loja nova `julgamentos`).
- **Ligar o envio pela primeira vez** exige 30 julgamentos com 90% de acerto nas decisões que geram envio (cobrar e retomar); constantes `MIN_JULGAMENTOS` e `MIN_ACERTO_PERCENTUAL` em `shared/automaticos.ts`. A comparação usa a **proporção exata** (`acertos × 100 ≥ 90 × total`, em inteiros): 27/30 passa; 35/39 (89,7%) **não passa** mesmo arredondando para 90%; o arredondamento só vale na exibição (e a tela mostra "89,7%" nesses casos). **A aprovação vale para as Orientações para a IA da época:** junto da aprovação fica o hash das Orientações (só o hash, nunca o texto; registro `aprovacaoPlacar` em `followupConfig`). Se as Orientações mudarem, a aprovação anterior é cancelada (os dois automáticos perdem `placarAprovado`, quem estava Ligado cai para Observação) e o placar recomeça: só contam julgamentos feitos depois da mudança. A comparação roda ao abrir a aba Automáticos, ao ligar o modo e ao salvar as Orientações (aba Pedir à IA). Aprovação de **registro antigo** (feita antes deste controle, sem hash) continua valendo, mas a tela diz **"Aprovado anteriormente"**; ela passa a ser amarrada às Orientações de hoje e, se você mudá-las, também é cancelada. Abaixo disso, o botão "Ligado" explica por quê ("Faltam N"). Quem estava ligado em versão anterior **cai para Observação**, com aviso. Depois da primeira aprovação, ligar de novo só pede a confirmação do risco.
- **Releitura antes de cada envio automático** (cobrança e reativação): o Executor, no ponto único por onde todo envio passa, relê a conversa (`lerConversa`, só leitura) e só segue se a última mensagem ainda é nossa e o cliente não escreveu desde a decisão. Respondeu: não envia, não cola nada, não conta no freio e o contato volta para a classificação. Dúvida (mensagem nossa não achada, conversa vazia, identidade não confere): não envia. O Executor também confere o modo gravado: Observação e Desligado pausam sem enviar. Campanha comum e envio manual não mudam.
- **Prioridade e previsão da fila** (teto diário compartilhado): 1) cobrança de quem não respondeu, 2) reativação etapas 2 e 3, 3) reativação etapa 1, 4) campanhas comuns (só saem quando você as inicia). A reativação espera a cobrança acabar. O painel mostra "Hoje saem até N (teto X, já saíram Y); ficam Z na fila para os próximos dias".
- **Aviso de histórico sumindo.** Alarme diário (9h de Fortaleza) no service worker, **sem abrir o WhatsApp**: com o que já está salvo (varredura e registros da reativação) conta quem está entre a etapa 1 e etapa 1 + 5 dias sem ter sido lido e mostra UMA notificação "N conversas precisam ser lidas até dd/MM senão o histórico some do WhatsApp Web" (só se N > 0; sem notificação, usa o selo do ícone). Usa as permissões que já existem (`alarms`, `notifications`): nenhuma permissão nova no manifest.
- **O que a IA fez** (últimas 300 ações, loja nova `acoesIa`): enviou, agendou no CRM, marcou "não enviar mais", encerrou a sequência, com o motivo. **Desfazer** vale para o "não enviar mais" automático (sai da lista) e para o agendamento que a IA criou (chama `zapCrm.desfazerAgendamento`, que remove só o lembrete que ela gravou e só se ainda for o mesmo). **Envio não tem desfazer.**
- **IA de reserva (servidor).** Quando todos os provedores falham, o log do servidor traz uma linha `cadeia inteira falhou: prov=status,...` (sem conteúdo). `GROQ_MODEL`, `CEREBRAS_MODEL`, `OPENROUTER_MODEL` e `NVIDIA_MODEL` precisam apontar para modelos **vigentes** de cada provedor (modelo aposentado derruba a IA do CRM); os padrões do código não foram trocados.

Banco local v4 (lojas novas e aditivas `julgamentos` e `acoesIa`; nada do que existia muda). Arquivos: `shared/automaticos.ts`, `shared/reler-antes.ts`, `shared/fila.ts`, `shared/historico-sumindo.ts`, `sidepanel/Automaticos.tsx`, `sidepanel/automaticos-motor.ts`, `sidepanel/registro-ia.ts`, `background/historico.ts`; mudaram `executor.ts`, `followup-motor.ts`, `reativacao-motor.ts`. Detalhes em `docs/PLANO-CAMPANHAS-WHATSAPP.md`, seção 13.


### 3.8 Lote 2: equipe, tela Hoje e resultado por texto (v0.7.60)

- **"Não enviar mais" e contato registrado da EQUIPE.** O CRM guarda o "não enviar mais" e o último contato (tipo e data, nunca o texto) de todos os atendentes (`zapContatos.*`, tabelas novas `zap_opt_outs` e `zap_contatos_enviados`). A lista local vira cache/offline e a **união** vale: marcou em qualquer lugar, vale em todos. Sincroniza ao abrir o painel, antes da prévia/fila e antes de cada envio automático (cache de 5 min, sem polling); os "não enviar mais" e os envios que já existem aqui sobem na primeira sincronização. "Contatado há menos de X dias por **qualquer** atendente" entra no intervalo mínimo (14 dias nas campanhas, X dias na cobrança e na reativação, e a conferência final do Executor). **CRM indisponível:** o "não enviar mais" local continua valendo, o envio automático **pausa** ("CRM indisponível...") e a campanha manual só avisa. **Desfazer** (aba Dados e "O que a IA fez") também desfaz no CRM; se o CRM não responde, nada é alterado e a tela avisa.
- **Aba Hoje** (aba inicial): só leitura, com um atalho por cartão: Sai hoje sozinho (previsão e modo), Precisa de você (follow-up + reativação + revisar), A IA agendou, Para julgar (com o placar), Histórico sumindo e os avisos ativos (CRM/IA indisponível, freio, campanha parada, pausas suas). A barra de abas tem 3 linhas e cabe em 400 px com o texto inteiro.
- **Resultado por texto** (só local, nada vai ao servidor): ao lado de cada texto seu (cobrança, reativação por etapa, Pedir à IA) aparece "enviado 42 · respondeu 9 (21%)", com aviso de amostra pequena (menos de 20 envios). O texto é identificado pelo hash do conteúdo: **editar o texto zera a contagem dele**. Respondeu = a leitura que o follow-up/reativação já faz achou resposta do cliente em até 7 dias.

Banco local v5 (só a loja nova `resultadosTexto`; o estado da sincronização fica em `followupConfig` id `equipe`; os campos novos `origem` e `crm` do "não enviar mais" são opcionais). Arquivos: `shared/equipe.ts`, `shared/servico-equipe.ts`, `shared/hash.ts`, `shared/hoje.ts`, `shared/resultado-texto.ts`, `sidepanel/sincronia-equipe.ts`, `sidepanel/equipe.ts`, `sidepanel/Hoje.tsx`, `sidepanel/abas.ts`, `sidepanel/ResultadosTexto.tsx`, `sidepanel/saude-painel.ts`; mudaram `executor.ts`, `banco.ts`, os motores, `Previa.tsx`, `Dados.tsx`, `App.tsx`, `MensagemCobranca.tsx`. Detalhes em `docs/PLANO-CAMPANHAS-WHATSAPP.md`, seção 14.

### 3.9 Filtro mais preciso (v0.7.63)

Pedido do dono (contato de exemplo "CLIENTE PENSO SALTO DO LONTRA PR"): contém `CLIENTE`, `PR`; ou DDD 45, 46, 41.

- `Filtros.palavraInteira` e `Filtros.regiao` (itens `"PR"`, `"45"`) são **opcionais**: filtro/campanha/backup salvo antes da
  0.7.63 não tem os campos e mantém o comportamento antigo (pedaço do texto, sem região). O painel cria os novos com
  "Palavra inteira" LIGADA (preferência `vitaZap:palavraInteira`; a região em `vitaZap:regiao`).
- Funções puras: `nomeTemTermo`/`palavrasDoNome` (`src/shared/nomes.ts`), `lerRegiao`, `DDDS_POR_UF`, `dddDoTelefone`,
  `incluirDddsDaUf` (`src/shared/regiao.ts`), `telefonesConhecidosPorChave` (`src/shared/crm-telefone-conhecido.ts`) e o
  `avaliarContato` de `filtros.ts` (o `ContextoFiltro` ganhou `telefonePorChave`).
- **Onde vale:** Prévia (palavra inteira + região, também nas Rotinas Rápidas); **Reativação** (opção "Palavra inteira" nos
  Ajustes: config nova = ligada, config já salva = antiga) e **Pedir à IA** (caixa "Palavra inteira", ligada por padrão) só
  usam a palavra inteira; **não** têm campo de região.
- **Limite:** o telefone só vem do CRM da extensão (contato com telefone ou conversa já aberta por telefone). Contato salvo
  só com nome, sem telefone aprendido, e sem a UF no nome ficava em "revisar" (a partir da 0.7.66 fica FORA, seção 3.12). Não consulta o CRM Lembretes nem o registro da
  reativação na prévia.

### 3.10 Envio automático x "Programar mensagem" (v0.7.64)

Defeito em produção (26/11): o WhatsApp Web ganhou o recurso de programar mensagens e o envio automático abriu o diálogo
"Programar mensagem" em vez de enviar. Causa provável: `encontrarBotaoEnviar` aceitava `data-icon`/`svg > title` que
*contivessem* "send"/"enviar", então "schedule-send" ou "Programar envio" casava como Enviar. (Não foi visto o DOM real.)

- **Só igualdade exata:** rótulo de `ehRotuloEnviar`, ícone do conjunto `ICONES_BOTAO` ou `data-testid` `send`/`compose-btn-send`.
  `[data-tab="11"]` deixou de ser aceito.
- **Lista negativa** (programar, agendar, schedule, later, depois, clock/relógio, timer, alarm, calendar/calendário, menu,
  more/mais opções, dropdown, chevron, down) aplicada ao botão, a todos os descendentes e aos ancestrais até o botão
  (aria-label, title, data-icon, data-testid, svg > title, texto). Casou, o candidato é descartado.
- **Ambiguidade:** mais de um botão distinto aceito → não clica; devolve `botao_enviar_ausente` ("Achei mais de um botão
  parecido com Enviar no rodapé (o WhatsApp mudou). Não cliquei em nada.") e escreve o diagnóstico no console.
- **Pressão do clique** de 30 a 60 ms (era 80 a 160); nenhum `contextmenu`.
- **Rede de segurança:** até 2 s depois do clique, se aparecer diálogo/menu "Programar mensagem"/"Schedule message", nada é
  confirmado nele; só é fechado pelo botão Fechar/Close/Cancelar/X do próprio diálogo (nunca o verde). Resultado
  `abriu_programar` → evento `vitaZap:abriuProgramar` → o item vira "revisar", conta no freio e a campanha PAUSA. Sem botão
  de fechar seguro, o diálogo fica aberto e a pausa é a mesma.
- **Diagnóstico para colar quando o WhatsApp mudar:** abra uma conversa, digite algo na caixa, abra o DevTools (F12) da aba do
  WhatsApp, escolha no seletor de contexto do Console "Vita Zap" (a extensão) e rode `__vitaZapDiagnosticoRodape()`. Sai
  uma linha por botão do rodapé (aria-label, title, data-icon, data-testid, título do svg, e se foi aceito/descartado),
  sem texto de mensagem. O mesmo vem do pedido `diagnosticarRodape` (campo `avisos`). Não há botão no painel para isso.
- **Não validado no WhatsApp real** (ver seção 6): os testes usam HTML sintético.

### 3.11 Anexos na campanha: foto ou PDF depois do texto (v0.7.65)

Pedido do dono: mandar, além do texto, a foto do produto ou o PDF da tabela/catálogo.

- **Onde:** campo **Anexos** no cartão "Texto" da aba Prévia (ao criar a campanha) e, para anexar de novo ou trocar, no cartão
  "Anexos" da aba Envio (só com a campanha parada e antes de qualquer texto sair).
- **Limites:** até **3** arquivos; imagem (jpg, png, webp) ou PDF; **5 MB** por arquivo e **12 MB** no total. Fora disso a
  interface recusa com a mensagem do motivo e não guarda nada.
- **Onde ficam:** os arquivos (Blob) ficam no IndexedDB deste computador, numa loja nova `anexos` (banco v6; só ACRESCENTA a loja,
  nenhuma antiga muda). A campanha guarda só os metadados (nome, tipo, tamanho, hash SHA-256). Apagar a campanha apaga os anexos.
- **Backup:** leva **só os metadados**; os arquivos **não** vão. A interface avisa: "Os anexos não vão no backup; anexe de novo
  após restaurar." Campanha restaurada com anexos cujo arquivo falta **não inicia** (nada é aberto nem colado) e pede para anexar
  de novo no cartão "Anexos". "Substituir" na importação também limpa a loja de anexos (arquivos de campanhas apagadas).
- **Modo único, decidido pelo dono: "Texto primeiro, arquivos depois".** O texto sai como mensagem normal (todo o fluxo de sempre:
  travas, opt-out, CRM, "já há texto na caixa", observação) e, depois que a saída é confirmada, cada arquivo sai **sozinho e sem
  legenda**, na ordem. A legenda da prévia de mídia fica **sempre vazia**: o programa nunca escreve nela e, se aparecer texto lá
  (atendente digitou), o envio automático não clica. Não existe modo "foto com o texto como legenda" nem seletor de modo (o
  primeiro desenho tinha os dois; ficou só este, e por isso o caso "vários arquivos / PDF com legenda" não existe).
- **Mecânica (content script, `colarAnexo`):** abre/confere a conversa individual (mesma identidade estrita do texto), exige a caixa
  vazia e nenhuma prévia já aberta, espera uma pausa humana (1,5 a 3 s), cola o `File` por `ClipboardEvent('paste')` com
  `DataTransfer` (mesmo caminho do texto, em `dom.ts`), espera a prévia de mídia abrir (até 8 s) e confere que ela mostra o arquivo
  (nome, miniatura de imagem/ícone de PDF, contagem "N de M" só vale com M = 1). Se não abrir ou não mostrar o arquivo: **não
  envia**, fecha a prévia pelo X dela, devolve `anexo_previa`.
- **Envio manual (padrão):** o programa cola o arquivo e **deixa a prévia aberta**; o atendente aperta o botão de enviar da
  prévia do WhatsApp. A extensão percebe (prévia fechou e surgiu uma bolha de mídia nossa nova na conversa) e segue para o
  próximo arquivo/contato.
- **Envio automático (opcional):** `enviarHumano(..., { escopo: 'previa' })` em `envio-humano.ts` (o único `.click()` continua lá):
  **mesmas regras exatas** do rodapé (igualdade exata de rótulo/ícone, lista negativa programar/agendar/schedule/clock/chevron/menu,
  ambiguidade = não clica, pressão de 30-60 ms sem `contextmenu`, rede de segurança do diálogo "Programar mensagem" fechado pelo X
  e, aqui, também a prévia). A prévia é localizada a partir da caixa de legenda (um `contenteditable` fora do rodapé e da lista de
  conversas) e nunca engloba o rodapé. Reconferência imediatamente antes do clique: conversa, prévia aberta mostrando o arquivo,
  legenda vazia, nenhum aviso do WhatsApp.
- **Falha do anexo (qualquer uma):** NÃO reenvia, o contato vira **"revisar"**, **conta no freio** e a campanha **pausa**
  (como `envio_nao_confirmado`/`abriu_programar`). Eventos novos: `vitaZap:anexoEnviado` e `vitaZap:anexoFalhou`.
- **Retomar não duplica:** cada contato guarda `progresso { textoEnviado, anexosEnviados }` (também no backup). O contato fica
  "pendente" até o último anexo sair; ao retomar (ou recolocar como pendente) só continua do anexo seguinte, nunca reenvia o
  texto. Painel fechado com um anexo em andamento: "revisar" (não dá para provar se saiu). Se o contato entrou em "Não enviar
  mais" depois do texto, os anexos que faltam não saem (vira "revisar").
- **Prévia da campanha e Envio:** miniaturas (imagem) ou ícone + nome (PDF), o modo (texto primeiro, arquivos depois, sem legenda)
  e a explicação do envio manual.
- **Diagnóstico:** `__vitaZapDiagnosticoRodape()` / pedido `diagnosticarRodape` lista também os botões da prévia de mídia quando
  ela está aberta (rótulo, ícone, data-testid, título do svg, aceito/descartado), sob "Prévia de mídia aberta:", sem texto de mensagem.
- **Não testado no WhatsApp real.** Todos os testes usam HTML sintético (`tests/ajuda/whatsapp-anexo-falso.ts`). Em especial: se a
  colagem de `File` com `ClipboardEvent` sintético abre a prévia no WhatsApp Web de verdade (o evento sintético não é `isTrusted`:
  é a maior incerteza); como a prévia é montada no DOM (a heurística de localização por caixa de legenda pode errar); o rótulo/ícone
  real do botão Enviar da prévia; se existe botão Enviar dividido/"Programar" na prévia; se a miniatura/nome aparecem como os
  testes supõem; se fechar a prévia pelo X pede confirmação ("Descartar?"); o aspecto da bolha de mídia enviada (a confirmação
  depende de uma mensagem nossa nova com miniatura/ícone de documento/nome); PDF: se o WhatsApp aceita PDF colado do mesmo modo que imagem.

### 3.12 Região rigorosa, "Conferir um contato" e "ficaram fora por outra regra" (v0.7.66)

Queixa do dono: contém `CLIENTE`, palavra inteira, região `PR, 41...46` mostrou "1 marcado (de 39)" com 38 em "revisar" (sem telefone para
conferir o DDD), e contatos como "Fulano Cliente Cidade Pr" não entraram sem ele ver qual regra os tirou.

- **Região rigorosa (padrão):** com região preenchida, contato sem a UF no nome (palavra inteira) e sem telefone conhecido fica
  **FORA**, com o motivo `sem "PR" no nome e sem telefone conhecido para conferir o DDD` (só DDDs na região: `sem telefone conhecido
  para conferir o DDD`). Novo campo opcional `Filtros.regiaoMostrarIncertos` (backup antigo vale; `exportar.ts` aceita) e caixa na
  Prévia "Mostrar para revisar quem não dá para conferir a região" (desligada por padrão; preferência `vitaZap:regiaoMostrarIncertos`).
  Ligada = comportamento antigo (vai para "revisar"). Reativação e Pedir à IA não têm região: nada mudou neles. A ordem de avaliação
  das demais regras e as travas não mudaram.
- **Conferir um contato (Prévia):** busca por parte do nome (sem acento/caixa, mínimo 2 letras) entre os contatos VARRIDOS; até 20,
  cada um com Entra/Revisar/Fora, o motivo completo e a data da última conversa. Sem resultado: "Nenhum contato varrido com esse
  nome. Faça a varredura de novo (role a lista de conversas até o fim)". Mostra também o total varrido e a data/hora da última
  varredura (a mais recente entre os contatos). Funções puras em `src/shared/conferir-contato.ts` (`conferirContatos`, `resumoDaVarredura`).
- **"Batem com o nome e a região, mas ficaram fora por outra regra (N)":** bloco acima de "Fora da campanha" com os excluídos que
  passam em nome e região (`atendeNomeERegiao` em `filtros.ts`: independe das outras regras; sem como conferir a região = não atende),
  agrupados por motivo. "Incluir mesmo assim" (o mesmo `incluirManual`) só para: sem mensagem sua, recebeu campanha há X dias
  (pede confirmação), data, tags, fase, aguardando resposta e sem conversa anterior. **Nunca** para: "Não enviar mais" (inclui o
  opt-out da equipe), grupo/lista de transmissão, só número e agendamento futuro no CRM (trava): só mostram o motivo. Lista branca
  em `podeIncluirMesmoAssim`: motivo desconhecido não ganha botão.
- O resumo "X entram · Y para revisar · Z fora" ganhou uma linha com os motivos de "revisar".
- Correção junto: "Incluir agenda" não passava o telefone conhecido ao filtro (com região, todos caíam fora); agora passa.
- **Não testado no WhatsApp real** (nada aqui toca o WhatsApp): só testes unitários e do painel com contatos fictícios.

### 3.13 "Só contatos com conversa já feita por mim": prévia apagada e "Conferir nas conversas" (v0.7.67)

> **Mudou na 0.7.76 (seção 3.22):** "a lista não mostra mensagem sua" deixou de ser FORA: agora é **Revisar** com o motivo "a conferir", a pausa da conferência é de 0,8 a 2 s e a leitura para na primeira mensagem nossa. Só a conferência negativa válida (30 dias) continua deixando o contato fora.

Queixa do dono: com o filtro ligado, contatos com várias mensagens suas ficavam fora com "sem mensagem sua". Causas: (a) a última linha da
lista era "Mensagem apagada" (ícone de proibido, sem ✓ nem "Você:"); (b) o cliente respondeu por último e a lista só mostra a fala dele.

- **Prévia apagada na varredura** (`src/shared/previa-apagada.ts`, `ultimaDeMimDaLinha` em `content/extrair.ts`): "Você apagou esta
  mensagem" / "You deleted this message" = `ultimaDeMim: true`. "Mensagem apagada", "Esta mensagem foi apagada", "This message was
  deleted" e o ícone de apagada (seletor `iconeMensagemApagada`) = `null` (desconhecido: vai para "revisar" com o motivo de sinal
  desconhecido, como contato sem prévia), nunca mais `false`. **Contatos já varridos:** a varredura não guarda o texto da prévia, então
  não dá para reclassificar: varra de novo, ou use a conferência abaixo (que serve para os dois casos).
- **Sinal persistente "conversa minha conferida"** (`src/shared/conversa-minha.ts`): por contato `{ chave, temMensagemMinha, conferidoEm }`,
  no IndexedDB em `followupConfig`, id `conversasMinhas` (aditivo: sem versão nova do banco). Vai no backup (`lojas.conversasMinhas`, opcional
  no schema zod; backup antigo vale; ao mesclar a conferência mais recente de cada contato vence). `falouComOContato` aceita `true`
  (`ContextoFiltro.conversaMinhaPorChave`); o motivo de quem entrou só por isso termina em "mensagem sua conferida na conversa". `false`
  conferido há menos de 30 dias = FORA com "conferido na conversa em DD/MM: nenhuma mensagem sua"; depois de 30 dias volta a ser conferível.
- **Conferir nas conversas** (Prévia: no motivo "a lista não mostra mensagem sua", no bloco "ficaram fora por outra regra" e em "Fora da
  campanha"; motor em `src/sidepanel/conferir-conversas-motor.ts`): até 40 contatos por rodada, progresso "3 de 6" e botão Parar. Usa o
  MESMO pedido `lerConversa` do follow-up e do Pedir à IA (abre a conversa com identidade estrita, só individual, lê as últimas 40
  mensagens carregadas; nenhuma rolagem extra) e pergunta se existe ALGUMA mensagem `message-out` (inclusive apagada por nós). Nunca
  digita, cola, limpa nem envia (teste por espião e por varredura do código). Pausa de 1,5 a 4 s entre conversas (a do follow-up). Usa a
  trava do WhatsApp (`conferencia`): não roda com campanha, follow-up, reativação ou Pedir à IA trabalhando. Falha ao abrir, identidade
  divergente, grupo ou conversa sem nenhuma mensagem carregada: o contato fica como estava, com aviso. Erro geral (seletor, WhatsApp
  fora): para a rodada. Ao terminar a prévia é reavaliada.
- O motivo antigo virou: `a lista não mostra mensagem sua (o cliente falou por último ou a mensagem foi apagada) — use Conferir nas
  conversas` (constante `MOTIVO_SEM_MENSAGEM_MINHA`; `ehMotivoSemMensagemMinha` cobre também o "conferido..."). "Incluir mesmo assim" continua.
- **Limite honesto:** "nenhuma mensagem sua" vale para as mensagens que o WhatsApp tinha carregado ao abrir a conversa (até 40 lidas);
  uma mensagem sua mais antiga que isso não é vista (por isso a conferência negativa expira em 30 dias e o "Incluir mesmo assim" existe).
- **Não testado no WhatsApp real:** os seletores/ícones de prévia apagada (`iconeMensagemApagada`) e se a bolha apagada por nós mantém a
  classe `message-out`. Só HTML sintético.

### 3.14 "Não enviar mais" com prazo (v0.7.68)

Ao marcar "Não enviar mais" (aba 3. Envio, Pedir à IA, Follow-up e Reativação) abre a escolha do prazo (`EscolherBloqueio.tsx`): **Por 30 dias**,
**Por 60 dias**, **Por 90 dias**, **Até uma data** ou **Nunca mais (definitivo)** (o padrão), com observação opcional (até 200 caracteres).
Regras puras em `src/shared/bloqueio.ts`.

- **Definitivo** = o opt-out de sempre (sem campo de prazo): bloqueia campanha, follow-up, reativação e Pedir à IA, sem "Incluir mesmo assim"; vale
  para a equipe depois que o CRM confirmar. **Todo registro antigo (sem prazo) é definitivo.** Pedido de saída lido pela IA, "Não é cliente" e o
  opt-out vindo do CRM são SEMPRE definitivos (a IA nunca vira pausa sozinha, mesmo que a escolha recebida seja outra).
- **Pausa** = `NaoEnviar.ate` (fim do dia, 23:59:59.999 de Fortaleza), `prazoDias` (30/60/90, ausente em "até uma data"), `obs`, `por` (quem marcou,
  se o dado existir; hoje a extensão não preenche). Enquanto vale, bloqueia exatamente as mesmas coisas e também não tem "Incluir mesmo assim"; vencida,
  o contato volta a ser avaliado sozinho (nada é apagado: a lista da aba Dados mostra o registro como "vencido").
- **Quem lê o quê:** `listarNaoEnviar(db, agora)` devolve definitivos + pausas vigentes (é o que filtros, motores e Executor usam: falha fechada para
  consumidor que não conhece prazo); `listarNaoEnviarTodos` (aba Dados e backup); `listarNaoEnviarDefinitivos` (sincronização com a equipe).
- **Motivo na prévia:** `não enviar até DD/MM/AAAA (pausa de 30 dias) — obs: "..."` ou `marcado "Não enviar mais" (definitivo) — obs: "..."`
  (+ ` · marcado por X` quando existe).
- **Equipe (CRM): a pausa vale SÓ neste computador.** O servidor do CRM não tem campo de prazo nem observação (o opt-out leva telefone, hash do nome,
  nome, origem e data), então a pausa nunca sobe, não conta como "pendente de sincronização" e a sincronização não a remove. Um definitivo vindo da
  equipe substitui a pausa local (`marcarNaoEnviar`: definitivo vence pausa; pausa nunca substitui definitivo; duas pausas: vale a que termina depois).
  Restaurar um backup também nunca afrouxa (`mesclarNaoEnviar`).
  *Mudança de servidor necessária para a pausa valer para a equipe:* na tabela de opt-out de `zapContatos` (zap_opt_out) uma coluna `ate` (timestamp
  nulo = definitivo) e `obs` (varchar 200), os mesmos campos opcionais em `marcarOptOut` e na listagem/`contatados.optOuts`, e o servidor tratar
  `ate` vencido como inexistente. Não foi feito nesta versão (nada no servidor foi tocado).
- **Aba Dados:** a lista ganhou prazo, observação, filtro (todos / definitivos / com prazo / vencidos) e "Editar prazo". Trocar definitivo por prazo
  AFROUXA o bloqueio: confirmação explícita (e, se o CRM já tem o bloqueio, ele sai do CRM também; sem CRM conectado a troca é recusada). Pausa →
  definitivo e editar só a observação não pedem confirmação.
- Backup: campos opcionais no schema (`ate`, `prazoDias`, `obs`, `por`); backup antigo vale.
- **Não testado no WhatsApp real:** só testes unitários e de painel.

### 3.15 Guardar melhor, não perder campanha antiga e deixar tudo mais claro (v0.7.69)

Motivo (queixa do dono): campanhas antigas "não pegaram" no follow-up, "Verificar respostas agora" mostrava "0 conversa(s) lida(s)" sem explicar, e os
dados (só no IndexedDB deste Chrome) já foram perdidos uma vez ao remover a extensão.

**Backup automático diário (aba Dados).** Uma vez por dia, na primeira abertura do painel (e conferindo a cada 30 min enquanto ele ficar aberto
de um dia para o outro), o painel gera o **mesmo backup completo** do botão "Exportar backup (JSON)" e grava em
`Downloads/VitaZap-backups/vita-zap-backup-<seg|ter|qua|qui|sex|sab|dom>.json` (dia da semana em Fortaleza): 7 arquivos que se revezam, o de hoje
substitui o de 7 dias atrás (`conflictAction: 'overwrite'`, `saveAs: false`).
- **Como o arquivo é gerado no MV3:** pelo **painel lateral** (`src/sidepanel/backup-automatico.ts`), não pelo service worker. O service worker não tem
  `URL.createObjectURL`, e uma URL `data:` com o backup inteiro passa do limite de ~2 MB de URL do Chrome quando o histórico cresce. O painel é uma página
  comum: monta o `Blob`, cria a URL, entrega ao `chrome.downloads.download` e só solta a URL depois que o Chrome confirma o arquivo gravado (consulta
  `chrome.downloads.search`; interrompido ou sem confirmação em 60 s vira erro). Consequência: o backup só roda com o painel aberto (que já é a regra do resto).
- **Um único módulo fala com `chrome.downloads`:** `src/sidepanel/downloads.ts`, no mesmo espírito do `RepositorioLocal` com `chrome.storage`. O teste
  `tests/backup-automatico.test.ts` reprova o build se outro arquivo (ou o service worker) usar `chrome.downloads`.
- **Permissão nova `downloads`** no manifesto. Ao atualizar (descompactar por cima e recarregar a extensão), o Chrome **pede para aceitar a nova
  permissão** ("Baixar arquivos e ler e modificar o histórico de downloads"); até aceitar, a extensão pode ficar desativada em `chrome://extensions`.
  Sem a permissão o backup falha com uma frase clara na aba Dados e o resto do painel funciona normalmente.
- **Falha nunca quebra o painel:** o erro (e o horário) fica guardado e aparece na aba Dados; depois de uma falha a tentativa automática espera 30 min.
- **Ligado por padrão**, com caixa para desligar e o botão **Fazer backup agora** (que faz mesmo desligado). O estado (ligado, último backup, último erro)
  fica no IndexedDB (`followupConfig`, id `backupAuto`) e **não** vai no backup.
- **Extensão vazia não grava backup** (nem pelo botão): um arquivo vazio sobrescreveria o bom do mesmo dia da semana. A tela avisa e o arquivo antigo fica.
- **O que não entra:** os arquivos anexados nas campanhas (regra da 0.7.65: só nome/tipo/tamanho/hash) e os contatos, notas e etiquetas do CRM local (têm
  backup à parte, cartão "CRM: backup"; o backup automático é o completo da aba "Backup e relatório").
- **Aba Dados:** "Último backup automático: hoje às HH:MM (arquivo …)"; aviso âmbar se nunca houve ou se faz mais de 2 dias; e o texto fixo "Seus dados
  ficam só neste computador. Nunca clique em Remover a extensão: isso apaga tudo. Para atualizar, descompacte por cima e recarregue."
- **Cartão "Parece que este Vita Zap está vazio"** (topo do painel, sem nenhuma campanha e nenhum contato varrido): botão "Restaurar um backup" leva à
  aba Dados, ao cartão da restauração; "Estou começando agora" dispensa até recarregar o painel.

**Período do follow-up configurável.** `ConfigFollowup.periodoDias` (21, 45, 60 ou 90; padrão 21; saneado para o valor válido mais próximo; vai no
backup, e backup antigo sem o campo volta com 21). `novosFollowups(..., periodoDias)` usa o período da configuração: ao aumentar, os disparos antigos
que cabem no novo período passam a ser acompanhados **na próxima verificação**. Nenhuma trava foi afrouxada (`MAX_COBRANCAS`, "Não enviar mais",
pausas, intervalo, modo Observação, placar, agendamento no CRM). A tela avisa: cobrar conversa muito antiga pode soar estranho; a IA lê a conversa
antes e quem respondeu nunca recebe nada sozinho. Disparo mais velho que 90 dias não é acompanhado em nenhuma opção.

**Aba Follow-up (`src/shared/situacao-followup.ts`, funções puras testadas).**
- **Passo a passo** no topo (1 enviar, 2 esperar X dias, 3 clicar em Verificar respostas, 4 julgar na aba Automáticos), com o passo atual em destaque.
- **Situação agora:** disparos aguardando completar X dias (com a data em que o primeiro fica pronto), prontos para verificar, verificados nas últimas
  12 h, antigos fora do período, em "Precisa de você". A conta é a do motor (inclui o que o próximo sincronizar vai criar).
- **A verificação nunca fica muda:** se lê 0 conversas, o motivo exato aparece ("Nada para verificar agora: 6 disparos ainda não completaram 3 dias
  (o primeiro fica pronto em 04/12). 14 disparos são antigos (mais de 21 dias): aumente o período se quiser acompanhá-los."). O botão usa as regras do botão
  (a partir de 2 horas, ignora as 12 h). WhatsApp fechado/ocupado/estrutura não reconhecida: "Não consegui ler as conversas: … Nada foi alterado." Cliques
  que antes eram ignorados em silêncio (já trabalhando, WhatsApp ocupado com outra tarefa) agora explicam.
- **Campanhas guardadas neste computador:** mais recentes primeiro (30 e "Ver todas"), cada uma com data, enviados e a situação em uma frase
  (acompanhando / fora do período / sem envios / encerrada).
- Mudança de contagem: `ResumoRodada.lidas` passou a contar só conversas realmente lidas (antes um erro geral contava 1).
- Textos revisados (frases curtas; "fila" e "teto" explicados; "rodada" trocado por "verificação"). O aviso dos Termos do WhatsApp continua intacto.

**Aba Automáticos.** Cada aviso diz de qual automático é ("Reativação: desligada porque falta escrever a mensagem (aba Reativação)"), com botão para a aba
certa; explica em uma frase o que é "julgar" (clicar Acertou/Errou em "O que a IA faria") e mostra o progresso "Progresso: 0 de 30".

**Testes:** `backup-automatico.test.ts` (nome por dia, uma vez por dia, falha, desligado, vazio, adaptador com `chrome.downloads` falso, arquitetura),
`followup-periodo-situacao.test.ts` (período, backup ida e volta, quadro, mensagens de zero, campanhas guardadas), `painel-069.test.ts` e
`app-backup-vazio.test.ts` (painéis e App).

**Não testado no Chrome real:** o download automático (`chrome.downloads` com subpasta e `overwrite`; a configuração "Perguntar onde salvar cada arquivo"
do Chrome pode abrir a janela e o backup falhar por falta de confirmação), o pedido da nova permissão ao recarregar, o ícone/balão de download que o Chrome
mostra a cada backup, e o comportamento em Windows com antivírus. Só teste unitário com `chrome.downloads` falso.

### 3.16 A fase do funil aparece em todo lugar (v0.7.70)

Queixa do dono: marcou "Negociando" no painel Cliente e "não ficou marcado em lugar algum da extensão para eu ficar sabendo quem estou negociando".

**Onde a fase aparecia antes:** só (1) nos chips do painel Cliente, (2) no filtro e na etiqueta colorida da aba Clientes do painel lateral e (3) numa aba de
funil da barra superior (que filtra a lista e mostra o contador, mas ficava depois de "Acompanhar" e de "Precisa de resposta", fora da vista numa barra estreita).
Nada na linha da conversa nem no cabeçalho dela, e o painel Cliente não dizia qual era a fase.

**O que estava quebrado (achado na leitura do código):**
- A aba Clientes do painel usa `apenasClientes: true` e escondia quem não tem "cliente" no nome (e grupos) **mesmo com fase**: o contato marcado como
  Negociando simplesmente sumia da lista. Agora **quem tem fase sempre aparece** (`montarClientes`).
- A gravação em si estava certa: a fase fica no contato pelo **id interno**, então contato sem telefone ("Sem lead no CRM") mantém a fase, é achado pelo nome
  e entra nos contadores da barra. O que faltava era mostrar.

**O que mudou:**
1. **Lista de conversas:** selo colorido com o rótulo da fase (cor de `corDaFase`) na linha, junto aos selos "há N dias"/"dispensar" (`content/crm/linha-extra.ts`).
   Mesma técnica de antes (um host Shadow DOM por linha, refeito só quando a chave dele muda; o selo é "nosso" e não acorda o observador). O selo não captura cliques.
2. **Cabeçalho da conversa:** selo da fase ao lado dos botões Lembrete/Cliente; clicar abre o painel Cliente.
3. **Barra superior:** abas do funil com contador. Padrão novo (`abaVisivel`, `shared/crm-abas.ts`): **"Negociando" sempre visível**; Novo/Orçamento/Fechado/Perdido só
   quando têm conversas. Preferências já salvas valem: aba escondida (`abasOcultas`) continua escondida; ligar uma aba vazia nos Ajustes grava em `abasMostradas`
   (campo novo e opcional da configuração). A aba ativa nunca some. Quem nunca mexeu passa a ver "Negociando (N)". O contador conta conversas já lidas da lista.
4. **Painel Cliente:** cabeçalho "Fase: Negociando" ou "Sem fase" + "0 notas · 0 etiquetas"; ao marcar aparece "Fase salva: Negociando", ao desmarcar "Fase removida"; o chip marcado
   mostra "✓".
5. **Aba Hoje do painel lateral:** bloco **"Em negociação (N)"** (sempre, com dica quando vazio) e **"Orçamento (N)"** (só se houver): nome, dias na fase, última conversa conhecida e
   "Abrir conversa" (mesmo mecanismo da aba Clientes: abre e não escreve nem envia). Ordem: **parado há mais tempo na fase primeiro**; sem data de entrada ("—") vão depois.
   Até 20 por bloco ("Mostrando 20 de N"); "Ver todos na aba Clientes" abre a aba Clientes já filtrada na fase.
6. **`faseDesde`** (ISO, opcional no contato): carimbado ao **entrar** na fase (trocar recarimba, repetir a mesma não mexe, tirar apaga). Vai no backup do CRM (JSON) e é saneado ao
   ler (data inválida ou sem fase é descartada). Contatos de antes da 0.7.70 não têm a data e mostram "—" até a próxima mudança de fase.

Nada mudou no envio, nas campanhas, no follow-up nem na reativação. Arquivos: `shared/crm-abas.ts`, `shared/crm-clientes.ts` (`contatosNaFase`), `shared/crm-contatos.ts`,
`content/crm/{linha-extra,cabecalho,painel-cliente,painel-abas,index,estilo}.ts`, `sidepanel/{NaFase,Hoje,Clientes,App}.tsx`.

**Testes:** `fase-visivel.test.ts` (selo na linha aparece/atualiza/some, cabeçalho, painel Cliente, contadores e visibilidade padrão das abas, preferências salvas) e
`fase-hoje.test.ts` (`faseDesde`, backup ida e volta, contato sem telefone, Clientes, bloco da aba Hoje: ordem, dias, vazio, limite de 20, abrir, ver todos).

**Não testado no WhatsApp real:** só HTML sintético. A **posição** do selo na linha (canto inferior direito, à esquerda da área do contador de não lidas) e o encaixe do selo no
cabeçalho dependem do HTML real do WhatsApp e do tamanho da janela; se sobrepuser algo, ajuste `.linha.so-fase` e `.fasebtn` em `content/crm/estilo.ts`.

### 3.17 Aba "Funil": o quadro por etapa (v0.7.71)

Pedido do dono: um **quadro em colunas por etapa** (Novo, Orçamento, Negociando, Fechado, Perdido) com os contatos como cartões. **Sem valor, sem toneladas, sem ligação com pedido, SMBI ou
lead do CRM:** o quadro só conhece o que já existia no contato (a fase e `faseDesde`, mais a última conversa lida da lista). A sincronização com o servidor fica para a 0.7.72; o código já foi
preparado (abaixo). Nada de envio, campanha, follow-up ou reativação foi alterado.

**Onde fica:** aba **Funil**, logo depois de "Hoje". Para as abas caberem em até 5 por linha (cada uma com o texto inteiro), a barra ficou: linha 1 Lembretes, Acompanhar, Clientes; linha 2 Hoje, Funil,
1. Varredura, 2. Prévia, 3. Envio; linha 3 Follow-up, Reativação, Automáticos, Pedir à IA, Dados.

**Desenho para o painel estreito (~360 px).** O padrão é **"Uma etapa por vez"**: no topo as 5 etapas como abas com contador ("Negociando 7"; a grade quebra em duas linhas se faltar largura, nunca
passa da borda) e, embaixo, **uma só lista de cartões** da etapa escolhida. Não há rolagem lateral nenhuma. O botão **"Ver todas as colunas"** troca para colunas lado a lado (250 px cada) numa faixa que
rola na horizontal: é para quem abre o painel largo; a escolha fica salva. Só nesse modo os cartões podem ser **arrastados** de uma coluna para outra (HTML5 nativo, sem biblioteca); o menu
**"Mover para…"** existe em todo cartão, nos dois modos, e é o caminho por teclado (e o único em tela de toque).

**O cartão:** nome; cidade/UF **só se o nome do contato trouxer** ("Ana - Mossoró/RN", "Ana (Mossoró - RN)", "Padaria Sol (RN)"; UF maiúscula e existente; nunca deduzida do telefone nem chutada); "Na etapa:
N dias" (— sem data, "hoje" no mesmo dia); "Última conversa:" com a data (— se nunca vista na lista); até 2 etiquetas (+N das outras); selos **Lembrete vencido**, **Não enviar mais** e **Em pausa** (pausa
com prazo ainda valendo; vencida não conta). Ações: **Abrir conversa** (só abre, como nas abas Clientes e Hoje: não escreve rascunho nem envia) e **Mover para…** (as outras 4 etapas + "Tirar do funil").

**Lista:** ordem por coluna **"Parados há mais tempo"** (padrão; sem data de entrada vai por último), "Mais recentes" (pela última conversa) ou "Nome (A–Z)"; **busca** por nome, telefone ou cidade
(sem diferenciar acento nem maiúscula); filtro **"Só com lembrete vencido"**; 50 cartões por coluna e "Mostrar mais". Os contadores das abas são sempre o total da etapa; com filtro ligado a lista diz
"Mostrando X de N". Preferências salvas no painel (`vitaZap:funil.*`): etapa, modo, ordem e limiar.

**Resumo no topo:** total no funil e **"N parados há mais de [3 | 7 | 14] dias em Negociando"** (estrito: 7 dias exatos não conta; sem data de entrada não conta; o limiar padrão é 7 e fica salvo), com
"Ver quem é" (vai para Negociando ordenado por parados). **Coluna vazia** explica: "Para colocar alguém aqui, abra a conversa e marque a fase no botão Cliente, ou use Mover para… em outro cartão."

**Mover e desfazer:** mover recarimba `faseDesde` (mesma regra de `definirFase`), grava no armazenamento local e **atualiza na hora** a aba Hoje, as abas da barra superior, o selo da lista e o cabeçalho
da conversa (todos já reagiam à mudança do armazenamento desde a 0.7.70). Aparece "Movido para Fechado." com **Desfazer** por **8 segundos**; um novo movimento troca o aviso (desfaz-se só o último).
Desfazer devolve a etapa, **a data de entrada antiga** e a data de conversão (por isso existe o método novo `restaurarFase` no repositório; refazer com `definirFase` falsearia o "parado há N dias").
"Tirar do funil" apaga fase e data de entrada (o contato, as notas e as etiquetas ficam) e também tem Desfazer.

**Aba Hoje:** o bloco "Em negociação" ganhou o link **"Abrir o Funil"** (abre a aba já em Negociando).

**API interna para a 0.7.72 (sincronização):** tudo passa por `src/shared/funil.ts`; `sidepanel/Funil.tsx` não chama `definirFase` nem lê `contato.fase` (um teste de código garante).
- Leitura: `montarFunil({ dados, naoEnviar }, agora)` (pura) → cartões por etapa; mais as puras `agruparPorEtapa`, `ordenarCartoes`, `filtrarCartoes`, `contarParados`, `totalPorEtapa`, `localDoNome`.
- Gravação: interface **`RepositorioFunil`** = `mover(ref, para)`, `tirar(ref)`, `desfazer(movimento)`; hoje `repositorioFunilLocal(repo)` (por cima de `RepositorioContatos.definirFase` e do novo `restaurarFase`).
  `MovimentoFunil` guarda o estado de antes (`EstadoFase`: fase, faseDesde, convertidoEm).
- Para sincronizar: entregar outro `RepositorioFunil` que grave no local e no servidor (e devolva o mesmo `MovimentoFunil`), e fazer `FonteFunil.dados` chegar com a etapa remota já mesclada. A tela só
  muda a linha que cria o repositório.

**Testes:** `funil-regras.test.ts` (funções puras, `localDoNome`, mover/tirar/desfazer no repositório local) e `funil-painel.test.ts` (estrutura estreita, abas e contadores, cartão e selos, coluna vazia,
busca/ordem/filtro, limiar, mover/desfazer/8 s/tirar, modo largo com arrastar e soltar, navegação até a aba e o link da aba Hoje, o que muda no armazenamento e na aba Hoje).

### 3.18 Funil sincronizado com o CRM e equipe (v0.7.72)

Fecha o que a 0.7.71 deixou preparado: o quadro da aba **Funil** passa a conversar com o router `zapFunil` do CRM (já publicado). O quadro continua funcionando **sem** o CRM: tudo grava
aqui primeiro; o CRM é a segunda gravação. Nada de envio de mensagem, campanha, follow-up ou reativação foi tocado.

**Regras de consumo (inegociáveis):** nenhum polling, nenhum alarme, nenhum timer novo falando com o CRM. Cada chamada nasce de uma ação do usuário (tabela abaixo). Quando o CRM está
fora do ar, a marcação **não se perde**: fica "pendente de envio" no próprio contato e sobe na próxima ação do usuário ou na próxima abertura da aba.

**Como funciona**
- **Mover / tirar / desfazer** (aba Funil e botões de fase do painel Cliente no WhatsApp): grava no `chrome.storage` na hora e **junto** marca a pendência (mesma gravação: nunca existe fase mudada
  sem a marca); em seguida envia `zapFunil.salvar`. Várias mudanças seguidas viram um lote só (as chamadas esperam umas pelas outras e a segunda leva o que sobrou). Lote de até 200.
- **Recusa** ("já é acompanhado por Fulano"): a marcação local do contato é **revertida** para o último estado confirmado, o motivo aparece num aviso ("O CRM não aceitou: ...") e no
  cartão/painel Cliente, e o contato passa a mostrar quem é o responsável. **Corrida** ("atualize a lista"): reverte e recarrega a lista do CRM (uma listagem a mais, por ação do usuário).
- **Primeira sincronização** (ao abrir a aba logado, ou "Atualizar do CRM"): envia todas as fases que só existiam aqui (lotes de 200), recebe os recusados, lista o funil completo e **mescla**.
  A tela mostra o resumo: "12 enviados ao CRM, 2 já eram de outro atendente, 3 vieram do CRM".
- **Faixa de estado** no topo da aba: "Sincronizado com o CRM às HH:MM" / "N pendentes de envio" / "CRM indisponível: funcionando só neste computador" (com o motivo) / "Sem login no CRM:
  o quadro funciona só neste computador" + botão **Atualizar do CRM**. Cada cartão pendente tem o selo "Pendente de envio" (só com login).
- **Responsável**: "Responsável: você" / "Responsável: Fulano" no cartão, no cabeçalho da conversa (ao lado da fase), na faixa do lead e no painel Cliente (que também diz "Ainda não confirmado pelo CRM").
- **Transferir** (cartão do funil e painel Cliente): o seletor de atendentes só é buscado ao abrir (e fica guardado por 1 hora), observação opcional até 200 caracteres, confirmação com o
  nome ("Transferir Ana para Bruno?"). Se o CRM ainda não conhece a marcação do contato, ela é enviada antes. Depois de transferir, o contato **sai do quadro de quem não é gestor** (fica com o
  novo responsável) com aviso; o gestor continua vendo. Erros do servidor aparecem em português (só o responsável ou gestor pode transferir; destino inválido; contato não está no funil; mudou
  agora há pouco).
- **Histórico** (cartão e painel Cliente): mudanças de etapa e transferências (quem, quando, observação). Só vai ao CRM quando é aberto.
- **Filtro** no topo (só aparece para quem é gestor: papel `admin`/`manager` do login no CRM, ou o CRM mandou algum contato de outro atendente): **Meus** (padrão), **Todos** ou um atendente. No Todos
  cada cartão mostra o responsável; mover/transferir contato de outro vai direto ao CRM (sem criar contato local) e o servidor decide o que aceita.
- **Barra superior do WhatsApp**: nenhuma chamada nova; os contadores continuam locais.

**Decisões de mescla e conflito**
1. **O servidor é a verdade** para fase, data de entrada (`faseDesde`) e responsável. Exceção: o que o usuário mudou aqui e **ainda não subiu** (pendente) não é sobrescrito; a listagem só acontece
   depois de enviar o pendente, então na prática o CRM já concorda.
2. **Identidade** = a do "não enviar mais": telefone canônico quando os dois lados têm; senão o hash do nome (inclusive nomes antigos do contato). Mesmo nome com outro telefone **não** é o mesmo contato.
3. **Contato do CRM sem par local e do usuário** vira cartão (contato local com o nome do servidor). **Sem par local e de outro atendente** (só o gestor recebe) fica num cache à parte e **não cria
   contato local** (não suja Clientes, Hoje nem a barra superior).
4. Contato local com fase que o CRM conhecia e que **some de uma listagem completa** perde a fase (saiu do funil ou passou para outro). Listagem **cortada** (limite de 2000) nunca remove ninguém.
5. Contato com fase que o CRM ainda não conhece é "pendente" mesmo sem marca (sobe na primeira sincronização). Marca só existe em contato já conhecido (`responsavel`).
6. **Outro usuário entrou no CRM neste computador**: o que o CRM sabia do anterior é esquecido (responsável/pendência) e as fases locais sobem como novas.
7. Recusa → volta ao último estado **confirmado** (guardado em `pendenteFunil.antes`), nunca ao penúltimo toque do usuário.

**Backup:** o backup completo (formato 2) ganhou o campo **opcional** `lojas.funilSync` (schema zod opcional; backup antigo continua valendo e a importação não toca nesse dado) com o carimbo da
última sincronização e a lista de pendências (foto tirada ao exportar). A última listagem **não** volta (a próxima abertura da aba confere o CRM) e as listas do CRM (outros atendentes, atendentes) são
cache e ficam de fora. O backup do CRM (JSON do CRM) leva `responsavel`, `pendenteFunil` e `recusaFunil` de cada contato (saneados ao ler).

**Impacto nos limites (chamadas ao CRM por ação)** — Neon Free: nada periódico; cada chamada abaixo acorda o banco como qualquer outra.

| Ação do usuário | Chamadas ao CRM |
|---|---|
| Abrir a aba Funil (tudo em dia, última listagem há menos de 10 min) | 0 |
| Abrir a aba Funil, última listagem há 10 min ou mais, ou primeira vez | 1 `listar` (+ 1 `salvar` por 200 contatos pendentes, se houver) |
| "Atualizar do CRM" | 1 `listar` (+ `salvar` se houver pendente) |
| Mover / tirar / desfazer uma etapa | 1 `salvar` (leva também o que estiver pendente; várias mudanças seguidas = lote) |
| Recusa por corrida ("atualize a lista") | + 1 `listar` |
| Mudar a fase no painel Cliente do WhatsApp | 1 `salvar` |
| Abrir o seletor de Transferir | 0 ou 1 `atendentes` (guardado 1 h) |
| Confirmar a transferência | 1 `transferir` (+ 1 `salvar` antes, só se a marca do contato ainda não subiu) |
| Abrir o Histórico | 1 `historico` |
| Barra superior, lista de conversas, cabeçalho, faixa do lead | 0 (leitura local) |

Cada chamada é registrada em `console.debug` com o motivo (auditoria). Sem login: 0 chamadas.

**Arquivos:** `shared/{funil-remoto,funil-sync,servico-funil}.ts` (novos), `shared/{funil,crm-contatos,crm-store,crm-tipos,crm-clientes,repositorio,repositorio-local,repositorio-crm,leads,servico-crm,crm-rede,crm-remoto,banco,exportar}.ts`,
`sidepanel/{Funil.tsx,Dados.tsx,estilo.css}`, `content/crm/{cabecalho,faixa-lead,painel-cliente,index,estilo}.ts`.

**Testes** (dados fictícios; o CRM falso `tests/ajuda/funil-falso.ts` segue o contrato do `zapFunil` e usa a mesma identidade do servidor real): `funil-sync-regras` (regras puras, leitura defensiva,
mescla, pendência, textos), `funil-sync-fluxo` (mover online/offline/lote, recusa, primeira sincronização, saiu do funil, transferir sucesso/FORBIDDEN/destino inválido, histórico, filtro, 10 min,
atendentes 1 h, troca de usuário, backup ida e volta), `funil-sync-painel` (a aba renderizada), `funil-sync-whatsapp` (cabeçalho, faixa, painel Cliente) e `funil-sync-arquitetura` (varredura: sem
timer/alarme/polling, `zapFunil.` num lugar só, barra superior e service worker sem chamada nova).

**O que NÃO foi validado**
- **Contra o CRM real**: tudo foi testado com um CRM **falso** que replica o contrato lido do código em `main` (`server/routers/zapFunil.ts`, `server/lib/zapFunil.ts`). Não foi rodado contra o servidor
  publicado nem contra o Neon: migração, latência, concorrência real (duas pessoas marcando o mesmo contato no mesmo segundo) e o limite de 2000 itens são só raciocinados.
- **Papel do gestor**: a extensão trata `admin`, `manager` e `gerente` como gestor (o servidor usa `admin`/`manager`); o nome exato do papel que o CRM devolve em `auth.me` para o gerente não foi conferido.
- **Chrome e WhatsApp reais**: posição do texto "Responsável: ..." no cabeçalho (ao lado do selo da fase) e a altura do painel Cliente com a seção nova só foram vistas em HTML sintético; confira o encaixe
  em janela estreita. Seletor de atendentes com muitos nomes (até 500) não foi visto na tela.
- **Várias janelas/computadores ao mesmo tempo**: duas gravações simultâneas do mesmo contato em contextos diferentes (painel e WhatsApp) usam o mesmo armazenamento sem trava entre contextos; a janela é
  mínima e o pior caso é uma pendência reenviada (idempotente no servidor), mas não foi testado.
- **Backup**: a restauração devolve o carimbo e a lista de pendências, mas não recria marcas em contatos que o backup do CRM não tinha; as marcas vêm no backup do CRM (JSON do CRM).

### 3.19 Relatório da campanha por contato e sugestões com um clique (v0.7.73)

Duas funções novas, as duas **só locais**: nenhuma mensagem é enviada por elas, não há varredura nem timer novo, nenhuma chamada nova ao CRM e nenhum dado de cliente vai para serviço de terceiro.
O envio automático existente não foi ampliado (a única mudança no executor é gravar, junto do registro do envio, se ele saiu "manual" ou "automático").

#### A) Relatório da campanha por contato

**Onde:** aba **Envio** (a tela da campanha escolhida), botão **Relatório** logo acima dos números. Abre e fecha o relatório; ele só lê o que a extensão já guardava.

**O que mostra:** uma linha por contato com a situação em palavras simples:
- **Preparado (não enviado)**: ainda pendente (inclui "aguardando o CRM", que não abriu nem enviou nada);
- **Enviado**: com data e hora (Fortaleza) e se foi **manual** ou **automático** ("forma não registrada" nas campanhas anteriores à 0.7.73);
- **Respondeu**: quando a extensão **observou** uma resposta do cliente; mostra a data da **observação** (não a hora em que o cliente escreveu);
- **Sem resposta observada**: a leitura olhou a conversa e não viu resposta (com a data em que olhou);
- **Pulado/Fora**: pulado, "não é cliente" ou "não enviar mais", com o motivo;
- **Revisar**: pode ter saído ou não foi confirmado, com o motivo. "Problema" (a extensão não conseguiu preparar a mensagem) também aparece aqui, como "problema: ...";
- **Anexo enviado N de M**: junto da situação, só em campanha com anexos (contato com o texto já enviado e anexos faltando conta como Enviado).

**Legenda fixa** (sempre visível): "A extensão só mostra o que conseguiu observar no WhatsApp Web. 'Sem resposta observada' não garante que o cliente não respondeu." A tela **nunca** diz "lido" nem "entregue".

**Resumo no topo:** total por situação e a **taxa de resposta observada** = Respondeu / enviados (Enviado + Respondeu + Sem resposta observada), com a mesma ressalva. Nada enviado: "Ainda não há mensagem enviada" (sem inventar 0%).
Filtro por situação, busca por nome (sem diferenciar acento nem maiúscula), **Abrir conversa** (só abre, como nas abas Clientes e Hoje: não escreve rascunho nem envia) e **Exportar CSV**.

**CSV:** link de download no painel (mesmo mecanismo do "Exportar campanhas" da aba Dados; arquivo local, nenhum segundo módulo de `chrome.downloads`). Separador `;`, UTF-8 com BOM (abre com acento certo no Excel), CRLF, aspas/ponto e vírgula/quebra de linha dentro da célula escapados e fórmula do Excel neutralizada.
Colunas: `nome; situação; enviado em; respondeu em; motivo`, e `telefone` **só** se a extensão conhece o telefone de alguém (vem do CRM local; o relatório não pede telefone a ninguém). Exporta o que está na tela (filtro e busca valem).

**De onde vem o "Respondeu" (e seus limites).** Nada é lido agora: o relatório usa o que o **acompanhamento (follow-up)** já gravou ao ler conversas por ação sua ("Verificar respostas") ou pelo modo automático do follow-up:
1. o "resultado por texto" (`resultadosTexto.respondeuEm`: a leitura achou resposta do cliente em até 7 dias depois do envio);
2. o acompanhamento do mesmo contato nessa campanha: a conversa foi classificada como resposta (qualquer classe diferente de "sem resposta"), ou a leitura viu o cliente escrever e você já ter respondido.
A data mostrada é a de `verificadoEm` (quando a extensão **olhou**). Limites: (a) **sem acompanhamento ligado/rodado não há como saber**: o contato fica "Enviado", nunca "Sem resposta"; (b) "Sem resposta observada" só aparece quando a leitura foi feita depois do disparo e viu a conversa sem resposta (estado de cobrança, cobrança já feita, ou motivo "sem resposta ..."); leitura em dúvida (mensagem do disparo não achada, grupo, falha) **não** conta como nada; (c) a resposta pode ter ocorrido e a extensão não ter lido (conversa não aberta, mensagem apagada); (d) a leitura olha o trecho carregado da conversa; (e) quem respondeu por outro canal não aparece.
O campo novo `modo` do registro de envio ("manual"/"automático") é o estado do interruptor do envio automático **no instante em que a extensão viu a mensagem sair**; se o interruptor mudou entre colar e enviar, pode estar trocado. Envio confirmado ao reabrir o painel (mensagem "em voo") fica sem `modo`.

**Arquivos:** `shared/relatorio-campanha.ts` (funções puras), `sidepanel/RelatorioCampanha.tsx`, botão em `sidepanel/Execucao.tsx`; `shared/exportar.ts` e `sidepanel/executor.ts` (campo opcional `modo`).

#### B) Sugestões com um clique

**Interruptor geral "Sugestões ligadas": DESLIGADO por padrão.** Desligado, nada é avaliado, nada é lido da tela e nenhum cartão aparece. As **4 regras de exemplo** nascem **desligadas** (nenhuma vale até o dono ligar):
1. perguntou **preço / valor / cotação** (também "quanto custa", "quanto fica") → sugerir **mover para Orçamento**;
2. **contato novo** → sugerir **mover para Novo** (a regra aceita trocar a ação por uma etiqueta);
3. cliente **esperando há 4 h** → sugerir **lembrete em 1 hora**;
4. **fora do expediente** → sugerir a **resposta rápida de ausência** (a que tiver "ausen" no título ou no atalho; se não existir nenhuma, a sugestão simplesmente não aparece).

**Onde configurar:** aba **Dados**, cartão **Sugestões com um clique** (logo depois de "CRM: backup"; nenhuma aba nova). Tem o interruptor geral com a explicação, o **Expediente** (início, fim e sábado; domingo é sempre fora; padrão 08:00 às 18:00, sábado até 12:00, Fortaleza), a lista de regras (liga/desliga, **Editar**, **Excluir** com confirmação, contagem "aplicada N vez(es) · Agora não N vez(es)") e **Nova regra** em formulário simples **Quando... / Sugerir...**. Até 30 regras.

**Gatilhos (Quando):**
- **a última mensagem recebida tem certas palavras**: lista separada por vírgula; sem acento, sem diferenciar maiúscula, **palavra inteira** ("valor" não casa com "valores"); aceita expressão ("quanto custa"). Olha a última mensagem **do cliente**, mesmo que você tenha escrito depois;
- **contato novo**: sem etapa, sem nota, sem etiqueta **e** conversa vista pela primeira vez há menos de **48 h** (a primeira vez em que a conversa foi vista com as sugestões ligadas fica guardada; a janela de 48 h é uma escolha desta versão);
- **cliente esperando há X horas**: a última mensagem da conversa é do cliente e já passaram X horas (X horas exatas já conta; sem a hora da mensagem legível, não sugere);
- **fora do expediente**: agora (Fortaleza) fora do horário configurado **e** a última mensagem é do cliente.

**Ações (Sugerir):** **aplicar etiqueta** (cria a etiqueta se não existir), **mover para uma etapa do funil**, **criar lembrete** (daqui a N horas/dias) ou **usar uma resposta rápida** (só **coloca** na caixa o texto que o dono já cadastrou, com o nome resolvido; **nunca gera texto novo** e nunca envia: se a caixa já tem texto, pergunta **Substituir / Adicionar / Cancelar**). Sugestão cuja ação já está feita (já está na etapa, já tem a etiqueta, já tem lembrete pendente) não aparece.

**O cartão:** logo abaixo da faixa do lead (ou do cabeçalho, se não há faixa): "Sugestão: mover para Orçamento (cliente escreveu "preço"). **[Aplicar] [Agora não]**" (a resposta rápida usa **[Usar]**). **No máximo 2** por conversa, na ordem das regras. **"Agora não" silencia aquela regra para aquele contato por 24 h** (fica guardado: vale mesmo se o WhatsApp for recarregado). Aplicar também descansa a regra por 24 h para o contato.
Cada aplicação deixa uma **nota** no contato: "Sugestão aplicada: mover para Orçamento (cliente escreveu "preço")." e soma no contador da regra. Como a faixa do lead, o cartão só aparece para contatos com "CLIENTE" no nome (padrão do dono) e **não depende de login no CRM**.

**Quando é avaliado:** só quando o cabeçalho da conversa **aberta** é desenhado (o mesmo momento da faixa do lead, num lugar só do código). Lê só as últimas 15 mensagens que o WhatsApp já desenhou na tela. **Não há timer, alarme nem observador novo**: o redesenho acontece pelo ciclo que a extensão já tinha (a cada 30 s e quando a tela muda), então uma conversa deixada aberta pode ganhar o cartão quando as X horas passam. Nenhuma outra conversa é aberta ou lida.

**Etapa:** "mover para..." grava **só aqui** (como o botão de fase do painel Cliente) e deixa a marca de pendente; **não chama o CRM na hora**. A marca sobe com a próxima ação de funil do usuário ou ao abrir a aba Funil (regra da 0.7.72).

**Onde ficam os dados:** regras, interruptor, expediente, silenciadas, contadores e "conversas vistas" ficam na **configuração do CRM local** (`ConfigCrm.sugestoes`, mesmo armazenamento das respostas rápidas, só pelo repositório). **Backup:** o backup completo (formato 2) ganhou a loja **opcional** `sugestoes` (zod opcional; backup antigo continua valendo e a restauração não toca nas sugestões quando o arquivo não as traz). O painel copia as regras para o IndexedDB (espelho) ao salvar, ao exportar e antes de cada backup automático. Restaurar: "mesclar" mantém o que existe (inclusive o interruptor) e acrescenta as regras novas; "substituir" vale o arquivo; em computador que nunca mexeu nas sugestões vale o arquivo inteiro.

**Impacto nos limites:** nenhuma chamada ao CRM, ao servidor ou à IA; nenhuma gravação nova fora da configuração local (uma gravação por conversa na primeira vez em que é vista, e uma por clique).

**Arquivos:** `shared/{sugestoes,sugestoes-backup}.ts`, `content/crm/{sugestoes-conversa,sugestoes-cartao,mensagens-abertas}.ts`, `sidepanel/Sugestoes.tsx` (novos); `shared/{crm-tipos,crm-store,banco,exportar}.ts`, `content/crm/{index,estilo}.ts`, `content/execucao.ts` (só `export` de uma função), `sidepanel/{Dados,App,backup-automatico}.tsx/ts`.

**Testes** (dados fictícios): `relatorio-campanha` (cada situação, resumo e taxa, filtro, busca, CSV), `relatorio-painel` (a tela, Abrir conversa, CSV, botão na aba Envio), `sugestoes-regras` (cada gatilho, palavra inteira, acento, borda das X horas, expediente em Fortaleza, limite de 2, "Agora não" 24 h, mesclagem), `sugestoes-whatsapp` (o cartão no HTML sintético, aplicar cada ação, caixa com texto pergunta antes, nada é enviado), `sugestoes-painel` (a configuração), `sugestoes-backup` (ida e volta, backup antigo, saneamento) e `sugestoes-arquitetura` (varredura de código: sem timer, sem rede, sem CRM, sem clique, sem `chrome.*` nos arquivos novos).

**O que NÃO foi validado**
- **WhatsApp Web real**: leitura das últimas mensagens (`mensagem`, `textoMensagem`, `data-pre-plain-text`, `.message-out`) para as sugestões só foi vista em HTML **sintético**; se o WhatsApp mudar esses seletores, o cartão simplesmente não aparece (nenhum erro, nenhuma ação). O encaixe visual do cartão abaixo do cabeçalho/faixa e a altura em janela estreita não foram vistos a olho. Colocar texto na caixa usa o mesmo `execCommand('insertText')` das respostas rápidas (também só validado em jsdom).
- **Fuso e hora das mensagens**: o horário vem do carimbo do WhatsApp ("[10:30, 21/10/2026]") interpretado como Fortaleza (UTC-3); se o computador do atendente mostrar o WhatsApp noutro formato de data, a hora vem vazia e as regras de "esperando há X horas" não disparam.
- **"Respondeu" no mundo real**: só existe se o acompanhamento (follow-up) já leu a conversa; a taxa depende de ele ter rodado. Não foi comparado com a realidade de nenhuma campanha da Sal Vita; a leitura de resposta em campanha com anexos e o rótulo "manual/automático" em campanhas antigas ficam "não registrado".
- **Duas janelas ao mesmo tempo**: o painel e o WhatsApp gravam a configuração das sugestões por inteiro (o painel ao editar regras; o WhatsApp ao silenciar/aplicar). Um "Agora não" dado no mesmo segundo em que o dono salva uma regra pode se perder (só some o silêncio de 24 h). Não testado.
- **Contato novo**: a janela de 48 h e o critério "sem fase, nota, etiqueta" são decisão desta versão, não validados com o uso real; contato que já existia antes de ligar as sugestões também é "novo" nas primeiras 48 h depois de visto.
- **Chrome real**: a página de configuração (Dados) com o cartão novo e o link de download do CSV (`blob:`) só foram vistos em jsdom.

### 3.20 Sugestão de resposta com IA (v0.7.74)

Função **opcional, desligada por padrão e que só sugere texto: nunca envia**. Quem revisa e aperta Enter é a pessoa.

**Três chaves, todas precisam estar ligadas para o botão existir:**
1. **O administrador liga no CRM** (tela `/ai-settings`, cartão "Vita Zap: sugestão de resposta com IA"; nasce desligada). É o interruptor `zapIa.definirSugestaoResposta`, guardado no servidor (`app_settings`).
2. **O atendente liga a opção local** na aba **Dados**, cartão **Sugestão de resposta com IA** (junto de "Sugestões com um clique"; padrão desligada), com o texto de 3 linhas: aparece o botão só se o admin ligou; um trecho recente da conversa vai para a IA pelo CRM, sem CPF, CNPJ, telefone nem e-mail; a IA só sugere, nada é enviado sozinho.
3. **Login no CRM** (sem login o botão não aparece e nenhuma chamada é feita).

**O botão "Sugerir resposta"** fica na conversa aberta, logo abaixo do cartão de sugestões / da faixa do lead (só para contatos com "CLIENTE" no nome, como eles). O estado "o admin ligou?" é consultado **no máximo 1 vez por hora** (guardado no service worker, `zapIa.estadoSugestaoResposta`; depois de uma falha espera 10 min) **e de novo ao clicar** (uma consulta curta, antes de qualquer texto sair). Não há timer nem polling: tudo acontece quando o cabeçalho da conversa é desenhado ou quando a pessoa clica.

**Ao clicar:** lê **só as últimas mensagens que já estão na tela (até 12)**, troca CPF, CNPJ, telefone, e-mail, chave PIX e sequências de 8+ dígitos por marcas (`[CPF]`, `[número]`...) **no navegador**, e manda ao CRM (`zapIa.sugerirResposta`) com o primeiro nome, as **Orientações para a IA** e o **estilo do dono** ("Como devo escrever", aba Follow-up). O servidor limpa de novo (defesa em profundidade), usa a cadeia de IA do CRM com prazo de 25 s, **sem ferramentas**, e descarta qualquer sugestão que fira a trava de termos proibidos da marca (sem "sem aditivos", "iodo natural", "+80 minerais", alegação de saúde, link, R$, %). A extensão aplica a mesma trava uma segunda vez ao receber.

**O cartão** mostra 1 ou 2 textos com o aviso fixo **"Sugestão da IA: revise antes de enviar."** e os botões:
- **[Usar]** coloca o texto na caixa (a mesma escrita das respostas rápidas); se a caixa já tem texto, pergunta **Substituir / Adicionar / Cancelar** e não mexe em nada antes da resposta;
- **[Outra]** faz um novo pedido (as de antes contam como descartadas), **no máximo 3 por conversa a cada 10 minutos** (o primeiro pedido não conta; fechar e pedir de novo conta como "Outra");
- **[Fechar]** descarta. Trocar de conversa também descarta, e um pedido em andamento da conversa anterior não aparece na nova. Sugestões ficam válidas por 10 min.

**Erros em português** (nenhum deles envia ou escreve nada): "desligada pelo administrador", "A IA está indisponível agora...", "Limite diário de sugestões atingido" (60 por usuário por dia), "A IA não gerou uma sugestão segura", "Entre no CRM (aba Dados)...", sem rede, e "Não achei mensagem do cliente na tela para responder" (nesse caso a IA nem é chamada).

**Registro local de usos:** cada cartão que termina grava, na configuração local, **data, contato (a chave da conversa, nunca o telefone) e "usou" ou "descartou"** (até 300, 90 dias). A aba Dados mostra o contador dos últimos 30 dias. O registro e a opção vão no backup completo (dentro da loja opcional `sugestoes`, campo opcional `sugestaoIa`; backup antigo continua valendo; restaurar em "mesclar" mantém a opção de agora e junta os usos).

**Impacto nos limites:** só há chamada ao CRM quando a opção local está ligada **e** há login: (a) 1 leitura curta (`estadoSugestaoResposta`, um `SELECT` em `app_settings`) por hora, mais uma a cada clique em "Sugerir resposta"; (b) 1 chamada à IA por clique em "Sugerir resposta" ou "Outra" (≤ 400 tokens de saída). Teto no servidor: 60 pedidos por usuário por dia (contador em memória por instância serverless: é freio, não garantia). Nenhuma chamada por abrir conversa, por timer ou por redesenho. Nenhuma permissão nem domínio novo no manifesto; nenhum dado vai a serviço de terceiro que não seja a IA do próprio CRM.

**Arquivos:** `shared/{sugestao-resposta,servico-sugestao-resposta}.ts`, `content/crm/{sugestao-resposta,sugestao-resposta-cartao}.ts`, `sidepanel/SugestaoRespostaIa.tsx` (novos); `shared/{sugestoes,leads,servico-crm}.ts` (campo opcional `sugestaoIa`, dois métodos novos de `LeadsCRM`), `background/crm-sync.ts` (leitura do estilo do dono), `content/crm/{index,sugestoes-conversa}.ts`, `sidepanel/Dados.tsx`. Servidor (já em `main`): `server/routers/zapIa.ts` e `server/lib/zapIaResposta.ts`.

**Testes** (dados fictícios): `sugestao-resposta-regras` (limpeza de dados, pedido, limite de "Outra", validade do estado, erros, registro e backup), `sugestao-resposta-servico` (estado de 1 h, sem login, pedido limpo com Orientações e estilo, erros do servidor, trava), `sugestao-resposta-whatsapp` (botão escondido por padrão / sem admin / sem login, só no clique, Usar com caixa vazia e com texto, Outra com limite, erros, **nada é enviado**: botão de envio e teclas com espião), `sugestao-resposta-painel` (a opção na aba Dados), `sugestao-resposta-arquitetura` (sem timer, sem rede direta, IA chamada em um lugar só, sem "enviar" no código do WhatsApp, manifesto igual).

**O que NÃO foi validado**
- **IA real**: nenhuma sugestão foi gerada por IA de verdade (tudo com servidor falso). A qualidade e o tom, a taxa de sugestões reprovadas pela trava e a latência da cadeia de provedores não foram medidos. Se a trava reprovar tudo, a pessoa vê "A IA não gerou uma sugestão segura".
- **WhatsApp Web real**: a leitura das últimas mensagens (e a decisão "minha ou do cliente") só foi vista em HTML sintético; mensagem sem sinal de ser minha conta como do cliente. O encaixe visual do botão e do cartão abaixo do cartão de sugestões, e a escrita na caixa (`execCommand`) não foram vistos no WhatsApp real.
- **Servidor real**: o interruptor do admin e o limite de 60/dia foram testados só com banco e IA simulados; o contador de 60/dia zera quando a instância serverless reinicia e não é compartilhado entre instâncias.
- **Estilo do dono**: é lido do banco local do painel (aba Follow-up) pelo service worker no momento do pedido; não foi testado no Chrome real (só com leitura simulada).
- **Sem prova de que a IA obedeceu às Orientações**: elas vão no pedido, mas o servidor só garante as regras de segurança (trava) acima delas.
- **Chrome real**: a opção na aba Dados só foi vista em jsdom.

### 3.21 Triagem depois da varredura (v0.7.75)

Logo depois da varredura a extensão **separa quem precisa de contato sem abrir nenhuma conversa**. A IA só entra **se você pedir** e **só em dois grupos**. Nada é enviado, marcado ou agendado sem um clique seu.

**Onde está:** aba **Hoje**, no topo (depois dos avisos de erro, antes de "Em negociação"), cartão **Triagem da última varredura**. Ao terminar a varredura, a aba Varredura mostra **"Triagem pronta: 8 esperando resposta · 3 lembretes vencidos · ... Ver na aba Hoje"**.

**Camada 1: sem IA, instantânea** (`shared/triagem.ts`, função pura `triar`). Cada contato varrido cai em **um grupo principal**, na ordem de prioridade, e leva **marcas** dos outros grupos que também valem (a linha mostra "Também: ..."):
1. **Não enviar mais / pausa**: bloqueio definitivo ou pausa ainda valendo. Fica **fora de tudo** (sem marcas).
2. **Cliente esperando resposta**: a última mensagem da lista é do cliente (o ícone da lista prova que não é minha) **e** a última conversa foi nos **últimos 7 dias**.
3. **Lembrete vencido**: lembrete do CRM vencido (consulta abaixo) **ou** lembrete seu, feito na extensão, já vencido (os lembretes que vieram do CRM não contam duas vezes).
4. **Negociação parada**: etapa **Orçamento** ou **Negociando** há **mais de N dias** (3, 7 ou 14; padrão 7; é a **mesma preferência do Funil**, `funil.limiar`). Contato sem data de entrada na etapa (anterior à 0.7.70) não é afirmado como parado.
5. **Já agendado, não mexer**: lembrete **futuro** no CRM (a mesma regra de casamento da trava de agendamento, `casarComCrm`). Essa linha **não oferece "Criar lembrete"**: o agendamento prevalece.
6. **Sumido**: sem conversa há **30+ dias** (30, 45 ou 60; padrão 30).
7. **Em dia**: o resto (inclui quem não teve a data lida, com o motivo dito).

A triagem olha **todos os contatos varridos** que estão salvos na agenda, têm conversa e **não são grupos** (sem conversa, só número, grupo e "possível grupo" ficam de fora e são contados). Ela **não** usa os filtros da Prévia. Em **Ajustes** há dois filtros rápidos, **desligados por padrão**: "Nome contém" e "Região" (reaproveitam `nomeTemTermo` e `lerRegiao`: UF no nome ou DDD do telefone conhecido).

**Limites honestos da camada 1**
- **A varredura não guarda "mensagens não lidas"** (só a lista de conversas e o ícone de quem falou por último). Por isso "esperando" usa **só** "última mensagem é do cliente" + "conversa de até 7 dias". Sem data lida, não afirma "esperando" nem "sumido".
- O casamento com o CRM é por telefone, vínculo gravado ou nome compatível (as regras da trava). Só **telefone** e **vínculo** bastam para **alterar** o CRM; casamento só por nome é usado para classificar, não para escrever.
- A triagem é recalculada ao abrir a aba, quando o CRM local muda ou quando você muda um ajuste: **não há relógio nem consulta automática**.

**A consulta ao CRM acontece UMA vez** (`zapCrm.situacaoLembretes`, lembretes futuros e vencidos dos seus leads, até 3.000, com aviso de corte): **no fim de cada varredura COMPLETA** e **ao clicar em "Atualizar"**. Varredura pausada ou que parou antes do fim **não** consulta (a triagem usa o que foi lido). O resultado fica guardado **com a data** ("Lembretes do CRM consultados às ..."). **Sem login**, a triagem funciona e diz: "Sem login no CRM: os grupos 'Lembrete vencido' (do CRM) e 'Já agendado' não aparecem". CRM fora do ar: mantém a última lista e avisa. Lista cortada: avisa que esses dois grupos podem estar incompletos.

**Cada grupo** abre e fecha, mostra até **50** contatos por vez (**Ver mais**), do mais urgente ao menos (esperando há mais tempo primeiro; sumidos: o que sumiu há menos tempo primeiro). Cada linha traz **nome, motivo em palavras simples, data da última conversa** e:
- **Abrir conversa**: só abre (nenhum rascunho, nada colado). Desligado enquanto a triagem está lendo conversas.
- **Criar lembrete**: Daqui a 1 hora, Amanhã às 9h, Em 3 dias, Em 7 dias (9h de Fortaleza). Se a triagem achou um lead do CRM deste contato **por telefone ou vínculo**, muda o lembrete dele **no CRM** (o mesmo caminho do "Adiar"); senão cria o lembrete **só na extensão** (o mesmo mecanismo da aba Lembretes). A tela diz onde ficou.
- **Mover etapa**: pelo repositório do funil (grava local na hora e sobe ao CRM como na aba Funil).
- **Não enviar mais**: abre a escolha de prazo (30/60/90 dias, até uma data ou definitivo), `EscolherBloqueio`.

**Camada 2: IA, sob pedido.** Botão **Analisar com IA (até 30)** só em **Cliente esperando resposta** e **Negociação parada**:
- pega a trava do WhatsApp com o dono novo **`triagem`** (**não roda** com campanha, follow-up, reativação, Pedir à IA ou conferência: o botão fica desligado com o motivo; "Parar" solta a trava);
- abre cada conversa **só para ler** (o pedido `lerConversa`, o mesmo do follow-up), com a **pausa humana de 1,5 a 4 s** entre uma e outra, **progresso "Analisando 3 de 30: nome"** e **Parar**;
- manda **as últimas mensagens já carregadas (no máximo 12)**, **limpas de CPF, CNPJ, telefone, e-mail e chave PIX no navegador** (e de novo no serviço), **só o primeiro nome**, e as **Orientações para a IA do dono**, ao CRM (`zapIa.triarConversa`, **uma conversa por chamada**);
- mostra, por contato: **O cliente quer** (1 frase), **Precisa de contato agora: Sim / Não / Talvez**, **Motivo** e **uma ação sugerida com botão de 1 clique** para aplicar: **Abrir conversa para responder**, **Criar lembrete para dd/mm/aaaa**, **Mover para <etapa>**, **Escolher Não enviar mais** (abre a caixa de prazo), ou nada; mais **Ignorar**;
- **o resultado fica guardado por contato por 7 dias**: clicar de novo **não reanalisa** quem já tem resultado (a tela diz "N já analisados"); **Analisar de novo** na linha refaz só aquele;
- IA fora do ar, limite diário (200 análises por usuário por dia), sessão caída ou servidor antigo: **a análise para na hora**, com mensagem clara em português, o que já saiu fica guardado e **a camada 1 continua**;
- conversa que não deu para ler (grupo, nome repetido, não achei) vira "Não analisado: motivo", **sem IA**; erro geral do WhatsApp (não pronto, seletor, ocupado) para tudo.

**O que a IA devolve** (servidor `zapIa.triarConversa`, commit `76776cf` em `main`): `intencao`, `precisaContatoAgora` (sim/nao/talvez), `motivo`, `acaoSugerida` (responder, lembrete, fase, nao_enviar, nada), `dataSugeridaLembrete` ('AAAA-MM-DD', só com "lembrete") e `faseSugerida` (só com "fase"). **O código vence a IA**: pedido inequívoco de sair na última fala do cliente vira "Não enviar mais"; se o cliente falou por último e a IA disse "não", vira "Talvez"; data de lembrete inválida vira daqui a 7 dias; "fase" sem etapa válida vira "nada". Os textos passam de novo pela trava de termos da marca no servidor e no navegador (link, "R$", "%" e termos proibidos viram um texto padrão).

**Servidor.** Só procedimentos novos, nada existente mudou (a extensão já instalada continua funcionando): `zapCrm.situacaoLembretes` (uma consulta: futuros e vencidos dos leads do próprio atendente, inclusive para o admin) e `zapIa.triarConversa`. Não foi reaproveitado `avaliarReativacao` porque ele **rebaixa para "delicado" toda conversa em que o cliente falou por último**, que é exatamente o caso da triagem.

**Backup.** O estado da triagem vai como campo **opcional** `lojas.triagem` (`{ consultaEm, ia: [...] }`): só a **data da última consulta e os resultados da IA de até 7 dias**. A lista de lembretes do CRM **não vai** (se refaz com "Atualizar"). Backup antigo, sem o campo, continua valendo e a restauração **não toca** nos resultados guardados; mesclar mantém o mais recente de cada contato. Guardado no IndexedDB, na loja `followupConfig`, id `triagem` (sem versão nova do banco).

**Impacto nos limites**
- **CRM (banco Neon)**: 1 `SELECT` em `tasks` por varredura completa e por clique em "Atualizar" (até 3.001 linhas, sem tabela nem índice novo); **nenhum polling, nenhum timer**; abrir ou recarregar a aba Hoje **não** consulta o CRM. Lembretes e etapas criados pelos botões usam os caminhos que já existiam (`reagendarTask`, funil).
- **IA**: **1 chamada por conversa analisada**, só no clique, **no máximo 30 por pedido** (prompt de ~1 a 2 mil tokens, saída de até ~350), teto de 200 por usuário por dia (contador em memória por instância serverless: freio, não garantia). Abrir a triagem, atualizar e a varredura **não** chamam a IA.
- **WhatsApp**: a camada 1 não toca no WhatsApp. A camada 2 abre até 30 conversas **só para ler**, uma a cada 1,5 a 4 s, com a trava do WhatsApp.
- **Navegador**: a triagem de até 5.000 contatos contra 3.000 lembretes roda em menos de 5 s (índice por primeira palavra do nome, teste incluso); o service worker não ganhou nada.

**Arquivos:** `shared/{triagem,triagem-estado,triagem-acoes,servico-triagem}.ts`, `sidepanel/{triagem-motor.ts,Triagem.tsx}` (novos); `shared/{trava-agendamento (casarComCrm), leads, servico-crm, banco, exportar}.ts`, `sidepanel/{Hoje,Varredura,App,trava-whatsapp,preferencias}` (alterados).

**Testes** (dados fictícios): `triagem-regras` (cada grupo, prioridade, marcas, limiares 3/7/14 e 30/45/60, sem login, filtros, resumo, ordem, 5.000 x 3.000, estado e backup), `triagem-servico` (o ServicoCrm contra o CRM falso: uma consulta, sem login, servidor antigo, lista cortada, pedido limpo, Orientações, erros), `triagem-motor` (uma consulta, limite de 30, Parar, pausa, falhas, limpeza, nada enviado, 7 dias, ações), `triagem-painel` (a tela e cada clique, o fim da varredura), `triagem-backup`, `triagem-arquitetura` (sem envio, sem clique, sem timer novo, uma consulta ao CRM, a IA só no motor).

**O que NÃO foi validado**
- **WhatsApp Web real**: a leitura das conversas pela camada 2 (`lerConversa`), o ícone de "última mensagem é minha" usado no grupo "esperando" e o abrir conversa só foram vistos com WhatsApp falso e HTML sintético.
- **IA real**: a qualidade da classificação (o que o cliente quer, "precisa agora", ação sugerida), a taxa de textos trocados pela trava e a latência da cadeia de provedores não foram medidas; tudo com IA e servidor falsos.
- **CRM e Neon reais**: a consulta `situacaoLembretes` e o plano de execução dela no banco real (e se o filtro por responsável usa índice) não foram medidos; o contador de 200/dia zera quando a instância reinicia.
- **Chrome real**: o painel só foi visto em jsdom (largura estreita, rolagem de listas longas, foco dos botões).
- **Grupo "esperando" sem "não lidas"**: a regra não olha mensagens não lidas (a varredura não as guarda). Contatos de quem o cliente escreveu por último há mais de 7 dias caem em "Em dia" ou "Sumido", mesmo sem resposta; é de propósito, para não inflar a lista.
- **Casamento com o CRM por nome**: classifica, mas pode errar com nomes parecidos; por isso não é usado para alterar o CRM.
- **Servidor**: o servidor novo está em `main` (commit `76776cf`); sem ele a extensão mostra "o servidor do CRM ainda não tem esta consulta" e a camada 1 continua sem os grupos do CRM.

### 3.22 Varredura mais precisa (conferência automática) e várias etiquetas do CRM no contato (v0.7.76)

Queixa do dono: com "Só contatos com conversa já feita por mim", **39 contatos ficaram fora** por "a lista não mostra mensagem sua". Ao usar "Conferir nas conversas", **38 de 38 tinham mensagem dele** (o cliente respondeu por último: ele mandou "quando for cotar, lembre aqui de nós" e o cliente respondeu "Sim"). Uma conversa falhou ("a conversa abriu, mas nenhuma mensagem foi carregada para conferir"). Ele quer a varredura mais eficiente e precisa. Esta versão **não toca no servidor** (`server/`, `client/`, `api/`): só usa procedimentos do CRM que já existem.

#### A. Precisão e eficiência

**1. Sinais extras que dispensam abrir a conversa.** Antes de dizer "sem mensagem sua", o contato entra se tiver **qualquer um** destes sinais (além dos de sempre: a lista mostra mensagem sua, histórico de envios da extensão e nota/fase/conversão no CRM da extensão). O motivo diz qual deles valeu:
- **lead/tarefa no CRM casado por TELEFONE** (`entrou: tem lead no CRM`): usa só o que a extensão já guardou (leads vistos, lembretes e agendamentos já sincronizados, lista Acompanhar, a consulta única da triagem e os vínculos `tel:`/`id:`). **Nome igual não vale** (nomes parecidos são pessoas diferentes; vínculo `nome:` também não). Sem login nada vale (o cache pode ser de outro usuário). **Nenhuma chamada nova ao CRM** (`shared/sinais-lead.ts`: só `lerChave`);
- **contatado pela equipe** (`entrou: contatado pela equipe`): o mapa que a extensão já sincronizou (`zap_contatos_enviados`). Antes, a equipe só contava no intervalo mínimo entre campanhas; agora também prova que alguém já falou com o contato;
- **conferência positiva anterior**, **permanente** (`entrou: conferido na conversa em 02/12`).
A **conferência negativa válida** (conversa aberta, nenhuma mensagem sua, menos de 30 dias) é observação direta e **vale mais** que lead e equipe, que são indícios: o contato continua FORA.

**2. "A lista não mostra mensagem sua" deixa de ser FORA.** Passa a **Revisar**, motivo `a conferir: a lista não mostra mensagem sua (...)`. Continua FORA só com conferência negativa válida (`conferido na conversa em 20/11: nenhuma mensagem sua`); com 30 dias ou mais a conferência expira e o contato volta a "a conferir". Contato duplicado, com região incerta ou com a prévia desconhecida (`null`) mantém o motivo de sempre. Na Prévia, quem está "a conferir" vem **desmarcado** na prévia da campanha ("Incluir mesmo assim" e "Incluir todos para revisar" seguem como antes) e o botão "Conferir nas conversas (N)" fica na linha "Para revisar".

**3. Conferência automática depois da varredura.** Com "Só contatos com conversa já feita por mim" ligado, ao terminar uma varredura **COMPLETA** a extensão confere sozinha os contatos "a conferir" (`sidepanel/conferencia-automatica.ts`):
- **só leitura**, o **mesmo motor** do botão "Conferir nas conversas" (nunca digita, cola, limpa nem envia; teste de arquitetura trava isso) e a **mesma trava do WhatsApp** (dono `conferencia`): **nunca** roda durante campanha, follow-up, reativação, Pedir à IA ou triagem com IA (a tela diz "Não conferi agora: ...");
- **até 60 por rodada** (a manual continua 40). Se sobrar gente, a Varredura e a Prévia oferecem **"Conferir os próximos N"** (quem não deu para ler nesta sessão do painel não volta sozinho);
- **Varredura pausada ou que parou antes do fim não dispara.** Sem timer: só o fim da varredura completa e o clique em "Conferir os próximos";
- na aba Varredura há a opção **"Conferir automaticamente depois da varredura"**, **ligada por padrão**, com a frase "Só abre as conversas para ler: não escreve nem envia nada." (preferência `vitaZap:conferirAuto`);
- o **progresso** ("Conferindo automaticamente 3 de 60: nome") e o botão **Parar** aparecem na **Varredura e na Prévia** (estado único em `conferencia-automatica.ts`); os botões "Conferir nas conversas" da Prévia ficam desligados enquanto roda;
- ao fim, a lista da Prévia e a Triagem são **reavaliadas** (recarrega os contatos e remonta a triagem sem consultar o CRM). Quais contatos entram na conferência: os que a Prévia mostraria como "a conferir" com os filtros guardados (termo, palavra inteira, região); **datas, tags e fases da Prévia não se aplicam** (podem sobrar algumas conferências a mais, que são só leitura).

**4. Velocidade.** A pausa entre conversas **da conferência** é de **0,8 a 2 s** (era 1,5 a 4 s). **Só** a conferência: o follow-up, a reativação, o Pedir à IA e a triagem com IA seguem com 1,5 a 4 s. A leitura **termina assim que acha a primeira mensagem nossa** (lê do fim para o começo, `lerConversa` com `conferir: true`; não lê as 40).

**5. "Nenhuma mensagem carregada".** A conferência espera **até mais 3 s** pela renderização e, se mesmo assim a conversa vier sem mensagem, ela é **tentada mais 1 vez no fim da rodada**. Se continuar, nada é gravado e o motivo é `não consegui ler esta conversa (abra e role um pouco para cima, depois confira de novo)`.

**6. Triagem.** A Triagem usa os mesmos sinais: cada contato leva `relacao` = **já falei** / **nunca falei** (conferido na conversa há menos de 30 dias, sem mensagem sua) / **a conferir**. Quem **nunca falou** deixa de ser "Cliente esperando resposta" (a linha diz "Você nunca falou com este contato (conferido na conversa)"); "a conferir" continua em "Cliente esperando", com a ressalva "Ainda não conferi se você já falou com ele". Sem os sinais, a triagem é a de antes.

**7. Resumo em uma linha** depois da conferência: `Conferidas 39 conversas: 38 com mensagem sua (entraram), 1 não deu para ler.` (partes zeradas somem; "sem mensagem sua (ficaram fora)"; "Parei a pedido seu.").

#### B. Várias etiquetas no contato, usando as etiquetas do CRM

**8. Painel Cliente.** A seção "Etiquetas" lista as **etiquetas do CRM** (catálogo `tags.list`) **junto com as locais**, cada uma com cor, **busca** e **caixa de seleção** (marcação múltipla). As marcadas aparecem em **chips no topo do painel**. O catálogo é buscado **só ao abrir o painel** e o serviço o guarda por **1 hora** (`catalogoTags`, `vz.crm.catalogoTagsEm`); **sem login** usa o último catálogo guardado, sem rede. Etiquetas que o próprio CRM controla (`ativo`, `Email Confirmado`) não aparecem. Criar etiqueta nova continua sendo local ("Nova").

**9. Local x lead.** A etiqueta do CRM que o atendente marca vira uma **etiqueta local com `crmId`** (o id dela no CRM); o contato guarda só ids locais, como sempre (filtros, selos, Funil e backup continuam funcionando). Se o CRM **renomear** a etiqueta, a local é atualizada **por id** ao abrir o painel (ou a Prévia). Id falso do cache local (0 ou negativo) nunca casa.
- **Contato SEM lead vinculado:** fica só no contato local; **nada vai ao CRM** (o painel diz "As etiquetas ficam guardadas neste computador").
- **Contato COM lead vinculado** (vínculo ou telefone confirmado, o mesmo lead que a faixa já mostra): marcar/desmarcar também muda as tags do lead **pelo procedimento que a extensão já usa** no botão "Etiquetas"/"Acompanhar" da faixa: `alterarEtiquetas` do `ServicoCrm`, que lê o lead (`tasks.getById`) e grava **`tasks.update` com `tags`** (lista inteira, sem perder as que já existiam). Nenhum procedimento novo.
- **Falha** (CRM fora do ar, erro): o contato **continua marcado**, aparece **"Pendente de envio ao CRM: N etiqueta(s)"** (também em `Contato.etiquetasPendentes`, que vai no backup) e a pendência é reenviada na **próxima ação do usuário** (marcar outra etiqueta, abrir o painel, ou o botão "Mandar agora"), **sem polling**. A pendência guarda o resultado desejado (nomes a pôr e a tirar), então várias vão numa chamada só. Sem rede ou sessão caída o próprio serviço já guarda na fila dele e reenvia; aí nada fica pendente aqui.
- **Vinculou depois:** se o contato já tem etiquetas e o lead não, o painel oferece **"Levar as N etiquetas deste contato para o lead do CRM?"** (1 clique em "Levar para o lead", ou "Agora não").

**10. Onde as etiquetas aparecem.** Selo na **lista de conversas** (até 2 + "+N", ao lado do selo da fase); filtro **"Etiquetas" da barra superior** (múltipla escolha; agora inclui as do CRM, e uma do CRM que nenhum contato daqui tem fica marcada "nenhum contato daqui tem ainda"); **filtro de tags da Prévia** (um catálogo só: a local que espelha uma do CRM aparece uma vez, com o nome do CRM); **cartões do Funil** (já mostravam até 2 + "+N") e **linhas da Triagem**.

**11. Backup.** No JSON do CRM (aba Dados), `etiquetas[].crmId` e `contatos[].etiquetasPendentes` são **opcionais** e saneados na importação: arquivo antigo vale, valor inválido é descartado, e ao juntar dois contatos as pendências se somam.

#### Impacto

**Chamadas ao CRM por ação** (nenhuma por timer, nenhuma por abrir conversa):
- abrir o painel Cliente: **0 a 2**: `tags.list` no máximo **1 vez por hora** (0 dentro da hora e sem login) e o lead da conversa, que já vem do cache da faixa (0; 1 `findForWhatsapp` só se não houver cache de 30 min);
- marcar ou desmarcar uma etiqueta **com lead vinculado:** **2** (`tasks.getById` + `tasks.update`, o caminho de sempre do serviço); **sem lead: 0**;
- pendência reenviada, ou "Levar as N etiquetas": **2** (uma só para todas);
- abrir o filtro "Etiquetas" da barra: no máximo 1 `tags.list` por hora;
- conferência automática: **0** no CRM (só lê o que já está guardado); abre até 60 conversas no WhatsApp, só para ler, a cada 0,8 a 2 s.

**Arquivos:** `shared/{etiquetas-crm,sinais-lead}.ts`, `sidepanel/{conferencia-automatica.ts,ConferenciaAuto.tsx,sinais-da-conversa.ts}` (novos); `shared/{filtros,conversa-minha,triagem,crm-tipos,crm-store,crm-contatos,crm-importacao (via crm-store),repositorio*,servico-crm,leads,mensagens}.ts`, `content/{execucao,index}.ts`, `content/crm/{painel-cliente,linha-extra,estilo,index}.ts`, `sidepanel/{Previa,Varredura,Triagem,conferir-conversas-motor,triagem-motor,preferencias}` (alterados).

**Testes** (dados fictícios): `sinais-extras-076` (sinais, "a conferir", negativa válida, lead por telefone sim e por nome não, relação e triagem), `conferir-motor-076` (pausa 0,8–2 s, leitura que para na primeira mensagem nossa, espera extra, nova tentativa, resumo, limites), `conferencia-auto-076` (Varredura: dispara só na varredura completa, opção, "só conversa minha", trava, limite 60 + "próximos", Parar, resumo, progresso na Prévia, arquitetura sem timer e só leitura), `etiquetas-crm-076` (catálogo com cache de 1 h, marcação múltipla, sem lead fica local, com lead chama `alterarEtiquetas`, falha → pendente → reenvio, oferta ao vincular, renomeou no CRM, selo na lista, filtro, backup ida e volta), `previa-etiquetas-076` (catálogo unificado da Prévia e cartão do Funil). Testes antigos mudaram onde o comportamento mudou de propósito (a equipe passou a ser sinal; "a conferir" é revisar; pausa da conferência).

**O que NÃO foi validado (0.7.76)**
- **WhatsApp Web real**: a leitura de trás para a frente que para na primeira mensagem nossa e a espera extra de 3 s (`lerConversa` com `conferir`), a taxa de conversas que ainda saem "sem mensagem" mesmo com a segunda tentativa, o tempo real de 60 conversas a 0,8–2 s e se um ritmo mais rápido incomoda o WhatsApp (o ritmo mais lento do follow-up segue nos outros fluxos). Só HTML sintético.
- **Chrome real**: o painel Cliente com a lista de etiquetas e as caixas de seleção em largura real, o selo de etiquetas ao lado da fase em linhas estreitas, a rolagem da lista de etiquetas; só jsdom.
- **CRM real**: `tags.list` e `tasks.update` com `tags` contra o servidor e o Neon de produção (só CRM falso); se o CRM aceita nomes de etiqueta que não estão no catálogo dele; ids reais das etiquetas e renomeações reais (o teste usa ids fictícios). Ids falsos antigos do cache local (acima de 1000, criados por "Outra etiqueta" na faixa) podem, em tese, colidir com um id real do CRM: a extensão só casa por id quando o catálogo remoto traz aquele id.
- **Sinais extras**: "tem lead no CRM" depende do que a extensão já guardou (leads vistos nas últimas conversas, até 200, lembretes e agendamentos): lead que a extensão nunca viu não conta (a conferência automática cobre esse caso). "Contatado pela equipe" depende da última sincronização do painel. Não foi medido em uma conta real quantos dos 39 contatos do dono teriam entrado só pelos sinais.
- **Conferência automática**: os filtros de data, tag e fase da Prévia não entram na escolha de quem conferir (ver acima); a escolha vem das preferências guardadas.

### 3.23 Backup automático dos dados no CRM, 2 vezes por dia (v0.7.77)

Decisão do dono: guardar uma cópia dos dados de cada atendente **no CRM**, sozinha, para não perder nada (os dados ficam só no IndexedDB do Chrome; remover a extensão apaga tudo, já aconteceu). O servidor é o router `zapBackup` do CRM (publicado em `main`, commit `dcc9c17`); esta versão é a ponta da extensão.

**Quando.** Duas janelas por dia, **11:45 e 17:45** (horário de Fortaleza, UTC-3 o ano todo), todos os dias.
- **Alarmes do Chrome no service worker.** `src/background/backup-crm.ts` é o **único módulo** que cria alarmes do backup (`vzbackupcrm-manha`, `vzbackupcrm-tarde`, ambos com período de 24 h, e `vzbackupcrm-retry`, único). A permissão `alarms` já existia no manifesto: **nenhuma permissão nova**. Os alarmes são conferidos (barato, só lê os alarmes do Chrome) na instalação, na abertura do Chrome e a cada vez que o service worker acorda; só são recriados se faltarem ou estiverem em horário errado.
- **Funciona SEM o painel aberto.** O service worker abre o IndexedDB, gera o **mesmo backup completo** da aba Dados (`exportarTudo`, mais as regras das sugestões; sem anexos, sem senha nem token), comprime com `CompressionStream('gzip')`, calcula o SHA-256 com `crypto.subtle` e envia ao CRM. Quem decide é `shared/backup-crm.ts` (regras puras, sem chrome); quem fala com o CRM é o `ServicoCrm` (`backupCrmEnviarParte`, `backupCrmListar`, `backupCrmBaixarParte`, em `shared/servico-backup.ts`).
- **Computador desligado na hora (recuperação).** Na abertura do Chrome, na instalação, ao o service worker acordar e **uma vez ao abrir o painel** (8 s depois, sem repetir), a extensão envia se **uma janela já passou sem backup E o último backup no CRM tem mais de 6 h** (ou nunca houve). Depois de uma falha, não insiste por 30 min. O alarme da janela, por sua vez, só pula se o último backup tem menos de 90 min (ex.: o botão "agora" apertado minutos antes).
- **Sem login no CRM:** não envia nada (zero chamadas), guarda **"pendente"** e a aba Dados mostra o aviso; o backup sai sozinho quando o atendente entrar (pela recuperação).
- **Falha de rede (sem internet, CRM fora do ar, erro 5xx):** tenta de novo **uma vez, 10 min depois** (alarme único); se falhar de novo, **desiste até a próxima janela**. Erros que não passam sozinhos (limite de 6 envios por dia, backup grande demais, cópia recusada, sessão caída) **não repetem**; sessão caída vira "pendente".
- **Nunca envia a extensão vazia:** um backup vazio não sobrescreve a cópia boa (nem pelo botão); a tela avisa.
- **Tamanho:** comprimido, no máximo **8 MB** (o servidor também recusa acima disso); acima, nem tenta e mostra a mensagem. O envio vai em **partes de até ~2,8 MB em base64** (o corpo da requisição na Vercel grátis é limitado a 4,5 MB); o servidor monta na última parte, confere SHA-256 e tamanho e guarda as **4 últimas cópias** de cada atendente (teto global de 50 MB). Conteúdo idêntico ao que o CRM já tem só renova a data (as partes que faltam nem sobem).

**Aba Dados.**
- Cartão **"Backup no CRM"**: "Backup no CRM: último às HH:MM de DD/MM (tamanho). Próximo: hoje às 17:45." (âmbar se nunca foi feito ou se faz mais de 2 dias); aviso de **pendente** (sem login) e do **último erro** com a hora da nova tentativa; botão **"Fazer backup no CRM agora"** (pede ao service worker; o painel nunca gera nem envia); botão **"Ver meus backups no CRM"** (só no clique) com a lista (data, tamanho, automático ou feito pelo botão) e **"Restaurar este"**.
- **Restaurar:** pede confirmação (com a data, o modo e o aviso da cópia de proteção); baixa **todas as partes e confere o SHA-256 antes de mexer em qualquer coisa**; **guarda antes uma cópia dos dados de agora** em `Downloads/VitaZap-backups/antes-de-restaurar-AAAA-MM-DD-HHMM.json` (se não conseguir gravá-la, **nada é restaurado**; extensão vazia não precisa de cópia); e aplica pelo **importador de sempre**, no modo escolhido (**mesclar** ou **substituir tudo**; a lista "não enviar mais" nunca é apagada).
- **Cartão "Parece que este Vita Zap está vazio":** se há login e o CRM tem um backup seu (uma consulta, só quando o cartão aparece), o cartão oferece **"Restaurar o backup do CRM de DD/MM às HH:MM"** (1 clique + confirmação). O botão "Restaurar um backup" (arquivo) continua. Extensão com dados não consulta nada.

**Backup em arquivo no PC (0.7.69) agora é SEMANAL.** Um arquivo só, `Downloads/VitaZap-backups/vita-zap-backup-semanal.json`, feito **toda sexta-feira** na primeira abertura do painel (se o computador estava desligado na sexta, sai na primeira abertura com 7 dias ou mais desde o último; se nunca foi feito, na primeira abertura). Quem já usava o diário passa para o semanal (o campo novo `frequencia` falta no estado antigo e vale "semanal"). A aba Dados explica a mudança, mantém **"Baixar backup agora"** (antes "Fazer backup agora") e tem a opção **"todo dia"** (7 arquivos, como antes). O aviso âmbar do arquivo semanal só vem depois de 8 dias.

**Impacto nos limites.**
- **CRM / Neon (grátis):** **1 gravação por atendente em cada janela** (2 por dia), em cerca de 6 a 11 consultas curtas no servidor, mais 1 `listarMeus` quando o painel abre **com a extensão vazia** e logado, e 1 por clique em "Ver meus backups". **Nenhum polling, nenhum setInterval, nenhum cron.** Medido com dados fictícios realistas (3.500 contatos, 25 campanhas de 150 itens, 3.000 envios): JSON de **2,25 MB** vira **294 KB** em gzip (13%), logo ~0,3 MB por cópia; 4 cópias x 10 atendentes ~ 12 MB, com **teto duro de 50 MB** no servidor (o banco já usa ~150 MB dos 0,5 GB). Dado real comprime menos que o sintético: estimar até ~0,5 MB por cópia.
- **Vercel Hobby:** cada requisição leva no máximo ~2,8 MB (base64), abaixo do limite de 4,5 MB do corpo.
- **Chrome:** o service worker comprime um JSON de alguns MB em segundos; nenhuma permissão nova.

**Arquivos:** `shared/{backup-crm,backup-crm-binario,backup-crm-mensagens,servico-backup}.ts`, `background/backup-crm.ts`, `sidepanel/{backup-crm,restaurar-crm}.ts` (novos); `shared/{backup-automatico,banco,leads,servico-crm}.ts`, `background/service-worker.ts`, `sidepanel/{Dados,CartaoVazio,App}.tsx`.

**Testes** (dados fictícios; CRM falso que espelha o servidor): `backup-crm-regras` (agenda 11:45/17:45, recuperação > 6 h, textos, gzip + SHA-256 + partes), `backup-crm-orquestrador` (envio ao CRM de ponta a ponta, vazio, sem login, nova tentativa única, limites, restauração com cópia de proteção), `backup-crm-alarmes` (o adaptador no lugar do service worker, sem painel), `backup-crm-painel` (aba Dados, lista, restauração, cartão de vazio, arquivo semanal), `backup-semanal` (sexta, sexta perdida, diário), `backup-crm-arquitetura` (um único módulo com os alarmes, nada de polling, só os pontos previstos chamam o CRM, estado fora do backup, manifesto).

**O que NÃO foi validado (0.7.77)**
- **Chrome real:** o disparo dos alarmes `vzbackupcrm-*` com o painel fechado e o PC acordando de suspensão (o comportamento de `periodInMinutes` depois de um atraso); o service worker sendo encerrado no meio de um envio de vários MB; a restauração e o download da cópia de proteção na aba Dados em largura real. Só jsdom, chrome falso e IndexedDB falso.
- **CRM real:** um envio de verdade ao router `zapBackup` (o servidor só foi testado com o mesmo SQL em Postgres embutido e com armazém em memória; o campo `bytea` de vários MB pelo driver HTTP do Neon não foi exercitado), a latência, as horas de compute do Neon e se a Vercel Hobby aceita as ~2,8 MB por requisição na prática.
- **Tamanho real:** os números acima vêm de dados sintéticos; o tamanho das cópias dos atendentes reais não foi medido.
- **Fim de semana e feriado:** as janelas valem todos os dias (não há regra de expediente); se o Chrome estiver aberto no domingo, o CRM recebe uma gravação por janela.
- O `chrome.alarms` do Chrome pode atrasar um alarme (computador em suspensão): a recuperação cobre, mas o horário exato de 11:45 e 17:45 não é garantido.

### 3.24 Lista negra na aba Clientes e "Retirar" na aba Transportes (v0.7.91)

- Aba Clientes: cada cartão tem "Bloquear envios". A escolha abre com "Nunca mais (lista negra)" em primeiro lugar e os prazos de 30, 60 e 90 dias ou até uma data como alternativas; antes de gravar, uma confirmação diz que o contato não recebe campanha, follow-up nem reativação de nenhum atendente. Grava pelo mesmo caminho do "Não enviar mais" (aqui e na equipe/CRM). O cartão bloqueado mostra o selo "Bloqueado: nunca enviar" (ou "Pausado até DD/MM") e o botão vira "Desbloquear", que desfaz aqui e no CRM (se o CRM estiver fora, a mensagem diz o que ficou pendente).
- Filtro "Bloqueados (N)": mostra TODOS os registros de "não enviar mais" vigentes (também quem não aparece como cliente), com prazo, motivo, origem, quando e "Desbloquear".
- Aba Transportes: "Retirar (não é transporte)" em cada item (mesma exclusão do popover; o contato não volta na varredura), o nome completo do WhatsApp e a palavra que fez a detecção em cada item, visão "Retirados (N)" com "Desfazer". Admin e gerente também retiram da base da empresa no CRM (uma chamada, só no clique); os demais recebem o aviso de que só o admin retira lá.

### 3.25 Botão Enviar da prévia de mídia de 12/2026 e "Deseja descartar a seleção?" (v0.7.92)

- **Falha do dono (0.7.91):** campanha com texto + imagem, envio automático ligado: o texto saiu e o anexo parou em `botao_enviar_ausente`. A prévia nova tem barra de edição no topo, legenda no meio e uma faixa de baixo com miniatura, "+", relógio (programar) e o botão verde de enviar.
- **Região da prévia (`localizarPrevia`):** agora sobe os ancestrais (até 10 níveis, nunca além do rodapé normal, da lista de conversas ou do corpo da página) até incluir a faixa do botão Enviar. Sem Enviar reconhecido, devolve ao menos a região que inclui o X e a miniatura.
- **Ícones de enviar:** além do conjunto antigo, aceita pelo nome `send`, `ic-send`, `wds-ic-send-filled`, `send-outlined`... (`ICONE_ENVIAR`, ancorado: `schedule-send`, `send-clock` e `send-later` NÃO casam). Mantidas todas as travas: lista negativa (relógio/programar), microfone fora, 2+ candidatos = não clica, reconferência antes do clique.
- **Diálogo "Deseja descartar a seleção?":** só dentro de `fecharPreviaDeMidia`, logo depois do X da própria extensão, com título e botão "Descartar" conferidos pelo texto exato (seletor em `selectors.ts`). Nunca "Cancelar"; fora desse caminho ninguém mexe no diálogo.
- **Diagnóstico:** o relatório `botao_enviar_ausente` da prévia diz quantos botões viu e o rótulo/ícone/situação de cada um (rótulo só se for palavra de interface; ícones só com forma de nome de interface). O retrato do WhatsApp traz `previaDeMidia` (estrutura anônima; nome dos ícones svg quando têm forma de nome de interface).
- **Testes:** `tests/previa-nova-092.test.ts` (WhatsApp falso com a prévia do print em três apresentações do verde). **Não validado:** o WhatsApp real (a causa exata no real só se prova com o retrato 0.7.92 se falhar de novo).

### 3.26 Trava de campanha só para envios próprios e telefone na Prévia (v0.7.93)

- **Decisão do dono (admin):** o intervalo mínimo de 14 dias entre campanhas agora vale **só para os envios do próprio atendente** (neste computador ou em outro computador seu, `meu === true`). Envios feitos por **outro atendente** (`meu === false`) não bloqueiam mais a Prévia, o Follow-up, a Reativação nem o Executor (`maisRecenteMeuNaEquipe` e `motivoContatoDaEquipe` em `src/shared/equipe.ts`, `src/sidepanel/sincronia-equipe.ts` e `src/shared/filtros.ts`).
- **O que continua protegido:** envios do próprio atendente (14 dias), "Não enviar mais" (opt-out da equipe e local) e trava de agendamento futuro no CRM.
- **Prévia (`Previa.tsx`):** `precisaTelefone` agora também considera contatos marcados com `saiuDoWhatsapp`, para que clientes mais antigos com telefone conhecido não sejam barrados quando Região e Última compra estão vazios (ex.: Reativação 30d+).
- **Testes:** `tests/trava-propria-093.test.ts` e ajustes em `tests/equipe-regras.test.ts`, `tests/equipe-sincronia.test.ts` e `tests/equipe-filtros.test.ts`.

### 3.27 Memória comercial no CRM, rolagem resiliente e 7 categorias na Reativação 30d+ (v0.7.94)

- **Rolagem e varredura resilientes:** `src/content/crm/rolagem.ts` (`MAX_TENTATIVAS_PARADA = 3`) e `src/content/varredura.ts` (espera progressiva até 4 tentativas e verificação explícita de `chegouAoFim`) passam a tolerar carregamento lento da lista virtualizada do WhatsApp Web antes de encerrar.
- **Memória comercial local (`src/shared/memoria-comercial.ts` e `src/sidepanel/memoria-crm.ts`):** `construirMapaMemoriaCrm` consolida datas e histórico comercial entre CRM (`vz.conversas` / `vz.contatos`), última compra e envios de campanha; `trazerDatasDoCrmParaMemoria` hidrata o IndexedDB local durante a varredura (`src/sidepanel/Varredura.tsx`); `extrairMetadadosExportacaoWhatsapp` extrai metadados de data sem armazenar conteúdo de mensagens (LGPD).
- **7 categorias e filtros (`src/shared/filtros.ts` e `src/sidepanel/Previa.tsx`):** contatos sem conversa visível no WhatsApp Web (`!c.temConversa`) mas com data na memória do CRM entram na avaliação de data e ordenação; `classificarCategoriaReativacao` e `resumirCategoriasReativacao` alimentam o resumo de 7 categorias (`[data-resumo-categorias]`); `agendaExcluidos` respeita nome e região (`atendeNomeERegiao`) e as pré-checagens de trava/equipe filtram números avulsos e grupos (`!c.soNumero && !c.pareceGrupo`).
- **Testes:** `tests/memoria-reativacao-094.test.ts`.

### 3.28 Calculadora de frete no topo do painel (v0.7.95)

- **Bloco "Frete" (`src/sidepanel/CalculadoraFrete.tsx`, montado em `App.tsx` logo abaixo do cabeçalho "Vita Zap"):** linha fina recolhida por padrão (lembra aberto/fechado em `localStorage`, só conveniência), visível em qualquer aba. Aberto: campo "Frete do motorista (R$/t)" (aceita vírgula), seletor de prazo (começa no `prazoPadrao` do CRM) e tabela compacta com uma linha por cenário (carga batida, paletizada, descarga pela salina: SEPARADOS, nunca somados) e colunas "por t" + uma por embalagem; com mais de 3 embalagens vira cartões para não rolar na horizontal. Só frete: nenhum preço de produto.
- **Regra pura (`src/shared/frete.ts`):** `fretePorTonelada = (frete do motorista + adicional do cenário) / fator do prazo`; `fretePorEmbalagem = porTonelada x pesoKg / 1000`. Arredonda só na exibição (`formatarBRL`, 2 casas, meio para cima). Os fatores, adicionais e embalagens NÃO estão no código (repositório público): vêm do CRM.
- **Serviço (`src/shared/servico-frete.ts`, `freteObter` no `LeadsCRM`):** único arquivo que escreve `zapFrete.obter`. Só leitura, só por ação do usuário (abrir o painel, abrir o bloco, botão "Atualizar tabela"), com cache de 30 min em `vz.crm.frete` (via `RepositorioLocal`); nenhum timer. Sem login: nenhuma chamada ("Entre no CRM para ver a tabela de frete"). Servidor sem o router ou sem tabela cadastrada: mensagem clara, o resto da extensão não muda; se a consulta falha e há tabela guardada, mostra a última.
- **Depende do CRM (`main`):** router `zapFrete` (`obter`/`salvar`) e a tela "Tabela de frete do Vita Zap" do admin, feitos em paralelo por outro agente. Contrato em `coordenacao/`.
- **Testes:** `tests/frete-regra-095.test.ts`, `tests/frete-servico-095.test.ts`, `tests/frete-painel-095.test.ts`; falso `zapFrete.obter` em `tests/ajuda/crm-falso.ts`; screenshot em `dev/e2e/frete.mjs`.

### 3.29 Avisos de lembrete em pilha e "Desvincular lead" (v0.7.96)

- **Avisos de lembrete vencido (`src/content/crm/avisos-lembrete.ts`):** antes cada aviso era um toast fixo no mesmo ponto da tela e vários ao mesmo tempo ficavam um por cima do outro. Agora são cartões em UM recipiente em coluna (`.pilha-lembretes`), no máximo 3 visíveis + botão "e mais N lembretes" (abre a aba Lembretes do painel). Cada cartão mostra o mesmo texto de antes ("Lembrete de {nome}: hora de retomar a conversa."), com ícone de relógio em SVG (sem emoji), "Abrir conversa" e fechar. O mesmo lembrete nunca aparece duas vezes; depois de fechado só volta em um disparo novo (`disparadoEm`, enviado pelo service worker em `vitaZap:lembreteDisparado`). Os avisos comuns (`mostrarAviso`) também empilham (recipiente `.toasts`, máximo 3).
- **Desvincular lead (`src/shared/desvincular.ts`, `ServicoCrm.desvincularLead`, botão discreto na faixa do lead):** pede confirmação ("Desvincular este contato do lead X? O lead continua no CRM; só deixa de ficar ligado a esta conversa."). Tira de `vz.crm.vinculos` todas as chaves do contato que apontam para aquele lead (id interno, telefone, nome e nomes antigos/aliases; as de outros contatos ficam) e grava a recusa em `vz.crm.desvinculos` (chave do contato -> leads). Com a recusa, o telefone achando o mesmo lead de novo não vincula sozinho nem sugere "Lead encontrado. Vincular?"; outros leads continuam podendo ser sugeridos; vincular de novo por clique apaga a recusa. A faixa volta a "Vincular a um lead" / "Criar lead".
- **Carteira do CRM:** o servidor (`zapCarteira.sincronizar`) já aceita `taskId: null` ("desfaz o vínculo; o lead não é apagado"). A extensão só o envia quando a foto confirmada tinha lead, o contato não tem mais E há recusa gravada pelo usuário (`foiDesvinculado` em `carteira-remoto.ts`): um vínculo que sumiu por outro motivo nunca apaga o que o CRM tem. Sem mudança no servidor.
- **Telefone:** o telefone que só veio do lead (origem `lead`) sai do contato junto (a conversa não o confirmou); telefone digitado, lido do WhatsApp ou de antes da 0.7.80 fica. O alinhamento de etiquetas da 0.7.90 só atua em contato com lead vinculado, então nada é recolocado; as etiquetas que já estavam no contato ficam como estão.
- **Testes:** `tests/avisos-lembrete-096.test.ts`, `tests/desvincular-lead-096.test.ts`, `tests/desvincular-faixa-096.test.ts`.

### 3.30 Visual, menos leitura e ajuda para vender (v0.7.97)

Nada foi retirado nem escondido (só textos longos foram recolhidos) e nada envia sozinho.

- **Acabamento.** Margem lateral de volta nos cartões de Clientes, Em negociação e Funil. Aviso de CRM fora em uma frase (sem repetição nem ponto
  duplo). Textos de backup dizem a mesma coisa: automático no CRM (com login), arquivo é opcional; anotações da extensão vão no backup só para
  recuperação. Emojis da interface trocados por ícones desenhados (rotinas salvas com emoji são convertidas sozinhas). O exemplo de mensagem ao
  cliente em `followup-estilo.ts` mantém o emoji: é conteúdo de mensagem.
- **Menos leitura.** Explicações longas em "Como funciona" (Dados, Varredura, Follow-up, Automáticos). Aba Dados com a conta do CRM no topo e um
  índice. Cartão de cliente compacto (com telefone quando há). Busca igual em Clientes, Funil e Transportes. As abas do WhatsApp agora são
  **"Cliente esperando você"** e **"Esperando o cliente"**; na Triagem o grupo diz a regra (até 7 dias).
- **Frete na conversa.** No bloco Frete: **Colar na conversa** (preenche o campo da conversa aberta; você confere e aperta Enter) e **Copiar**. Vai só o
  frete para o cliente, com o prazo, cenários separados e a embalagem escolhida. Se a caixa já tem rascunho, a extensão pergunta antes de substituir.
- **Lembrar de novo.** Ao marcar Orçamento ou Fechado (painel do cliente e aba Funil): 3, 30, 45 ou 60 dias.
- **Lembretes.** "Adiar" abre as opções (amanhã 9h, 3 dias, 1 semana, 30, 45, 60) e Concluir/Adiar têm **Desfazer** (no painel e no sino do WhatsApp).
- **Um por um.** Vencidos e Hoje ganharam **Abrir próximo**: cada clique abre uma conversa e cola o rascunho. Nada é enviado nem concluído sozinho.

Testes: `tests/ux-097-*.test.ts`.
