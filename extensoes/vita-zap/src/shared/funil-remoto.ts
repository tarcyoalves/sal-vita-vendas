// Funil sincronizado com o CRM (0.7.72): regras PURAS (sem rede, sem chrome, sem banco). O servidor é o router `zapFunil` do CRM:
// identidade do contato igual à do "não enviar mais" (telefone canônico + hash do nome); um contato tem UM responsável.
// Aqui: o que vai e o que volta pelo fio (leitura defensiva), como casar o contato do servidor com o contato local, o plano da
// mescla (servidor vence em fase, data de entrada e responsável) e os textos em português.

import type { EntradaFunil } from './crm-contatos';
import { ehFase, type Contato, type DadosCrm, type Fase, type ResponsavelFunil } from './crm-tipos';
import { hashDoNome, mesmoContatoEquipe, telefoneCanonico, telefoneNoFio, type RefEquipe } from './equipe';

/** Contatos por chamada `salvar` (o servidor também limita a 200). */
export const LOTE_FUNIL = 200;
/** Listagem completa do CRM ao abrir a aba: no máximo 1 a cada 10 minutos (o botão "Atualizar do CRM" ignora). */
export const VALIDADE_LISTAGEM_MS = 10 * 60_000;
/** Lista de atendentes (seletor da transferência): guardada por 1 hora. */
export const VALIDADE_ATENDENTES_MS = 60 * 60_000;
export const MAX_OBS_TRANSFERENCIA = 200;
export const LIMITE_HISTORICO_TELA = 50;

// ── O que o servidor devolve ─────────────────────────────────────────────────

export interface ItemRemoto extends RefEquipe {
  nome: string;
  fase: Fase | null;
  /** ISO. */
  faseDesde: string | null;
  responsavelUserId: number | null;
  responsavelNome: string | null;
  meu: boolean;
}

export interface ListaRemota {
  itens: ItemRemoto[];
  /** O servidor cortou a lista (limite de 2000): a ausência de um contato NÃO prova que ele saiu do funil. */
  truncado: boolean;
  /** Epoch ms. */
  em: number;
}

const ms = (v: unknown): number | null => {
  const t = v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};
const iso = (v: unknown): string | null => {
  const t = ms(v);
  return t == null ? null : new Date(t).toISOString();
};
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const inteiroOuNulo = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

function itemRemoto(x: unknown): ItemRemoto | null {
  const t = obj(x);
  if (!t || typeof t.nomeHash !== 'string' || t.nomeHash === '') return null;
  const fase = t.fase === null || t.fase === undefined ? null : ehFase(t.fase) ? t.fase : undefined;
  if (fase === undefined) return null;
  return {
    telefone: textoOuNulo(t.telefone),
    nomeHash: t.nomeHash,
    nome: typeof t.nome === 'string' ? t.nome.trim() : '',
    fase,
    faseDesde: iso(t.faseDesde),
    responsavelUserId: inteiroOuNulo(t.responsavelUserId),
    responsavelNome: textoOuNulo(t.responsavelNome),
    meu: t.meu === true,
  };
}

export function listaDoServidor(bruto: unknown, em: number): ListaRemota | null {
  const o = obj(bruto);
  if (!o || !Array.isArray(o.itens)) return null;
  const itens = o.itens.map(itemRemoto).filter((i): i is ItemRemoto => i != null);
  return { itens, truncado: o.truncado === true, em };
}

export interface ResultadoItemSalvar {
  /** Posição do item no lote enviado. */
  i: number;
  status: 'ok' | 'recusado';
  motivo: string | null;
  fase: Fase | null;
  faseDesde: string | null;
  responsavel: ResponsavelFunil | null;
}

export function resultadoSalvarDoServidor(bruto: unknown, meuId: number | null): ResultadoItemSalvar[] | null {
  const o = obj(bruto);
  if (!o || !Array.isArray(o.itens)) return null;
  const saida: ResultadoItemSalvar[] = [];
  for (const x of o.itens) {
    const t = obj(x);
    if (!t || typeof t.i !== 'number' || (t.status !== 'ok' && t.status !== 'recusado')) continue;
    const userId = inteiroOuNulo(t.responsavelUserId);
    saida.push({
      i: t.i,
      status: t.status,
      motivo: textoOuNulo(t.motivo),
      fase: ehFase(t.fase) ? t.fase : null,
      faseDesde: iso(t.faseDesde),
      responsavel: userId == null && textoOuNulo(t.responsavelNome) == null ? null : { userId, nome: textoOuNulo(t.responsavelNome), meu: meuId != null && userId === meuId },
    });
  }
  return saida;
}

