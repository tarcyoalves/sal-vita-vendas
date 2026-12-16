// Carteira do Vita Zap no CRM (0.7.80): regras PURAS (sem rede, sem chrome, sem banco). O servidor é o router `zapCarteira` do CRM: o que o atendente
// marca aqui (fase, etiquetas de CLIENTE, notas, vínculo com lead) fica gravado lá, e o admin vê e administra numa tela. A identidade do contato é a MESMA
// do "não enviar mais" e do funil (telefone canônico + hash do nome).
//
// Modelo de envio: cada contato guarda a "foto" do que o CRM já confirmou (`contato.carteira.enviado`). O que está PENDENTE é a diferença entre essa foto
// e o contato de agora: não há marca nem fila de eventos (nunca existe "mudei e esqueci de marcar"). A fase NÃO vai por aqui: segue o caminho do funil
// (0.7.72), que com a Carteira disponível grava pela mesma porta (ver servico-carteira.ts); aqui vão etiquetas de cliente, notas, lead, telefone,
// última conversa e UF.

import type { Contato, DadosCrm, Etiqueta, FotoCarteira, Fase, RecusaCarteira } from './crm-tipos';
import { ehFase } from './crm-tipos';
import { hashDoNome, telefoneCanonico } from './equipe';
import { idDoCrm } from './etiquetas-crm';
import { identidadeNoFio } from './funil-remoto';
import { DDDS_POR_UF, dddDoTelefone } from './regiao';
import { chavesDoVinculo, type LeadCrm } from './crm-remoto';
import { chavesDoContato, leadRecusado, type MapaDesvinculos } from './desvincular';
import { normalizarTexto } from './nomes';
import { chaveDoTelefone, normalizarTelefone } from './telefone';

/** Contatos por chamada `sincronizar` (o servidor também limita a 200). */
export const LOTE_CARTEIRA = 200;
/** Puxar do CRM ao abrir o painel: no máximo 1 a cada 10 minutos (o botão "Atualizar do CRM" ignora). */
export const VALIDADE_PUXADA_MS = 10 * 60_000;
/** Espera depois da última marcação do usuário antes de enviar (várias marcações seguidas viram um lote). */
export const ESPERA_ENVIO_MS = 3000;
export const MAX_ETIQUETAS_CARTEIRA = 30;
export const MAX_NOTAS_CARTEIRA = 50;
/** Depois de um "esse servidor não tem a Carteira", só tenta de novo depois deste tempo. */
export const REVALIDAR_INDISPONIVEL_MS = 24 * 3_600_000;

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const inteiro = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const ms = (v: unknown): number | null => {
  const t = v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};
const iso = (v: unknown): string | null => {
  const t = ms(v);
  return t == null ? null : new Date(t).toISOString();
};

// ── Etiqueta de cliente x interna ────────────────────────────────────────────

export type OrigemEtiqueta = 'cliente' | 'interna';

/** De cliente = existe no catálogo do CRM (tem `crmId`). Interna = só neste computador. */
export const origemDaEtiqueta = (e: Pick<Etiqueta, 'crmId'>): OrigemEtiqueta => (idDoCrm(e.crmId) != null ? 'cliente' : 'interna');
export const ehEtiquetaDeCliente = (e: Pick<Etiqueta, 'crmId'>): boolean => origemDaEtiqueta(e) === 'cliente';

export const ROTULO_ORIGEM: Record<OrigemEtiqueta, string> = { cliente: 'De cliente', interna: 'Interna' };
export const DICA_ORIGEM: Record<OrigemEtiqueta, string> = {
  cliente: 'Etiqueta de cliente: vai para a Carteira do CRM e o admin a vê.',
  interna: 'Etiqueta interna: fica só neste computador.',
};

/** Ids (no CRM) das etiquetas de cliente do contato, ordenados e sem repetição. */
export function etiquetasDeClienteDoContato(c: Pick<Contato, 'etiquetas'>, etiquetas: ReadonlyArray<Etiqueta>): number[] {
  const porId = new Map(etiquetas.map((e) => [e.id, e]));
  const ids = new Set<number>();
  for (const id of c.etiquetas) {
    const e = porId.get(id);
    const crm = e ? idDoCrm(e.crmId) : null;
    if (crm != null) ids.add(crm);
  }
  return [...ids].sort((a, b) => a - b).slice(0, MAX_ETIQUETAS_CARTEIRA);
}

