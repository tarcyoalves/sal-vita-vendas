// Atividade do atendente (0.7.86): contadores DIÁRIOS locais (dia no fuso de Fortaleza) do que o atendente fez no WhatsApp com a extensão, para o dono ver no
// CRM como a equipe está trabalhando. Regras PURAS: sem rede, sem chrome, sem banco. Quem grava é o RepositorioLocal; quem envia é o zap-extras-sync.ts.
//
// O que se conta (transparente ao atendente: a aba Hoje mostra a mesma linha que o dono vê):
//  - mensagens: as que o atendente MANDOU numa conversa individual, que surgem no fim da conversa aberta depois que ela abriu (nunca as antigas que já
//    estavam na tela, nunca as que aparecem ao rolar para cima), mais as da campanha;
//  - contatosFeitos: conversas DISTINTAS em que mandou mensagem no dia (identidade = hash do nome, a mesma do resto da extensão);
//  - agendamentos, leads criados e fases movidas: ações feitas por clique.
// Nunca se guarda o texto de nenhuma mensagem, nem o nome do contato: só o hash do nome, para contar conversas distintas.

import { hojeNoFuso, somarDias } from './datas';

export const DIAS_GUARDADOS = 31;
export const DIAS_ENVIADOS = 7;
export const MAX_CONTATOS_POR_DIA = 5000;
export const MAX_MENSAGENS_POR_DIA = 50_000;
/** Duas fontes (a conversa aberta e a campanha) viram a MESMA mensagem se caírem na mesma conversa em até 1 minuto. */
const JANELA_DEDUPE_MS = 90_000;
const MAX_RECENTES = 60;

/** Contadores de um dia (o formato que o CRM recebe) mais o que se guarda para não contar duas vezes. */
export interface DiaAtividade {
  contatosFeitos: number;
  contatosClientes: number;
  agendamentos: number;
  leadsCriados: number;
  fasesMovidas: number;
  mensagensEnviadas: number;
  /** Hash das conversas em que mandou mensagem hoje (para "distintas"). */
  contatos: string[];
  /** Quais dessas conversas são de cliente. */
  clientes: string[];
  /** Últimas mensagens contadas (conversa, instante, fonte): só para não contar a mesma mensagem pelas duas fontes. */
  recentes: Array<{ c: string; em: number; f: 'conversa' | 'campanha' }>;
}

export interface EstadoAtividade {
  versao: 1;
  /** Usuário do CRM a quem os números pertencem; outro usuário no computador recomeça do zero. */
  usuarioId: number | null;
  dias: Record<string, DiaAtividade>;
  /** Última mensagem contada (epoch ms), para o painel do dono ("último envio"). */
  ultimaMensagemEm: number | null;
  /** O que o CRM já confirmou: assinatura dos últimos 7 dias e quando. */
  confirmado: { assinatura: string; em: number } | null;
  /** Última tentativa de envio (epoch ms): limita o envio por marcação a 1 a cada 10 minutos. */
  tentouEm: number | null;
}

export type EventoAtividade =
  | { tipo: 'mensagem'; chave: string; cliente: boolean; fonte: 'conversa' | 'campanha'; quantidade?: number; em: number }
  | { tipo: 'agendamento' }
  | { tipo: 'lead' }
  | { tipo: 'fase' };

export const diaVazio = (): DiaAtividade => ({ contatosFeitos: 0, contatosClientes: 0, agendamentos: 0, leadsCriados: 0, fasesMovidas: 0, mensagensEnviadas: 0, contatos: [], clientes: [], recentes: [] });

export const estadoVazio = (): EstadoAtividade => ({ versao: 1, usuarioId: null, dias: {}, ultimaMensagemEm: null, confirmado: null, tentouEm: null });

const inteiro = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0);
const textos = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== '' && x.length <= 64))].slice(0, MAX_CONTATOS_POR_DIA) : []);
const ehData = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);

