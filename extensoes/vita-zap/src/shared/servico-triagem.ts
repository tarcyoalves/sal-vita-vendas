// Triagem (0.7.75) com o CRM: duas chamadas, as duas disparadas por clique ou pelo fim de uma varredura, nunca por timer.
//  - zapCrm.situacaoLembretes (consulta): UMA por varredura completa e uma por clique em "Atualizar". Não há cache aqui: quem chama
//    (o painel) guarda o resultado com a data e recalcula a triagem sem voltar ao CRM.
//  - zapIa.triarConversa (mutação): UMA conversa por chamada, só quando o atendente pede "Analisar com IA". As últimas mensagens vão
//    limpas de CPF/CNPJ/telefone/e-mail/PIX (aqui de novo, mesmo que quem chamou já tenha limpado). A IA só devolve texto: nada é enviado.
// Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`.

import type { ErroCrm } from './crm-rede';
import type { Fase } from './crm-tipos';
import { hojeNoFuso } from './datas';
import { orientacoesParaEnvio } from './orientacoes';
import { MAX_MENSAGENS, MAX_TEXTO_MENSAGEM, limparDadosPessoais, primeiroNomeDe, type MensagemParaIa } from './sugestao-resposta';
import { lerTriagemIa, MAX_LEMBRETES_CRM, type TriagemIa } from './triagem-estado';
import type { LembreteDoCrm, SnapshotCrm } from './triagem';

type Chamada<T> = { ok: true; valor: T } | { ok: false; erro: ErroCrm };