export const temEtiquetaInterna = (c: Pick<Contato, 'etiquetas'>, etiquetas: ReadonlyArray<Etiqueta>): boolean => {
  const porId = new Map(etiquetas.map((e) => [e.id, e]));
  return c.etiquetas.some((id) => { const e = porId.get(id); return e != null && !ehEtiquetaDeCliente(e); });
};

// ── O estado do contato de agora ─────────────────────────────────────────────

export interface EstadoAtual extends FotoCarteira {
  fase: Fase | null;
}

/** Notas mais recentes (até 50), id → texto (aparado). */
export function notasDoContato(c: Pick<Contato, 'notas'>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const n of [...c.notas].sort((a, b) => b.criadaEm - a.criadaEm).slice(0, MAX_NOTAS_CARTEIRA)) {
    const t = n.texto.trim();
    if (t !== '') r[n.id] = t;
  }
  return r;
}

/**
 * Índice dos vínculos por NOME normalizado (sem acento, minúsculo): serve a quem tem só o alias do contato. Nome que aponta para leads DIFERENTES fica de fora
 * (ambíguo: nunca se adivinha). Só é montado quando as chaves diretas do contato não acharam nada.
 */
function indiceDeNomes(vinculos: Record<string, number>): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const [k, id] of Object.entries(vinculos)) {
    if (!k.startsWith('nome:') || typeof id !== 'number') continue;
    const n = normalizarTexto(k.slice(5));
    const antes = m.get(n);
    m.set(n, antes === undefined || antes === id ? id : null);
  }
  return m;
}

/**
 * O lead vinculado ao contato. Chaves, nesta ordem: id interno, telefone e nome do contato; depois (0.7.83) os OUTROS nomes pelos quais o contato já foi visto
 * (aliases). A faixa do WhatsApp acha o lead pelo nome da CONVERSA aberta, que pode não ser o `nome` guardado no contato; sem os aliases a Carteira não via o vínculo.
 */
export function taskIdDoContato(c: Pick<Contato, 'nome' | 'telefone' | 'id'> & { aliases?: readonly string[] }, vinculos: Record<string, number> | undefined): number | null {
  if (!vinculos) return null;
  for (const k of chavesDoVinculo({ contatoId: c.id, nome: c.nome, ...(c.telefone ? { telefone: c.telefone } : {}) })) if (typeof vinculos[k] === 'number') return vinculos[k];
  const nomes = indiceDeNomes(vinculos);
  const achados = new Set<number>();
  for (const nome of [c.nome, ...(c.aliases ?? [])]) {
    const id = nomes.get(normalizarTexto(nome));
    if (typeof id === 'number') achados.add(id);
  }
  return achados.size === 1 ? [...achados][0]! : null;
}

export interface TelefoneDeLead {
  contatoId: string;
  taskId: number;
  /** Dígitos com DDI, normalizado. */
  telefone: string;
}

/**
 * Contatos SEM telefone cujo lead vinculado (vínculo que já existe: confirmado ou achado de forma inequívoca; "Lead encontrado. Vincular?" sem resposta nunca
 * gera vínculo) tem telefone. Nunca sobrescreve telefone existente. Se o mesmo número serviria a dois contatos, ou já é de outro contato, ninguém recebe
 * (os dois registros só são unidos por quem o usuário escolher).
 */
export function telefonesDeLeads(dados: Pick<DadosCrm, 'contatos'>, vinculos: Record<string, number> | undefined, leads: ReadonlyArray<Pick<LeadCrm, 'id' | 'telefone'>>): TelefoneDeLead[] {
  if (!vinculos) return [];
  const telDoLead = new Map<number, string>();
  for (const l of leads) {
    const t = normalizarTelefone(l.telefone);
    if (t) telDoLead.set(l.id, t);
  }
  const existentes = new Set(Object.values(dados.contatos).filter((c) => c.telefone).map((c) => chaveDoTelefone(c.telefone as string)));
  const propostas: TelefoneDeLead[] = [];
  for (const c of Object.values(dados.contatos)) {
    if (c.telefone) continue;
    const taskId = taskIdDoContato(c, vinculos);
    const tel = taskId != null ? telDoLead.get(taskId) : undefined;
    if (taskId != null && tel && !existentes.has(chaveDoTelefone(tel))) propostas.push({ contatoId: c.id, taskId, telefone: tel });
  }
  const contagem = new Map<string, number>();
  for (const p of propostas) contagem.set(chaveDoTelefone(p.telefone), (contagem.get(chaveDoTelefone(p.telefone)) ?? 0) + 1);
  return propostas.filter((p) => contagem.get(chaveDoTelefone(p.telefone)) === 1);
}