function normalizarDia(bruto: unknown): DiaAtividade {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const contatos = textos(o.contatos);
  const clientes = textos(o.clientes).filter((c) => contatos.includes(c));
  const recentes = (Array.isArray(o.recentes) ? o.recentes : [])
    .map((r) => (typeof r === 'object' && r !== null ? (r as Record<string, unknown>) : {}))
    .filter((r) => typeof r.c === 'string' && typeof r.em === 'number' && Number.isFinite(r.em) && (r.f === 'conversa' || r.f === 'campanha'))
    .map((r) => ({ c: r.c as string, em: r.em as number, f: r.f as 'conversa' | 'campanha' }))
    .slice(-MAX_RECENTES);
  return {
    // "Distintas": quando há a lista, ela manda; sem lista (backup de outro formato), vale o número guardado.
    contatosFeitos: contatos.length > 0 ? contatos.length : inteiro(o.contatosFeitos, MAX_CONTATOS_POR_DIA),
    contatosClientes: clientes.length > 0 ? clientes.length : Math.min(inteiro(o.contatosClientes, MAX_CONTATOS_POR_DIA), inteiro(o.contatosFeitos, MAX_CONTATOS_POR_DIA)),
    agendamentos: inteiro(o.agendamentos, MAX_CONTATOS_POR_DIA),
    leadsCriados: inteiro(o.leadsCriados, MAX_CONTATOS_POR_DIA),
    fasesMovidas: inteiro(o.fasesMovidas, MAX_CONTATOS_POR_DIA),
    mensagensEnviadas: inteiro(o.mensagensEnviadas, MAX_MENSAGENS_POR_DIA),
    contatos,
    clientes,
    recentes,
  };
}

/** Lê o que está guardado (ou veio de um backup antigo ou estranho). Nunca lança. */
export function normalizarEstadoAtividade(bruto: unknown): EstadoAtividade {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const dias: Record<string, DiaAtividade> = {};
  const brutoDias = typeof o.dias === 'object' && o.dias !== null ? (o.dias as Record<string, unknown>) : {};
  for (const [data, d] of Object.entries(brutoDias)) if (ehData(data)) dias[data] = normalizarDia(d);
  const conf = typeof o.confirmado === 'object' && o.confirmado !== null ? (o.confirmado as Record<string, unknown>) : null;
  return {
    versao: 1,
    usuarioId: typeof o.usuarioId === 'number' && Number.isFinite(o.usuarioId) ? o.usuarioId : null,
    dias: podar(dias, hojeNoFuso(new Date()), true),
    ultimaMensagemEm: typeof o.ultimaMensagemEm === 'number' && Number.isFinite(o.ultimaMensagemEm) ? o.ultimaMensagemEm : null,
    confirmado: conf && typeof conf.assinatura === 'string' && typeof conf.em === 'number' ? { assinatura: conf.assinatura, em: conf.em } : null,
    tentouEm: typeof o.tentouEm === 'number' && Number.isFinite(o.tentouEm) ? o.tentouEm : null,
  };
}

/** Só os últimos 31 dias (contando hoje). `tolerante`: datas do futuro (mais de 1 dia) são descartadas também. */
function podar(dias: Record<string, DiaAtividade>, hoje: string, tolerante = false): Record<string, DiaAtividade> {
  const minimo = somarDias(hoje, -(DIAS_GUARDADOS - 1));
  const maximo = somarDias(hoje, 1);
  const saida: Record<string, DiaAtividade> = {};
  for (const data of Object.keys(dias).sort()) if (data >= minimo && (!tolerante || data <= maximo)) saida[data] = dias[data]!;
  return saida;
}

/** Outro usuário no computador: os números do anterior não são dele. `null` (ainda não se sabe quem é) não zera nada; o primeiro login adota o que há. */
export function adotarUsuario(e: EstadoAtividade, usuarioId: number): EstadoAtividade {
  if (e.usuarioId === usuarioId) return e;
  if (e.usuarioId == null) return { ...e, usuarioId };
  return { ...estadoVazio(), usuarioId };
}

