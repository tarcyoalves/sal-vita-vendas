// Lembrete sugerido pelo TEXTO (0.7.82). Regra PURA e local (sem IA, sem rede, sem DOM): detecta, numa mensagem do cliente, um pedido de retorno com prazo
// ("me procura em dois meses", "volta a falar mês que vem", "depois do dia 15", "semana que vem", "daqui 30 dias", "em janeiro") e calcula a data no
// fuso de Fortaleza. O resultado é só uma SUGESTÃO: quem cria o lembrete é o usuário, com um clique. Nada é criado nem enviado aqui.
//
// Em dúvida, não sugere (o erro cai sempre do lado de não incomodar): sem pedido de retorno claro, com negação ("não me procura"), sem prazo calculável
// ("depois eu falo", "mais pra frente") ou com data que já passou, o resultado é null. Mensagem CURTA que é só um prazo ("Semana que vem.") vale sem
// verbo: é a resposta típica a "quando posso te procurar?".

import { diferencaDias, hojeNoFuso, montarDataIso, partesNoFuso, somarDias, type DataIso } from './datas';
import type { MensagemLida } from './mensagens';

export interface RetornoDetectado {
  /** Data sugerida para o lembrete (AAAA-MM-DD, fuso de Fortaleza). O lembrete é criado às 9h desse dia. */
  data: DataIso;
  /** O pedaço do texto que deu a data (curto, para o usuário conferir). */
  trecho: string;
  /** Qual regra de prazo valeu (para teste e para explicar). */
  regra: RegraDePrazo;
}

export type RegraDePrazo = 'data-explicita' | 'daqui-a' | 'mes-que-vem' | 'semana-que-vem' | 'amanha' | 'depois-de-amanha' | 'dia-do-mes' | 'mes-nomeado' | 'ano-que-vem' | 'dia-da-semana';