export function estadoAtual(c: Contato, dados: Pick<DadosCrm, 'etiquetas'>, taskId: number | null): EstadoAtual {
  return { etiquetas: etiquetasDeClienteDoContato(c, dados.etiquetas), notas: notasDoContato(c), taskId, telefone: telefoneCanonico(c.telefone), fase: c.fase ?? null };
}

/** Entra na Carteira: tem fase, etiqueta de cliente ou lead vinculado. Só etiqueta interna NÃO entra. */
export const qualifica = (e: Pick<EstadoAtual, 'fase' | 'etiquetas' | 'taskId'>): boolean => e.fase != null || e.etiquetas.length > 0 || e.taskId != null;

const mesmaLista = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export interface Diferencas {
  etiquetas: boolean;
  notasNovasOuAlteradas: string[];
  notasRemovidas: string[];
  taskId: boolean;
  telefone: boolean;
}

/** O que mudou desde a última foto confirmada. Sem foto, tudo o que existe é "mudança". */
/**
 * `desvinculado` (0.7.96): o USUÁRIO desfez o vínculo com o lead que o CRM ainda tem (a foto confirmada tem taskId, o contato agora não). Só então se manda
 * "sem lead" (taskId null): um vínculo que simplesmente sumiu do armazenamento local (outro usuário, limpeza) nunca apaga o que o CRM tem.
 */
export function diferencas(atual: Pick<FotoCarteira, 'etiquetas' | 'notas' | 'taskId' | 'telefone'>, foto: FotoCarteira | undefined, desvinculado = false): Diferencas {
  const f = foto ?? { etiquetas: [], notas: {}, taskId: null, telefone: null };
  const novas = Object.keys(atual.notas).filter((id) => f.notas[id] !== atual.notas[id]);
  const removidas = Object.keys(f.notas).filter((id) => !(id in atual.notas));
  return {
    etiquetas: !mesmaLista(atual.etiquetas, f.etiquetas),
    notasNovasOuAlteradas: novas,
    notasRemovidas: removidas,
    taskId: atual.taskId != null ? atual.taskId !== f.taskId : desvinculado && f.taskId != null,
    telefone: atual.telefone != null && atual.telefone !== f.telefone,
  };
}

/** O usuário desvinculou, deste contato, o lead que o CRM ainda tem na foto confirmada? */
export function foiDesvinculado(c: Pick<Contato, 'id' | 'nome' | 'telefone' | 'carteira'> & { aliases?: readonly string[] }, taskIdAtual: number | null, desvinculos: MapaDesvinculos | undefined): boolean {
  const antes = c.carteira?.enviado?.taskId;
  if (taskIdAtual != null || antes == null || !desvinculos) return false;
  return leadRecusado(desvinculos, chavesDoContato(null, c), antes);
}

const semDiferenca = (d: Diferencas): boolean => !d.etiquetas && d.notasNovasOuAlteradas.length === 0 && d.notasRemovidas.length === 0 && !d.taskId && !d.telefone;

/** Assinatura do que seria enviado (para não insistir no que o CRM já recusou). */
export const assinaturaDe = (a: Pick<EstadoAtual, 'etiquetas' | 'notas' | 'taskId' | 'fase'>): string => JSON.stringify([a.fase, a.etiquetas, Object.entries(a.notas).sort(([x], [y]) => (x < y ? -1 : 1)), a.taskId]);

// ── O que vai pelo fio ───────────────────────────────────────────────────────

export interface ItemCarteira {
  telefone?: string;
  nomeHash: string;
  nome?: string;
  etiquetas?: number[];
  notas?: Array<{ id: string; texto: string; criadoEm?: string }>;
  notasRemovidas?: string[];
  /** ISO. */
  ultimaConversaEm?: string;
  /** `null` = o usuário desvinculou o lead (o servidor desfaz o vínculo; o lead não é apagado). */
  taskId?: number | null;
  cidade?: string;
  uf?: string;
}

export interface PlanoItem {
  contatoId: string;
  item: ItemCarteira;
  /** O que o CRM terá se aceitar: vira a foto confirmada do contato. */
  foto: FotoCarteira;
  ass: string;
}

