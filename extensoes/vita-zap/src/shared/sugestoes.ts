// Sugestões com um clique (v0.7.73). Funções PURAS: sem rede, sem chrome, sem DOM, sem timers.
//
// O dono cria regras simples ("Quando... Sugerir..."). A extensão as avalia SOMENTE quando uma conversa está aberta na tela e mostra,
// no máximo, 2 cartões. Uma sugestão NUNCA age sozinha: só o clique em "Aplicar" (ou "Usar", para resposta rápida) faz alguma coisa, e
// nenhuma ação envia mensagem. Resposta rápida: apenas põe o texto JÁ CADASTRADO pelo dono na caixa; nunca gera texto novo.
//
// Tudo local: as regras e o estado (silenciadas, contadores) vivem na configuração do CRM local (chrome.storage, via repositório) e
// entram no backup (formato 2, loja opcional "sugestoes").

import { partesNoFuso } from './datas';
import { normalizarTexto } from './nomes';
import { ehFase, rotuloDaFase, type Etiqueta, type Fase, type RespostaRapida } from './crm-tipos';
import { mesclarConfigSugestaoIa, normalizarConfigSugestaoIa, type ConfigSugestaoIa } from './sugestao-resposta';

// ── Tipos ───────────────────────────────────────────────────────────────────

export type Gatilho =
  /** A última mensagem RECEBIDA contém uma das palavras/expressões (sem acento, sem diferenciar maiúscula, palavra inteira). */
  | { tipo: 'palavras'; palavras: string[] }
  /** Contato novo: sem fase, sem nota, sem etiqueta, e a conversa foi vista pela primeira vez há pouco (ver JANELA_CONTATO_NOVO_H). */
  | { tipo: 'contato_novo' }
  /** A última mensagem da conversa é do cliente e já passaram `horas` sem resposta nossa. */
  | { tipo: 'sem_resposta_nossa'; horas: number }
  /** Agora está fora do expediente (horário configurável, fuso de Fortaleza) e a última mensagem é do cliente. */
  | { tipo: 'fora_expediente' };

export type AcaoSugerida =
  | { tipo: 'etiqueta'; etiqueta: string }
  | { tipo: 'etapa'; fase: Fase }
  | { tipo: 'lembrete'; quantidade: number; unidade: 'horas' | 'dias' }
  /** Resposta rápida JÁ cadastrada: por id, ou pelo texto que aparece no título/atalho (ex.: "ausen"). */
  | { tipo: 'resposta'; respostaId: string | null; procurar: string };

export interface RegraSugestao {
  id: string;
  nome: string;
  ligada: boolean;
  gatilho: Gatilho;
  acao: AcaoSugerida;
  /** Regra que já veio de exemplo (só para a tela dizer). */
  exemplo?: boolean;
}

export interface Expediente {
  /** 'HH:MM' */
  inicio: string;
  fim: string;
  /** Sábado é dia de expediente (até `sabadoFim`)? Domingo nunca é. */
  sabado: boolean;
  sabadoFim: string;
}

export interface ContadorRegra {
  aplicadas: number;
  agoraNao: number;
}

export interface ConfigSugestoes {
  /** Interruptor geral. Padrão: DESLIGADO. */
  ligadas: boolean;
  expediente: Expediente;
  regras: RegraSugestao[];
  /** `${regraId}|${chaveDoContato}` → até quando (epoch ms) a regra fica em silêncio para esse contato. */
  silenciadas: Record<string, number>;
  contadores: Record<string, ContadorRegra>;
  /** chaveDoContato → primeira vez (epoch ms) que a conversa foi vista com as sugestões ligadas. */
  vistos: Record<string, number>;
  /** 0.7.74: sugestão de resposta (opção do atendente + registro local de usos). Ausente = desligada. */
  sugestaoIa?: ConfigSugestaoIa;
}

// ── Constantes ──────────────────────────────────────────────────────────────

