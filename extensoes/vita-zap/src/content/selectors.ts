// TODOS os seletores do WhatsApp Web ficam aqui. Quando o WhatsApp mudar o HTML, só este
// arquivo muda.
//
// ⚠️ NÃO VALIDADOS contra o WhatsApp Web real: foram escritos sem acesso a ele, a partir de
// atributos que historicamente são estáveis. Rode o checklist manual do README antes da
// primeira campanha e a cada atualização do WhatsApp Web.
//
// Preferência, nesta ordem: id fixo (#pane-side, #main) > role/aria-label > data-* > classe.
// Classes geradas (ex.: "_ak8l") NUNCA — mudam a cada versão.
//
// Cada entrada é uma lista de alternativas, tentadas em ordem. Se nenhuma bater, a operação
// para com erro 'seletor' (falha fechada) — nunca "tenta outra coisa".
//
// PROIBIDO aqui: seletor do botão de enviar. Os (poucos) seletores do envio automático opcional
// ficam isolados em envio-humano.ts (teste em tests/envio-isolado.test.ts).

export const SELETORES = {
  /** Coluna da esquerda inteira (cabeçalho + busca + lista ou resultados da busca). */
  colunaEsquerda: ['#side'],

  /** Lista de conversas dentro da coluna da esquerda. */
  painelLateral: ['#pane-side', '[aria-label="Lista de conversas"]', '[aria-label="Chat list"]'],

  /** Uma linha da lista de conversas (ou de resultados da busca). */
  linhaConversa: ['[role="listitem"]', '[role="row"]'],

  /** 0.7.90: a linha da prévia da mensagem (✓✓, texto, emojis, contador) dentro da linha; a faixa dos selos é medida pela borda de baixo dela. */
  previaDaLinha: ['[data-testid="cell-frame-secondary"]'],

  /** 0.7.90: o cartão de uma linha do WhatsApp real (nome em cima, prévia embaixo). Se existe e a prévia ainda não foi desenhada, a linha não tem medida confiável. */
  cartaoDaLinha: ['[data-testid="cell-frame-container"]'],

  /** Nome da conversa dentro da linha: o primeiro span com title. */
  tituloLinha: ['span[dir="auto"][title]', 'span[title]'],

  /** Ícones que só aparecem em grupo / comunidade / lista de transmissão (foto padrão). */
  iconeGrupo: ['[data-icon="default-group"]', '[data-icon="default-community"]', '[data-icon="default-broadcast"]'],

  /** Qualquer ícone (SVG ou data-icon): o texto dentro dele é nome de ícone, nunca prévia de mensagem (0.7.81). */
  elementoDeIcone: ['svg', '[data-icon]'],

  /** Caixa de busca da lista de conversas (input novo ou contenteditable antigo). */
  caixaBusca: [
    // DOM real (out/2026): o aria-label some (fica "") quando há texto na busca, e é assim que a lista fica depois da
    // varredura ou de abrir um contato pela busca. Só o data-tab="3" e o role continuam: por isso vêm PRIMEIRO.
    '#side input[role="textbox"][data-tab="3"]',
    '#side input[data-tab="3"]',
    '#side div[contenteditable="true"][data-tab="3"]',
    'input[role="textbox"][aria-label*="esquisar"]',
    'input[aria-label*="esquisar"]',
    'div[contenteditable="true"][role="textbox"][aria-label*="esquisar"]',
    'div[contenteditable="true"][data-tab="3"]',
    'input[role="textbox"][aria-label*="earch"]',
    // Variações vistas em contas diferentes (22/10/2026): rótulo só no placeholder, idioma inglês,
    // ou campo sem aria-label. Por último, qualquer campo de texto no topo da coluna de conversas.
    'input[placeholder*="esquisar"]',
    'input[placeholder*="earch"]',
    'input[aria-label*="earch"]',
    'input[aria-label*="uscar"]',
    'div[contenteditable="true"][aria-label*="earch"]',
    '#side input[type="text"]',
    '#side div[contenteditable="true"][role="textbox"]',
  ],

  /** Painel da conversa aberta. */
  painelConversa: ['#main'],

  /** Nome no cabeçalho da conversa aberta. */
  tituloCabecalho: [
    '#main header span[data-testid="conversation-info-header-chat-title"]',
    '#main header span[dir="auto"][title]',
    '#main header span[dir="auto"]',
  ],

  /**
   * Botão que abre "Dados do contato" (WhatsApp de 12/2026): um <button> transparente POR CIMA do nome e da foto. Clicar no nome não abre nada,
   * porque o clique de verdade cai nesse botão (retrato real do dono, 07/12/2026).
   */
  botaoDadosContato: ['#main header [data-testid="conversation-info-header-button"]'],

  /** Caixa de digitação da conversa aberta (rodapé). */
  caixaMensagem: [
    '#main footer div[contenteditable="true"][role="textbox"]',
    '#main footer div[contenteditable="true"][data-tab="10"]',
    '#main footer div[contenteditable="true"]',
  ],

  /**
   * Mensagens da conversa aberta. O data-id tem a forma "<true|false>_<jid>_<id>":
   * true = enviada por você; o jid termina em @c.us/@lid (individual), @g.us (grupo) ou
   * @broadcast (transmissão).
   */
  mensagem: ['#main [data-id]'],

  /** Texto de uma mensagem. */
  textoMensagem: ['span.selectable-text', '.copyable-text span[dir]'],

  /**
   * Elemento com o NOME DO AUTOR dentro de uma mensagem recebida. Só aparece em grupo (em conversa
   * individual o autor é óbvio). Presença = sinal de grupo.
   */
  autorMensagem: ['[data-testid="author"]', '[data-testid="msg-author"]', '[data-testid="author-name"]'],

  /** Mensagem minha pela classe estável do WhatsApp (message-out); as recebidas são message-in. */
  mensagemMinhaClasse: ['.message-out'],

  /** "Cauda" do balão da PRIMEIRA mensagem enviada de um bloco (WhatsApp de 12/2026, retrato real). A recebida tem "tail-in". */
  caudaMinhaMensagem: ['[data-icon="tail-out"]', '[data-testid="tail-out"]'],

  /** Mensagem recebida pela classe do WhatsApp (message-in). Contas novas não têm: há outros sinais. */
  mensagemRecebidaClasse: ['.message-in'],

  /** Mensagem citada (resposta a outra mensagem). O nome de autor DENTRO dela existe também em conversa individual
   *  (mostra quem escreveu o original); visto no WhatsApp real em 10/11/2026. */
  citacao: ['[data-testid="quoted-message"]', '[role="button"][aria-label="Mensagem citada"]', '[role="button"][aria-label="Quoted message"]'],

  /** Cadeado do aviso de criptografia (mensagem do sistema, não do contato). */
  iconeCadeado: ['[data-icon*="lock"]'],

  /** Botão "Itálico" da barra de formatação nativa (só para achar a barra e deslocá-la). */
  botaoItalico: ['[aria-label^="Itálico"]', '[aria-label^="Italic"]', '[title^="Itálico"]', '[title^="Italic"]'],

  /** Janela/aviso aberto sobre a conversa (erro, confirmação, "não foi possível...") */
  /** Mídia dentro de uma bolha de mensagem (miniatura, vídeo, ícone de documento/PDF): o anexo apareceu na conversa (0.7.65). */
  midiaEmMensagem: ['img', 'video', 'canvas', '[data-icon*="doc" i]', '[data-icon*="pdf" i]', '[data-icon*="file" i]'],

  /** Diálogo de confirmação "Deseja descartar a seleção?" que o X da prévia de mídia abre (12/2026, 0.7.92). Só se mexe nele logo depois do X da própria extensão. */
  dialogoDescartar: ['[role="dialog"]', '[role="alertdialog"]', '[data-animate-modal-popup="true"]', '[data-testid="popup-contents"]'],

  avisoWhatsApp: ['[role="alertdialog"]', '[role="dialog"]', '[data-animate-modal-popup="true"]', '[role="alert"]', '[data-testid="popup-contents"]'],

  // ── CRM (barra de abas, lembretes, notas, respostas rápidas) ─────────────────

  /**
   * Ícones de status (entrega/leitura/relógio) que a linha da lista mostra SÓ quando a última
   * mensagem foi minha. Qualquer um que exista na linha conta como "última mensagem é minha".
   */
  iconeMinhaMensagem: [
    '[data-icon="msg-check"]',
    '[data-icon="msg-dblcheck"]',
    '[data-icon="msg-dblcheck-ack"]',
    '[data-icon="msg-time"]',
    '[data-icon="status-check"]',
    '[data-icon="status-dblcheck"]',
    '[data-icon="status-time"]',
    '[data-icon*="check"]',
  ],

  /**
   * Ícone de MENSAGEM APAGADA na prévia da linha (círculo com barra: "Mensagem apagada"), 0.7.67. NÃO diz quem apagou: só impede que a
   * prévia vire "o cliente falou por último". NÃO VALIDADO no WhatsApp real (nomes de ícone prováveis; o texto da prévia é o sinal principal).
   */
  iconeMensagemApagada: ['[data-icon*="recalled"]', '[data-icon*="deleted"]', '[data-icon="status-ban"]', '[data-icon="msg-ban"]'],

  /** Selo de "não lida" da linha (o número dentro dele é a quantidade). */
  seloNaoLida: ['span[aria-label*="não lida"]', 'span[aria-label*="nao lida"]', 'span[aria-label*="unread"]'],

  /** Linha-atalho "Arquivadas" no topo da lista: não é uma conversa. */
  linhaArquivadas: ['[data-icon="archived"]', '[data-icon="archive"]', '[data-icon="archived-chat"]'],

  /** Algum elemento da linha com o id da conversa (ex.: 5584999990000@c.us, ...@g.us), se o WhatsApp expuser. */
  idDaLinha: ['[data-id*="@"]'],

  /** Textos do cabeçalho da coluna esquerda (para saber se a visão "Arquivadas" está aberta). */
  cabecalhoColunaEsquerda: ['#side header', '#side [role="heading"]'],

  /** Cabeçalho da conversa aberta (onde entram os botões Lembrete e Cliente). */
  cabecalhoConversa: ['#main header'],

  /** Painel "Dados do contato" (à direita), quando aberto: pode mostrar o telefone do contato. */
  painelDadosContato: [
    '[data-testid="contact-info-drawer"]',
    'section[aria-label*="Dados do contato"]',
    'section[aria-label*="Contact info"]',
    // O painel lateral direito também aparece como div/aside com rótulo (WhatsApp de 10/2026 varia por conta).
    'div[aria-label*="Dados do contato"]',
    'div[aria-label*="Contact info"]',
    'aside[aria-label*="Dados do contato"]',
    '[data-testid="chat-info-drawer"]',
    '#app [role="complementary"]',
  ],

  /** Botão de fechar (X) do painel lateral "Dados do contato". Procurado DENTRO do painel. */
  botaoFecharPainel: [
    'button[aria-label="Fechar"]',
    'button[aria-label="Close"]',
    '[role="button"][aria-label="Fechar"]',
    '[role="button"][aria-label="Close"]',
    '[data-icon="x"]',
    '[data-icon="x-alt"]',
    '[data-icon="close"]',
  ],

  /** Rodapé da conversa aberta (a caixa de digitação mora aqui). */
  rodapeConversa: ['#main footer'],

  /** Contêiner raiz do WhatsApp Web: a barra superior diminui a altura dele para caber acima. Se falhar, a barra flutua. */
  raizApp: ['#app'],

  /** Botão do microfone na caixa de digitação: nossos ícones entram à esquerda dele. */
  microfone: ['#main footer [data-icon="ptt"]', '#main footer button[aria-label*="Mensagem de voz"]', '#main footer button[aria-label*="Voice message"]'],

  /** Indica o tema escuro do WhatsApp (classe "dark" no body/html). */
  temaEscuro: ['body.dark', 'html.dark', '.dark #app', '[data-theme="dark"]'],
} as const;