export interface ApoioTriagem {
  /** Orientações do dono (lidas pelo ServicoCrm a cada chamada). */
  orientacoes?: string;
  temLogin: () => Promise<boolean>;
  agora: () => number;
  consultar<T>(caminho: string, entrada?: unknown): Promise<T>;
  alterar<T>(caminho: string, entrada?: unknown): Promise<T>;
  chamar<T>(fn: () => Promise<T>): Promise<Chamada<T>>;
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

export type ResultadoSituacaoLembretes = { ok: true; valor: SnapshotCrm } | { ok: false; situacao: 'sem-login' | 'falhou'; motivo: string };

function motivoDoErro(e: ErroCrm): string {
  if (e.tipo === 'nao-encontrado') return 'o servidor do CRM ainda não tem esta consulta (o CRM precisa estar atualizado)';
  if (e.tipo === 'nao-autenticado' || e.tipo === 'credenciais' || e.tipo === 'ip') return 'a sessão do CRM caiu: entre de novo na aba Dados';
  return `CRM indisponível (${e.mensagem})`;
}

const paraMs = (v: unknown): number => (v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN);

/** Lê a lista do servidor de forma defensiva. Fora do contrato → null. */
export function snapshotDoServidor(bruto: unknown, em: number): SnapshotCrm | null {
  const o = obj(bruto);
  if (!Array.isArray(o.itens)) return null;
  const itens: LembreteDoCrm[] = [];
  for (const x of o.itens) {
    const t = obj(x);
    const ms = paraMs(t.reminderDate);
    if (typeof t.taskId !== 'number' || typeof t.titulo !== 'string' || !Number.isFinite(ms) || (t.situacao !== 'futuro' && t.situacao !== 'vencido')) continue;
    itens.push({ taskId: t.taskId, titulo: t.titulo.slice(0, 80), telefone: typeof t.telefone === 'string' && t.telefone.trim() !== '' ? t.telefone.trim() : null, venceEm: ms, situacao: t.situacao });
    if (itens.length >= MAX_LEMBRETES_CRM) break;
  }
  return { em, truncado: o.truncado === true, itens };
}

/** UMA consulta ao CRM com os lembretes futuros e vencidos dos leads do atendente. Sem login: nenhuma chamada. */
export async function situacaoLembretes(ap: ApoioTriagem): Promise<ResultadoSituacaoLembretes> {
  if (!(await ap.temLogin())) return { ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapCrm.situacaoLembretes'));
  if (!r.ok) return { ok: false, situacao: 'falhou', motivo: motivoDoErro(r.erro) };
  const snap = snapshotDoServidor(r.valor, ap.agora());
  if (snap === null) return { ok: false, situacao: 'falhou', motivo: 'resposta inesperada do CRM' };
  return { ok: true, valor: snap };
}

// ── IA ───────────────────────────────────────────────────────────────────────

export interface PedidoTriagemIa {
  mensagens: MensagemParaIa[];
  primeiroNome?: string;
  fase?: Fase;
  diasSemConversa?: number;
}

export type MotivoFalhaTriagem = 'sessao' | 'indisponivel' | 'limite' | 'rede' | 'outro';
export type ResultadoTriagemIa = { ok: true; valor: TriagemIa } | { ok: false; erro: ErroCrm; motivo: MotivoFalhaTriagem };

export const TEXTOS_TRIAGEM_IA = {
  semLogin: 'Entre no CRM (aba Dados) para analisar com a IA.',
  indisponivel: 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado nem alterado.',
  limite: 'Limite diário de análises da IA atingido para o seu usuário. Volta a liberar amanhã.',
  generico: 'Não consegui analisar com a IA agora. Nada foi enviado nem alterado.',
  desatualizado: 'O servidor do CRM ainda não tem a análise com IA (o CRM precisa estar atualizado).',
} as const;

const falha = (motivo: MotivoFalhaTriagem, tipo: ErroCrm['tipo'], mensagem: string): { ok: false; erro: ErroCrm; motivo: MotivoFalhaTriagem } => ({ ok: false, erro: { tipo, mensagem }, motivo });

function erroTraduzido(e: ErroCrm): { ok: false; erro: ErroCrm; motivo: MotivoFalhaTriagem } {
  if (e.tipo === 'nao-autenticado' || e.tipo === 'credenciais' || e.tipo === 'ip') return falha('sessao', e.tipo, TEXTOS_TRIAGEM_IA.semLogin);
  if (e.tipo === 'rede') return falha('rede', 'rede', e.mensagem || TEXTOS_TRIAGEM_IA.generico);
  if (e.tipo === 'nao-encontrado') return falha('outro', 'nao-encontrado', TEXTOS_TRIAGEM_IA.desatualizado);
  if (e.status === 429 || e.tipo === 'limite') return falha('limite', e.tipo, TEXTOS_TRIAGEM_IA.limite);
  if (e.status === 503) return falha('indisponivel', e.tipo, TEXTOS_TRIAGEM_IA.indisponivel);
  return falha('outro', e.tipo, TEXTOS_TRIAGEM_IA.generico);
}

/** Pede a triagem de UMA conversa. Limpa de novo os dados pessoais antes de sair. */
export async function triarConversaComIa(ap: ApoioTriagem, pedido: PedidoTriagemIa): Promise<ResultadoTriagemIa> {
  if (!(await ap.temLogin())) return falha('sessao', 'nao-autenticado', TEXTOS_TRIAGEM_IA.semLogin);
  const mensagens = pedido.mensagens
    .slice(-MAX_MENSAGENS)
    .map((m) => ({ de: m.de === 'nos' ? ('nos' as const) : ('cliente' as const), texto: limparDadosPessoais(String(m.texto ?? '')).slice(0, MAX_TEXTO_MENSAGEM) }));
  if (mensagens.length === 0) return falha('outro', 'validacao', 'Não há mensagens para a IA ler.');
  const nome = primeiroNomeDe(pedido.primeiroNome ?? '');
  const entrada = {
    mensagens,
    ...(nome !== '' ? { primeiroNome: nome } : {}),
    ...(pedido.fase ? { fase: pedido.fase } : {}),
    ...(typeof pedido.diasSemConversa === 'number' && Number.isFinite(pedido.diasSemConversa) ? { diasSemConversa: Math.max(0, Math.min(3650, Math.round(pedido.diasSemConversa))) } : {}),
    ...orientacoesParaEnvio(ap.orientacoes),
  };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapIa.triarConversa', entrada));
  if (!r.ok) return erroTraduzido(r.erro);
  const o = obj(r.valor);
  if (o.ok !== true) {
    const codigo = o.codigo;
    if (codigo === 'limite_diario') return falha('limite', 'limite', TEXTOS_TRIAGEM_IA.limite);
    if (codigo === 'ia_indisponivel') return falha('indisponivel', 'servidor', TEXTOS_TRIAGEM_IA.indisponivel);
    return falha('outro', 'servidor', TEXTOS_TRIAGEM_IA.generico);
  }
  const triagem = lerTriagemIa(o.triagem, hojeNoFuso(new Date(ap.agora())));
  if (triagem === null) return falha('outro', 'servidor', TEXTOS_TRIAGEM_IA.generico);
  return { ok: true, valor: triagem };
}