/** Aplica UM evento ao dia `hoje` (data AAAA-MM-DD). Devolve um estado novo. Idempotente para "a mesma conversa de novo". */
export function aplicarEvento(e: EstadoAtividade, ev: EventoAtividade, hoje: string): EstadoAtividade {
  const dia: DiaAtividade = { ...(e.dias[hoje] ?? diaVazio()) };
  let ultima = e.ultimaMensagemEm;
  if (ev.tipo === 'agendamento') dia.agendamentos = Math.min(MAX_CONTATOS_POR_DIA, dia.agendamentos + 1);
  else if (ev.tipo === 'lead') dia.leadsCriados = Math.min(MAX_CONTATOS_POR_DIA, dia.leadsCriados + 1);
  else if (ev.tipo === 'fase') dia.fasesMovidas = Math.min(MAX_CONTATOS_POR_DIA, dia.fasesMovidas + 1);
  else {
    const qtd = Math.max(1, Math.floor(ev.quantidade ?? 1));
    // A mesma mensagem vista pelas duas fontes (conversa aberta e campanha) não conta duas vezes.
    const outra = ev.fonte === 'conversa' ? 'campanha' : 'conversa';
    const repetida = dia.recentes.some((r) => r.c === ev.chave && r.f === outra && Math.abs(r.em - ev.em) <= JANELA_DEDUPE_MS);
    if (!repetida) {
      dia.mensagensEnviadas = Math.min(MAX_MENSAGENS_POR_DIA, dia.mensagensEnviadas + qtd);
      dia.recentes = [...dia.recentes, { c: ev.chave, em: ev.em, f: ev.fonte }].slice(-MAX_RECENTES);
      ultima = Math.max(ultima ?? 0, ev.em);
    }
    if (!dia.contatos.includes(ev.chave) && dia.contatos.length < MAX_CONTATOS_POR_DIA) {
      dia.contatos = [...dia.contatos, ev.chave];
      dia.contatosFeitos = dia.contatos.length;
    }
    if (ev.cliente && dia.contatos.includes(ev.chave) && !dia.clientes.includes(ev.chave)) {
      dia.clientes = [...dia.clientes, ev.chave];
      dia.contatosClientes = dia.clientes.length;
    }
  }
  return { ...e, dias: podar({ ...e.dias, [hoje]: dia }, hoje), ultimaMensagemEm: ultima };
}

// ── Backup: junta o que veio de um arquivo ─────────────────────────────────

/**
 * Restaura a atividade de um backup. Mesclar: dia a dia, o MAIOR valor de cada contador (igual ao servidor); as conversas distintas e as mensagens recentes somam.
 * Substituir: o backup troca tudo. Em qualquer caso o que o CRM já confirmou é esquecido (o próximo envio reenvia; o servidor guarda o maior valor, então não duplica).
 */
export function mesclarAtividade(atual: EstadoAtividade, vindo: EstadoAtividade, modo: 'mesclar' | 'substituir'): EstadoAtividade {
  if (modo === 'substituir') return { ...vindo, usuarioId: atual.usuarioId ?? vindo.usuarioId, confirmado: null, tentouEm: null };
  const dias: Record<string, DiaAtividade> = { ...atual.dias };
  for (const [data, d] of Object.entries(vindo.dias)) {
    const a = dias[data];
    if (!a) {
      dias[data] = d;
      continue;
    }
    const contatos = [...new Set([...a.contatos, ...d.contatos])].slice(0, MAX_CONTATOS_POR_DIA);
    const clientes = [...new Set([...a.clientes, ...d.clientes])].filter((c) => contatos.includes(c));
    dias[data] = {
      contatosFeitos: Math.max(a.contatosFeitos, d.contatosFeitos, contatos.length),
      contatosClientes: Math.max(a.contatosClientes, d.contatosClientes, clientes.length),
      agendamentos: Math.max(a.agendamentos, d.agendamentos),
      leadsCriados: Math.max(a.leadsCriados, d.leadsCriados),
      fasesMovidas: Math.max(a.fasesMovidas, d.fasesMovidas),
      mensagensEnviadas: Math.max(a.mensagensEnviadas, d.mensagensEnviadas),
      contatos,
      clientes,
      recentes: a.recentes,
    };
  }
  return { ...atual, dias: podar(dias, hojeNoFuso(new Date()), true), ultimaMensagemEm: Math.max(atual.ultimaMensagemEm ?? 0, vindo.ultimaMensagemEm ?? 0) || null, confirmado: null };
}

// ── O que vai ao CRM ────────────────────────────────────────────────────────

export interface DiaNoFio {
  data: string;
  contatosFeitos: number;
  contatosClientes: number;
  agendamentos: number;
  leadsCriados: number;
  fasesMovidas: number;
  mensagensEnviadas: number;
}

/** Os totais dos últimos 7 dias (só dias com alguma atividade), do mais antigo ao mais novo. Totais do dia, nunca incremento. */
export function diasParaEnvio(e: EstadoAtividade, hoje: string): DiaNoFio[] {
  const minimo = somarDias(hoje, -(DIAS_ENVIADOS - 1));
  const saida: DiaNoFio[] = [];
  for (const data of Object.keys(e.dias).sort()) {
    if (data < minimo || data > hoje) continue;
    const d = e.dias[data]!;
    const contatosFeitos = Math.min(MAX_CONTATOS_POR_DIA, d.contatosFeitos);
    const item: DiaNoFio = {
      data,
      contatosFeitos,
      contatosClientes: Math.min(contatosFeitos, d.contatosClientes),
      agendamentos: Math.min(MAX_CONTATOS_POR_DIA, d.agendamentos),
      leadsCriados: Math.min(MAX_CONTATOS_POR_DIA, d.leadsCriados),
      fasesMovidas: Math.min(MAX_CONTATOS_POR_DIA, d.fasesMovidas),
      mensagensEnviadas: Math.min(MAX_MENSAGENS_POR_DIA, d.mensagensEnviadas),
    };
    if (item.contatosFeitos + item.agendamentos + item.leadsCriados + item.fasesMovidas + item.mensagensEnviadas > 0) saida.push(item);
  }
  return saida;
}