/** UF do telefone, quando o DDD só existe em uma UF (todos existem em uma só). */
export function ufDoTelefone(telefone: string | null | undefined): string | null {
  const ddd = dddDoTelefone(telefone);
  if (!ddd) return null;
  const ufs = Object.entries(DDDS_POR_UF).filter(([, l]) => l.includes(ddd)).map(([uf]) => uf);
  return ufs.length === 1 ? ufs[0]! : null;
}

/**
 * O envio deste contato, ou null se não há nada a enviar (nada mudou, não entra na Carteira, ou o CRM já recusou exatamente isto).
 */
export function planejarContato(c: Contato, dados: Pick<DadosCrm, 'etiquetas'>, taskId: number | null, desvinculos?: MapaDesvinculos): PlanoItem | null {
  const est = estadoAtual(c, dados, taskId);
  const foto = c.carteira?.enviado;
  const entra = qualifica(est);
  if (!foto && !entra) return null;
  const ass = assinaturaDe(est);
  const recusa = c.carteira?.recusa;
  if (recusa && (recusa.bloqueia || recusa.ass === ass)) return null;
  const desvinculado = foiDesvinculado(c, taskId, desvinculos);

  if (!entra) {
    // Saiu de tudo (tirou a última etiqueta de cliente ou desvinculou o lead): o CRM precisa saber. Fase não é tirada por aqui.
    if (!foto || (foto.etiquetas.length === 0 && !desvinculado)) return null;
    const item: ItemCarteira = { ...identidade(c) };
    if (foto.etiquetas.length > 0) item.etiquetas = [];
    if (desvinculado) item.taskId = null;
    return { contatoId: c.id, item, foto: { ...foto, etiquetas: [], ...(desvinculado ? { taskId: null } : {}) }, ass };
  }
  const d = diferencas(est, foto, desvinculado);
  if (semDiferenca(d)) return null;
  const primeira = !foto;
  const notasEnviar = (primeira ? Object.keys(est.notas) : d.notasNovasOuAlteradas).map((id) => ({ id, texto: est.notas[id]!, ...criadoEmDaNota(c, id) }));
  const item: ItemCarteira = { ...identidade(c) };
  if (primeira || d.etiquetas) item.etiquetas = est.etiquetas;
  if (notasEnviar.length > 0) item.notas = notasEnviar;
  if (d.notasRemovidas.length > 0) item.notasRemovidas = d.notasRemovidas.slice(0, 200);
  if (est.taskId != null && (primeira || d.taskId)) item.taskId = est.taskId;
  else if (desvinculado && d.taskId) item.taskId = null;
  if (c.ultimoContatoEm != null) item.ultimaConversaEm = new Date(c.ultimoContatoEm).toISOString();
  const uf = ufDoTelefone(c.telefone);
  if (uf && primeira) item.uf = uf;
  const novaFoto: FotoCarteira = { etiquetas: est.etiquetas, notas: est.notas, taskId: desvinculado ? null : est.taskId ?? foto?.taskId ?? null, telefone: est.telefone ?? foto?.telefone ?? null };
  return { contatoId: c.id, item, foto: novaFoto, ass };
}

function identidade(c: Contato): ItemCarteira {
  return { ...identidadeNoFio({ telefone: telefoneCanonico(c.telefone), nomeHash: hashDoNome(c.nome) }), nome: c.nome.slice(0, 200) };
}

function criadoEmDaNota(c: Pick<Contato, 'notas'>, id: string): { criadoEm?: string } {
  const n = c.notas.find((x) => x.id === id);
  return n && Number.isFinite(n.criadaEm) ? { criadoEm: new Date(n.criadaEm).toISOString() } : {};
}

export interface PlanoEnvio {
  itens: PlanoItem[];
  /** Contatos que só têm etiqueta interna (e nada mais): ficaram só aqui. */
  soAqui: number;
  /** Contatos que o CRM recusou antes e não se insiste. */
  bloqueados: number;
}

/** Tudo o que há a enviar agora (de todos os contatos). */
export function planejarEnvio(dados: DadosCrm, vinculos: Record<string, number> | undefined, desvinculos?: MapaDesvinculos): PlanoEnvio {
  const itens: PlanoItem[] = [];
  let soAqui = 0;
  let bloqueados = 0;
  for (const c of Object.values(dados.contatos)) {
    const taskId = taskIdDoContato(c, vinculos);
    const est = estadoAtual(c, dados, taskId);
    if (!qualifica(est) && !c.carteira?.enviado) {
      if (temEtiquetaInterna(c, dados.etiquetas)) soAqui += 1;
      continue;
    }
    const p = planejarContato(c, dados, taskId, desvinculos);
    if (p) itens.push(p);
    else if (c.carteira?.recusa && (c.carteira.recusa.bloqueia || c.carteira.recusa.ass === assinaturaDe(est))) bloqueados += 1;
  }
  return { itens, soAqui, bloqueados };
}

