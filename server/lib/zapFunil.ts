// Funil de vendas por contato da extensão Vita Zap (02/12/2026). ÁREA SEPARADA: não toca em tasks, não liga a lead/tarefa/pedido/SMBI,
// não guarda valor nem toneladas nem texto de mensagem. Só: quem é o contato, em que fase está e quem é o responsável.
//
// Identidade do contato = a MESMA do opt-out (server/lib/zapContatos.ts): telefone canônico (55 + DDD + número, sem o 9 extra) quando
// existe, senão `n:<hash do nome>`; o contato casa por telefone (se os dois lados têm) ou pelo hash do nome. Um contato tem UM
// responsável: quem marca primeiro. Nenhum polling: a extensão chama ao abrir o painel e ao mudar uma fase.
// Tudo aqui é lógica pura (sem banco) para ser testada.

import { z } from 'zod';
import {
  chaveDoContato,
  ENVIO_TOLERANCIA_FUTURO_MS,
  mesmoContato,
  normalizarRef,
  type RefNormalizada,
} from './zapContatos';

export { chaveDoContato, chaveTelefone, mesmoContato, normalizarRef } from './zapContatos';
export type { RefNormalizada } from './zapContatos';

export const FASES_FUNIL = ['novo', 'orcamento', 'negociando', 'fechado', 'perdido'] as const;
export type FaseFunil = (typeof FASES_FUNIL)[number];
export const TIPOS_HISTORICO = ['fase', 'transferencia'] as const;
export type TipoHistorico = (typeof TIPOS_HISTORICO)[number];

export const LIMITE_LOTE_FUNIL = 200;
export const LIMITE_LISTA_FUNIL = 2000;
export const LIMITE_OBS = 200;
export const LIMITE_HISTORICO = 100;
export const LIMITE_HISTORICO_PADRAO = 50;

const nomeHash = z.string().trim().toLowerCase().regex(/^[0-9a-f]{16,64}$/, 'hash do nome inválido');
const telefone = z.string().trim().max(40).optional();

/** Identidade do contato como a extensão já produz para o opt-out. */
const identidade = { telefone, nomeHash };

export const listarFunilInput = z
  .object({ desde: z.date().optional() })
  .strict()
  .optional();

