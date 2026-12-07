// Abas de etiquetas (0.7.83). Regras PURAS (sem DOM, sem chrome, sem rede). Cada etiqueta pertence a UMA aba:
//  - "Cliente": só etiquetas de CLIENTE (as que têm `crmId` e vão para a Carteira do CRM). É a única aba de etiquetas de cliente.
//  - "Corretor de sal" e "Transportadoras": abas padrão, só de etiquetas INTERNAS (ficam só neste computador).
//  - "Outras": etiquetas internas que não pertencem a nenhuma aba (só aparece se tiver etiqueta). Também recebe as etiquetas de uma aba personalizada excluída.
//  - abas personalizadas (botão "+"): o usuário cria, renomeia e exclui; só internas.
// A aba de uma etiqueta é o campo `grupo`. Etiqueta de antes da 0.7.83 (sem o campo) é classificada UMA vez por `grupoInicial` (ao ler os dados) e a aba passa a
// ficar gravada: cliente (com crmId) -> Cliente; nome com "corretor" -> Corretor de sal; nome com "transport" -> Transportadoras; o resto -> Outras.

import { novoId } from './id';
import { normalizarTexto } from './nomes';
import type { DadosCrm, Etiqueta, GrupoEtiqueta } from './crm-tipos';

export const GRUPO_CLIENTE = 'cliente';
export const GRUPO_CORRETOR = 'corretor';
export const GRUPO_TRANSPORTADORAS = 'transportadoras';
export const GRUPO_OUTRAS = 'outras';

export const MAX_GRUPOS_PERSONALIZADOS = 12;
export const MAX_NOME_GRUPO = 24;

export const GRUPOS_PADRAO: ReadonlyArray<GrupoEtiqueta> = [
  { id: GRUPO_CLIENTE, nome: 'Cliente' },
  { id: GRUPO_CORRETOR, nome: 'Corretor de sal' },
  { id: GRUPO_TRANSPORTADORAS, nome: 'Transportadoras' },
];
export const GRUPO_OUTRAS_DEF: GrupoEtiqueta = { id: GRUPO_OUTRAS, nome: 'Outras' };

const IDS_PADRAO: ReadonlySet<string> = new Set([...GRUPOS_PADRAO.map((g) => g.id), GRUPO_OUTRAS]);
export const ehGrupoPadrao = (id: string): boolean => IDS_PADRAO.has(id);

/** A aba de uma etiqueta que ainda não tem `grupo` (classificação de antes da 0.7.83, feita uma vez). */
export function grupoInicial(e: Pick<Etiqueta, 'nome' | 'crmId'>): string {
  if (e.crmId != null && e.crmId > 0) return GRUPO_CLIENTE;
  const n = normalizarTexto(e.nome);
  if (n.includes('corretor')) return GRUPO_CORRETOR;
  if (n.includes('transport')) return GRUPO_TRANSPORTADORAS;
  return GRUPO_OUTRAS;
}

export const ehEtiquetaDeClienteGrupo = (e: Pick<Etiqueta, 'crmId'>): boolean => e.crmId != null && e.crmId > 0;

/**
 * A aba em que a etiqueta aparece agora. Etiqueta de cliente SEMPRE na aba Cliente; interna nunca na aba Cliente; aba que não existe mais (excluída, ou de um
 * backup) vira "Outras".
 */
export function grupoDaEtiqueta(e: Pick<Etiqueta, 'nome' | 'crmId' | 'grupo'>, personalizados: ReadonlyArray<GrupoEtiqueta> = []): string {
  if (ehEtiquetaDeClienteGrupo(e)) return GRUPO_CLIENTE;
  const g = e.grupo ?? grupoInicial(e);
  if (g === GRUPO_CLIENTE) return GRUPO_OUTRAS;
  if (IDS_PADRAO.has(g) || personalizados.some((p) => p.id === g)) return g;
  return GRUPO_OUTRAS;
}

/** As abas, na ordem da tela: Cliente, Corretor de sal, Transportadoras, as personalizadas e, por último, Outras (só se tiver alguma etiqueta interna nela). */
export function abasDeEtiquetas(etiquetas: ReadonlyArray<Pick<Etiqueta, 'nome' | 'crmId' | 'grupo'>>, personalizados: ReadonlyArray<GrupoEtiqueta> = []): GrupoEtiqueta[] {
  const abas = [...GRUPOS_PADRAO, ...personalizados];
  if (etiquetas.some((e) => grupoDaEtiqueta(e, personalizados) === GRUPO_OUTRAS)) abas.push(GRUPO_OUTRAS_DEF);
  return abas;
}

export function nomeDoGrupo(id: string, personalizados: ReadonlyArray<GrupoEtiqueta> = []): string {
  return [...GRUPOS_PADRAO, GRUPO_OUTRAS_DEF, ...personalizados].find((g) => g.id === id)?.nome ?? GRUPO_OUTRAS_DEF.nome;
}

/** Aparece em "Nova etiqueta": é a aba das etiquetas de cliente? */
export const abaEhDeCliente = (id: string): boolean => id === GRUPO_CLIENTE;