export const contarPendentesCarteira = (dados: DadosCrm, vinculos: Record<string, number> | undefined, desvinculos?: MapaDesvinculos): number => planejarEnvio(dados, vinculos, desvinculos).itens.length;

// ── O que volta pelo fio ─────────────────────────────────────────────────────

export type StatusItem = 'ok' | 'recusado' | 'ignorado';

export interface ResultadoItemCarteira {
  i: number;
  status: StatusItem;
  codigo: string | null;
  motivo: string | null;
  avisos: string[];
  /** O contato como o CRM ficou (só nos aceitos). */
  fase: Fase | null;
  faseDesde: string | null;
  responsavelUserId: number | null;
  responsavelNome: string | null;
}

export function resultadoSincronizarDoServidor(bruto: unknown): ResultadoItemCarteira[] | null {
  const o = obj(bruto);
  if (!o || !Array.isArray(o.itens)) return null;
  const saida: ResultadoItemCarteira[] = [];
  for (const x of o.itens) {
    const t = obj(x);
    if (!t || typeof t.i !== 'number' || (t.status !== 'ok' && t.status !== 'recusado' && t.status !== 'ignorado')) continue;
    const contato = obj(t.contato);
    saida.push({
      i: t.i,
      status: t.status,
      codigo: texto(t.codigo),
      motivo: texto(t.motivo),
      avisos: (Array.isArray(t.avisos) ? t.avisos : []).filter((a): a is string => typeof a === 'string').slice(0, 5),
      fase: ehFase(contato?.fase) ? contato.fase : null,
      faseDesde: iso(contato?.faseDesde),
      responsavelUserId: inteiro(contato?.responsavelUserId),
      responsavelNome: texto(contato?.responsavelNome),
    });
  }
  return saida;
}

export interface NotaRemota {
  id: string;
  texto: string;
  autorNome: string | null;
  /** Epoch ms. */
  criadoEm: number | null;
}

export interface ItemListado {
  telefone: string | null;
  nomeHash: string;
  nome: string;
  fase: Fase | null;
  faseDesde: string | null;
  etiquetas: number[];
  notas: NotaRemota[];
  taskId: number | null;
  cidade: string | null;
  uf: string | null;
  responsavelUserId: number | null;
  responsavelNome: string | null;
  meu: boolean;
  naCarteira: boolean;
}

export interface PaginaListada {
  itens: ItemListado[];
  proximo: number | null;
  /** Epoch ms do servidor (para o próximo `desde`). */
  consultadoEm: number | null;
}

function itemListado(x: unknown): ItemListado | null {
  const t = obj(x);
  if (!t || typeof t.nomeHash !== 'string' || t.nomeHash === '') return null;
  const fase = t.fase === null || t.fase === undefined ? null : ehFase(t.fase) ? t.fase : undefined;
  if (fase === undefined) return null;
  const notas: NotaRemota[] = [];
  for (const n of Array.isArray(t.notas) ? t.notas : []) {
    const o = obj(n);
    const id = texto(o?.id);
    const tx = typeof o?.texto === 'string' ? o.texto : null;
    if (id && tx != null && tx.trim() !== '') notas.push({ id, texto: tx.trim().slice(0, 2000), autorNome: texto(o?.autorNome), criadoEm: ms(o?.criadoEm) });
  }
  return {
    telefone: texto(t.telefone),
    nomeHash: t.nomeHash,
    nome: typeof t.nome === 'string' ? t.nome.trim() : '',
    fase,
    faseDesde: iso(t.faseDesde),
    etiquetas: [...new Set((Array.isArray(t.etiquetas) ? t.etiquetas : []).map(idDoCrm).filter((n): n is number => n != null))].sort((a, b) => a - b),
    notas,
    taskId: inteiro(t.taskId),
    cidade: texto(t.cidade),
    uf: texto(t.uf),
    responsavelUserId: inteiro(t.responsavelUserId),
    responsavelNome: texto(t.responsavelNome),
    meu: t.meu === true,
    naCarteira: t.naCarteira !== false,
  };
}