export interface Atendente {
  id: number;
  nome: string;
}

export function atendentesDoServidor(bruto: unknown): Atendente[] | null {
  const o = obj(bruto);
  if (!o || !Array.isArray(o.itens)) return null;
  const saida: Atendente[] = [];
  for (const x of o.itens) {
    const t = obj(x);
    const id = inteiroOuNulo(t?.id);
    const nome = textoOuNulo(t?.nome);
    if (id != null && nome) saida.push({ id, nome });
  }
  return saida;
}

export interface EventoHistorico {
  tipo: 'fase' | 'transferencia';
  faseDe: Fase | null;
  fasePara: Fase | null;
  deNome: string | null;
  paraNome: string | null;
  obs: string | null;
  autorNome: string | null;
  /** Epoch ms. */
  quando: number;
}

export function historicoDoServidor(bruto: unknown): EventoHistorico[] | null {
  const o = obj(bruto);
  if (!o || !Array.isArray(o.itens)) return null;
  const saida: EventoHistorico[] = [];
  for (const x of o.itens) {
    const t = obj(x);
    const quando = ms(t?.quando);
    if (!t || (t.tipo !== 'fase' && t.tipo !== 'transferencia') || quando == null) continue;
    saida.push({
      tipo: t.tipo,
      faseDe: ehFase(t.faseDe) ? t.faseDe : null,
      fasePara: ehFase(t.fasePara) ? t.fasePara : null,
      deNome: textoOuNulo(t.deNome),
      paraNome: textoOuNulo(t.paraNome),
      obs: textoOuNulo(t.obs),
      autorNome: textoOuNulo(t.autorNome),
      quando,
    });
  }
  return saida;
}

// ── O que vai pelo fio ───────────────────────────────────────────────────────

/** Identidade do contato como o servidor espera (telefone só se a extensão conhece). */
export function identidadeNoFio(ref: RefEquipe): { telefone?: string; nomeHash: string } {
  const telefone = telefoneNoFio(ref.telefone);
  return { ...(telefone ? { telefone } : {}), nomeHash: ref.nomeHash };
}

export interface ItemParaSalvar {
  telefone?: string;
  nomeHash: string;
  nome?: string;
  fase: Fase | null;
  /** ISO; só com fase. */
  faseDesde?: string;
}

export function itemParaSalvar(contato: { nome: string; telefone?: string | null }, fase: Fase | null, faseDesde?: string): ItemParaSalvar {
  const ref = { telefone: telefoneCanonico(contato.telefone), nomeHash: hashDoNome(contato.nome) };
  return { ...identidadeNoFio(ref), nome: contato.nome.slice(0, 200), fase, ...(fase && faseDesde ? { faseDesde } : {}) };
}

export const refDoContatoFunil = (c: { nome: string; telefone?: string | null }): RefEquipe => ({ telefone: telefoneCanonico(c.telefone), nomeHash: hashDoNome(c.nome) });

// ── Casar o contato do servidor com o contato local ──────────────────────────

export interface IndiceIdentidade {
  porTelefone: Map<string, Contato[]>;
  porHash: Map<string, Contato[]>;
}

/** Índice por telefone canônico e por hash do nome (e dos nomes antigos, os aliases). Feito uma vez por mescla. */
export function indiceDeIdentidade(dados: DadosCrm): IndiceIdentidade {
  const porTelefone = new Map<string, Contato[]>();
  const porHash = new Map<string, Contato[]>();
  const somar = (m: Map<string, Contato[]>, k: string, c: Contato) => {
    const l = m.get(k);
    if (l) {
      if (!l.includes(c)) l.push(c);
    } else m.set(k, [c]);
  };
  for (const c of Object.values(dados.contatos)) {
    const tel = telefoneCanonico(c.telefone);
    if (tel) somar(porTelefone, tel, c);
    somar(porHash, hashDoNome(c.nome), c);
    for (const a of c.aliases) somar(porHash, hashDoNome(a), c);
  }
  return { porTelefone, porHash };
}

