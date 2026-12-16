// Desvincular um lead ligado por engano a um contato (0.7.96). Regras PURAS (sem rede, sem chrome).
//
// O vínculo contato <-> lead vive em `vz.crm.vinculos` (chave -> id do lead), com várias chaves por contato (id interno, telefone, nome) e os aliases do contato
// (nomes antigos) que a Carteira também enxerga. Desvincular tira TODAS as chaves do contato que apontam para aquele lead (as de outros contatos ficam) e
// grava uma RECUSA (`vz.crm.desvinculos`: chave do contato -> leads recusados): sem ela, o telefone achava o mesmo lead de novo e vinculava sozinho.
// A recusa também diz à Carteira que a remoção do vínculo foi pedida pelo usuário (e não é só um vínculo que sumiu por outro motivo).
// Recusa vale só para aquele lead: outros leads continuam podendo ser achados e sugeridos. Vincular de novo, por clique, apaga a recusa.

import { chavesDoVinculo } from './crm-remoto';
import type { Contato, RefContato } from './crm-tipos';

/** Chave do contato -> ids de lead que o usuário desvinculou. */
export type MapaDesvinculos = Record<string, number[]>;

const MAX_CHAVES = 1000;
const MAX_LEADS_POR_CHAVE = 20;

type ContatoParaChaves = Pick<Contato, 'id' | 'nome'> & { telefone?: string; aliases?: readonly string[] };

/** Todas as chaves pelas quais este contato (e esta conversa) pode estar ligado a um lead. */
export function chavesDoContato(ref: RefContato | null, contato?: ContatoParaChaves | null): string[] {
  const todas = new Set<string>();
  if (ref) for (const k of chavesDoVinculo(ref)) todas.add(k);
  if (contato) {
    for (const k of chavesDoVinculo({ contatoId: contato.id, nome: contato.nome, ...(contato.telefone ? { telefone: contato.telefone } : {}) })) todas.add(k);
    for (const a of contato.aliases ?? []) for (const k of chavesDoVinculo({ nome: a })) todas.add(k);
  }
  return [...todas];
}

export function lerDesvinculos(bruto: unknown): MapaDesvinculos {
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return {};
  const saida: MapaDesvinculos = {};
  for (const [k, v] of Object.entries(bruto as Record<string, unknown>)) {
    if (!Array.isArray(v)) continue;
    const ids = v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    if (ids.length > 0) saida[k] = ids;
  }
  return saida;
}

/** Lead desvinculado de alguma destas chaves? */
export function leadRecusado(mapa: MapaDesvinculos, chaves: readonly string[], taskId: number): boolean {
  return chaves.some((k) => mapa[k]?.includes(taskId));
}

export function recusarLead(mapa: MapaDesvinculos, chaves: readonly string[], taskId: number): MapaDesvinculos {
  const novo: MapaDesvinculos = { ...mapa };
  for (const k of chaves) {
    const ids = (novo[k] ?? []).filter((x) => x !== taskId);
    ids.push(taskId);
    delete novo[k]; // vai para o fim (as mais antigas saem primeiro)
    novo[k] = ids.slice(-MAX_LEADS_POR_CHAVE);
  }
  const ks = Object.keys(novo);
  if (ks.length > MAX_CHAVES) for (const k of ks.slice(0, ks.length - MAX_CHAVES)) delete novo[k];
  return novo;
}

/** O usuário vinculou este lead de novo (clique): a recusa deixa de valer. */
export function perdoarLead(mapa: MapaDesvinculos, chaves: readonly string[], taskId: number): MapaDesvinculos {
  const novo: MapaDesvinculos = { ...mapa };
  for (const k of chaves) {
    const ids = (novo[k] ?? []).filter((x) => x !== taskId);
    if (ids.length > 0) novo[k] = ids;
    else delete novo[k];
  }
  return novo;
}

/** Tira do mapa de vínculos as chaves do contato que apontam para `taskId`. Devolve o que sobrou e quantas saíram. */
export function removerChavesDoVinculo(vinculos: Record<string, number>, chaves: readonly string[], taskId: number): { vinculos: Record<string, number>; removidas: number } {
  const novo = { ...vinculos };
  let removidas = 0;
  for (const k of chaves) {
    if (novo[k] === taskId) {
      delete novo[k];
      removidas += 1;
    }
  }
  return { vinculos: novo, removidas };
}
