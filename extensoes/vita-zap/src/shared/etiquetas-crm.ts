// Etiquetas do CRM Lembretes no contato (0.7.76). Funções PURAS: unir o catálogo do CRM (tags.list) com as etiquetas locais, casar por id
// (a etiqueta do CRM pode ser renomeada), levar as etiquetas do contato para o lead e guardar o que ainda não chegou ao CRM.
// Nada aqui fala com o CRM, com o chrome ou com o WhatsApp: quem chama é o painel do cliente (por ação do usuário).
//
// Modelo: a etiqueta do CRM que o atendente marca vira uma etiqueta LOCAL com `crmId` (o id dela no CRM). O contato guarda só ids locais,
// como sempre (filtros, selos, Funil e backup continuam funcionando). Nada é criado no CRM por aqui: etiqueta nova do CRM é do CRM.

import { CORES_ETIQUETA, type Contato, type DadosCrm, type Etiqueta, type PendenciaEtiquetas } from './crm-tipos';
import { novoId } from './id';
import { normalizarTexto } from './nomes';

/** Igual a `MAX_ETIQUETA` de crm-contatos.ts (não importado para não criar ciclo; um teste confere). */
export const MAX_NOME_ETIQUETA = 30;

/** Etiquetas que o próprio CRM controla (conversão e e-mail confirmado): a extensão nunca as muda no lead nem as oferece. */
export const ETIQUETAS_RESERVADAS_CRM: readonly string[] = ['ativo', 'Email Confirmado'];

export const ehReservada = (nome: string): boolean => ETIQUETAS_RESERVADAS_CRM.some((r) => normalizarTexto(r) === normalizarTexto(nome));

/** Uma etiqueta como o CRM a entrega (`tags.list`). */
export interface TagDoCrm {
  id: number | string;
  name: string;
  color?: string;
}

/** O id do CRM só vale se for um inteiro positivo (ids falsos de cache local, de 0 para baixo, não casam nada). */
export function idDoCrm(id: unknown): number | null {
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
}

const corValida = (c: unknown): string | null => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null);

export interface ItemCatalogo {
  /** Chave estável para a tela: o id local, ou `crm:<id>` enquanto a etiqueta do CRM ainda não existe aqui. */
  chave: string;
  nome: string;
  cor: string;
  /** Existe como etiqueta local (marcar só liga ao contato). */
  localId?: string;
  crmId?: number;
  /** Vem do CRM (está no catálogo dele). */
  doCrm: boolean;
}

/**
 * Catálogo único para a tela: as etiquetas locais + as do CRM. Uma local que espelha uma do CRM (por `crmId`, ou pelo mesmo nome) aparece UMA
 * vez, com o nome e a cor do CRM (renomeou lá, vale o nome novo). As reservadas do CRM não aparecem. Ordem alfabética.
 */
export function unirCatalogo(locais: ReadonlyArray<Etiqueta>, crm: ReadonlyArray<TagDoCrm>): ItemCatalogo[] {
  const remotas = crm.filter((t) => typeof t.name === 'string' && t.name.trim() !== '' && !ehReservada(t.name));
  const usadas = new Set<TagDoCrm>();
  const itens: ItemCatalogo[] = [];
  for (const e of locais) {
    const id = idDoCrm(e.crmId);
    const par = (id != null ? remotas.find((t) => idDoCrm(t.id) === id) : undefined) ?? (id == null ? remotas.find((t) => !usadas.has(t) && normalizarTexto(t.name) === normalizarTexto(e.nome)) : undefined);
    if (par) usadas.add(par);
    itens.push({ chave: e.id, nome: par ? par.name.trim() : e.nome, cor: par ? (corValida(par.color) ?? e.cor) : e.cor, localId: e.id, ...(par ? { crmId: idDoCrm(par.id) ?? undefined } : id != null ? { crmId: id } : {}), doCrm: par != null });
  }
  for (const t of remotas) {
    if (usadas.has(t)) continue;
    const id = idDoCrm(t.id);
    if (itens.some((i) => normalizarTexto(i.nome) === normalizarTexto(t.name))) continue; // mesmo nome de uma local que já casou por id
    itens.push({ chave: `crm:${id ?? t.id}`, nome: t.name.trim(), cor: corValida(t.color) ?? '#6366f1', ...(id != null ? { crmId: id } : {}), doCrm: true });
  }
  return itens.sort((a, b) => normalizarTexto(a.nome).localeCompare(normalizarTexto(b.nome), 'pt-BR'));
}

/**
 * Põe o catálogo do CRM em dia nas etiquetas LOCAIS (em memória; quem grava é o repositório): a local que já tem `crmId` ganha o nome e a cor
 * novos se o CRM renomeou (casa por id); a local sem `crmId` com o mesmo nome adota o id. Devolve true se mudou algo.
 */