export type ChaveSeletor = keyof typeof SELETORES;

/**
 * Ícones por nome: desde 10/2026 o WhatsApp Web desenha os ícones como <svg><title>nome</title>
 * (ex.: "wds-ic-read", "ic-push-pin") sem `data-icon`. O CSS não casa texto, então estas chaves
 * também são procuradas pelo <title> do svg. Visto no WhatsApp real em 22/10/2026: "wds-ic-read".
 */
export const TITULOS_ICONE: Partial<Record<ChaveSeletor, RegExp>> = {
  iconeMinhaMensagem: /^(wds-)?(ic-)?(msg-|status-)?(read|delivered|sent|check|dblcheck|double-check|pending|time|clock)\b/i,
  iconeMensagemApagada: /^(wds-)?(ic-)?(msg-|status-)?(recalled|deleted|ban|block)\b/i,
  iconeGrupo: /^(wds-)?(ic-)?default-(group|community|broadcast)\b/i,
  linhaArquivadas: /^(wds-)?(ic-)?archived?(-chat)?\b/i,
  microfone: /^(wds-)?(ic-)?(ptt|mic|keyboard-voice)\b/i,
  botaoFecharPainel: /^(wds-)?(ic-)?(x|x-alt|close|clear)$/i,
};

/** Título do diálogo e rótulo do botão de "descartar a seleção" (já sem acento e em minúsculas). Só estes textos exatos. */
export const TITULO_DIALOGO_DESCARTAR = /^(deseja )?descartar (a )?(selecao|selecoes|midia)\??$|^discard (the )?(selection|media)\??$/;
export const ROTULOS_DESCARTAR = new Set(['descartar', 'discard']);

