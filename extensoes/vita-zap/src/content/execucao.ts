// Modo "uma tecla": abre a conversa, cola o texto e PARA. Quem envia é o usuário (Enter), a menos que o
// ENVIO AUTOMÁTICO opcional esteja ligado no painel (desligado por padrão): aí, depois de uma janela de
// conferência de 2 a 4 s, o clique é feito por envio-humano.ts, sempre depois de reconferir conversa,
// texto e caixa, e só vale como enviado se o detector vir a mensagem sair.
//
// Este arquivo não clica nem usa teclado: o único clique no botão Enviar mora em envio-humano.ts.
// tests/envio-isolado.test.ts falha se aparecer outro lugar.

import type { LinhaBruta } from '../shared/contatos';
import { lerCarimbo } from '../shared/followup';
import type { EventoConteudo, MensagemLida, RespostaConteudo } from '../shared/mensagens';
import { normalizarTexto } from '../shared/nomes';
import { telefoneDoJid, telefoneDoNomeExibido } from '../shared/telefone';
import { normalizarParaComparar } from '../shared/texto';
import { abrirLinhaDaLista } from './abrir-conversa';
import { aleatorioEntre, colarArquivoComClipboard, colarComClipboard, colarDiretoNoParagrafo, escreverNoCampo, esperar, esperarAte, limparCampo, limparMarcas, textoComEmoji, textoDoCampoComEmoji } from './dom';
import { lerConversasVisiveis } from './extrair';
import { buscar, exigir, linhasDaLista } from './lista';
import { dentroDe, encontrar, encontrarTodos, encontrarTodosAlternativas, existeAlgum, SELETORES } from './selectors';
import { agendarEnvioHumano, enviarHumano, fecharPreviaDeMidia, legendaDaPrevia, localizarPrevia, PRAZO_CONFIRMACAO_MS, previaMostraArquivo, type ArquivoDaPrevia } from './envio-humano';
import { base64ParaBytes, type ArquivoParaColar } from '../shared/anexos';
import { mesmaConversa, mesmoNome } from '../shared/abrir-por-telefone';
import { lerResultadosDaBusca } from './extrair';

export type TipoConversa = 'individual' | 'grupo' | 'desconhecido';

const JID_GRUPO = /@g\.us$|@broadcast$|@newsletter$/;
const JID_INDIVIDUAL = /@c\.us$|@lid$|@s\.whatsapp\.net$/;
const TITULO_COM_PALAVRA_DE_GRUPO = /\b(grupo|group|comunidade|community|canal|channel)\b/i;
const SUBTITULO_DE_GRUPO = /\b(participantes?|participants?|membros?|members?)\b|dados do grupo|group info|informa[cç][oõ]es do grupo/i;
const SUBTITULO_DE_PRESENCA = /visto|last seen|online|digitando|typing|gravando|recording|hoje|today|ontem|yesterday|dispon[ií]vel|available/i;

/** A mensagem é MINHA? Sinais positivos: data-id "true_", classe message-out ou ícone de status (✓/✓✓/relógio). */
/** Rótulo do ícone de status que SÓ mensagem enviada tem (WhatsApp de 12/2026, retrato real: `span[aria-label=" Lida "]`). */
const PADRAO_STATUS_ENVIADA = /^(lida|entregue|enviada|pendente|read|delivered|sent|pending)$/i;

function temRotuloDeStatus(el: HTMLElement): boolean {
  for (const s of el.querySelectorAll<HTMLElement>('[aria-label]')) {
    if (dentroDe(s, 'citacao')) continue; // a citação dentro da mensagem não diz quem mandou ESTA
    if (PADRAO_STATUS_ENVIADA.test(limparMarcas(s.getAttribute('aria-label') ?? '').trim())) return true;
  }
  return false;
}

export function mensagemEhMinha(el: HTMLElement): boolean {
  if ((el.getAttribute('data-id') ?? '').startsWith('true_')) return true;
  if (dentroDe(el, 'mensagemMinhaClasse') || existeAlgum(el, 'mensagemMinhaClasse')) return true;
  if (existeAlgum(el, 'caudaMinhaMensagem')) return true;
  if (temRotuloDeStatus(el)) return true;
  return existeAlgum(el, 'iconeMinhaMensagem');
}

const PADRAO_MENSAGEM_SISTEMA = /criptografia|end-to-end|servi[cç]o seguro da meta|as mensagens e liga[cç][oõ]es s[aã]o protegidas|messages and calls are end-to-end encrypted/i;

/** Aviso de sistema do WhatsApp (criptografia, aviso da Meta). Não é mensagem enviada nem recebida de contato. */
export function ehMensagemDoSistema(el: HTMLElement): boolean {
  if (existeAlgum(el, 'iconeCadeado')) return true;
  const texto = el.textContent ?? '';
  return PADRAO_MENSAGEM_SISTEMA.test(texto);
}


/** Autor lido do data-pre-plain-text ("[10:30, 26/10/2026] Ana Cliente: "), ou null. */
function autorDaMensagem(el: HTMLElement): string | null {
  const dono = el.hasAttribute('data-pre-plain-text') ? el : el.querySelector<HTMLElement>('[data-pre-plain-text]');
  const m = /^\s*\[[^\]]*\]\s*(.*?)\s*:\s*$/s.exec(dono?.getAttribute('data-pre-plain-text') ?? '');
  const autor = m ? limparMarcas(m[1]) : '';
  return autor === '' ? null : autor;
}

/** Textos folha do cabeçalho que não são o título: o subtítulo ("online", "Ana, Pedro, você"...). */
function subtituloDoCabecalho(cabecalho: HTMLElement, titulo: HTMLElement | null): string {
  const partes: string[] = [];
  for (const f of cabecalho.querySelectorAll<HTMLElement>('*')) {
    if (f.children.length > 0 || (titulo && (titulo.contains(f) || f.contains(titulo)))) continue;
    const t = limparMarcas(f.textContent ?? '');
    if (t) partes.push(t);
  }
  return partes.join(' | ');
}

/** Primeiro sinal de GRUPO no cabeçalho ou nas mensagens, ou null. */
function sinalDeGrupo(raiz: ParentNode, mensagens: HTMLElement[]): string | null {
  const cabecalho = encontrar(raiz, 'cabecalhoConversa');
  if (cabecalho) {
    if (existeAlgum(cabecalho, 'iconeGrupo')) return 'ícone de grupo/comunidade no cabeçalho';
    const sub = subtituloDoCabecalho(cabecalho, encontrar(raiz, 'tituloCabecalho'));
    if (SUBTITULO_DE_GRUPO.test(sub)) return 'subtítulo do cabeçalho fala em grupo/participantes';
    const nomes = sub.split(/[,|]/).map((x) => x.trim()).filter(Boolean);
    if (sub.includes(',') && nomes.length >= 2 && !SUBTITULO_DE_PRESENCA.test(sub)) return 'subtítulo do cabeçalho é uma lista de nomes';
  }
  // Nome de autor dentro de uma CITAÇÃO não conta: resposta a uma mensagem mostra o autor original até em conversa
  // individual (falso "grupo" no WhatsApp real, 10/11/2026). Fora da citação continua sendo sinal de grupo.
  const autorForaDeCitacao = mensagens.some((m) => encontrarTodosAlternativas(m, 'autorMensagem').some((a) => !dentroDe(a, 'citacao')));
  if (autorForaDeCitacao) return 'mensagem com nome de autor (só existe em grupo)';
  return null;
}