/** Tira acento, passa para minúscula e junta os espaços. */
function limpar(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMEROS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15,
  dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100,
};
const DEZENAS = ['vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

const ER_NUMERO = `(?:\\d{1,3}|(?:${DEZENAS.join('|')})(?: e (?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove))?|${Object.keys(NUMEROS).join('|')})`;

function lerNumero(t: string): number | null {
  if (/^\d+$/.test(t)) return Number(t);
  const [a, , b] = t.split(' ');
  const base = NUMEROS[a ?? ''];
  if (base == null) return null;
  return b ? base + (NUMEROS[b] ?? 0) : base;
}

const diaDaSemana = (iso: DataIso): number => new Date(`${iso}T12:00:00Z`).getUTCDay();
const ultimoDiaDoMes = (ano: number, mes: number): number => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Soma meses de calendário (dia 31 + 1 mês cai no último dia do mês seguinte). */
export function somarMeses(iso: DataIso, meses: number): DataIso {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + meses;
  const ano = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  return montarDataIso(ano, mes, Math.min(d, ultimoDiaDoMes(ano, mes)));
}

/** Sábado e domingo passam para a segunda-feira (lembrete de trabalho não cai no fim de semana). */
function diaUtil(iso: DataIso): DataIso {
  const w = diaDaSemana(iso);
  return w === 6 ? somarDias(iso, 2) : w === 0 ? somarDias(iso, 1) : iso;
}

/** A próxima vez em que o dia `dia` do mês acontece, estritamente depois de `hoje`. null se o dia não existe (ex.: 31 em mês curto, pulando para o seguinte que tem). */
function proximoDiaDoMes(hoje: DataIso, dia: number): DataIso | null {
  if (dia < 1 || dia > 31) return null;
  const [a, m] = hoje.split('-').map(Number) as [number, number];
  for (let i = 0; i < 14; i += 1) {
    const total = a * 12 + (m - 1) + i;
    const ano = Math.floor(total / 12);
    const mes = (total % 12) + 1;
    if (dia > ultimoDiaDoMes(ano, mes)) continue;
    const d = montarDataIso(ano, mes, dia);
    if (d > hoje) return d;
  }
  return null;
}

/** A próxima vez que o dia `dia` do mês `mes` (1-12) acontece, estritamente depois de `hoje`. */
function proximaDataExplicita(hoje: DataIso, dia: number, mes: number): DataIso | null {
  if (mes < 1 || mes > 12 || dia < 1) return null;
  const ano = Number(hoje.slice(0, 4));
  for (const a of [ano, ano + 1]) {
    if (dia > ultimoDiaDoMes(a, mes)) continue;
    const d = montarDataIso(a, mes, dia);
    if (d > hoje) return d;
  }
  return null;
}

// ── O pedido de retorno ──────────────────────────────────────────────────────

const VERBOS = '(?:procur|cham|lig|retorn|avis|lembr|contat|fal|conversar|conversa|vej|ver|toc)';
const ER_PEDIDO = new RegExp(
  [
    `\\b(?:me|nos|te|lhe)\\s+${VERBOS}\\w*`, // "me procura", "me liga", "te procuro", "me avisa"
    `\\b(?:pode|podes|podem|vamos|vai|va|favor|volta|volte|voltar|retoma|retome|retomar|so)\\s+(?:a\\s+)?(?:me\\s+|nos\\s+|te\\s+)?${VERBOS}\\w*`, // "pode procurar", "volta a falar"
    '\\b(?:falamos|conversamos|nos vemos|nos falamos|a gente (?:se )?(?:fala|conversa|ve))\\b',
    '\\b(?:fala|fale|falar|volta|volte|voltar|conversa|converse|conversar)\\s+(?:a\\s+(?:falar|conversar)\\s+)?comigo\\b',
    '\\b(?:entra|entre|entrar)\\s+em\\s+contato\\b',
    '\\b(?:da|de|dar)\\s+um\\s+toque\\b',
    '\\b(?:procura|procure|chama|chame|liga|ligue|retorna|retorne)\\b(?:\\s+(?:de\\s+novo|novamente|ai))?\\s+(?:em|depois|daqui|dentro|na|no|a\\s+partir|dia|mes|semana|ano|amanha)\\b', // "procura em dois meses"
  ].join('|'),
);
/** "não me procura mais", "pare de me ligar", "nem me chama": é pedido para NÃO contatar, não para voltar depois. */
const ER_NEGACAO = new RegExp(`\\b(?:nao|nunca|nem|pare|parem|para de|deixa de|deixe de|chega de|sem)\\b[^.!?;]{0,30}\\b${VERBOS}\\w*`);

/** Palavras que podem formar sozinhas uma resposta curta de prazo ("Semana que vem", "depois do dia 15", "em janeiro"). */
const SO_PRAZO = new Set(
  [
    'ok', 'pode', 'ser', 'sim', 'so', 'fica', 'fique', 'para', 'pra', 'a', 'o', 'as', 'os', 'partir', 'do', 'da', 'de', 'dos', 'das', 'depois', 'em', 'no', 'na', 'nos', 'nas', 'dia', 'dias', 'mes', 'meses', 'semana', 'semanas', 'ano', 'que', 'vem', 'proximo', 'proxima', 'seguinte', 'mais', 'ou', 'menos', 'uns', 'umas', 'cerca', 'daqui', 'dentro', 'amanha', 'ate', 'inicio', 'comeco', 'meio', 'meados', 'fim', 'final', 'e', 'meio', 'meia',
    ...Object.keys(NUMEROS),
    ...MESES,
    ...SEMANA,
  ].map((x) => x),
);

function soPrazo(frase: string): boolean {
  const palavras = frase.replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean);
  return palavras.length > 0 && palavras.length <= 8 && palavras.every((p) => /^\d+$/.test(p) || SO_PRAZO.has(p));
}

// ── Os prazos ────────────────────────────────────────────────────────────────

interface Achado {
  data: DataIso;
  regra: RegraDePrazo;
  /** Posição no texto (para pegar o primeiro prazo da frase). */
  em: number;
  trecho: string;
}