/** "Agora não" silencia a regra para o contato por este tempo. */
export const SILENCIO_MS = 24 * 3_600_000;
/** No máximo este tanto de cartões por conversa. */
export const MAX_SUGESTOES_VISIVEIS = 2;
/** "Contato novo": a conversa foi vista pela primeira vez há menos de tantas horas. */
export const JANELA_CONTATO_NOVO_H = 48;
export const MAX_REGRAS = 30;
const MAX_PALAVRAS = 20;
const MAX_VISTOS = 3000;
const MAX_SILENCIADAS = 1000;
const MAX_HORAS = 24 * 30;
const MAX_QUANTIDADE_LEMBRETE = 90;

export const EXPEDIENTE_PADRAO: Expediente = { inicio: '08:00', fim: '18:00', sabado: true, sabadoFim: '12:00' };

/** As 4 regras de exemplo. Todas DESLIGADAS: nenhuma vale até o dono ligar. */
export function regrasDeExemplo(): RegraSugestao[] {
  return [
    {
      id: 'exemplo-preco',
      nome: 'Perguntou preço, valor ou cotação',
      ligada: false,
      exemplo: true,
      gatilho: { tipo: 'palavras', palavras: ['preço', 'valor', 'cotação', 'quanto custa', 'quanto fica'] },
      acao: { tipo: 'etapa', fase: 'orcamento' },
    },
    { id: 'exemplo-novo', nome: 'Contato novo', ligada: false, exemplo: true, gatilho: { tipo: 'contato_novo' }, acao: { tipo: 'etapa', fase: 'novo' } },
    { id: 'exemplo-espera', nome: 'Cliente esperando há 4 horas', ligada: false, exemplo: true, gatilho: { tipo: 'sem_resposta_nossa', horas: 4 }, acao: { tipo: 'lembrete', quantidade: 1, unidade: 'horas' } },
    { id: 'exemplo-ausencia', nome: 'Fora do expediente', ligada: false, exemplo: true, gatilho: { tipo: 'fora_expediente' }, acao: { tipo: 'resposta', respostaId: null, procurar: 'ausen' } },
  ];
}

export function configSugestoesPadrao(): ConfigSugestoes {
  return { ligadas: false, expediente: { ...EXPEDIENTE_PADRAO }, regras: regrasDeExemplo(), silenciadas: {}, contadores: {}, vistos: {} };
}

// ── Leitura defensiva (storage, backup) ─────────────────────────────────────

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
const txt = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const inteiro = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : null);

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutosDe = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function normalizarExpediente(v: unknown): Expediente {
  const o = obj(v);
  const hora = (x: unknown, padrao: string): string => (typeof x === 'string' && HORA.test(x) ? x : padrao);
  let inicio = hora(o?.inicio, EXPEDIENTE_PADRAO.inicio);
  let fim = hora(o?.fim, EXPEDIENTE_PADRAO.fim);
  let sabadoFim = hora(o?.sabadoFim, EXPEDIENTE_PADRAO.sabadoFim);
  // Horário que não faz sentido (fim antes do início) volta ao padrão: a regra nunca fica "sempre fora" por engano.
  if (minutosDe(fim) <= minutosDe(inicio)) {
    inicio = EXPEDIENTE_PADRAO.inicio;
    fim = EXPEDIENTE_PADRAO.fim;
  }
  if (minutosDe(sabadoFim) <= minutosDe(inicio)) sabadoFim = EXPEDIENTE_PADRAO.sabadoFim;
  return { inicio, fim, sabado: o?.sabado === undefined ? EXPEDIENTE_PADRAO.sabado : o.sabado === true, sabadoFim };
}

function normalizarGatilho(v: unknown): Gatilho | null {
  const o = obj(v);
  switch (o?.tipo) {
    case 'palavras': {
      const lista = (Array.isArray(o.palavras) ? o.palavras : []).map((p) => txt(p, 60)?.trim() ?? '').filter((p) => normalizarTexto(p) !== '');
      const sem = [...new Set(lista)].slice(0, MAX_PALAVRAS);
      return sem.length > 0 ? { tipo: 'palavras', palavras: sem } : null;
    }
    case 'contato_novo':
      return { tipo: 'contato_novo' };
    case 'fora_expediente':
      return { tipo: 'fora_expediente' };
    case 'sem_resposta_nossa': {
      const horas = inteiro(o.horas, 1, MAX_HORAS);
      return horas != null ? { tipo: 'sem_resposta_nossa', horas } : null;
    }
    default:
      return null;
  }
}