/**
 * Classifica a conversa aberta. `individual` exige SINAL POSITIVO; na dúvida é `desconhecido` (não cola).
 *
 * 1. data-id com JID ("true_5584...@c.us_ABC"): @g.us/@broadcast/@newsletter = grupo; @c.us/@lid = individual.
 *    Qualquer sinal de grupo (ícone, subtítulo, autor dentro da mensagem) vence, mesmo com JID individual.
 * 2. Sem JID (WhatsApp de 10/2026 usa hashes): individual só se NÃO há sinal de grupo E (os autores das
 *    mensagens recebidas, lidos do data-pre-plain-text, são só o título da conversa, OU só há mensagens minhas).
 *    Mais de um autor, autor diferente do título ou mensagem recebida sem autor legível → grupo/desconhecido.
 */
export function classificarConversa(
  dataIds: string[],
  raiz: ParentNode = document,
  titulo?: string | null,
  /** Envio automático: recebida sem autor legível → desconhecido; autor tem de ser o título (só truncamento "…"). */
  estrito = false,
  /** Conversa aberta sem histórico prévio (ex.: contato da agenda sem mensagens anteriores). */
  aceitaSemMensagens = false,
): TipoConversa {
  let individual = false;
  let teveJid = false;
  for (const id of dataIds) {
    const m = /^(?:true|false)_([^_]+)_/.exec(id);
    if (!m) continue;
    teveJid = true;
    if (JID_GRUPO.test(m[1])) return 'grupo';
    if (JID_INDIVIDUAL.test(m[1])) individual = true;
  }
  const mensagens = encontrarTodos(raiz, 'mensagem').filter((m) => !ehMensagemDoSistema(m));
  if (sinalDeGrupo(raiz, mensagens)) return 'grupo';
  if (teveJid) return individual ? 'individual' : 'desconhecido';

  // Sem JID: precisa de sinal positivo.
  const tituloEl = encontrar(raiz, 'tituloCabecalho');
  const tituloLido = limparMarcas(titulo ?? tituloEl?.getAttribute('title') ?? tituloEl?.textContent ?? '');
  if (tituloLido === '' || TITULO_COM_PALAVRA_DE_GRUPO.test(tituloLido)) return 'desconhecido';
  if (mensagens.length === 0) {
    if (aceitaSemMensagens && tituloLido !== '' && !TITULO_COM_PALAVRA_DE_GRUPO.test(tituloLido)) return 'individual';
    return 'desconhecido';
  }

  // Mensagens recebidas do contato (exclui as minhas e avisos do sistema que não têm .message-in nem autor)
  const recebidas = mensagens.filter((m) => {
    if (mensagemEhMinha(m)) return false;
    return dentroDe(m, 'mensagemRecebidaClasse') || existeAlgum(m, 'mensagemRecebidaClasse') || autorDaMensagem(m) !== null;
  });

  if (recebidas.length === 0) {
    if (mensagens.some((m) => mensagemEhMinha(m)) || aceitaSemMensagens) return 'individual';
    return 'desconhecido';
  }

  const autores = new Set<string>();
  let semAutor = 0;
  for (const r of recebidas) {
    const a = autorDaMensagem(r);
    if (a !== null) autores.add(normalizarTexto(a));
    else semAutor++;
  }
  if (autores.size > 1) return 'grupo';
  // Envio automático (0.7.28, revisão da 0.7.26): recebida sem autor legível volta a ser dúvida.
  if (estrito && semAutor > 0) return 'desconhecido';
  if (autores.size === 1) return autorBateComTitulo(Array.from(autores)[0], tituloLido, estrito) ? 'individual' : 'grupo';
  return 'desconhecido';
}

const SEM_RETICENCIAS = /\.{2,}|…/g;
const MIN_PREFIXO = 5;

function semEmojis(s: string): string {
  return s.replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();
}

/**
 * Autor da mensagem recebida (já normalizado) x título da conversa. Igualdade exata depois de normalizar; título ou
 * autor cortado com "…" aceita prefixo de pelo menos 5 letras.
 */