function svgPorTitulo(raiz: ParentNode, chave: ChaveSeletor): HTMLElement | null {
  const rx = TITULOS_ICONE[chave];
  if (!rx) return null;
  for (const t of raiz.querySelectorAll('svg > title')) {
    if (rx.test((t.textContent ?? '').trim())) return t.parentElement?.parentElement ?? null;
  }
  return null;
}

/** Primeiro elemento que bate com alguma alternativa, ou null. */
export function encontrar(raiz: ParentNode, chave: ChaveSeletor): HTMLElement | null {
  for (const s of SELETORES[chave]) {
    const el = raiz.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return svgPorTitulo(raiz, chave);
}

/** O próprio elemento, ou algum ancestral, bate com alguma alternativa da chave. */
export function dentroDe(el: Element, chave: ChaveSeletor): boolean {
  return SELETORES[chave].some((s) => el.closest(s) !== null);
}

/** Verdadeiro se QUALQUER alternativa bate com algum elemento. */
export function existeAlgum(raiz: ParentNode, chave: ChaveSeletor): boolean {
  return SELETORES[chave].some((s) => raiz.querySelector(s) != null) || svgPorTitulo(raiz, chave) != null;
}

/** Todos os elementos de TODAS as alternativas (sem repetir). */
export function encontrarTodosAlternativas(raiz: ParentNode, chave: ChaveSeletor): HTMLElement[] {
  return [...new Set(SELETORES[chave].flatMap((s) => [...raiz.querySelectorAll<HTMLElement>(s)]))];
}

/** Todos os elementos da primeira alternativa que tiver algum resultado. */
export function encontrarTodos(raiz: ParentNode, chave: ChaveSeletor): HTMLElement[] {
  for (const s of SELETORES[chave]) {
    const els = raiz.querySelectorAll<HTMLElement>(s);
    if (els.length > 0) return [...els];
  }
  return [];
}

/** Rótulos de seção nos resultados da busca a partir dos quais NÃO há conversa existente. */
export const SECOES_SEM_CONVERSA = [
  'contatos',
  'contacts',
  'outros contatos',
  'other contacts',
  'mensagens',
  'messages',
  'nao esta nos seus contatos',
  'not in your contacts',
];