/** Mesma regra do servidor (`mesmoContato`): os dois com telefone, vale o telefone; senão, o hash do nome. Vários: quem tem fase, depois o mais recente. */
export function acharPorIdentidade(ind: IndiceIdentidade, ref: RefEquipe): Contato | undefined {
  const candidatos: Contato[] = [];
  if (ref.telefone) candidatos.push(...(ind.porTelefone.get(ref.telefone) ?? []));
  if (candidatos.length === 0) {
    for (const c of ind.porHash.get(ref.nomeHash) ?? []) {
      const tel = telefoneCanonico(c.telefone);
      if (mesmoContatoEquipe(ref, { telefone: tel, nomeHash: ref.nomeHash })) candidatos.push(c);
    }
  }
  candidatos.sort((a, b) => Number(b.fase != null) - Number(a.fase != null) || b.atualizadoEm - a.atualizadoEm);
  return candidatos[0];
}

// ── A mescla: o servidor vence ───────────────────────────────────────────────

export interface PlanoMescla {
  entradas: EntradaFunil[];
  /** Contatos do servidor que não existem aqui e não são do usuário (só o gestor os recebe): ficam à parte, sem criar contato local. */
  outros: ItemRemoto[];
  /** O servidor mandou algum item de outro atendente: o usuário é gestor (admin/gerente). */
  viuDeOutros: boolean;
}

/**
 * Listagem COMPLETA do servidor → o que gravar localmente. Servidor vence em fase, data de entrada e responsável.
 * - contato local casado: recebe fase/data/responsável (menos o que ainda está pendente de envio);
 * - contato do servidor sem par local e do usuário: vira contato local (nome do servidor);
 * - contato do servidor sem par local e de outro atendente (gestor): vai para `outros` (não suja o CRM local);
 * - contato local com fase, conhecido pelo CRM, ausente de uma listagem completa: saiu do funil ou passou para outro → perde a fase.
 */
export function planejarMescla(dados: DadosCrm, lista: ListaRemota): PlanoMescla {
  const ind = indiceDeIdentidade(dados);
  const entradas: EntradaFunil[] = [];
  const outros: ItemRemoto[] = [];
  const vistos = new Set<string>();
  const criados = new Set<string>();
  let viuDeOutros = false;
  for (const it of lista.itens) {
    if (!it.meu && it.fase) viuDeOutros = true;
    const responsavel: ResponsavelFunil | null = it.fase ? { userId: it.responsavelUserId, nome: it.responsavelNome, meu: it.meu } : null;
    const local = acharPorIdentidade(ind, it);
    if (local) {
      if (vistos.has(local.id)) continue;
      vistos.add(local.id);
      entradas.push({ tipo: 'servidor', contatoId: local.id, fase: it.fase, ...(it.faseDesde ? { faseDesde: it.faseDesde } : {}), responsavel });
      continue;
    }
    if (!it.fase) continue;
    if (!it.meu) {
      outros.push(it);
      continue;
    }
    const nome = it.nome || (it.telefone ? `+${it.telefone}` : '');
    if (!nome) continue;
    const chave = `${it.telefone ?? ''}|${it.nomeHash}`;
    if (criados.has(chave)) continue;
    criados.add(chave);
    entradas.push({ tipo: 'servidor', criar: { nome, ...(it.telefone ? { telefone: it.telefone } : {}) }, fase: it.fase, ...(it.faseDesde ? { faseDesde: it.faseDesde } : {}), responsavel });
  }
  if (!lista.truncado) {
    for (const c of Object.values(dados.contatos)) {
      if (c.fase && c.responsavel && !c.pendenteFunil && !vistos.has(c.id)) entradas.push({ tipo: 'limpar', contatoId: c.id });
    }
  }
  return { entradas, outros, viuDeOutros };
}

// ── Pendências ───────────────────────────────────────────────────────────────