export function paginaDoServidor(bruto: unknown): PaginaListada | null {
  const o = obj(bruto);
  if (!o || !Array.isArray(o.itens)) return null;
  return { itens: o.itens.map(itemListado).filter((i): i is ItemListado => i != null), proximo: inteiro(o.proximo), consultadoEm: ms(o.consultadoEm) };
}

// ── Puxar do CRM: o que gravar localmente ────────────────────────────────────

export interface EntradaCarteira {
  contatoId?: string;
  criar?: { nome: string; telefone?: string };
  naCarteira: boolean;
  /** Ids (no CRM) das etiquetas de cliente que o CRM tem para o contato. */
  etiquetasCrm: number[];
  notas: NotaRemota[];
  taskId: number | null;
  telefone: string | null;
  /** O CRM diz que o contato é meu: a recusa "já é acompanhado por X" deixa de valer. */
  meu: boolean;
}

export const contatoComMarcas = (i: ItemListado): boolean => i.naCarteira && (i.fase != null || i.etiquetas.length > 0 || i.notas.length > 0 || i.taskId != null);

// ── Textos (português simples) ───────────────────────────────────────────────

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

export interface ResumoCarteira {
  enviados: number;
  soAqui: number;
  recusados: number;
  vieram: number;
}

/** "12 contatos enviados à Carteira do CRM, 5 ficaram só aqui (só etiquetas internas)". */
export function textoResumoEnvio(r: Pick<ResumoCarteira, 'enviados' | 'soAqui' | 'recusados'>): string {
  const partes: string[] = [];
  if (r.enviados > 0) partes.push(`${plural(r.enviados, 'contato enviado', 'contatos enviados')} à Carteira do CRM`);
  if (r.soAqui > 0) partes.push(`${r.soAqui} ${r.soAqui === 1 ? 'ficou' : 'ficaram'} só aqui (só etiquetas internas)`);
  if (r.recusados > 0) partes.push(r.recusados === 1 ? '1 o CRM não aceitou' : `${r.recusados} o CRM não aceitou`);
  return partes.length > 0 ? partes.join(', ') : 'Nada novo para enviar à Carteira do CRM.';
}

export const textoPendentesCarteira = (n: number): string => (n === 0 ? 'Nada pendente de envio à Carteira.' : `${plural(n, 'contato pendente', 'contatos pendentes')} de envio à Carteira do CRM.`);

/** Frase para o contato recusado ("Já é acompanhado por Fulano."). */
export function frasearRecusa(motivo: string | null | undefined, codigo: string | null | undefined): string {
  const base = (motivo ?? '').trim();
  if (base) return `${base.charAt(0).toUpperCase()}${base.slice(1)}${/[.!?]$/.test(base) ? '' : '.'}`;
  if (codigo === 'carteira_cheia') return 'A Carteira do CRM está cheia.';
  if (codigo === 'etiqueta_inexistente') return 'Uma etiqueta não existe mais no CRM.';
  return 'O CRM não aceitou este contato.';
}

export const recusaPorDono = (r: Pick<RecusaCarteira, 'codigo'> | undefined): boolean => r?.codigo === 'ja_acompanhado';

// ── Backup (0.7.80) ──────────────────────────────────────────────────────────

/**
 * O que o backup completo registra da Carteira: de que tipo é cada etiqueta (cliente ou interna) e quais contatos tinham envio pendente. É uma FOTO para
 * conferência e recuperação: os contatos já levam a foto confirmada (`carteira.enviado`), então a pendência volta a ser calculada sozinha depois de restaurar.
 */
export interface BackupCarteira {
  sincronizadoEm: number | null;
  etiquetas: Array<{ id: string; nome: string; origem: OrigemEtiqueta; crmId?: number }>;
  pendentes: Array<{ contatoId: string; nome: string }>;
}

export function backupDaCarteira(dados: Pick<DadosCrm, 'contatos' | 'etiquetas'>, sincronizadoEm: number | null): BackupCarteira {
  const pendentes: BackupCarteira['pendentes'] = [];
  for (const c of Object.values(dados.contatos)) if (planejarContato(c, dados, null)) pendentes.push({ contatoId: c.id, nome: c.nome });
  return {
    sincronizadoEm,
    etiquetas: dados.etiquetas.map((e) => ({ id: e.id, nome: e.nome, origem: origemDaEtiqueta(e), ...(idDoCrm(e.crmId) != null ? { crmId: idDoCrm(e.crmId) as number } : {}) })),
    pendentes: pendentes.slice(0, 5000),
  };
}