export function autorBateComTitulo(autorNormalizado: string, tituloLido: string, estrito: boolean): boolean {
  const autorCru = autorNormalizado.replace(SEM_RETICENCIAS, '').trim();
  const titCru = normalizarTexto(tituloLido).replace(SEM_RETICENCIAS, '').trim();
  if (autorCru === '' || titCru === '') return false;
  if (autorCru === titCru) return true;

  const autor = semEmojis(autorCru);
  const tit = semEmojis(titCru);
  if (autor !== '' && tit !== '' && autor === tit) return true;
  const tituloCortado = SEM_RETICENCIAS.test(tituloLido);
  SEM_RETICENCIAS.lastIndex = 0;
  const minPref = estrito ? MIN_PREFIXO : 2;
  if (tituloCortado && tit.length >= minPref && autor.startsWith(tit)) return true;

  // Título CRM com delimitador (' - Empresa') ou sufixo de cliente (' Cliente Cidade UF')
  // Ex: "Ismael Roberto - AGROPECUÁRIA PRADAL" (autor "Ismael Roberto")
  // Ex: "Agro Comercial Penteado Cliente Imbituva PR" (autor "Agro Comercial Penteado")
  // Ex: "Robson Cliente Itabela Ba" (autor "Robson")
  if (tit.startsWith(autor)) {
    const resto = tit.slice(autor.length).trim();
    if (/^[-–—|/(]|\bcliente\b|\blead\b/i.test(resto)) return true;
    if (/^\s+[a-z]/i.test(tit.slice(autor.length)) && !/\b(e|&|equipe|grupo)\b/i.test(tit)) {
      return true;
    }
  }

  // Título com estabelecimento e nome do contato no final (ex.: "Padaria do Carlos" com autor "Carlos")
  if (tit.endsWith(autor)) {
    const prefixo = tit.slice(0, -autor.length).trim();
    if (/\b(do|da|de|dos|das|comercial|supermercado|padaria|mercado|farmacia|posto|loja|drogaria|mercearia)\b/i.test(prefixo)) {
      return true;
    }
  }

  // Correspondência por dígitos de telefone (ex: "+55 84 9999-9999" vs "8499999999")
  const digitosAutor = autor.replace(/\D/g, '');
  const digitosTit = tit.replace(/\D/g, '');
  if (digitosAutor.length >= 8 && digitosTit.length >= 8 && (digitosAutor.endsWith(digitosTit.slice(-8)) || digitosTit.endsWith(digitosAutor.slice(-8)))) {
    return true;
  }

  if (estrito) return false;
  const autorCortado = /\.{2,}|…/.test(autorNormalizado);
  return autorCortado && autor.length >= MIN_PREFIXO && tit.startsWith(autor);
}

export function tituloAberto(): string | null {
  const comTitle = document.querySelector<HTMLElement>('#main header span[dir="auto"][title]');
  if (comTitle && comTitle.getAttribute('title')) {
    const t = limparMarcas(comTitle.getAttribute('title')!);
    if (t !== '') return t;
  }
  const el = encontrar(document, 'tituloCabecalho');
  if (!el) return null;
  return limparMarcas(el.getAttribute('title') || el.textContent || '');
}

function idsDasMensagens(): string[] {
  return encontrarTodos(document, 'mensagem')
    .filter((el) => !ehMensagemDoSistema(el))
    .map((el) => el.getAttribute('data-id') ?? '')
    .filter(Boolean);
}

function erro(codigo: Extract<RespostaConteudo, { ok: false }>['codigo'], mensagem: string): RespostaConteudo {
  return { ok: false, codigo, erro: mensagem };
}

// ── Detecção e observação do envio ───────────────────────────────────────────

/**
 * Procura, na conversa aberta, uma mensagem que seja NOSSO envio: id novo (fora da foto `antes`, e não vazio)
 * + sinal de mensagem minha (ícone de status, message-out ou data-id true_) + texto igual ao colado.
 * Mensagem recebida nunca conta, nem com o mesmo texto.
 */
export function acharMensagemEnviada(textoColado: string, antes: ReadonlySet<string>): string | null {
  const alvo = normalizarParaComparar(textoColado);
  for (const el of encontrarTodos(document, 'mensagem')) {
    const id = el.getAttribute('data-id') ?? '';
    if (id === '' || antes.has(id)) continue;
    if (!mensagemEhMinha(el)) continue;
    const textoEl = encontrar(el, 'textoMensagem');
    const texto = limparMarcas(textoEl ? textoComEmoji(textoEl) : '');
    if (normalizarParaComparar(texto) === alvo) return texto;
  }
  return null;
}

interface Observacao {
  observador: MutationObserver;
  timer: ReturnType<typeof setTimeout> | null;
  limite: ReturnType<typeof setTimeout>;
}

let observacao: Observacao | null = null;
let cancelarEnvioAuto: (() => void) | null = null;
let batimentoEm = 0;
export const LIMITE_OBSERVACAO_MS = 30 * 60 * 1000;
/** Sem batimento do painel por este tempo, o content script não clica mais (painel fechado/travado). */
export const PRAZO_BATIMENTO_MS = 45_000;

/** O painel avisa que está vivo. Chamado a cada pedido do painel e a cada `batimento`. */
export function registrarBatimento(agora: number = Date.now()): void {
  batimentoEm = agora;
}

function painelVivo(): boolean {
  return Date.now() - batimentoEm <= PRAZO_BATIMENTO_MS;
}

export function pararObservacao(): void {
  if (cancelarEnvioAuto) {
    cancelarEnvioAuto();
    cancelarEnvioAuto = null;
  }
  if (!observacao) return;
  observacao.observador.disconnect();
  if (observacao.timer) clearTimeout(observacao.timer);
  clearTimeout(observacao.limite);
  observacao = null;
}

/** Detecta "a mensagem saiu" (ver acharMensagemEnviada) com a caixa vazia, na conversa de `nome`. */
function detectarEnvio(nome: string, textoColado: string, antes: ReadonlySet<string>): string | null {
  if (tituloAberto() !== nome) return null; // usuário está em outra conversa
  const caixa = encontrar(document, 'caixaMensagem');
  if (caixa && textoDoCampoComEmoji(caixa).trim() !== '') return null;
  return acharMensagemEnviada(textoColado, antes);
}

function observarEnvio(nome: string, textoColado: string, antes: ReadonlySet<string>, aoDetectar: (texto: string) => void, aoExpirar: () => void): void {
  pararObservacao();
  const verificar = (): void => {
    if (!observacao) return;
    observacao.timer = null;
    const texto = detectarEnvio(nome, textoColado, antes);
    if (texto === null) return;
    aoDetectar(texto);
  };
  const observador = new MutationObserver(() => {
    if (observacao && !observacao.timer) observacao.timer = setTimeout(verificar, 400);
  });
  const expirar = (): void => {
    if (!observacao) return;
    pararObservacao();
    aoExpirar(); // não desiste em silêncio: o painel precisa saber
  };
  observacao = { observador, timer: null, limite: setTimeout(expirar, LIMITE_OBSERVACAO_MS) };
  observador.observe(document.body, { childList: true, subtree: true });
}

/** Observador genérico (anexos): `condicao` verdadeira → `aoDetectar`; sem isso em `limiteMs` → `aoExpirar`. Substitui qualquer observação anterior. */
function observarCondicao(condicao: () => boolean, aoDetectar: () => void, aoExpirar: () => void, limiteMs: number): void {
  pararObservacao();
  const verificar = (): void => {
    if (!observacao) return;
    observacao.timer = null;
    if (condicao()) aoDetectar();
  };
  const observador = new MutationObserver(() => {
    if (observacao && !observacao.timer) observacao.timer = setTimeout(verificar, 400);
  });
  const expirar = (): void => {
    if (!observacao) return;
    pararObservacao();
    aoExpirar();
  };
  observacao = { observador, timer: null, limite: setTimeout(expirar, limiteMs) };
  observador.observe(document.body, { childList: true, subtree: true });
}

// ── Abrir e colar ────────────────────────────────────────────────────────────

/** Nome da conversa aberta agora (cabeçalho), ou null. */
export function nomeDaConversaAberta(): string | null {
  return tituloAberto();
}

/**
 * Abre a conversa de `nome` pela busca da lista (exatamente uma linha com esse nome e com
 * conversa) e confere o cabeçalho. Devolve null quando abriu; senão, o erro.
 * Com `usarSeJaAberta`, se a conversa já está aberta nem mexe na busca.
 */
async function abrirConversaPorNome(nome: string, usarSeJaAberta = false, estrito = false, permitirGrupo = false): Promise<RespostaConteudo | null> {
  exigir(encontrar(document, 'painelLateral'), 'lista de conversas');
  // Estrito (campanha): nome igual de verdade. O frouxo `mesmoNome` reaproveitava a conversa de OUTRO cliente com
  // nome parecido e mandava duas vezes para ele (10/11/2026).
  const bate = (a: string | null, b: string) => (estrito ? mesmaConversa(a, b) : a === b || (a != null && mesmoNome(a, b)));
  if (usarSeJaAberta && bate(tituloAberto(), nome)) return null;

  // 1. Achar a conversa pela busca: tenta exato primeiro, depois por termos e contatos da agenda.
  await buscar(nome);
  let viuAmbiguo = false;
  let qtdAmbiguo = 0;
  const alvo = await esperarAte(() => {
    // Estrito (contato individual): grupo nunca é alvo, nem com o mesmo nome (0.7.81).
    let soGrupo: { el: HTMLElement; linha: LinhaBruta } | null = null;
    const semGrupo = <T extends { linha: { nome: string; pareceGrupo?: boolean } }>(l: T[]): T[] => {
      if (!estrito) return l;
      for (const c of l) if (c.linha.pareceGrupo && bate(c.linha.nome, nome)) soGrupo = c as unknown as { el: HTMLElement; linha: LinhaBruta };
      return l.filter((c) => !c.linha.pareceGrupo);
    };
    const visiveis = semGrupo(lerConversasVisiveis(linhasDaLista()).conversas);
    const exatas = visiveis.filter((c) => c.linha.nome === nome && c.linha.rotuloData);
    if (exatas.length > 1) {
      viuAmbiguo = true;
      qtdAmbiguo = exatas.length;
      return null;
    }
    if (exatas.length === 1) return exatas[0];

    // Se não achou exato, busca conversas ativas que batem pelo nome/termo inteligente
    const batemConversas = visiveis.filter((c) => c.linha.rotuloData && bate(c.linha.nome, nome));
    if (batemConversas.length === 1) return batemConversas[0];
    if (batemConversas.length > 1) {
      viuAmbiguo = true;
      qtdAmbiguo = batemConversas.length;
      return null;
    }

    // Se ainda não achou, lê todos os resultados (incluindo seção "Contatos" da agenda)
    const todas = semGrupo(lerResultadosDaBusca(linhasDaLista()));
    const exatasGeral = todas.filter((c) => c.linha.nome === nome);
    if (exatasGeral.length === 1) return exatasGeral[0];
    if (exatasGeral.length > 1) {
      viuAmbiguo = true;
      qtdAmbiguo = exatasGeral.length;
      return null;
    }

    const batemGeral = todas.filter((c) => bate(c.linha.nome, nome));
    if (batemGeral.length === 1) return batemGeral[0];
    if (batemGeral.length > 1) {
      viuAmbiguo = true;
      qtdAmbiguo = batemGeral.length;
      return null;
    }

    // Só havia grupo com esse nome: devolve-o para o erro 'grupo' sair já (nunca é aberto).
    return soGrupo;
  }, 5000);

  if (viuAmbiguo) return erro('ambiguo', `Há ${qtdAmbiguo} conversas chamadas "${nome}".`);
  if (!alvo) return erro('nao_encontrado', `"${nome}" não apareceu entre as conversas da busca.`);
  if (alvo.linha.pareceGrupo && !permitirGrupo) return erro('grupo', `"${alvo.linha.nome}" é grupo, comunidade ou lista de transmissão.`);

  // 2. Abrir e conferir o cabeçalho.
  abrirLinhaDaLista(alvo.el);
  let tentouRefazer = false;
  const abriu = await esperarAte(() => {
    const aberto = tituloAberto();
    if (
      estrito
        ? mesmaConversa(aberto, nome)
        : aberto === alvo.linha.nome || aberto === nome || (aberto != null && (mesmoNome(aberto, nome) || mesmoNome(aberto, alvo.linha.nome)))
    ) {
      return true;
    }
    if (!tentouRefazer) {
      const caixaBusca = encontrar(document, 'caixaBusca');
      if (caixaBusca && document.activeElement === caixaBusca) {
        caixaBusca.blur();
        abrirLinhaDaLista(alvo.el);
        tentouRefazer = true;
      }
    }
    return null;
  }, 6000);

  if (!abriu) {
    if (!encontrar(document, 'painelConversa')) return erro('seletor', 'Painel da conversa não encontrado (seletor #main).');
    return erro('cabecalho', `A conversa aberta não é "${alvo.linha.nome}".`);
  }
  await buscar('');
  return null;
}

export type ResultadoAbertura = { ok: true; titulo: string } | { ok: false; codigo: string; erro: string; aberta: string | null };

/**
 * Abre a conversa de `nome` (contato INDIVIDUAL) pelo caminho ESTRITO do envio: busca, clique na linha, e só devolve ok quando o título do
 * cabeçalho é o nome do contato (mesmaConversa) e a conversa não é grupo. Sempre limpa a busca. Não digita nem envia nada.
 */
export async function abrirConversaEstrita(nome: string): Promise<ResultadoAbertura> {
  let falha: RespostaConteudo | null = null;
  try {
    falha = await abrirConversaPorNome(nome, true, true);
  } finally {
    try {
      await buscar('');
    } catch {
      /* a caixa de busca sumiu: o erro principal já explica */
    }
  }
  const aberta = tituloAberto();
  if (falha && !falha.ok) return { ok: false, codigo: falha.codigo, erro: falha.erro, aberta };
  if (!mesmaConversa(aberta, nome)) return { ok: false, codigo: 'cabecalho', erro: `A conversa aberta não é "${nome}".`, aberta };
  const ids = encontrarTodos(document, 'mensagem').map((el) => el.getAttribute('data-id') ?? '').filter(Boolean);
  if (classificarConversa(ids) === 'grupo') return { ok: false, codigo: 'grupo', erro: `"${nome}" é grupo ou lista de transmissão.`, aberta };
  return { ok: true, titulo: aberta ?? nome };
}

/** Volta à conversa que estava aberta antes (autoteste). Pode ser um grupo: só abre, não escreve nada. Sempre limpa a busca. */
export async function reabrirConversa(titulo: string): Promise<boolean> {
  try {
    await abrirConversaPorNome(titulo, true, false, true);
  } catch {
    /* sem lista: não dá para voltar */
  } finally {
    try {
      await buscar('');
    } catch {
      /* ignora */
    }
  }
  return mesmaConversa(tituloAberto(), titulo);
}

/** Existe uma janela/aviso do WhatsApp aberto sobre a conversa? */
function avisoDoWhatsAppAberto(ignorar: Element | null = null): boolean {
  for (const el of document.querySelectorAll<HTMLElement>(SELETORES.avisoWhatsApp.join(','))) {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') continue;
    // A própria prévia de mídia pode ser um "dialog": não é aviso.
    if (ignorar && (ignorar.contains(el) || el.contains(ignorar))) continue;
    // Ignora elementos dentro do chat (#main), menu lateral (#side) ou da própria extensão.
    // Modais e alertas de bloqueio reais ficam como overlays fora de #main e #side.
    if (dentroDe(el, 'painelConversa') || dentroDe(el, 'colunaEsquerda') || el.closest('[data-vita-zap]')) continue;
    return true;
  }
  return false;
}

/**
 * Reconferência imediatamente antes do clique do envio automático. Devolve o motivo do veto, ou null se tudo
 * confere: painel vivo, título da conversa === nome, conversa individual (MESMO critério da hora de colar),
 * caixa com EXATAMENTE o texto colado (normalizado, emoji incluído) e nenhum aviso do WhatsApp na tela.
 */
export function reconferirAntesDoClique(nome: string, textoColado: string, estrito = false): string | null {
  if (!painelVivo()) return 'o painel parou de responder (fechado ou travado)';
  const aberto = tituloAberto();
  const confere = estrito ? mesmaConversa(aberto, nome) : aberto === nome || (aberto != null && mesmoNome(aberto, nome));
  if (!confere) return `a conversa aberta mudou: não é mais "${nome}"`;
  const tipo = classificarConversa(idsDasMensagens(), document, nome, false, true);
  if (tipo === 'grupo') return `"${nome}" parece grupo, comunidade ou transmissão`;
  if (tipo === 'desconhecido') return `não consegui confirmar que "${nome}" é conversa individual`;
  const caixa = encontrar(document, 'caixaMensagem');
  if (!caixa) return 'a caixa de mensagem sumiu';
  const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
  const alvo = normalizarParaComparar(textoColado);
  if (atual === '') return 'a caixa de mensagem está vazia';
  if (atual !== alvo) return 'o texto da caixa não é mais exatamente o que foi colado';
  if (avisoDoWhatsAppAberto()) return 'o WhatsApp está mostrando um aviso/janela';
  return null;
}

type Emitir = (evento: EventoConteudo) => void;

// ── Texto que a PRÓPRIA extensão inseriu ─────────────────────────────────────

/** O que a extensão escreveu na caixa e em qual conversa (título do cabeçalho na hora da colagem). */
interface TextoInserido {
  texto: string;
  titulo: string;
}
let inserido: TextoInserido | null = null;

function registrarInserido(texto: string): void {
  inserido = { texto, titulo: tituloAberto() ?? '' };
}

/** Como a caixa está em relação ao texto que seria colado (mesma normalização de sempre). */
export type SituacaoDaCaixa = 'vazia' | 'igual' | 'diferente';
export function situacaoDaCaixa(caixa: HTMLElement, texto: string): SituacaoDaCaixa {
  const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
  if (atual === '') return 'vazia';
  return atual === normalizarParaComparar(texto) ? 'igual' : 'diferente';
}

/**
 * Apaga a caixa SÓ se o texto foi inserido pela extensão, a conversa aberta ainda é a da colagem e o texto continua
 * exatamente o nosso. Texto que já estava lá (rascunho do atendente), editado depois ou em outra conversa: não mexe.
 */
function limparSeInseridoPorMim(texto: string): { limpou: boolean; aviso?: string } {
  const caixa = encontrar(document, 'caixaMensagem');
  if (!caixa) return { limpou: false, aviso: 'caixa de mensagem não encontrada' };
  const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
  const meu = inserido;
  // Qualquer desfecho sem apagar encerra o registro: ele só vale enquanto o texto é o que inserimos e a conversa é a mesma.
  if (atual === '') {
    inserido = null;
    return { limpou: false };
  }
  const alvo = normalizarParaComparar(texto);
  if (!meu || normalizarParaComparar(meu.texto) !== alvo) return { limpou: false, aviso: 'esse texto não foi colado por mim; deixei como está' };
  const titulo = tituloAberto();
  if (meu.titulo === '' || titulo !== meu.titulo) {
    inserido = null;
    return { limpou: false, aviso: 'a conversa aberta mudou desde a colagem; deixei como está' };
  }
  if (atual !== alvo) {
    inserido = null;
    return { limpou: false, aviso: 'o texto da caixa foi editado; deixei como está' };
  }
  limparCampo(caixa);
  inserido = null;
  return { limpou: true };
}

function limparSeForNosso(texto: string): boolean {
  return limparSeInseridoPorMim(texto).limpou;
}

const MSG_RASCUNHO = (nome: string): string => `A conversa de "${nome}" já tem um rascunho diferente na caixa. Não mexi nele.`;

export async function abrirEColar(
  nome: string,
  texto: string,
  aoDetectarEnvio: (texto: string, confere: boolean) => void,
  envioAutomatico = false,
  emitir: Emitir = () => undefined,
  substituirRascunho = false,
): Promise<RespostaConteudo> {
  pararObservacao();
  inserido = null;
  registrarBatimento(); // o próprio pedido do painel prova que ele está vivo
  const falha = await abrirConversaPorNome(nome, true, true);
  if (falha) return falha;
  await buscar('');

  // 3. Só conversa individual, com sinal positivo (ver classificarConversa).
  // Dá até 2.5s para o histórico de mensagens carregar no DOM; se não houver histórico (agenda), aceitaSemMensagens=true.
  await esperarAte(() => (idsDasMensagens().length > 0 ? true : null), 2500);
  const tipo = classificarConversa(idsDasMensagens(), document, nome, false, true);
  if (tipo === 'grupo') return erro('grupo', `"${nome}" é grupo, comunidade ou lista de transmissão.`);
  if (tipo === 'desconhecido') return erro('nao_confirmado', `Não consegui confirmar que "${nome}" é conversa individual. Não colei nada.`);

  // 4. Colar o texto. Caixa vazia → cola. Exatamente o texto da campanha → já está pronto (não é nosso: não limpamos depois).
  // QUALQUER outra coisa (prefixo, complemento, texto diferente) é rascunho do atendente: não mexe. Só o clique explícito
  // "Substituir" (manual, nunca no automático) troca o rascunho; e só escreve na caixa, não clica em nada.
  const caixa = encontrar(document, 'caixaMensagem');
  if (!caixa) return erro('seletor', 'Caixa de mensagem não encontrada.');
  const podeSubstituir = substituirRascunho && !envioAutomatico;
  const alvo = normalizarParaComparar(texto);
  if (situacaoDaCaixa(caixa, texto) === 'diferente' && !podeSubstituir) return erro('rascunho_diferente', MSG_RASCUNHO(nome));
  await esperar(800); // deixa o histórico carregar antes da "foto"
  const idsAntes = idsDasMensagens();
  const antes = new Set(idsAntes);
  // Reconfere depois da espera: o atendente pode ter digitado nesse meio-tempo.
  const situacao = situacaoDaCaixa(caixa, texto);
  if (situacao === 'diferente' && !podeSubstituir) return erro('rascunho_diferente', MSG_RASCUNHO(nome));
  if (situacao !== 'igual') {
    if (situacao === 'diferente') limparCampo(caixa);
    registrarInserido(texto);
    escreverNoCampo(caixa, texto);
  }
  let colou = await esperarAte(() => {
    const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
    return atual === alvo || atual.includes(alvo) || alvo.includes(atual) ? true : null;
  }, 1200, 100);

  // Fallback 1: se o execCommand não colou após 1.2s, tenta via ClipboardEvent
  if (!colou) {
    colarComClipboard(caixa, texto);
    colou = await esperarAte(() => {
      const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
      return atual === alvo || atual.includes(alvo) || alvo.includes(atual) ? true : null;
    }, 1200, 100);
  }

  // Fallback 2: se ainda não colou, injeta no parágrafo do Lexical
  if (!colou) {
    colarDiretoNoParagrafo(caixa, texto);
    colou = await esperarAte(() => {
      const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
      return atual === alvo || atual.includes(alvo) || alvo.includes(atual) ? true : null;
    }, 1100, 100);
  }

  if (!colou) {
    limparCampo(caixa);
    inserido = null;
    return erro('colar_falhou', 'O texto não ficou na caixa de mensagem.');
  }
  caixa.focus();

  // 5. Esperar o envio (observador). Cada desfecho é entregue UMA vez.
  let resolvido = false;
  const detectado = (textoEnviado: string): void => {
    if (resolvido) return;
    resolvido = true;
    inserido = null; // a mensagem saiu: a caixa não tem mais nada nosso
    pararObservacao(); // também cancela o envio automático ainda agendado
    aoDetectarEnvio(textoEnviado, true);
  };
  observarEnvio(nome, texto, antes, detectado, () => {
    if (resolvido) return;
    resolvido = true;
    emitir({ tipo: 'vitaZap:observacaoExpirada', nome });
  });

  // 6. Envio automático OPCIONAL: janela de conferência → reconferência → clique → confirmação.
  if (envioAutomatico) {
    let disparou = false;
    cancelarEnvioAuto = agendarEnvioHumano(async () => {
      cancelarEnvioAuto = null;
      if (disparou || resolvido) return;
      disparou = true;
      const r = await enviarHumano(document, {
        reconferir: () => reconferirAntesDoClique(nome, texto, true),
        confirmar: () => {
          if (resolvido) return true; // o observador já entregou a detecção
          const t = detectarEnvio(nome, texto, antes);
          if (t === null) return false;
          detectado(t);
          return true;
        },
        prazoConfirmacaoMs: PRAZO_CONFIRMACAO_MS,
      });
      if (r.ok || resolvido) return;
      resolvido = true;
      pararObservacao();
      if (r.codigo === 'abriu_programar') {
        emitir({ tipo: 'vitaZap:abriuProgramar', nome, motivo: r.motivo, fechou: r.fechou === true });
        return;
      }
      if (r.codigo === 'envio_nao_confirmado') {
        emitir({ tipo: 'vitaZap:envioNaoConfirmado', nome, motivo: r.motivo });
        return;
      }
      const limpou = limparSeForNosso(texto);
      const codigo = r.codigo === 'botao_enviar_ausente' ? 'botao_enviar_ausente' : /painel parou/.test(r.motivo) ? 'painel_ausente' : 'reconferencia_falhou';
      emitir({ tipo: 'vitaZap:envioBloqueado', nome, codigo, motivo: r.motivo, limpou });
    });
  }

  return { ok: true, idsAntes };
}

// ── Anexos (0.7.65): foto/PDF depois do texto, legenda SEMPRE vazia ───────────────────────────────────────────────

/** Pausa humana antes de colar o arquivo (o texto acabou de sair). */
export const PAUSA_ANTES_ANEXO_MS: readonly [number, number] = [1500, 3000];
/** Quanto se espera a prévia de mídia abrir depois de colar. */
export const ESPERA_PREVIA_MS = 8_000;
/** Manual: quanto tempo se espera o atendente apertar o botão da prévia. */
export const LIMITE_OBSERVACAO_ANEXO_MS = 10 * 60 * 1000;

/** Nova mensagem NOSSA (id fora da foto `antes`) que parece mídia: miniatura/vídeo/ícone de documento ou o nome do arquivo. */
function acharMidiaEnviada(arquivo: ArquivoDaPrevia, antes: ReadonlySet<string>): boolean {
  const nome = normalizarParaComparar(arquivo.nome);
  for (const el of encontrarTodos(document, 'mensagem')) {
    const id = el.getAttribute('data-id') ?? '';
    if (id === '' || antes.has(id) || !mensagemEhMinha(el)) continue;
    if (existeAlgum(el, 'midiaEmMensagem')) return true;
    if (nome !== '' && normalizarParaComparar(el.textContent ?? '').includes(nome)) return true;
  }
  return false;
}

/** Reconferência imediatamente antes do clique da PRÉVIA: conversa certa, prévia aberta mostrando o arquivo, legenda vazia, sem aviso. */
export function reconferirPrevia(nome: string, arquivo: ArquivoDaPrevia): string | null {
  if (!painelVivo()) return 'o painel parou de responder (fechado ou travado)';
  if (!mesmaConversa(tituloAberto(), nome)) return `a conversa aberta mudou: não é mais "${nome}"`;
  const tipo = classificarConversa(idsDasMensagens(), document, nome, false, true);
  if (tipo === 'grupo') return `"${nome}" parece grupo, comunidade ou transmissão`;
  if (tipo === 'desconhecido') return `não consegui confirmar que "${nome}" é conversa individual`;
  const previa = localizarPrevia(document);
  if (!previa) return 'a prévia de mídia sumiu';
  if (!previaMostraArquivo(previa, arquivo)) return 'a prévia não mostra mais o arquivo esperado';
  if (legendaDaPrevia(previa) !== '') return 'a legenda da prévia não está vazia (a campanha não escreve legenda)';
  if (avisoDoWhatsAppAberto(previa)) return 'o WhatsApp está mostrando um aviso/janela';
  return null;
}

/**
 * Cola UM arquivo na conversa aberta e deixa a prévia de mídia pronta (legenda vazia). Falhas ANTES do envio (prévia não abriu, não
 * mostra o arquivo, caixa ocupada, conversa não confirmada) voltam como erro e a prévia aberta é fechada pelo X. Manual: a prévia fica
 * aberta e o atendente aperta o botão dela; automático: pausa humana, reconferência e clique na prévia (envio-humano.ts). Em ambos o
 * desfecho chega por evento (anexoEnviado/anexoFalhou) quando a prévia some e a mensagem de mídia aparece.
 */
export async function colarAnexo(
  nome: string,
  pedido: ArquivoParaColar,
  indice: number,
  envioAutomatico = false,
  emitir: Emitir = () => undefined,
): Promise<RespostaConteudo> {
  pararObservacao();
  inserido = null;
  registrarBatimento();
  const falha = await abrirConversaPorNome(nome, true, true);
  if (falha) return falha;
  await buscar('');
  await esperarAte(() => (idsDasMensagens().length > 0 ? true : null), 2500);
  const tipo = classificarConversa(idsDasMensagens(), document, nome, false, true);
  if (tipo === 'grupo') return erro('grupo', `"${nome}" é grupo, comunidade ou lista de transmissão.`);
  if (tipo === 'desconhecido') return erro('nao_confirmado', `Não consegui confirmar que "${nome}" é conversa individual. Não colei nada.`);
  const caixa = encontrar(document, 'caixaMensagem');
  if (!caixa) return erro('seletor', 'Caixa de mensagem não encontrada.');
  if (textoDoCampoComEmoji(caixa).trim() !== '') return erro('caixa_ocupada', `Há texto na caixa de "${nome}". Não colei o anexo para não misturar com o seu texto.`);
  if (localizarPrevia(document)) return erro('anexo_previa', 'Já havia uma prévia de mídia aberta. Não mexi nela e não colei o anexo.');

  await esperar(aleatorioEntre(PAUSA_ANTES_ANEXO_MS[0], PAUSA_ANTES_ANEXO_MS[1]));
  // Reconfere depois da pausa: o atendente pode ter digitado ou trocado de conversa.
  if (!mesmaConversa(tituloAberto(), nome)) return erro('cabecalho', `A conversa aberta mudou: não é mais "${nome}".`);
  if (textoDoCampoComEmoji(caixa).trim() !== '') return erro('caixa_ocupada', `Há texto na caixa de "${nome}". Não colei o anexo.`);
  const antes = new Set(idsDasMensagens());
  const arquivo: ArquivoDaPrevia = { nome: pedido.nome, tipo: pedido.tipo };
  const file = new File([base64ParaBytes(pedido.base64)], pedido.nome, { type: pedido.tipo });
  if (!colarArquivoComClipboard(caixa, file)) return erro('anexo_previa', 'O navegador não deixou colar o arquivo. Nada foi enviado.');

  if (!(await esperarAte(() => localizarPrevia(document), ESPERA_PREVIA_MS, 150))) {
    return erro('anexo_previa', `A prévia de mídia do WhatsApp não abriu em ${Math.round(ESPERA_PREVIA_MS / 1000)} s. Nada foi enviado.`);
  }
  const mostra = await esperarAte(() => {
    const p = localizarPrevia(document);
    return p && previaMostraArquivo(p, arquivo) ? p : null;
  }, 3000, 150);
  if (!mostra) {
    const fechou = await fecharPreviaDeMidia(document);
    return erro('anexo_previa', `A prévia abriu, mas não mostra o arquivo "${pedido.nome}". ${fechou ? 'Fechei a prévia sem enviar.' : 'Não consegui fechar a prévia: feche você, sem enviar.'}`);
  }
  if (legendaDaPrevia(mostra) !== '') {
    const fechou = await fecharPreviaDeMidia(document);
    return erro('anexo_previa', `A legenda da prévia não estava vazia. ${fechou ? 'Fechei a prévia sem enviar.' : 'Não consegui fechar a prévia: feche você, sem enviar.'}`);
  }

  let resolvido = false;
  const saiu = (): boolean => mesmaConversa(tituloAberto(), nome) && localizarPrevia(document) === null && acharMidiaEnviada(arquivo, antes);
  const enviado = (): void => {
    if (resolvido) return;
    resolvido = true;
    pararObservacao();
    emitir({ tipo: 'vitaZap:anexoEnviado', nome, indice });
  };
  observarCondicao(saiu, enviado, () => {
    if (resolvido) return;
    resolvido = true;
    emitir({ tipo: 'vitaZap:anexoFalhou', nome, indice, codigo: 'sem_confirmacao', motivo: `Não vi o anexo "${pedido.nome}" sair em ${Math.round(LIMITE_OBSERVACAO_ANEXO_MS / 60000)} min. Ele PODE ter saído: confira a conversa.`, fechou: false });
  }, LIMITE_OBSERVACAO_ANEXO_MS);

  if (envioAutomatico) {
    cancelarEnvioAuto = agendarEnvioHumano(async () => {
      cancelarEnvioAuto = null;
      if (resolvido) return;
      const r = await enviarHumano(document, {
        escopo: 'previa',
        reconferir: () => reconferirPrevia(nome, arquivo),
        confirmar: () => {
          if (resolvido) return true;
          if (!saiu()) return false;
          enviado();
          return true;
        },
        prazoConfirmacaoMs: PRAZO_CONFIRMACAO_MS,
      });
      if (r.ok || resolvido) return;
      resolvido = true;
      pararObservacao();
      let fechou = r.fechou === true;
      // Nada foi clicado: a prévia aberta com o arquivo não pode ficar esperando; fecha pelo X dela.
      if (r.codigo === 'botao_enviar_ausente' || r.codigo === 'reconferencia_falhou') fechou = await fecharPreviaDeMidia(document);
      const codigo = r.codigo === 'reconferencia_falhou' && /painel parou/.test(r.motivo) ? 'painel_ausente' : r.codigo;
      emitir({ tipo: 'vitaZap:anexoFalhou', nome, indice, codigo, motivo: r.motivo, fechou });
    });
  }
  return { ok: true };
}

/**
 * Consulta só-leitura para o painel que reabriu com mensagem "em voo": abre a conversa de `nome` (sem mexer na
 * caixa) e diz se há mensagem NOSSA nova (id fora de `idsAntes`) com exatamente `texto`. Sem a foto `idsAntes`
 * não dá para provar que a mensagem é nova: devolve `nao_encontrado` (o painel manda para "revisar").
 */
export async function consultarEnvio(nome: string, texto: string, idsAntes: string[] | null): Promise<RespostaConteudo> {
  const falha = await abrirConversaPorNome(nome, true, true);
  if (falha) return falha;
  await esperar(800);
  if (idsAntes === null) return { ok: true, situacao: 'nao_encontrado', avisos: ['sem a foto das mensagens: não dá para provar que é nova'] };
  return { ok: true, situacao: acharMensagemEnviada(texto, new Set(idsAntes)) !== null ? 'enviado' : 'nao_encontrado' };
}

/** Espera extra (só na conferência) por uma conversa que abriu sem nenhuma mensagem renderizada. */
export const ESPERA_EXTRA_CONFERENCIA_MS = 3000;

/** Quantas mensagens do fim da conversa o follow-up lê. */
const MAX_MENSAGENS_LIDAS = 40;

/** Autor/carimbo de uma mensagem (data-pre-plain-text, no próprio elemento ou dentro dele). */
export function carimboDaMensagem(el: HTMLElement): string | null {
  const dono = el.hasAttribute('data-pre-plain-text') ? el : el.querySelector<HTMLElement>('[data-pre-plain-text]');
  return lerCarimbo(dono?.getAttribute('data-pre-plain-text'));
}

/**
 * Follow-up (SÓ LEITURA): abre a conversa de `nome` com identidade ESTRITA (mesmo critério do envio automático),
 * confirma que é individual com sinal positivo e devolve as últimas mensagens. Nunca escreve na caixa nem clica
 * em nada além de abrir a conversa pela busca. Grupo/dúvida → erro (o follow-up marca "revisar" e não cobra).
 * Mensagem sem sinal de ser minha conta como do CLIENTE (o erro cai sempre do lado de não cobrar).
 */
export async function lerConversa(nome: string, conferir = false): Promise<RespostaConteudo> {
  pararObservacao();
  registrarBatimento();
  const falha = await abrirConversaPorNome(nome, true, true);
  if (falha) return falha;
  await buscar('');
  await esperarAte(() => (idsDasMensagens().length > 0 ? true : null), 2500);
  await esperar(800); // deixa o histórico terminar de carregar
  // 0.7.76 (só a conferência): conversa que ainda não renderizou nenhuma mensagem ganha até mais 3 s antes de desistir.
  if (conferir && idsDasMensagens().length === 0) await esperarAte(() => (idsDasMensagens().length > 0 ? true : null), ESPERA_EXTRA_CONFERENCIA_MS);
  const tipo = classificarConversa(idsDasMensagens(), document, nome, false, true);
  if (tipo === 'grupo') return erro('grupo', `"${nome}" é grupo, comunidade ou lista de transmissão.`);
  if (tipo === 'desconhecido') return erro('nao_confirmado', `Não consegui confirmar que "${nome}" é conversa individual. Não li nada.`);
  const elementos = encontrarTodos(document, 'mensagem').filter((el) => !ehMensagemDoSistema(el));
  const lerUma = (el: HTMLElement): MensagemLida => {
    const textoEl = encontrar(el, 'textoMensagem');
    return {
      de: mensagemEhMinha(el) ? 'eu' : 'cliente',
      texto: limparMarcas(textoEl ? textoComEmoji(textoEl) : ''),
      quando: carimboDaMensagem(el),
    };
  };
  let mensagens: MensagemLida[];
  if (conferir) {
    // Do fim para o começo, parando na PRIMEIRA mensagem nossa: a conferência só precisa saber se existe alguma (não lê as 40).
    const lidas: MensagemLida[] = [];
    for (const el of elementos.slice(-MAX_MENSAGENS_LIDAS).reverse()) {
      const m = lerUma(el);
      lidas.push(m);
      if (m.de === 'eu') break;
    }
    mensagens = lidas.reverse();
  } else {
    mensagens = elementos.slice(-MAX_MENSAGENS_LIDAS).map(lerUma);
  }
  // Telefone da conversa (só leitura): o JID dos ids das mensagens ("5584...@c.us") ou o título, se o contato não está salvo.
  const telefone = telefoneDoNomeExibido(nome) ?? elementos.map((el) => telefoneDoJid(el.getAttribute('data-id') ?? '')).find((t): t is string => t != null) ?? null;
  return { ok: true, mensagens, ...(telefone ? { telefone } : {}) };
}

/**
 * Tira o texto colado da caixa (ao Pular/Pausar), se ele ainda for exatamente o nosso.
 * `limpou` só é true se apagou agora: o painel usa isso para saber que nada ficou em voo.
 */
export function limparCaixa(texto: string): RespostaConteudo {
  pararObservacao();
  const r = limparSeInseridoPorMim(texto);
  return { ok: true, limpou: r.limpou, ...(r.aviso ? { avisos: [r.aviso] } : {}) };
}

/**
 * 0.7.97: preenche a caixa da conversa que está ABERTA (não abre nem busca outra) e para aí. Rascunho diferente do atendente não é tocado sem o
 * "substituir" explícito, e a substituição só vale se a conversa ainda é a mesma do aviso. Devolve o nome da conversa em `nome`.
 */
export async function colarNaConversaAberta(texto: string, substituirRascunho = false, conversa?: string): Promise<RespostaConteudo> {
  const titulo = tituloAberto();
  if (!titulo) return erro('cabecalho', 'Abra a conversa do cliente no WhatsApp Web e tente de novo.');
  if (conversa && titulo !== conversa) return erro('cabecalho', `A conversa aberta agora é "${titulo}". Não mexi em nada.`);
  const caixa = encontrar(document, 'caixaMensagem');
  if (!caixa) return erro('seletor', 'Caixa de mensagem não encontrada.');
  const situacao = situacaoDaCaixa(caixa, texto);
  if (situacao === 'diferente' && !substituirRascunho) return erro('rascunho_diferente', MSG_RASCUNHO(titulo));
  if (situacao === 'igual') return { ok: true, nome: titulo };
  if (situacao === 'diferente') limparCampo(caixa);
  inserido = null;
  const alvo = normalizarParaComparar(texto);
  const entrou = () => (normalizarParaComparar(textoDoCampoComEmoji(caixa)) === alvo ? true : null);
  escreverNoCampo(caixa, texto);
  let colou = await esperarAte(entrou, 1200, 100);
  if (!colou) {
    colarComClipboard(caixa, texto);
    colou = await esperarAte(entrou, 1200, 100);
  }
  if (!colou) {
    colarDiretoNoParagrafo(caixa, texto);
    colou = await esperarAte(entrou, 1100, 100);
  }
  if (!colou) return erro('colar_falhou', 'O texto não ficou na caixa de mensagem. Use "Copiar" e cole você mesmo.');
  caixa.focus();
  return { ok: true, nome: titulo };
}

/**
 * Lembrete de follow-up: abre a conversa e COLA o rascunho na caixa (se houver). Para aí:
 * o usuário confere e aperta Enter. Não observa nem registra envio. Não sobrescreve texto
 * que o usuário já tenha na caixa.
 */
export async function abrirEPrepararRascunho(nome: string, rascunho: string | null, substituirRascunho = false): Promise<RespostaConteudo> {
  const aberto = tituloAberto();
  const jaAberta = aberto === nome || (aberto != null && mesmoNome(aberto, nome));
  if (!jaAberta) {
    const falha = await abrirConversaPorNome(nome, true);
    if (falha) {
      const abertoDepois = tituloAberto();
      if (!abertoDepois || (!mesmoNome(abertoDepois, nome) && abertoDepois !== nome)) {
        return falha;
      }
    }
  }
  await buscar(''); // limpa a busca que usamos para achar a conversa
  if (!rascunho || rascunho.trim() === '') return { ok: true };
  const caixa = await esperarAte(() => encontrar(document, 'caixaMensagem'), 4000);
  if (!caixa) return erro('seletor', 'Caixa de mensagem não encontrada.');
  const alvoRascunho = normalizarParaComparar(rascunho);
  // Mesma regra do abrirEColar: vazia → cola; exatamente igual → pronto; qualquer outra coisa → não mexe (só "Substituir" explícito).
  inserido = null;
  const situacao = situacaoDaCaixa(caixa, rascunho);
  if (situacao === 'diferente' && !substituirRascunho) return erro('rascunho_diferente', MSG_RASCUNHO(nome));
  if (situacao !== 'igual') {
    if (situacao === 'diferente') limparCampo(caixa);
    registrarInserido(rascunho);
    escreverNoCampo(caixa, rascunho);
  }
  const colouRascunho = await esperarAte(() => {
    const atual = normalizarParaComparar(textoDoCampoComEmoji(caixa));
    return atual === alvoRascunho || atual.includes(alvoRascunho) || alvoRascunho.includes(atual) ? true : null;
  }, 3500, 100);

  if (!colouRascunho) {
    limparCampo(caixa);
    inserido = null;
    return erro('colar_falhou', 'O texto não ficou na caixa de mensagem.');
  }
  caixa.focus();
  return { ok: true };
}

/**
 * Executa o envio humano de um lembrete com rascunho:
 * confere a caixa, aguarda a pausa humana de 2-3s e clica em Enviar.
 */
export async function executarDisparoHumanoLembrete(
  nomeAlvo: string,
  texto: string,
  aoConcluir?: () => Promise<void> | void,
): Promise<{ ok: boolean; motivo?: string }> {
  const idsAntes = encontrarTodos(document, 'mensagem').map((el) => el.getAttribute('data-id') ?? '').filter(Boolean);
  return new Promise((resolve) => {
    agendarEnvioHumano(async () => {
      const rEnvio = await enviarHumano(document, {
        reconferir: () => reconferirAntesDoClique(nomeAlvo, texto),
        confirmar: () => {
          const idsDepois = encontrarTodos(document, 'mensagem').map((el) => el.getAttribute('data-id') ?? '').filter(Boolean);
          return idsDepois.length > idsAntes.length || acharMensagemEnviada(texto, new Set(idsAntes)) !== null;
        },
        prazoConfirmacaoMs: PRAZO_CONFIRMACAO_MS,
      });
      if (rEnvio.ok) {
        if (aoConcluir) void aoConcluir();
        resolve({ ok: true });
      } else {
        resolve({ ok: false, motivo: rEnvio.motivo });
      }
    });
  });
}