/** O CRM ainda não confirmou: tem marca de pendência, ou tem fase e o CRM nunca o viu. */
export const estaPendente = (c: Contato): boolean => c.pendenteFunil != null || (c.fase != null && c.responsavel == null);

export function contarPendentes(dados: DadosCrm): number {
  let n = 0;
  for (const c of Object.values(dados.contatos)) if (estaPendente(c)) n += 1;
  return n;
}

/** Só o que precisa subir agora: pendentes (mudança de fase, inclusive tirar) e quem tem fase e o CRM ainda não conhece. */
export function contatosParaEnviar(dados: DadosCrm): Contato[] {
  return Object.values(dados.contatos).filter(estaPendente);
}

/** O estado que deve ir ao CRM para este contato (a mudança pendente ou, se não há marca, a fase atual). */
export function alvoDeEnvio(c: Contato): { fase: Fase | null; faseDesde?: string } {
  if (c.pendenteFunil) return { fase: c.pendenteFunil.fase, ...(c.pendenteFunil.faseDesde ? { faseDesde: c.pendenteFunil.faseDesde } : {}) };
  return { fase: c.fase ?? null, ...(c.fase && c.faseDesde ? { faseDesde: c.faseDesde } : {}) };
}

// ── Estado da sincronização neste computador (IndexedDB, followupConfig id 'funil') ───────────────────────────────────────────

/** Foto de uma pendência (no backup e no espelho do painel): o que ainda não subiu ao CRM. */
export interface EspelhoPendente {
  contatoId: string;
  nome: string;
  telefone?: string;
  fase: Fase | null;
  faseDesde?: string;
  /** Epoch ms de quando a mudança foi feita. */
  desde: number;
}

export interface EstadoFunilSync {
  /** Usuário do CRM a quem pertence este estado (outro usuário = recomeça: o que o CRM sabia daquele não vale para este). */
  usuarioId: number | null;
  /** Última vez em que o CRM e este computador ficaram iguais (ISO). */
  sincronizadoEm: string | null;
  /** Última listagem completa (ISO): limita a 1 a cada 10 minutos. */
  listouEm: string | null;
  ultimoErro: { motivo: string; em: string } | null;
  /** O CRM já mandou contato de outro atendente: o usuário é gestor. */
  viuDeOutros: boolean;
  /** A última listagem veio cortada (limite do servidor). */
  truncado: boolean;
  /** Contatos de outros atendentes (só o gestor recebe), sem contato local. */
  outros: ItemRemoto[];
  ultimoResumo: { texto: string; em: string } | null;
  pendentes: EspelhoPendente[];
}

export const ESTADO_FUNIL_VAZIO: EstadoFunilSync = { usuarioId: null, sincronizadoEm: null, listouEm: null, ultimoErro: null, viuDeOutros: false, truncado: false, outros: [], ultimoResumo: null, pendentes: [] };

const dataIso = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

export function normalizarEstadoFunil(bruto: unknown): EstadoFunilSync {
  const o = obj(bruto);
  if (!o) return { ...ESTADO_FUNIL_VAZIO };
  const erro = obj(o.ultimoErro);
  const resumo = obj(o.ultimoResumo);
  const pendentes: EspelhoPendente[] = [];
  for (const x of Array.isArray(o.pendentes) ? o.pendentes : []) {
    const t = obj(x);
    if (!t || typeof t.contatoId !== 'string' || typeof t.nome !== 'string' || typeof t.desde !== 'number') continue;
    if (t.fase !== null && !ehFase(t.fase)) continue;
    pendentes.push({ contatoId: t.contatoId, nome: t.nome, ...(typeof t.telefone === 'string' ? { telefone: t.telefone } : {}), fase: t.fase, ...(dataIso(t.faseDesde) ? { faseDesde: t.faseDesde as string } : {}), desde: t.desde });
  }
  return {
    usuarioId: inteiroOuNulo(o.usuarioId),
    sincronizadoEm: dataIso(o.sincronizadoEm),
    listouEm: dataIso(o.listouEm),
    ultimoErro: erro && typeof erro.motivo === 'string' && dataIso(erro.em) ? { motivo: erro.motivo, em: erro.em as string } : null,
    viuDeOutros: o.viuDeOutros === true,
    truncado: o.truncado === true,
    outros: (Array.isArray(o.outros) ? o.outros : []).map(itemRemoto).filter((i): i is ItemRemoto => i != null).slice(0, 2000),
    ultimoResumo: resumo && typeof resumo.texto === 'string' && dataIso(resumo.em) ? { texto: resumo.texto, em: resumo.em as string } : null,
    pendentes: pendentes.slice(0, 5000),
  };
}