export const assinaturaDosDias = (dias: readonly DiaNoFio[]): string => JSON.stringify(dias);

/** Há algo novo para o CRM? (a assinatura dos últimos 7 dias mudou desde o último envio confirmado) */
export function haNovidadeParaEnviar(e: EstadoAtividade, hoje: string): { dias: DiaNoFio[]; assinatura: string } | null {
  const dias = diasParaEnvio(e, hoje);
  if (dias.length === 0) return null;
  const assinatura = assinaturaDosDias(dias);
  return e.confirmado?.assinatura === assinatura ? null : { dias, assinatura };
}

// ── Texto da aba Hoje ───────────────────────────────────────────────────────

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** "Hoje: 12 contatos feitos, 3 agendados" (é o que o dono vê no painel dele). */
export function linhaDeHoje(e: EstadoAtividade, hoje: string): string {
  const d = e.dias[hoje];
  const feitos = d?.contatosFeitos ?? 0;
  const agendados = d?.agendamentos ?? 0;
  return `Hoje: ${plural(feitos, 'contato feito', 'contatos feitos')}, ${plural(agendados, 'agendado', 'agendados')}`;
}

// ── Mensagens que o atendente mandou: só as NOVAS no fim da conversa aberta ──

export interface MensagemVista {
  /** O id estável da mensagem no WhatsApp (data-id). */
  id: string;
  minha: boolean;
  /** Instante da mensagem (do carimbo de hora), se o WhatsApp mostra. */
  quandoMs: number | null;
}

export interface RastroConversa {
  chave: string;
  /** Ids das últimas mensagens vistas, na ordem da tela. */
  ids: string[];
  abertaEm: number;
}

const MAX_IDS_RASTRO = 300;

/**
 * Compara o que está na tela com o que já se viu da MESMA conversa. Conta como nova só a mensagem minha que (1) não estava antes, (2) aparece DEPOIS da
 * última que já se via (rolar para cima só acrescenta mensagens ANTES da primeira) e (3) se tem hora, não é anterior ao minuto em que a conversa abriu
 * (histórico que carrega devagar). Conversa diferente da anterior: recomeça sem contar nada. Se a última mensagem conhecida sumiu da tela, recomeça
 * sem contar (a falha cai sempre do lado de contar de menos).
 */
export function novasSaidas(rastro: RastroConversa | null, chave: string, mensagens: readonly MensagemVista[], agora: number): { rastro: RastroConversa; novas: MensagemVista[] } {
  const ids = mensagens.map((m) => m.id);
  const novo = (abertaEm: number): RastroConversa => ({ chave, ids: ids.slice(-MAX_IDS_RASTRO), abertaEm });
  if (!rastro || rastro.chave !== chave) return { rastro: novo(agora), novas: [] };
  const ultimaConhecida = rastro.ids[rastro.ids.length - 1];
  if (ultimaConhecida === undefined) {
    // A conversa abriu sem nenhuma mensagem na tela (ainda carregando, ou conversa vazia): só vale o que tiver hora de agora em diante.
    const minuto = Math.floor(rastro.abertaEm / 60_000) * 60_000;
    const novas = mensagens.filter((m) => m.minha && m.quandoMs != null && m.quandoMs >= minuto);
    return { rastro: { ...rastro, ids: ids.slice(-MAX_IDS_RASTRO) }, novas };
  }
  const pos = ids.lastIndexOf(ultimaConhecida);
  if (pos < 0) return { rastro: { ...rastro, ids: ids.slice(-MAX_IDS_RASTRO) }, novas: [] };
  const conhecidas = new Set(rastro.ids);
  const minuto = Math.floor(rastro.abertaEm / 60_000) * 60_000;
  const novas = mensagens.slice(pos + 1).filter((m) => m.minha && !conhecidas.has(m.id) && (m.quandoMs == null || m.quandoMs >= minuto));
  return { rastro: { ...rastro, ids: ids.slice(-MAX_IDS_RASTRO) }, novas };
}
