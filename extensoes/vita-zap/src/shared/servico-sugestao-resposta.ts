// Sugestão de resposta com IA (v0.7.74) sobre o cliente do CRM: duas chamadas, as duas disparadas por clique ou pelo desenho de uma
// conversa aberta, nunca por timer.
//  - zapIa.estadoSugestaoResposta (consulta): o admin ligou a função? O resultado vale 1 hora (guardado no armazenamento da extensão)
//    e só um clique em "Sugerir resposta" força uma consulta nova. Sem login no CRM não há consulta nenhuma.
//  - zapIa.sugerirResposta (mutação): as últimas mensagens da conversa (já limpas) vão ao servidor e voltam 1 ou 2 textos.
// A IA roda no SERVIDOR do CRM (a extensão nunca tem chave de IA) e só devolve texto: nada aqui envia mensagem de WhatsApp.
// Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`.

import type { ErroCrm } from './crm-rede';
import { TERMOS_PROIBIDOS } from './followup-estilo';
import { orientacoesParaEnvio } from './orientacoes';
import {
  MAX_ESTILO,
  MAX_MENSAGENS,
  MAX_TEXTO_MENSAGEM,
  estadoAdminValeSemRede,
  limparDadosPessoais,
  normalizarEstadoAdmin,
  primeiroNomeDe,
  traduzirErro,
  type EstadoAdminGuardado,
  type MotivoFalha,
  type PedidoSugestao,
} from './sugestao-resposta';
import { contemLink } from './texto';

/** Onde fica guardado "o admin ligou?" (chrome.storage da extensão, pelo ArmazemChaves). */
export const CHAVE_ESTADO_SUGESTAO = 'vz.ia.sugestaoResposta';

export type ResultadoEstadoSugestao =
  | { ok: true; valor: { ligado: boolean; consultadoEm: number } }
  | { ok: false; erro: ErroCrm; motivo: MotivoFalha };

export type ResultadoSugestao = { ok: true; valor: { sugestoes: string[] } } | { ok: false; erro: ErroCrm; motivo: MotivoFalha };

type Chamada<T> = { ok: true; valor: T } | { ok: false; erro: ErroCrm };

export interface ApoioSugestao {
  /** Orientações do dono (lidas pelo ServicoCrm a cada chamada). */
  orientacoes?: string;
  /** O jeito de escrever do dono (aba Follow-up), lido só quando o atendente pede uma sugestão. */
  estilo: () => Promise<string>;
  /** Há login no CRM? Sem login nenhuma chamada é feita. */
  logado: boolean;
  agora: () => number;
  consultar<T>(caminho: string, entrada?: unknown): Promise<T>;
  alterar<T>(caminho: string, entrada?: unknown): Promise<T>;
  chamar<T>(fn: () => Promise<T>): Promise<Chamada<T>>;
  ler<T>(chave: string, padrao: T): Promise<T>;
  gravar(chave: string, valor: unknown): Promise<void>;
}