function normalizarAcao(v: unknown): AcaoSugerida | null {
  const o = obj(v);
  switch (o?.tipo) {
    case 'etiqueta': {
      const nome = txt(o.etiqueta, 40)?.trim();
      return nome ? { tipo: 'etiqueta', etiqueta: nome } : null;
    }
    case 'etapa':
      return ehFase(o.fase) ? { tipo: 'etapa', fase: o.fase } : null;
    case 'lembrete': {
      const quantidade = inteiro(o.quantidade, 1, MAX_QUANTIDADE_LEMBRETE);
      return quantidade != null && (o.unidade === 'horas' || o.unidade === 'dias') ? { tipo: 'lembrete', quantidade, unidade: o.unidade } : null;
    }
    case 'resposta': {
      const procurar = txt(o.procurar, 60)?.trim() ?? '';
      const respostaId = txt(o.respostaId, 80);
      return respostaId || procurar ? { tipo: 'resposta', respostaId: respostaId || null, procurar } : null;
    }
    default:
      return null;
  }
}

function normalizarRegra(v: unknown): RegraSugestao | null {
  const o = obj(v);
  const id = txt(o?.id, 80);
  const nome = txt(o?.nome, 60)?.trim();
  const gatilho = normalizarGatilho(o?.gatilho);
  const acao = normalizarAcao(o?.acao);
  if (!o || !id || !nome || !gatilho || !acao) return null;
  return { id, nome, ligada: o.ligada === true, gatilho, acao, ...(o.exemplo === true ? { exemplo: true } : {}) };
}

function mapaDeNumeros(v: unknown, max: number): Record<string, number> {
  const r: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(v) ?? {})) if (typeof n === 'number' && Number.isFinite(n) && k.length <= 300) r[k] = n;
  const chaves = Object.keys(r);
  if (chaves.length <= max) return r;
  const manter = chaves.sort((a, b) => r[b] - r[a]).slice(0, max);
  return Object.fromEntries(manter.map((k) => [k, r[k]]));
}

/**
 * Aceita qualquer coisa e devolve uma configuração válida. Sem nada guardado = o padrão (desligado, com as 4 regras de exemplo desligadas).
 * Um backup/armazenamento antigo (sem este campo) volta exatamente ao padrão.
 */
export function normalizarConfigSugestoes(v: unknown): ConfigSugestoes {
  const o = obj(v);
  if (!o) return configSugestoesPadrao();
  const regras = (Array.isArray(o.regras) ? o.regras : []).map(normalizarRegra).filter((r): r is RegraSugestao => r != null);
  const ids = new Set<string>();
  const unicas = regras.filter((r) => (ids.has(r.id) ? false : (ids.add(r.id), true))).slice(0, MAX_REGRAS);
  const contadores: Record<string, ContadorRegra> = {};
  for (const [k, c] of Object.entries(obj(o.contadores) ?? {})) {
    const co = obj(c);
    const aplicadas = inteiro(co?.aplicadas, 0, 1_000_000);
    const agoraNao = inteiro(co?.agoraNao, 0, 1_000_000);
    if (aplicadas != null && agoraNao != null && k.length <= 80) contadores[k] = { aplicadas, agoraNao };
  }
  return {
    ligadas: o.ligadas === true,
    expediente: normalizarExpediente(o.expediente),
    regras: Array.isArray(o.regras) ? unicas : regrasDeExemplo(),
    silenciadas: mapaDeNumeros(o.silenciadas, MAX_SILENCIADAS),
    contadores,
    vistos: mapaDeNumeros(o.vistos, MAX_VISTOS),
    ...(o.sugestaoIa !== undefined ? { sugestaoIa: normalizarConfigSugestaoIa(o.sugestaoIa) } : {}),
  };
}