/** O que vai no backup: o carimbo da sincronização e as pendências (nunca as listas guardadas do CRM, que são cache). */
export interface BackupFunil {
  sincronizadoEm: string | null;
  listouEm: string | null;
  pendentes: EspelhoPendente[];
}

export const paraBackup = (e: EstadoFunilSync): BackupFunil => ({ sincronizadoEm: e.sincronizadoEm, listouEm: e.listouEm, pendentes: e.pendentes });

export function espelhoDasPendencias(dados: DadosCrm): EspelhoPendente[] {
  return contatosParaEnviar(dados).map((c) => {
    const alvo = alvoDeEnvio(c);
    return { contatoId: c.id, nome: c.nome, ...(c.telefone ? { telefone: c.telefone } : {}), fase: alvo.fase, ...(alvo.faseDesde ? { faseDesde: alvo.faseDesde } : {}), desde: c.pendenteFunil?.desde ?? c.atualizadoEm };
  });
}

// ── Textos ───────────────────────────────────────────────────────────────────

export interface ResumoSincronia {
  enviados: number;
  /** Recusados porque já eram de outro atendente (ou corrida). */
  recusados: number;
  /** Vindos do CRM: contatos novos aqui + contatos locais que mudaram de etapa/responsável. */
  vieram: number;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "12 enviados ao CRM, 2 já eram de outro atendente, 3 vieram do CRM". */
export function textoResumo(r: ResumoSincronia): string {
  const partes: string[] = [];
  if (r.enviados > 0) partes.push(`${r.enviados} ${r.enviados === 1 ? 'enviado' : 'enviados'} ao CRM`);
  if (r.recusados > 0) partes.push(r.recusados === 1 ? '1 já era de outro atendente' : `${r.recusados} já eram de outro atendente`);
  if (r.vieram > 0) partes.push(r.vieram === 1 ? '1 veio do CRM' : `${r.vieram} vieram do CRM`);
  return partes.length > 0 ? partes.join(', ') : 'Nada novo: o quadro já estava igual ao do CRM.';
}

export const textoPendentes = (n: number): string => `${plural(n, 'pendente', 'pendentes')} de envio`;

/** "Responsável: Fulano" ou "Responsável: você". Sem responsável conhecido: null. */
export function textoResponsavel(r: ResponsavelFunil | undefined | null): string | null {
  if (!r) return null;
  if (r.meu) return 'Responsável: você';
  return r.nome ? `Responsável: ${r.nome}` : 'Responsável: outro atendente';
}

export const ehMotivoDeDono = (motivo: string | null | undefined): boolean => /^já é acompanhado por/i.test(motivo ?? '');

/** O motivo mostrado ao usuário: a frase do servidor, com a primeira letra maiúscula e ponto final. */
export function frasearMotivo(motivo: string | null | undefined): string {
  const m = (motivo ?? '').trim() || 'o CRM não aceitou esta marcação';
  return `${m.charAt(0).toUpperCase()}${m.slice(1)}${/[.!?]$/.test(m) ? '' : '.'}`;
}

/** Texto curto de uma linha do histórico: "Negociando → Fechado" ou "Transferido de Ana para Bruno". */
export function textoEvento(e: EventoHistorico, rotulo: (f: Fase | null) => string): string {
  if (e.tipo === 'transferencia') return `Transferido${e.deNome ? ` de ${e.deNome}` : ''} para ${e.paraNome ?? 'outro atendente'}`;
  const de = rotulo(e.faseDe);
  const para = rotulo(e.fasePara);
  if (!e.faseDe && !e.fasePara) return 'Mudança de etapa';
  if (!e.fasePara) return `Saiu do funil (era ${de})`;
  return e.faseDe ? `${de} → ${para}` : `Entrou em ${para}`;
}