function obj(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

function falha(motivo: MotivoFalha, erro: ErroCrm): { ok: false; erro: ErroCrm; motivo: MotivoFalha } {
  return { ok: false, erro, motivo };
}

function semLogin(): { ok: false; erro: ErroCrm; motivo: MotivoFalha } {
  const t = traduzirErro({ tipo: 'nao-autenticado', mensagem: '' });
  return falha(t.motivo, { tipo: 'nao-autenticado', mensagem: t.mensagem });
}

function erroTraduzido(erro: ErroCrm): { ok: false; erro: ErroCrm; motivo: MotivoFalha } {
  const t = traduzirErro(erro);
  return falha(t.motivo, { ...erro, mensagem: t.mensagem });
}

/** O admin ligou a sugestão de resposta? Usa o que está guardado por até 1 hora; `forcar` (clique) vai ao servidor. */
export async function estadoSugestaoResposta(ap: ApoioSugestao, forcar: boolean): Promise<ResultadoEstadoSugestao> {
  if (!ap.logado) return semLogin();
  const agora = ap.agora();
  const guardado = normalizarEstadoAdmin(await ap.ler<unknown>(CHAVE_ESTADO_SUGESTAO, null));
  if (!forcar) {
    const regra = estadoAdminValeSemRede(guardado, agora);
    if (regra === 'usar' && guardado) return { ok: true, valor: { ligado: guardado.ligado, consultadoEm: guardado.em } };
    if (regra === 'esperar') return falha('rede', { tipo: 'rede', mensagem: 'A última consulta ao CRM falhou. Vou tentar de novo em alguns minutos.' });
  }
  const r = await ap.chamar(() => ap.consultar<unknown>('zapIa.estadoSugestaoResposta'));
  if (!r.ok) {
    const g: EstadoAdminGuardado = { ligado: guardado?.ligado ?? false, em: guardado?.em ?? 0, tentativaEm: agora };
    await ap.gravar(CHAVE_ESTADO_SUGESTAO, g).catch(() => undefined);
    return erroTraduzido(r.erro);
  }
  const ligado = obj(r.valor).ligado === true;
  await ap.gravar(CHAVE_ESTADO_SUGESTAO, { ligado, em: agora, tentativaEm: agora } satisfies EstadoAdminGuardado).catch(() => undefined);
  return { ok: true, valor: { ligado, consultadoEm: agora } };
}

/** Segunda checagem no cliente (a primeira é a do servidor): sem link, sem "R$"/"%", sem os termos proibidos da marca. */
export function sugestaoSeguraNoCliente(texto: string): boolean {
  const t = texto.trim();
  if (t === '' || t.length > 400) return false;
  const baixo = t.toLowerCase();
  if (TERMOS_PROIBIDOS.some((x) => baixo.includes(x))) return false;
  if (contemLink(t)) return false;
  return !/r\$|%/i.test(t);
}

/** Pede 1 ou 2 sugestões. Limpa de novo CPF/CNPJ/telefone/e-mail/PIX antes de sair, mesmo que quem chamou já tenha limpado. */
export async function sugerirResposta(ap: ApoioSugestao, pedido: PedidoSugestao): Promise<ResultadoSugestao> {
  if (!ap.logado) return semLogin();
  const mensagens = pedido.mensagens
    .slice(-MAX_MENSAGENS)
    .map((m) => ({ de: m.de === 'nos' ? ('nos' as const) : ('cliente' as const), texto: limparDadosPessoais(String(m.texto ?? '')).slice(0, MAX_TEXTO_MENSAGEM) }));
  if (mensagens.length === 0) return falha('outro', { tipo: 'validacao', mensagem: 'Não há mensagens para a IA ler.' });
  const nome = primeiroNomeDe(pedido.primeiroNome ?? '');
  const estiloBruto = pedido.estilo ?? (await ap.estilo().catch(() => ''));
  const estilo = limparDadosPessoais(estiloBruto).slice(0, MAX_ESTILO).trim();
  const entrada = { mensagens, ...(nome !== '' ? { primeiroNome: nome } : {}), ...(estilo !== '' ? { estilo } : {}), ...orientacoesParaEnvio(ap.orientacoes) };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapIa.sugerirResposta', entrada));
  if (!r.ok) {
    const t = erroTraduzido(r.erro);
    // O servidor disse que está desligada: o botão some na próxima conversa, sem esperar a hora de validade.
    if (t.motivo === 'desligada') await ap.gravar(CHAVE_ESTADO_SUGESTAO, { ligado: false, em: ap.agora(), tentativaEm: ap.agora() } satisfies EstadoAdminGuardado).catch(() => undefined);
    return t;
  }
  const lista = obj(r.valor).sugestoes;
  const textos = (Array.isArray(lista) ? lista : [])
    .filter((s): s is string => typeof s === 'string')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(sugestaoSeguraNoCliente)
    .slice(0, 2);
  if (textos.length === 0) {
    const t = traduzirErro({ tipo: 'validacao', mensagem: 'sugestão segura', status: 422 });
    return falha(t.motivo, { tipo: 'validacao', mensagem: t.mensagem });
  }
  return { ok: true, valor: { sugestoes: textos } };
}