export function sincronizarCatalogo(dados: DadosCrm, crm: ReadonlyArray<TagDoCrm>): boolean {
  let mudou = false;
  for (const t of crm) {
    const id = idDoCrm(t.id);
    const nome = typeof t.name === 'string' ? t.name.trim().slice(0, MAX_NOME_ETIQUETA) : '';
    if (id == null || nome === '' || ehReservada(nome)) continue;
    const porId = dados.etiquetas.find((e) => e.crmId === id);
    if (porId) {
      const colide = dados.etiquetas.some((e) => e.id !== porId.id && normalizarTexto(e.nome) === normalizarTexto(nome));
      if (porId.nome !== nome && !colide) {
        porId.nome = nome;
        mudou = true;
      }
      const cor = corValida(t.color);
      if (cor && porId.cor !== cor) {
        porId.cor = cor;
        mudou = true;
      }
      continue;
    }
    const porNome = dados.etiquetas.find((e) => e.crmId == null && normalizarTexto(e.nome) === normalizarTexto(nome));
    if (porNome) {
      porNome.crmId = id;
      mudou = true;
    }
  }
  return mudou;
}

/** Acha a etiqueta local desta etiqueta do CRM (por id, depois por nome) ou cria uma com o `crmId`. Em memória. */
export function garantirEtiquetaDoCrm(dados: DadosCrm, tag: TagDoCrm): Etiqueta {
  const id = idDoCrm(tag.id);
  const nome = tag.name.trim().slice(0, MAX_NOME_ETIQUETA);
  const achada = (id != null ? dados.etiquetas.find((e) => e.crmId === id) : undefined) ?? dados.etiquetas.find((e) => (id == null || e.crmId == null) && normalizarTexto(e.nome) === normalizarTexto(nome));
  if (achada) {
    if (id != null && achada.crmId == null) achada.crmId = id;
    return achada;
  }
  const nova: Etiqueta = { id: novoId(), nome, cor: corValida(tag.color) ?? CORES_ETIQUETA[0], ...(id != null ? { crmId: id } : {}) };
  dados.etiquetas.push(nova);
  return nova;
}

/** Nomes das etiquetas do contato (as que existem no catálogo local), sem as reservadas do CRM. */
export function nomesDasEtiquetas(contato: Pick<Contato, 'etiquetas'> | undefined, locais: ReadonlyArray<Etiqueta>): string[] {
  const porId = new Map(locais.map((e) => [e.id, e.nome]));
  return (contato?.etiquetas ?? []).map((id) => porId.get(id)).filter((n): n is string => n != null && !ehReservada(n));
}

/** O que falta levar para o lead: as etiquetas do contato que o lead ainda não tem. */
export function paraLevarAoLead(nomesDoContato: ReadonlyArray<string>, etiquetasDoLead: ReadonlyArray<string>): string[] {
  const noLead = new Set(etiquetasDoLead.map(normalizarTexto));
  return [...new Set(nomesDoContato.filter((n) => !ehReservada(n) && !noLead.has(normalizarTexto(n))))];
}

const semNome = (l: readonly string[], nome: string): string[] => l.filter((n) => normalizarTexto(n) !== normalizarTexto(nome));
const vazia = (p: PendenciaEtiquetas): PendenciaEtiquetas | undefined => (p.adicionar.length + p.remover.length > 0 ? p : undefined);

/** Registra que `nome` deve estar (ou sair) no lead e ainda não chegou ao CRM. Marcar depois de desmarcar (ou o contrário) troca o desejo. */
export function registrarPendencia(atual: PendenciaEtiquetas | undefined, nome: string, ligada: boolean): PendenciaEtiquetas | undefined {
  const base = atual ?? { adicionar: [], remover: [] };
  const adicionar = semNome(base.adicionar, nome);
  const remover = semNome(base.remover, nome);
  return vazia(ligada ? { adicionar: [...adicionar, nome], remover } : { adicionar, remover: [...remover, nome] });
}

/** Tira da pendência os nomes que já chegaram ao CRM. */
export function limparPendencia(atual: PendenciaEtiquetas | undefined, nomes: ReadonlyArray<string>): PendenciaEtiquetas | undefined {
  if (!atual) return undefined;
  let p = atual;
  for (const n of nomes) p = { adicionar: semNome(p.adicionar, n), remover: semNome(p.remover, n) };
  return vazia(p);
}

export const totalPendente = (p: PendenciaEtiquetas | undefined): number => (p ? p.adicionar.length + p.remover.length : 0);

/** Até `max` etiquetas do contato (nome e cor) para selos e cartões + quantas sobram. Sem etiqueta: lista vazia. */
export function resumoDeEtiquetas(contato: { etiquetas: readonly string[] } | undefined, catalogo: ReadonlyArray<{ id: string; nome: string; cor: string }>, max = 2): { etiquetas: Array<{ nome: string; cor: string }>; mais: number } {
  const marcadas = (contato?.etiquetas ?? []).map((id) => catalogo.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => e != null);
  return { etiquetas: marcadas.slice(0, max).map((e) => ({ nome: e.nome, cor: e.cor })), mais: Math.max(0, marcadas.length - max) };
}