export function sanearGrupos(v: unknown): GrupoEtiqueta[] {
  const saida: GrupoEtiqueta[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : null;
    const id = typeof o?.id === 'string' ? o.id.trim().slice(0, 40) : '';
    const nome = typeof o?.nome === 'string' ? o.nome.replace(/\s+/g, ' ').trim().slice(0, MAX_NOME_GRUPO) : '';
    if (!id || !nome || IDS_PADRAO.has(id) || saida.some((g) => g.id === id)) continue;
    saida.push({ id, nome });
  }
  return saida.slice(0, MAX_GRUPOS_PERSONALIZADOS);
}

const personalizadosDe = (d: Pick<DadosCrm, 'config'>): GrupoEtiqueta[] => d.config.gruposEtiqueta ?? [];

function validarNomeDeAba(d: Pick<DadosCrm, 'config'>, nome: string, ignorarId?: string): { erro: string } | { nome: string } {
  const n = nome.replace(/\s+/g, ' ').trim();
  if (n === '') return { erro: 'Dê um nome à aba.' };
  if (n.length > MAX_NOME_GRUPO) return { erro: `O nome da aba passa de ${MAX_NOME_GRUPO} caracteres.` };
  const igual = [...GRUPOS_PADRAO, GRUPO_OUTRAS_DEF, ...personalizadosDe(d)].some((g) => g.id !== ignorarId && normalizarTexto(g.nome) === normalizarTexto(n));
  if (igual) return { erro: 'Já existe uma aba com esse nome.' };
  return { nome: n };
}

export function criarGrupo(d: DadosCrm, nome: string, id: string = novoId()): { erro: string } | { grupo: GrupoEtiqueta } {
  const v = validarNomeDeAba(d, nome);
  if ('erro' in v) return v;
  if (personalizadosDe(d).length >= MAX_GRUPOS_PERSONALIZADOS) return { erro: `O máximo é ${MAX_GRUPOS_PERSONALIZADOS} abas personalizadas.` };
  const grupo = { id, nome: v.nome };
  d.config = { ...d.config, gruposEtiqueta: [...personalizadosDe(d), grupo] };
  return { grupo };
}

export function renomearGrupo(d: DadosCrm, id: string, nome: string): string | null {
  if (ehGrupoPadrao(id)) return 'As abas padrão não mudam de nome.';
  const v = validarNomeDeAba(d, nome, id);
  if ('erro' in v) return v.erro;
  if (!personalizadosDe(d).some((g) => g.id === id)) return 'Aba não encontrada.';
  d.config = { ...d.config, gruposEtiqueta: personalizadosDe(d).map((g) => (g.id === id ? { ...g, nome: v.nome } : g)) };
  return null;
}

/** Exclui a aba personalizada. As etiquetas dela NÃO são apagadas: vão para "Outras" (nenhuma é de cliente, que só vive na aba Cliente). */
export function excluirGrupo(d: DadosCrm, id: string): number {
  if (ehGrupoPadrao(id) || !personalizadosDe(d).some((g) => g.id === id)) return 0;
  let movidas = 0;
  for (const e of d.etiquetas) {
    if (e.grupo === id) {
      e.grupo = GRUPO_OUTRAS;
      movidas += 1;
    }
  }
  d.config = { ...d.config, gruposEtiqueta: personalizadosDe(d).filter((g) => g.id !== id) };
  return movidas;
}

/**
 * Muda a aba de uma etiqueta INTERNA para outra aba interna. Não mexe em etiqueta de cliente (ela só sai da aba Cliente se alguém decidir apagá-la no CRM,
 * o que não é feito aqui) e não leva etiqueta interna à aba Cliente (isso é "Tornar de cliente": cria a etiqueta no CRM, com confirmação).
 */
export function moverEtiqueta(d: DadosCrm, etiquetaId: string, destino: string): string | null {
  const e = d.etiquetas.find((x) => x.id === etiquetaId);
  if (!e) return 'Etiqueta não encontrada.';
  if (ehEtiquetaDeClienteGrupo(e)) return 'Etiqueta de cliente fica na aba Cliente (ela vai para o CRM).';
  if (destino === GRUPO_CLIENTE) return 'Para levar uma etiqueta interna à aba Cliente use "Tornar de cliente".';
  if (destino !== GRUPO_OUTRAS && !ehGrupoPadrao(destino) && !personalizadosDe(d).some((g) => g.id === destino)) return 'Aba não encontrada.';
  e.grupo = destino;
  return null;
}

/** Agrupa itens (etiquetas, chips) por aba, na ordem da tela, só as abas que têm item. `abaDe` devolve o id da aba do item. */
export function agruparPorAba<T>(itens: ReadonlyArray<T>, abaDe: (t: T) => string, personalizados: ReadonlyArray<GrupoEtiqueta> = []): Array<{ aba: GrupoEtiqueta; itens: T[] }> {
  const todas = [...GRUPOS_PADRAO, ...personalizados, GRUPO_OUTRAS_DEF];
  const saida = todas.map((aba) => ({ aba, itens: [] as T[] }));
  for (const i of itens) {
    const id = abaDe(i);
    (saida.find((g) => g.aba.id === id) ?? saida[saida.length - 1]!).itens.push(i);
  }
  return saida.filter((g) => g.itens.length > 0);
}