export const salvarFunilInput = z
  .object({
    itens: z
      .array(
        z
          .object({
            ...identidade,
            nome: z.string().trim().max(200).optional(),
            fase: z.enum(FASES_FUNIL).nullable(),
            faseDesde: z.date().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(LIMITE_LOTE_FUNIL),
  })
  .strict();

export const transferirFunilInput = z
  .object({
    ...identidade,
    paraUserId: z.number().int().positive(),
    obs: z.string().trim().max(LIMITE_OBS).optional(),
  })
  .strict();

export const historicoFunilInput = z
  .object({ ...identidade, limite: z.number().int().min(1).max(LIMITE_HISTORICO).optional() })
  .strict();

/** Staff = admin e gerente (papel `manager`): veem e alteram todos os contatos do funil. */
export const ehStaffFunil = (papel: string): boolean => papel === 'admin' || papel === 'manager';

export interface LinhaFunil {
  id: number | null; // null = linha criada neste lote, ainda sem id
  chave: string;
  telefone: string | null;
  nomeHash: string;
  nome: string | null;
  fase: FaseFunil | null;
  faseDesde: Date;
  responsavelUserId: number | null;
  /**
   * Carteira do Vita Zap (03/12/2026): o contato tem etiqueta comercial ou lead vinculado, mesmo sem fase. Nesse caso ele NÃO está
   * "livre" para outro atendente pegar só porque a fase é nula. Ausente = false (comportamento anterior).
   */
  noCarteira?: boolean;
}

export interface Ator {
  id: number;
  papel: string;
}

/** Atendente só enxerga o que é dele; staff enxerga tudo. */
export function podeVerLinha(ator: Ator, linha: { responsavelUserId: number | null }): boolean {
  return ehStaffFunil(ator.papel) || linha.responsavelUserId === ator.id;
}

/** Atendente só altera o que é dele (ou o que está livre); staff altera tudo. */
export function podeAlterarLinha(ator: Ator, linha: { fase: string | null; responsavelUserId: number | null; noCarteira?: boolean }): boolean {
  if (ehStaffFunil(ator.papel)) return true;
  return (linha.fase === null && !linha.noCarteira) || linha.responsavelUserId === null || linha.responsavelUserId === ator.id;
}

export const motivoJaAcompanhado = (nome: string | null | undefined): string => `já é acompanhado por ${nome?.trim() || 'outro atendente'}`;

export function acharLinha<T extends { telefone: string | null; nomeHash: string }>(ref: RefNormalizada, linhas: ReadonlyArray<T>): T | undefined {
  return linhas.find((l) => mesmoContato(ref, l));
}

/** Data de "na fase desde": ausente/inválida/no futuro → agora. Datas passadas valem (a extensão pode estar migrando o que já tinha). */
export function dataFaseDesde(informada: Date | undefined, agora: Date): Date {
  if (!informada || !Number.isFinite(informada.getTime())) return agora;
  return informada.getTime() > agora.getTime() + ENVIO_TOLERANCIA_FUTURO_MS ? agora : informada;
}

export interface ItemSalvar {
  telefone?: string;
  nomeHash: string;
  nome?: string;
  fase: FaseFunil | null;
  faseDesde?: Date;
}

export interface ResultadoSalvar {
  /** Posição do item na lista enviada. */
  i: number;
  status: 'ok' | 'recusado';
  motivo?: string;
  /** Estado final do contato no servidor (também nos recusados: mostra de quem é). */
  fase: FaseFunil | null;
  faseDesde: Date | null;
  responsavelUserId: number | null;
  responsavelNome: string | null;
}

export interface EntradaHistorico {
  linha: LinhaFunil;
  tipo: TipoHistorico;
  faseDe: FaseFunil | null;
  fasePara: FaseFunil | null;
  deUserId: number | null;
  paraUserId: number | null;
  obs: string | null;
}

export interface PlanoSalvar {
  resultados: ResultadoSalvar[];
  /** Linhas novas a inserir. */
  inserir: LinhaFunil[];
  /** Linhas existentes a atualizar (estado final). */
  atualizar: LinhaFunil[];
  historico: EntradaHistorico[];
}

/**
 * Decide o que fazer com cada item do lote, sem tocar no banco.
 * - Contato livre (sem linha, ou fase vazia): vira do ator ao receber fase.
 * - Contato do próprio ator: troca de fase (ou sai do funil: fase null deixa o contato livre).
 * - Contato de OUTRO: atendente é recusado ("já é acompanhado por FULANO"), sem sobrescrever; staff altera a fase e o
 *   responsável continua o mesmo (para trocar de responsável existe `transferir`).
 * Itens do mesmo contato no lote valem em ordem (o último vence).
 */
export function planejarSalvar(
  itens: ReadonlyArray<ItemSalvar>,
  existentes: ReadonlyArray<LinhaFunil>,
  ator: Ator,
  nomeDoUsuario: (id: number) => string | null,
  agora: Date,
): PlanoSalvar {
  const estado: LinhaFunil[] = existentes.map((l) => ({ ...l }));
  const novas = new Set<LinhaFunil>();
  const tocadas = new Set<LinhaFunil>();
  const historico: EntradaHistorico[] = [];
  const resultados: ResultadoSalvar[] = [];

  const resp = (l: LinhaFunil | undefined) => ({
    responsavelUserId: l?.responsavelUserId ?? null,
    responsavelNome: l?.responsavelUserId != null ? nomeDoUsuario(l.responsavelUserId) : null,
  });

  itens.forEach((item, i) => {
    const ref = normalizarRef(item);
    const linha = acharLinha(ref, estado);
    const nome = item.nome?.trim() || null;

    if (linha && !podeAlterarLinha(ator, linha)) {
      resultados.push({ i, status: 'recusado', motivo: motivoJaAcompanhado(nomeDoUsuario(linha.responsavelUserId as number)), fase: linha.fase, faseDesde: linha.faseDesde, ...resp(linha) });
      return;
    }

    // Tirar do funil um contato que nunca esteve nele: nada a fazer.
    if (item.fase === null && (!linha || linha.fase === null)) {
      resultados.push({ i, status: 'ok', fase: null, faseDesde: linha?.faseDesde ?? null, ...resp(linha) });
      return;
    }

    if (!linha) {
      const nova: LinhaFunil = {
        id: null,
        chave: chaveDoContato(ref.telefone, ref.nomeHash),
        telefone: ref.telefone,
        nomeHash: ref.nomeHash,
        nome,
        fase: item.fase,
        faseDesde: dataFaseDesde(item.faseDesde, agora),
        responsavelUserId: ator.id,
      };
      estado.push(nova);
      novas.add(nova);
      historico.push({ linha: nova, tipo: 'fase', faseDe: null, fasePara: item.fase, deUserId: null, paraUserId: ator.id, obs: null });
      resultados.push({ i, status: 'ok', fase: nova.fase, faseDesde: nova.faseDesde, ...resp(nova) });
      return;
    }

    const faseAntes = linha.fase;
    const livre = (faseAntes === null && !linha.noCarteira) || linha.responsavelUserId === null;
    if (item.fase === faseAntes && !livre) {
      // Mesma fase, mesmo responsável: nada muda (não gasta escrita nem polui o histórico).
      resultados.push({ i, status: 'ok', fase: linha.fase, faseDesde: linha.faseDesde, ...resp(linha) });
      return;
    }
    const donoAntes = linha.responsavelUserId;
    linha.fase = item.fase;
    linha.faseDesde = dataFaseDesde(item.faseDesde, agora);
    if (nome) linha.nome = nome;
    if (!linha.telefone && ref.telefone) linha.telefone = ref.telefone;
    // Saiu do funil (fase null): a linha fica, o responsável anterior continua registrado (vê a remoção no `desde`), mas o contato fica livre
    // para quem marcar depois (podeAlterarLinha olha a fase). Marcar um contato livre faz o ator virar o responsável.
    if (item.fase !== null && livre) linha.responsavelUserId = ator.id;
    tocadas.add(linha);
    historico.push({ linha, tipo: 'fase', faseDe: faseAntes, fasePara: item.fase, deUserId: donoAntes, paraUserId: linha.responsavelUserId, obs: null });
    resultados.push({ i, status: 'ok', fase: linha.fase, faseDesde: linha.faseDesde, ...resp(linha) });
  });

  return { resultados, inserir: [...novas], atualizar: [...tocadas].filter((l) => !novas.has(l)), historico };
}

export interface LinhaListavel {
  responsavelUserId: number | null;
}

/** Filtra o que o ator pode ver (defesa em profundidade: a consulta já filtra por responsável). */
export function filtrarVisiveis<T extends LinhaListavel>(ator: Ator, linhas: ReadonlyArray<T>): T[] {
  return linhas.filter((l) => podeVerLinha(ator, l));
}

/** Corta a lista no limite e diz se havia mais (a consulta pede limite + 1). */
export function cortarLista<T>(linhas: ReadonlyArray<T>, limite = LIMITE_LISTA_FUNIL): { itens: T[]; truncado: boolean } {
  return { itens: linhas.slice(0, limite), truncado: linhas.length > limite };
}

/** Destino de transferência válido: existe e está ativo (atendente com cadastro ativo, ou admin/gerente). */
export function destinoAtivo(d: { role: string; sellerStatus: string | null } | undefined): boolean {
  if (!d) return false;
  if (ehStaffFunil(d.role)) return true;
  return d.sellerStatus === 'active';
}

export type ErroTransferir = 'nao_encontrado' | 'sem_permissao' | 'mesmo_responsavel';

/** Quem pode transferir: o responsável atual ou staff. Contato fora do funil não se transfere. */
export function validarTransferencia(ator: Ator, linha: { fase: string | null; responsavelUserId: number | null } | undefined, paraUserId: number): ErroTransferir | null {
  if (!linha || linha.fase === null) return 'nao_encontrado';
  if (!ehStaffFunil(ator.papel) && linha.responsavelUserId !== ator.id) return 'sem_permissao';
  if (linha.responsavelUserId === paraUserId) return 'mesmo_responsavel';
  return null;
}