/** Lê as sugestões de uma configuração do CRM (campo opcional). */
export function sugestoesDaConfig(config: { sugestoes?: unknown } | null | undefined): ConfigSugestoes {
  return normalizarConfigSugestoes(config?.sugestoes);
}

// ── Palavras ────────────────────────────────────────────────────────────────

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A palavra/expressão aparece no texto como palavra INTEIRA (sem acento, sem diferenciar maiúscula)? "preco" não casa com "precoce". */
export function contemPalavraInteira(texto: string, palavra: string): boolean {
  const alvo = normalizarTexto(palavra);
  if (alvo === '') return false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapar(alvo)}(?![\\p{L}\\p{N}])`, 'u');
  return re.test(normalizarTexto(texto));
}

/** A primeira palavra da lista que aparece no texto, ou null. */
export function palavraAchada(texto: string, palavras: ReadonlyArray<string>): string | null {
  return palavras.find((p) => contemPalavraInteira(texto, p)) ?? null;
}

// ── Expediente ──────────────────────────────────────────────────────────────

/** Está dentro do expediente? Seg a sex: início até o fim (o minuto do fim já é fora). Sábado: só se ligado. Domingo: nunca. Fuso de Fortaleza. */
export function dentroDoExpediente(agora: Date, e: Expediente): boolean {
  const p = partesNoFuso(agora);
  const minuto = p.hora * 60 + p.minuto;
  if (p.diaSemana === 0) return false;
  if (p.diaSemana === 6) return e.sabado && minuto >= minutosDe(e.inicio) && minuto < minutosDe(e.sabadoFim);
  return minuto >= minutosDe(e.inicio) && minuto < minutosDe(e.fim);
}

// ── Avaliação ───────────────────────────────────────────────────────────────

export interface MensagemParaRegra {
  de: 'eu' | 'cliente';
  texto: string;
  /** epoch ms, ou null se o WhatsApp não mostrou a hora. */
  quando: number | null;
}

export interface ContextoSugestao {
  agora: Date;
  /** Chave do contato (a mesma da lista de conversas). */
  chave: string;
  nome: string;
  /** As últimas mensagens da conversa aberta, da mais antiga para a mais nova (leitura só do que já está na tela). */
  mensagens: ReadonlyArray<MensagemParaRegra>;
  contato: { fase?: Fase; notas: number; etiquetas: ReadonlyArray<string>; lembretesPendentes: number } | null;
  etiquetas: ReadonlyArray<Etiqueta>;
  respostas: ReadonlyArray<RespostaRapida>;
}

export type AcaoResolvida =
  | { tipo: 'etiqueta'; etiqueta: string }
  | { tipo: 'etapa'; fase: Fase }
  | { tipo: 'lembrete'; venceEm: number; quantidade: number; unidade: 'horas' | 'dias' }
  | { tipo: 'resposta'; resposta: RespostaRapida };

export interface Sugestao {
  regraId: string;
  regraNome: string;
  /** "mover para Orçamento" */
  acaoTexto: string;
  /** "cliente escreveu "preço"" */
  motivo: string;
  acao: AcaoResolvida;
  /** Rótulo do botão: "Aplicar" ou "Usar". */
  botao: 'Aplicar' | 'Usar';
}

export function chaveSilencio(regraId: string, chave: string): string {
  return `${regraId}|${chave}`;
}

export function estaSilenciada(cfg: ConfigSugestoes, regraId: string, chave: string, agora: Date): boolean {
  return (cfg.silenciadas[chaveSilencio(regraId, chave)] ?? 0) > agora.getTime();
}

function ultimaRecebida(ms: ReadonlyArray<MensagemParaRegra>): MensagemParaRegra | null {
  for (let i = ms.length - 1; i >= 0; i -= 1) if (ms[i].de === 'cliente') return ms[i];
  return null;
}

const HORA_EM_MS = 3_600_000;

/** O gatilho vale agora? Devolve o motivo em palavras simples, ou null. */
export function gatilhoVale(g: Gatilho, ctx: ContextoSugestao, cfg: ConfigSugestoes): string | null {
  const ultima = ctx.mensagens.length > 0 ? ctx.mensagens[ctx.mensagens.length - 1] : null;
  switch (g.tipo) {
    case 'palavras': {
      const msg = ultimaRecebida(ctx.mensagens);
      const achada = msg ? palavraAchada(msg.texto, g.palavras) : null;
      return achada ? `cliente escreveu "${achada}"` : null;
    }
    case 'contato_novo': {
      const c = ctx.contato;
      if (c && (c.fase || c.notas > 0 || c.etiquetas.length > 0)) return null;
      const visto = cfg.vistos[ctx.chave];
      // Primeira vez (ainda não gravada) ou vista há pouco: é contato novo.
      if (visto != null && ctx.agora.getTime() - visto > JANELA_CONTATO_NOVO_H * HORA_EM_MS) return null;
      return 'contato novo, sem fase, nota nem etiqueta';
    }
    case 'sem_resposta_nossa': {
      if (!ultima || ultima.de !== 'cliente' || ultima.quando == null) return null;
      const passou = ctx.agora.getTime() - ultima.quando;
      return passou >= g.horas * HORA_EM_MS ? `cliente espera há ${g.horas} h ou mais` : null;
    }
    case 'fora_expediente': {
      if (!ultima || ultima.de !== 'cliente') return null;
      return dentroDoExpediente(ctx.agora, cfg.expediente) ? null : 'fora do expediente';
    }
  }
}

const jaTemEtiqueta = (ctx: ContextoSugestao, nome: string): boolean => {
  const alvo = normalizarTexto(nome);
  const dela = ctx.etiquetas.find((e) => normalizarTexto(e.nome) === alvo);
  return dela != null && (ctx.contato?.etiquetas.includes(dela.id) ?? false);
};

/** Acha a resposta rápida JÁ cadastrada pelo dono: por id; senão pelo texto no título ou no atalho. Nunca inventa texto. */
export function acharResposta(respostas: ReadonlyArray<RespostaRapida>, a: Extract<AcaoSugerida, { tipo: 'resposta' }>): RespostaRapida | null {
  if (a.respostaId) {
    const r = respostas.find((x) => x.id === a.respostaId);
    if (r) return r;
  }
  const alvo = normalizarTexto(a.procurar);
  if (alvo === '') return null;
  return respostas.find((r) => normalizarTexto(r.titulo).includes(alvo) || normalizarTexto(r.atalho).includes(alvo)) ?? null;
}

/** A ação faz sentido agora? (já feita ou impossível = não sugere). */
function resolverAcao(a: AcaoSugerida, ctx: ContextoSugestao): { acao: AcaoResolvida; texto: string } | null {
  switch (a.tipo) {
    case 'etiqueta':
      return jaTemEtiqueta(ctx, a.etiqueta) ? null : { acao: { tipo: 'etiqueta', etiqueta: a.etiqueta }, texto: `aplicar a etiqueta "${a.etiqueta}"` };
    case 'etapa':
      return ctx.contato?.fase === a.fase ? null : { acao: { tipo: 'etapa', fase: a.fase }, texto: `mover para ${rotuloDaFase(a.fase)}` };
    case 'lembrete': {
      if ((ctx.contato?.lembretesPendentes ?? 0) > 0) return null;
      const ms = a.quantidade * (a.unidade === 'horas' ? HORA_EM_MS : 24 * HORA_EM_MS);
      const unidade = a.unidade === 'horas' ? (a.quantidade === 1 ? 'hora' : 'horas') : a.quantidade === 1 ? 'dia' : 'dias';
      return { acao: { tipo: 'lembrete', venceEm: ctx.agora.getTime() + ms, quantidade: a.quantidade, unidade: a.unidade }, texto: `criar lembrete em ${a.quantidade} ${unidade}` };
    }
    case 'resposta': {
      const r = acharResposta(ctx.respostas, a);
      return r ? { acao: { tipo: 'resposta', resposta: r }, texto: `usar a resposta rápida "${r.titulo}"` } : null;
    }
  }
}

/**
 * As sugestões da conversa aberta, na ordem das regras, no máximo `MAX_SUGESTOES_VISIVEIS`. Interruptor geral desligado = lista vazia.
 * Regra desligada, silenciada ("Agora não" há menos de 24 h), ou cuja ação já está feita/impossível não entra.
 */
export function sugestoesParaConversa(cfg: ConfigSugestoes, ctx: ContextoSugestao): Sugestao[] {
  if (!cfg.ligadas) return [];
  const saida: Sugestao[] = [];
  for (const regra of cfg.regras) {
    if (saida.length >= MAX_SUGESTOES_VISIVEIS) break;
    if (!regra.ligada || estaSilenciada(cfg, regra.id, ctx.chave, ctx.agora)) continue;
    const motivo = gatilhoVale(regra.gatilho, ctx, cfg);
    if (!motivo) continue;
    const r = resolverAcao(regra.acao, ctx);
    if (!r) continue;
    saida.push({ regraId: regra.id, regraNome: regra.nome, acaoTexto: r.texto, motivo, acao: r.acao, botao: r.acao.tipo === 'resposta' ? 'Usar' : 'Aplicar' });
  }
  return saida;
}

/** "Sugestão: mover para Orçamento (cliente escreveu "preço")." */
export function textoDaSugestao(s: Pick<Sugestao, 'acaoTexto' | 'motivo'>): string {
  return `Sugestão: ${s.acaoTexto} (${s.motivo}).`;
}

/** A linha que fica na nota do contato quando a sugestão é aplicada. */
export function textoDaNota(s: Pick<Sugestao, 'acaoTexto' | 'motivo'>): string {
  return `Sugestão aplicada: ${s.acaoTexto} (${s.motivo}).`;
}

// ── Mudanças de estado (todas devolvem uma configuração nova) ───────────────

/** "Agora não": silencia a regra para o contato por 24 h e conta. */
export function silenciar(cfg: ConfigSugestoes, regraId: string, chave: string, agora: Date): ConfigSugestoes {
  const c = cfg.contadores[regraId] ?? { aplicadas: 0, agoraNao: 0 };
  return { ...cfg, silenciadas: { ...cfg.silenciadas, [chaveSilencio(regraId, chave)]: agora.getTime() + SILENCIO_MS }, contadores: { ...cfg.contadores, [regraId]: { ...c, agoraNao: c.agoraNao + 1 } } };
}

/** Aplicou: conta, e não repete a mesma sugestão para o contato nas próximas 24 h (ex.: a resposta rápida segue sendo a última mensagem do cliente). */
export function registrarAplicada(cfg: ConfigSugestoes, regraId: string, chave: string, agora: Date): ConfigSugestoes {
  const c = cfg.contadores[regraId] ?? { aplicadas: 0, agoraNao: 0 };
  return { ...cfg, silenciadas: { ...cfg.silenciadas, [chaveSilencio(regraId, chave)]: agora.getTime() + SILENCIO_MS }, contadores: { ...cfg.contadores, [regraId]: { ...c, aplicadas: c.aplicadas + 1 } } };
}

/** Anota que a conversa foi vista (só a primeira vez conta para "contato novo"). Devolve a MESMA configuração se nada mudou. */
export function registrarVisto(cfg: ConfigSugestoes, chave: string, agora: Date): ConfigSugestoes {
  if (cfg.vistos[chave] != null) return cfg;
  return { ...cfg, vistos: { ...cfg.vistos, [chave]: agora.getTime() } };
}

/** Tira o que já venceu (silêncios) e as conversas vistas há muito tempo. Devolve a mesma configuração se nada saiu. */
export function podar(cfg: ConfigSugestoes, agora: Date): ConfigSugestoes {
  const t = agora.getTime();
  const silenciadas = Object.fromEntries(Object.entries(cfg.silenciadas).filter(([, ate]) => ate > t));
  const limite = t - 60 * 24 * HORA_EM_MS;
  const vistos = Object.fromEntries(Object.entries(cfg.vistos).filter(([, quando]) => quando >= limite));
  const mudou = Object.keys(silenciadas).length !== Object.keys(cfg.silenciadas).length || Object.keys(vistos).length !== Object.keys(cfg.vistos).length;
  return mudou ? { ...cfg, silenciadas, vistos } : cfg;
}

// ── Descrições para a tela de configuração ──────────────────────────────────

export function descreverGatilho(g: Gatilho): string {
  switch (g.tipo) {
    case 'palavras':
      return `a última mensagem do cliente tiver: ${g.palavras.join(', ')}`;
    case 'contato_novo':
      return 'o contato for novo (sem fase, nota nem etiqueta)';
    case 'sem_resposta_nossa':
      return `o cliente estiver esperando há ${g.horas} h ou mais`;
    case 'fora_expediente':
      return 'for fora do expediente e o cliente tiver escrito por último';
  }
}

export function descreverAcao(a: AcaoSugerida, respostas: ReadonlyArray<RespostaRapida> = []): string {
  switch (a.tipo) {
    case 'etiqueta':
      return `aplicar a etiqueta "${a.etiqueta}"`;
    case 'etapa':
      return `mover para ${rotuloDaFase(a.fase)}`;
    case 'lembrete':
      return `criar lembrete em ${a.quantidade} ${a.unidade === 'horas' ? (a.quantidade === 1 ? 'hora' : 'horas') : a.quantidade === 1 ? 'dia' : 'dias'}`;
    case 'resposta': {
      const r = acharResposta(respostas, a);
      return r ? `usar a resposta rápida "${r.titulo}"` : `usar uma resposta rápida${a.procurar ? ` com "${a.procurar}" no título` : ''} (nenhuma encontrada agora)`;
    }
  }
}

// ── Backup ──────────────────────────────────────────────────────────────────

/**
 * Junta a configuração de um backup com a de agora.
 * - 'mesclar': o que já existe vence (interruptor geral, horário, regras de mesmo id); entram as regras novas do backup.
 *   Se o dono nunca mexeu nas sugestões neste computador (`atualExiste` false), vale o backup inteiro.
 * - 'substituir': vale o backup, inclusive o interruptor geral (foi o dono que o deixou assim, e escolheu "substituir tudo").
 */
export function mesclarSugestoes(atual: ConfigSugestoes, vindo: ConfigSugestoes, modo: 'mesclar' | 'substituir', atualExiste = true): ConfigSugestoes {
  if (modo === 'substituir' || !atualExiste) return vindo;
  const ids = new Set(atual.regras.map((r) => r.id));
  const contadores = { ...vindo.contadores };
  for (const [id, c] of Object.entries(atual.contadores)) {
    const v = contadores[id];
    contadores[id] = v ? { aplicadas: Math.max(v.aplicadas, c.aplicadas), agoraNao: Math.max(v.agoraNao, c.agoraNao) } : c;
  }
  const silenciadas = { ...vindo.silenciadas };
  for (const [k, ate] of Object.entries(atual.silenciadas)) silenciadas[k] = Math.max(silenciadas[k] ?? 0, ate);
  return {
    ...atual,
    regras: [...atual.regras, ...vindo.regras.filter((r) => !ids.has(r.id))].slice(0, MAX_REGRAS),
    silenciadas,
    contadores,
    vistos: { ...vindo.vistos, ...atual.vistos },
    ...(atual.sugestaoIa || vindo.sugestaoIa ? { sugestaoIa: mesclarConfigSugestaoIa(atual.sugestaoIa ?? normalizarConfigSugestaoIa(undefined), vindo.sugestaoIa ?? normalizarConfigSugestaoIa(undefined)) } : {}),
  };
}