function acharPrazos(f: string, hoje: DataIso): Achado[] {
  const achados: Achado[] = [];
  const add = (m: RegExpExecArray, data: DataIso | null, regra: RegraDePrazo) => {
    if (data && data > hoje) achados.push({ data, regra, em: m.index, trecho: m[0].trim() });
  };
  let m: RegExpExecArray | null;

  // "dia 15 de janeiro", "15 de janeiro", "15/01"
  const reExplicita = new RegExp(`\\b(?:(depois|apos|a partir|ate)\\s+(?:do|de|da)\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})\\b`, 'g');
  while ((m = reExplicita.exec(f))) {
    const d = proximaDataExplicita(hoje, Number(m[2]), MESES.indexOf(m[3] as string) + 1);
    add(m, d && m[1] === 'depois' ? somarDias(d, 1) : d, 'data-explicita');
  }
  const reBarra = /\b(?:(depois|apos|a partir)\s+(?:do|de|da)\s+)?(?:dia\s+)?(\d{1,2})\/(\d{1,2})\b(?!\/)/g;
  while ((m = reBarra.exec(f))) {
    const d = proximaDataExplicita(hoje, Number(m[2]), Number(m[3]));
    add(m, d && m[1] === 'depois' ? somarDias(d, 1) : d, 'data-explicita');
  }

  // "daqui (a) 30 dias", "em dois meses", "dentro de 3 semanas", "uns 15 dias"
  const reDaqui = new RegExp(`\\b(?:daqui(?:\\s+a)?|em|dentro\\s+d[eo]s?|de hoje a|apos|por volta de)\\s+(?:uns\\s+|umas\\s+|cerca de\\s+|mais ou menos\\s+)?(${ER_NUMERO})\\s+(dias?|semanas?|mes(?:es)?|quinzenas?|anos?)\\b(?:\\s+e\\s+meio)?`, 'g');
  while ((m = reDaqui.exec(f))) {
    const n = lerNumero(m[1] as string);
    if (n == null || n < 1) continue;
    const un = m[2] as string;
    const meioMes = /\be meio$/.test(m[0]) && un.startsWith('mes');
    let data: DataIso | null = null;
    if (un.startsWith('dia')) data = somarDias(hoje, n);
    else if (un.startsWith('semana')) data = somarDias(hoje, 7 * n);
    else if (un.startsWith('quinzena')) data = somarDias(hoje, 15 * n);
    else if (un.startsWith('mes')) data = meioMes ? somarDias(somarMeses(hoje, n), 15) : somarMeses(hoje, n);
    else if (un.startsWith('ano')) data = somarMeses(hoje, 12 * n);
    if (n > 24 && !un.startsWith('dia')) data = null; // "em 50 semanas" não é um pedido de retorno razoável
    if (n > 400) data = null;
    add(m, data, 'daqui-a');
  }
  // "daqui um mês e meio" sem número depois de "e meio" já tratado; "uma quinzena" idem. "mês e meio" sozinho:
  const reMesEMeio = /\b(?:em|daqui(?:\s+a)?)\s+(?:um|1)\s+mes\s+e\s+meio\b/g;
  while ((m = reMesEMeio.exec(f))) add(m, somarDias(somarMeses(hoje, 1), 15), 'daqui-a');

  if ((m = /\bdepois de amanha\b/.exec(f))) add(m, somarDias(hoje, 2), 'depois-de-amanha');
  else if ((m = /\bamanha\b/.exec(f))) add(m, somarDias(hoje, 1), 'amanha');

  // "semana que vem", "próxima semana", "na semana seguinte" → segunda-feira da semana seguinte
  if ((m = /\b(?:semana que vem|proxima semana|semana seguinte|na outra semana)\b/.exec(f))) {
    const w = diaDaSemana(hoje);
    add(m, somarDias(hoje, w === 0 ? 1 : 8 - w), 'semana-que-vem');
  }

  // "mês que vem", "próximo mês" → o dia 1 do mês seguinte (em dia útil)
  if ((m = /\b(?:mes que vem|proximo mes|mes seguinte|mes proximo|no outro mes)\b/.exec(f))) {
    const prox = somarMeses(`${hoje.slice(0, 7)}-01`, 1);
    add(m, diaUtil(prox), 'mes-que-vem');
  }

  // "ano que vem", "próximo ano" → início de janeiro
  if ((m = /\b(?:ano que vem|proximo ano|ano seguinte)\b/.exec(f))) {
    add(m, diaUtil(montarDataIso(Number(hoje.slice(0, 4)) + 1, 1, 5)), 'ano-que-vem');
  }

  // "depois do dia 15", "a partir do dia 15", "dia 15", "no dia 20"
  const reDia = /\b(?:(depois|apos)\s+d[oa]\s+|a partir d[oa]\s+|ate\s+o\s+|no\s+|para\s+o\s+|pro\s+)?dia\s+(\d{1,2})\b(?!\s*(?:de\s+\w+|\/))/g;
  while ((m = reDia.exec(f))) {
    const base = proximoDiaDoMes(hoje, Number(m[2]));
    if (!base) continue;
    add(m, m[1] === 'depois' || m[1] === 'apos' ? somarDias(base, 1) : base, 'dia-do-mes');
  }

  // "em janeiro", "no começo de março", "meados de julho", "no fim de outubro". O mês corrente sozinho não vale (não dá para saber se é agora ou o ano que vem).
  const reMes = new RegExp(`\\b(?:(inicio|comeco|comecinho|meio|meados|metade|fim|final)\\s+d[eo]\\s+|em\\s+|no\\s+mes\\s+de\\s+|para\\s+|pra\\s+|la\\s+para\\s+)(?:o\\s+)?(?:mes\\s+de\\s+)?(${MESES.join('|')})\\b`, 'g');
  while ((m = reMes.exec(f))) {
    const mes = MESES.indexOf(m[2] as string) + 1;
    if (mes === Number(hoje.slice(5, 7)) && !m[1]) continue;
    const ano = Number(hoje.slice(0, 4));
    const dia = m[1] === 'meio' || m[1] === 'meados' || m[1] === 'metade' ? 15 : m[1] === 'fim' || m[1] === 'final' ? 25 : 1;
    const doAno = montarDataIso(ano, mes, dia);
    add(m, diaUtil(doAno > hoje ? doAno : montarDataIso(ano + 1, mes, dia)), 'mes-nomeado');
  }

  // "na segunda", "sexta que vem", "na próxima quarta": a próxima vez que esse dia da semana chega (nunca hoje)
  const reSem = new RegExp(`\\b(?:na|no|pra|para|proxima|proximo)\\s+(${SEMANA.join('|')})(?:-feira)?(?:\\s+que vem)?\\b|\\b(${SEMANA.join('|')})(?:-feira)?\\s+que vem\\b`, 'g');
  while ((m = reSem.exec(f))) {
    const alvo = SEMANA.indexOf((m[1] ?? m[2]) as string);
    const w = diaDaSemana(hoje);
    const falta = ((alvo - w + 7) % 7) || 7;
    add(m, somarDias(hoje, falta), 'dia-da-semana');
  }
  return achados.sort((a, b) => a.em - b.em);
}

