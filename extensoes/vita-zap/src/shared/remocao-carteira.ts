// Fila de remoções da Carteira do CRM (0.7.83): depois de juntar dois contatos repetidos, o registro do NOME ANTIGO ainda existe no CRM (tabela da Carteira) e precisa sair.
// Regras PURAS (sem chrome, sem rede). Quem guarda é o RepositorioLocal (chave `vz.crm.carteiraRemover`) e quem fala com o CRM é o carteira-sync.ts, só a partir de
// ações que já existem (o clique em "Juntar" e o próximo envio da Carteira). Nada aqui roda por timer.

import type { RefRemocaoCarteira } from './duplicados';

export interface RemocaoPendente extends RefRemocaoCarteira {
  /** Quando entrou na fila (epoch ms). */
  em: number;
}

export const LIMITE_FILA_REMOCAO = 100;

const chaveDe = (r: RefRemocaoCarteira): string => `${r.telefone ?? ''}|${r.nomeHash}`;

/** Leitura defensiva do que está guardado. */
export function normalizarFilaDeRemocao(bruto: unknown): RemocaoPendente[] {
  if (!Array.isArray(bruto)) return [];
  const saida: RemocaoPendente[] = [];
  for (const x of bruto as unknown[]) {
    const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
    if (typeof o.nomeHash !== 'string' || o.nomeHash === '') continue;
    saida.push({ nomeHash: o.nomeHash, ...(typeof o.telefone === 'string' && o.telefone !== '' ? { telefone: o.telefone } : {}), em: typeof o.em === 'number' ? o.em : 0 });
  }
  return saida.slice(-LIMITE_FILA_REMOCAO);
}

/** Põe na fila (sem repetir a mesma identidade). */
export function entrarNaFilaDeRemocao(fila: unknown, ref: RefRemocaoCarteira, agora: number): RemocaoPendente[] {
  const atual = normalizarFilaDeRemocao(fila);
  if (atual.some((x) => chaveDe(x) === chaveDe(ref))) return atual;
  return [...atual, { nomeHash: ref.nomeHash, ...(ref.telefone ? { telefone: ref.telefone } : {}), em: agora }].slice(-LIMITE_FILA_REMOCAO);
}
