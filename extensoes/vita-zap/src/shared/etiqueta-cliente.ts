// Etiqueta de CLIENTE x INTERNA (0.7.80). De cliente = existe no catálogo do CRM (tem `crmId`) e vai para a Carteira; interna = só neste computador.
// Criar uma etiqueta de cliente passa pelo CRM (idempotente por nome: a mesma etiqueta nunca é criada duas vezes). Nada aqui toca em contatos nem envia nada
// do contato: só o NOME e a COR da etiqueta vão ao CRM.

import type { Etiqueta } from './crm-tipos';
import type { LeadsCRM } from './leads';
import { normalizarTexto } from './nomes';
import type { RepositorioContatos } from './repositorio';
import { origemDaEtiqueta } from './carteira-remoto';
import { ehReservada } from './etiquetas-crm';

export type RepoEtiquetaCliente = Pick<RepositorioContatos, 'criarEtiqueta' | 'sincronizarEtiquetasCrm' | 'listarEtiquetas'> & Pick<LeadsCRM, 'carteiraCriarEtiqueta' | 'carteiraDisponivel' | 'conta'>;

export type ResultadoEtiquetaCliente = { ok: true; etiqueta: Etiqueta } | { ok: false; motivo: string };

/** O repositório tem o serviço da Carteira (a extensão com o CRM ligado)? */
export function repoEtiquetaCliente(repo: unknown): RepoEtiquetaCliente | null {
  const r = repo as Partial<RepoEtiquetaCliente> | null;
  return r && typeof r.carteiraCriarEtiqueta === 'function' && typeof r.criarEtiqueta === 'function' && typeof r.sincronizarEtiquetasCrm === 'function' ? (r as RepoEtiquetaCliente) : null;
}

/** Pode criar etiqueta de cliente agora? (login no CRM e servidor com a Carteira). O motivo, se não, vai para a tela. */
export async function podeCriarEtiquetaDeCliente(repo: RepoEtiquetaCliente | null): Promise<{ pode: true } | { pode: false; motivo: string }> {
  if (!repo) return { pode: false, motivo: 'O CRM não está ligado nesta extensão.' };
  try {
    if (!(await repo.conta()).usuario) return { pode: false, motivo: 'Entre no CRM (aba Dados) para criar etiquetas de cliente.' };
    if ((await repo.carteiraDisponivel()) === false) return { pode: false, motivo: 'O servidor do CRM ainda não tem a Carteira do Vita Zap.' };
  } catch {
    return { pode: false, motivo: 'Não consegui falar com a extensão.' };
  }
  return { pode: true };
}

const MSG_LIGADO = 'Não consegui falar com o CRM.';

/** Cria a etiqueta no CRM (ou acha a que já existe pelo nome) e a guarda aqui como etiqueta de cliente. */
export async function criarEtiquetaDeCliente(repo: RepoEtiquetaCliente, nome: string, cor: string): Promise<ResultadoEtiquetaCliente> {
  const n = nome.trim();
  if (n === '') return { ok: false, motivo: 'Dê um nome à etiqueta.' };
  if (ehReservada(n)) return { ok: false, motivo: 'Esse nome é reservado pelo CRM. Escolha outro.' };
  const locais = await repo.listarEtiquetas();
  const igual = locais.find((e) => normalizarTexto(e.nome) === normalizarTexto(n));
  if (igual) {
    return { ok: false, motivo: origemDaEtiqueta(igual) === 'cliente' ? 'Já existe uma etiqueta de cliente com esse nome.' : 'Já existe uma etiqueta interna com esse nome. Use "Tornar etiqueta de cliente" nela.' };
  }
  let r;
  try {
    r = await repo.carteiraCriarEtiqueta({ nome: n, cor });
  } catch (e) {
    return { ok: false, motivo: e instanceof Error && e.message ? e.message : MSG_LIGADO };
  }
  if (!r.ok) return { ok: false, motivo: r.motivo };
  const criada = await repo.criarEtiqueta(r.etiqueta.nome, r.etiqueta.cor, r.etiqueta.id);
  if ('erro' in criada) return { ok: false, motivo: criada.erro };
  return { ok: true, etiqueta: criada.etiqueta };
}

/** Etiqueta interna que passa a ser de cliente: cria (ou acha) no CRM pelo nome e adota o id. Os contatos que já a tinham passam a enviá-la à Carteira. */
export async function tornarEtiquetaDeCliente(repo: RepoEtiquetaCliente, etiqueta: Etiqueta): Promise<ResultadoEtiquetaCliente> {
  if (origemDaEtiqueta(etiqueta) === 'cliente') return { ok: true, etiqueta };
  if (ehReservada(etiqueta.nome)) return { ok: false, motivo: 'Esse nome é reservado pelo CRM. Renomeie a etiqueta antes.' };
  let r;
  try {
    r = await repo.carteiraCriarEtiqueta({ nome: etiqueta.nome, cor: etiqueta.cor });
  } catch (e) {
    return { ok: false, motivo: e instanceof Error && e.message ? e.message : MSG_LIGADO };
  }
  if (!r.ok) return { ok: false, motivo: r.motivo };
  await repo.sincronizarEtiquetasCrm([{ id: r.etiqueta.id, name: r.etiqueta.nome, color: r.etiqueta.cor }]);
  const atual = (await repo.listarEtiquetas()).find((e) => e.id === etiqueta.id);
  return atual && origemDaEtiqueta(atual) === 'cliente' ? { ok: true, etiqueta: atual } : { ok: false, motivo: 'Não consegui ligar a etiqueta à do CRM.' };
}