// ── A frase ──────────────────────────────────────────────────────────────────

/** Divide o texto em frases (ponto, interrogação, exclamação, quebra de linha, ponto e vírgula). */
function frases(texto: string): string[] {
  return texto.split(/[.!?;\n]+/).map((x) => x.trim()).filter((x) => x !== '');
}

/**
 * O primeiro pedido de retorno com prazo calculável no texto, ou null. `base` é o dia em que o texto foi escrito (o prazo "semana que vem" é relativo a
 * ele); passar a data de agora para um texto de agora. O resultado já vem filtrado: só datas FUTURAS em relação a `base`.
 */
export function detectarRetorno(texto: string, base: Date): RetornoDetectado | null {
  const hoje = hojeNoFuso(base);
  for (const bruta of frases(texto)) {
    const f = limpar(bruta);
    if (f === '' || ER_NEGACAO.test(f)) continue;
    const pedido = ER_PEDIDO.test(f) || soPrazo(f);
    if (!pedido) continue;
    const achados = acharPrazos(f, hoje);
    const primeiro = achados[0];
    if (primeiro) return { data: primeiro.data, trecho: bruta.trim().slice(0, 120), regra: primeiro.regra };
  }
  return null;
}

/** Quantas das últimas mensagens DO CLIENTE se olham. */
const MAX_MENSAGENS_OLHADAS = 12;

/**
 * Procura o pedido de retorno nas mensagens lidas da conversa: só as do CLIENTE (o que o cliente pediu), da mais recente para a mais antiga; vale a
 * primeira que achar. O prazo é relativo ao dia em que a mensagem foi escrita (`quando`), e só vale se a data resultante ainda está no futuro de `agora`.
 */
export function detectarRetornoNasMensagens(mensagens: ReadonlyArray<Pick<MensagemLida, 'de' | 'texto' | 'quando'>>, agora: Date): RetornoDetectado | null {
  const hoje = hojeNoFuso(agora);
  const doCliente = mensagens.filter((m) => m.de === 'cliente' && m.texto.trim() !== '').slice(-MAX_MENSAGENS_OLHADAS).reverse();
  for (const m of doCliente) {
    const escritaEm = m.quando && !Number.isNaN(Date.parse(m.quando)) ? new Date(m.quando) : agora;
    const r = detectarRetorno(m.texto, escritaEm);
    if (r && diferencaDias(r.data, hoje) > 0) return r;
  }
  return null;
}

/** Exposto para a interface não repetir a conta do fuso. */
export const diaDeHoje = (agora: Date): DataIso => {
  const p = partesNoFuso(agora);
  return montarDataIso(p.ano, p.mes, p.dia);
};

// ── As sugestões guardadas (para a Triagem mostrar) ──────────────────────────

export type EstadoSugestao = 'aberta' | 'criada' | 'descartada';

export interface SugestaoRetorno {
  /** Chave do contato varrido (nome normalizado). */
  chave: string;
  nome: string;
  /** AAAA-MM-DD sugerida (o usuário pode trocar antes de confirmar). */
  data: DataIso;
  trecho: string;
  regra: RegraDePrazo;
  detectadoEm: number;
  estado: EstadoSugestao;
}

