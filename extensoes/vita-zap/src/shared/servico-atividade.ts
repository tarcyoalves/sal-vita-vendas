// Atividade diária do atendente no CRM (zapAtividade.*, 0.7.86). ÚNICO arquivo da extensão que escreve `zapAtividade.` (um teste de arquitetura confere).
// Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`, e cada função é UMA chamada ao CRM nascida de um gatilho que já existia (envio da
// Carteira, janela do backup, fim da varredura, abrir o painel). NADA aqui roda por timer. Trafegam só contadores por dia (nunca nome, telefone nem texto).

import type { DiaNoFio } from './atividade';
import type { ErroCrm } from './crm-rede';
import { motivoFunil, type ApoioFunil, type FalhaFunil, type ResultadoFunil } from './servico-funil';

const SEM_LOGIN: FalhaFunil = { ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' };

/** O servidor não tem o router (CRM mais antigo que a 0.7.86). */
export const semAtividadeNoServidor = (e: ErroCrm): boolean => e.tipo === 'nao-encontrado' && /procedure/i.test(e.mensagem);

export const MOTIVO_SEM_ATIVIDADE = 'o servidor do CRM ainda não tem a atividade dos atendentes (o CRM precisa estar atualizado)';

/** Totais do dia (não incrementos). O servidor guarda o MAIOR valor de cada campo, então reenviar nunca duplica. */
export async function registrar(ap: ApoioFunil, dias: readonly DiaNoFio[], versaoExtensao: string): Promise<ResultadoFunil<{ gravados: number }>> {
  if (dias.length === 0) return { ok: true, gravados: 0 };
  if (dias.length > 31) return { ok: false, motivo: `dias demais (${dias.length}; o máximo é 31)`, tipo: 'validacao' };
  if (!(await ap.usuario())) return SEM_LOGIN;
  const r = await ap.chamar(() => ap.alterar<unknown>('zapAtividade.registrar', { dias: dias.map((d) => ({ ...d })), ...(versaoExtensao ? { versaoExtensao: versaoExtensao.slice(0, 20) } : {}) }));
  if (!r.ok) return { ok: false, motivo: semAtividadeNoServidor(r.erro) ? MOTIVO_SEM_ATIVIDADE : motivoFunil(r.erro), tipo: r.erro.tipo };
  const o = (typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
  if (o.ok !== true) return { ok: false, motivo: 'resposta inesperada do CRM ao enviar a atividade', tipo: 'resposta' };
  return { ok: true, gravados: typeof o.gravados === 'number' ? o.gravados : dias.length };
}
