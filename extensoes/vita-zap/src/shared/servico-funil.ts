// Funil da equipe no CRM (zapFunil.*, 0.7.72). Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`. Cada função é UMA chamada ao CRM
// e nasce de uma ação do usuário (abrir a aba Funil, mover/tirar/transferir, abrir o histórico): NADA aqui roda por timer nem por consulta periódica.
// Só telefone, hash do nome, nome, fase, datas e observação da transferência trafegam: nunca texto de mensagem.
// A ORDEM e os lotes ficam com quem orquestra (shared/funil-sync.ts): aqui cada chamada é um lote de até 200 contatos.

import type { UsuarioCrm } from './crm-remoto';
import type { ErroCrm, TipoErro } from './crm-rede';
import type { ResponsavelFunil } from './crm-tipos';
import {
  atendentesDoServidor,
  historicoDoServidor,
  LOTE_FUNIL,
  listaDoServidor,
  MAX_OBS_TRANSFERENCIA,
  resultadoSalvarDoServidor,
  type Atendente,
  type EventoHistorico,
  type ItemParaSalvar,
  type ListaRemota,
  type ResultadoItemSalvar,
} from './funil-remoto';
import type { ApoioAgendamentos } from './servico-agendamentos';

export type ApoioFunil = Pick<ApoioAgendamentos, 'consultar' | 'alterar' | 'chamar' | 'relogio'> & { usuario(): Promise<UsuarioCrm | null> };

export type FalhaFunil = { ok: false; motivo: string; tipo: TipoErro | 'sem-login' | 'resposta' };
export type ResultadoFunil<T> = ({ ok: true } & T) | FalhaFunil;

const SEM_LOGIN: FalhaFunil = { ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' };
const RESPOSTA_ESTRANHA = (o: string): FalhaFunil => ({ ok: false, motivo: `resposta inesperada do CRM ao ${o}`, tipo: 'resposta' });

/** Texto em português para o erro do CRM (as frases do servidor já vêm em português: transferir, destino inválido, conflito). */
export function motivoFunil(e: ErroCrm): string {
  const msg = e.mensagem.trim();
  if (e.tipo === 'nao-encontrado' && /procedure/i.test(msg)) return 'o servidor do CRM ainda não tem o funil da equipe (o CRM precisa estar atualizado)';
  if (e.tipo === 'validacao' && /^[[{]/.test(msg)) return 'O CRM recusou os dados enviados.';
  return msg;
}

const falha = (e: ErroCrm): FalhaFunil => ({ ok: false, motivo: motivoFunil(e), tipo: e.tipo });

/** Lista completa do funil que o usuário enxerga (atendente: só os dele; gestor: todos). Sem `desde`: a verdade atual. */
export async function listarFunil(ap: ApoioFunil): Promise<ResultadoFunil<{ lista: ListaRemota }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const r = await ap.chamar(() => ap.consultar<unknown>('zapFunil.listar'));
  if (!r.ok) return falha(r.erro);
  const lista = listaDoServidor(r.valor, ap.relogio());
  return lista ? { ok: true, lista } : RESPOSTA_ESTRANHA('listar o funil');
}

/** UM lote (até 200) de fases. Um resultado por item, na ordem enviada. */
export async function salvarFunil(ap: ApoioFunil, itens: ItemParaSalvar[]): Promise<ResultadoFunil<{ resultados: ResultadoItemSalvar[] }>> {
  if (itens.length === 0) return { ok: true, resultados: [] };
  if (itens.length > LOTE_FUNIL) return { ok: false, motivo: `lote grande demais (${itens.length}; o máximo é ${LOTE_FUNIL})`, tipo: 'validacao' };
  const u = await ap.usuario();
  if (!u) return SEM_LOGIN;
  const entrada = { itens: itens.map((i) => ({ ...i, ...(i.faseDesde ? { faseDesde: new Date(i.faseDesde) } : {}) })) };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapFunil.salvar', entrada));
  if (!r.ok) return falha(r.erro);
  const resultados = resultadoSalvarDoServidor(r.valor, u.id);
  return resultados ? { ok: true, resultados } : RESPOSTA_ESTRANHA('salvar o funil');
}

export interface PedidoTransferencia {
  telefone?: string;
  nomeHash: string;
  paraUserId: number;
  obs?: string;
}

export async function transferirFunil(ap: ApoioFunil, p: PedidoTransferencia): Promise<ResultadoFunil<{ responsavel: ResponsavelFunil }>> {
  const u = await ap.usuario();
  if (!u) return SEM_LOGIN;
  const obs = p.obs?.trim().slice(0, MAX_OBS_TRANSFERENCIA);
  const entrada = { ...(p.telefone ? { telefone: p.telefone } : {}), nomeHash: p.nomeHash, paraUserId: p.paraUserId, ...(obs ? { obs } : {}) };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapFunil.transferir', entrada));
  if (!r.ok) return falha(r.erro);
  const o = (typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
  if (o.ok !== true) return RESPOSTA_ESTRANHA('transferir o contato');
  const userId = typeof o.responsavelUserId === 'number' ? o.responsavelUserId : p.paraUserId;
  const nome = typeof o.responsavelNome === 'string' && o.responsavelNome.trim() !== '' ? o.responsavelNome : null;
  return { ok: true, responsavel: { userId, nome, meu: userId === u.id } };
}

export async function atendentesFunil(ap: ApoioFunil): Promise<ResultadoFunil<{ itens: Atendente[] }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const r = await ap.chamar(() => ap.consultar<unknown>('zapFunil.atendentes'));
  if (!r.ok) return falha(r.erro);
  const itens = atendentesDoServidor(r.valor);
  return itens ? { ok: true, itens } : RESPOSTA_ESTRANHA('listar os atendentes');
}

export async function historicoFunil(ap: ApoioFunil, p: { telefone?: string; nomeHash: string; limite?: number }): Promise<ResultadoFunil<{ itens: EventoHistorico[] }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const entrada = { ...(p.telefone ? { telefone: p.telefone } : {}), nomeHash: p.nomeHash, ...(p.limite ? { limite: Math.max(1, Math.min(100, Math.floor(p.limite))) } : {}) };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapFunil.historico', entrada));
  if (!r.ok) return falha(r.erro);
  const itens = historicoDoServidor(r.valor);
  return itens ? { ok: true, itens } : RESPOSTA_ESTRANHA('ler o histórico');
}