export interface EstadoRetornos {
  porChave: Record<string, SugestaoRetorno>;
}

export const MAX_SUGESTOES_GUARDADAS = 300;
const DIAS_DEPOIS_DE_RESOLVIDA = 30;
const DIAS_DEPOIS_DE_VENCIDA = 7;
const REGRAS: ReadonlyArray<RegraDePrazo> = ['data-explicita', 'daqui-a', 'mes-que-vem', 'semana-que-vem', 'amanha', 'depois-de-amanha', 'dia-do-mes', 'mes-nomeado', 'ano-que-vem', 'dia-da-semana'];

export const ESTADO_RETORNOS_VAZIO: EstadoRetornos = { porChave: {} };

export function normalizarSugestao(v: unknown): SugestaoRetorno | null {
  const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
  if (!o) return null;
  const { chave, nome, data, trecho, regra, detectadoEm, estado } = o;
  if (typeof chave !== 'string' || chave === '' || typeof nome !== 'string' || typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null;
  if (typeof detectadoEm !== 'number' || !Number.isFinite(detectadoEm)) return null;
  return {
    chave: chave.slice(0, 300),
    nome: nome.slice(0, 300),
    data,
    trecho: typeof trecho === 'string' ? trecho.slice(0, 120) : '',
    regra: REGRAS.includes(regra as RegraDePrazo) ? (regra as RegraDePrazo) : 'daqui-a',
    detectadoEm,
    estado: estado === 'criada' || estado === 'descartada' ? estado : 'aberta',
  };
}

export function normalizarEstadoRetornos(v: unknown): EstadoRetornos {
  const bruto = typeof v === 'object' && v !== null ? ((v as Record<string, unknown>).porChave as unknown) : null;
  const porChave: Record<string, SugestaoRetorno> = {};
  if (typeof bruto === 'object' && bruto !== null) {
    for (const x of Object.values(bruto as Record<string, unknown>)) {
      const s = normalizarSugestao(x);
      if (s) porChave[s.chave] = s;
    }
  }
  return { porChave };
}

/**
 * Registra uma detecção nova. Mesma data que já foi criada ou descartada: não volta a sugerir (o usuário já decidiu). Data diferente (o cliente mudou de ideia):
 * vale a nova, aberta. Sugestão aberta com a mesma data só atualiza o trecho.
 */
export function registrarSugestao(estado: EstadoRetornos, nova: { chave: string; nome: string } & RetornoDetectado, agoraMs: number): EstadoRetornos {
  const antiga = estado.porChave[nova.chave];
  if (antiga && antiga.data === nova.data && antiga.estado !== 'aberta') return estado;
  const sugestao: SugestaoRetorno = { chave: nova.chave, nome: nova.nome, data: nova.data, trecho: nova.trecho, regra: nova.regra, detectadoEm: antiga && antiga.data === nova.data ? antiga.detectadoEm : agoraMs, estado: 'aberta' };
  return podarSugestoes({ porChave: { ...estado.porChave, [nova.chave]: sugestao } }, agoraMs);
}

export function mudarEstadoDaSugestao(estado: EstadoRetornos, chave: string, novo: EstadoSugestao): EstadoRetornos {
  const s = estado.porChave[chave];
  return s ? { porChave: { ...estado.porChave, [chave]: { ...s, estado: novo } } } : estado;
}

/** Tira o que já não serve: aberta cuja data passou há mais de 7 dias, resolvida há mais de 30; no máximo 300 (as mais novas ficam). */
export function podarSugestoes(estado: EstadoRetornos, agoraMs: number, hoje: DataIso = diaDeHoje(new Date(agoraMs))): EstadoRetornos {
  const lista = Object.values(estado.porChave).filter((s) => {
    if (s.estado === 'aberta') return diferencaDias(hoje, s.data) <= DIAS_DEPOIS_DE_VENCIDA;
    return agoraMs - s.detectadoEm <= DIAS_DEPOIS_DE_RESOLVIDA * 86_400_000;
  });
  lista.sort((a, b) => b.detectadoEm - a.detectadoEm);
  return { porChave: Object.fromEntries(lista.slice(0, MAX_SUGESTOES_GUARDADAS).map((s) => [s.chave, s])) };
}

/** As sugestões abertas, da data mais próxima para a mais distante. */
export const sugestoesAbertas = (e: EstadoRetornos): SugestaoRetorno[] => Object.values(e.porChave).filter((s) => s.estado === 'aberta').sort((a, b) => a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome, 'pt-BR'));
