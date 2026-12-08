// Base de transportadoras e motoristas da extensão (0.7.86): regras PURAS (sem rede, sem chrome, sem banco). A base local nasce dos NOMES que a extensão já
// conhece (varredura, conversas lidas da lista, contatos do CRM local) e do que o atendente marca à mão. O CRM guarda a base única da empresa
// (router `zapTransporte`); aqui está só a lista local, a "foto" do que o CRM já confirmou e o plano do que falta enviar.
//
// Identidade: o hash do nome (o mesmo do resto da extensão: `hashDoNome`), com o telefone canônico quando se sabe. O servidor casa por telefone OU hash.
// Nunca se apaga nada do CRM por aqui; "Não é transporte" só tira da lista local e impede que o nome volte sozinho.

import { hashDoNome, telefoneCanonico } from './equipe';
import { hashTexto } from './hash';
import { UFS_BRASIL, ehSiglaRegiao, regiaoDaUf, REGIOES_UF, SIGLAS_REGIAO, type SiglaRegiao } from './regiao';
import { detectarTransporte, ehTipoTransporte, normalizarPalavras, type PalavrasTransporte, type TipoTransporte } from './transporte';

/** Itens por chamada `sincronizar` (o servidor também limita a 200). */
export const LOTE_TRANSPORTE = 200;
/** Servidor sem o router `zapTransporte`: a extensão não tenta de novo por 24 h (como a Carteira). */
export const REVALIDAR_TRANSPORTE_INDISPONIVEL_MS = 24 * 60 * 60_000;
/** Teto da lista local (proteção do armazenamento). */
export const MAX_TRANSPORTADORES = 5000;
const MAX_RETIRADOS = 1000;

export type OrigemTransporte = 'nome' | 'manual';

export interface Transportador {
  /** Hash do nome (identidade local). */
  nomeHash: string;
  /** O nome como está no WhatsApp. */
  nome: string;
  /** Telefone canônico (55 + DDD + número), quando se sabe. */
  telefone?: string;
  nomeLimpo?: string;
  tipo: TipoTransporte;
  cidade?: string;
  uf?: string;
  /** UFs de interesse; vazio = ainda não definido. */
  regioes: string[];
  notas?: string;
  origem: OrigemTransporte;
  /** 0.7.91: a palavra da lista que fez a detecção pelo nome ("MOTO"); ausente em quem foi marcado à mão ou veio de antes. Fica só aqui: não vai ao CRM. */
  detectadoPor?: string;
  /** O atendente mudou tipo, cidade, UF ou regiões à mão: a detecção pelo nome não sobrescreve mais. */
  editadoEm?: number;
  atualizadoEm: number;
}

export interface EstadoTransporte {
  versao: 1;
  /** Usuário do CRM que enviou as fotos; outro usuário recomeça as fotos (a base local fica). */
  usuarioId: number | null;
  /** Lista editada pelo usuário na aba Dados; null = a lista padrão. */
  palavras: PalavrasTransporte | null;
  /** Por hash do nome. */
  itens: Record<string, Transportador>;
  /** Hashes de nome que o atendente disse "Não é transporte". */
  excluidos: string[];
  /** 0.7.91: quem foi retirado ("Não é transporte"), por hash do nome, para a visão "Retirados" e o "Desfazer". Opcional (estado antigo não tem). */
  retirados?: Record<string, Transportador>;
  /** O que o CRM já confirmou, por hash do nome (assinatura do que foi enviado). */
  fotos: Record<string, string>;
  enviadoEm: number | null;
  /** Última tentativa de envio (epoch ms): limita o envio por marcação a 1 a cada 10 minutos. */
  tentouEm: number | null;
}

export const estadoTransporteVazio = (): EstadoTransporte => ({ versao: 1, usuarioId: null, palavras: null, itens: {}, excluidos: [], fotos: {}, enviadoEm: null, tentouEm: null });

const texto = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, max);
  return t === '' ? undefined : t;
};

/** UFs válidas, em maiúsculas, sem repetir (máximo 27). */
export function sanearUfs(v: unknown): string[] {
  const lista = Array.isArray(v) ? v : [];
  const saida: string[] = [];
  for (const x of lista) {
    const uf = typeof x === 'string' ? x.trim().toUpperCase() : '';
    if (UFS_BRASIL.has(uf) && !saida.includes(uf)) saida.push(uf);
  }
  return saida;
}

function normalizarItem(bruto: unknown): Transportador | null {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const nome = texto(o.nome, 200);
  if (!nome || !ehTipoTransporte(o.tipo)) return null;
  const nomeHash = typeof o.nomeHash === 'string' && o.nomeHash !== '' && o.nomeHash.length <= 128 ? o.nomeHash : hashDoNome(nome);
  const telefone = typeof o.telefone === 'string' && /^\d{10,15}$/.test(o.telefone) ? o.telefone : undefined;
  const uf = typeof o.uf === 'string' && UFS_BRASIL.has(o.uf.toUpperCase()) ? o.uf.toUpperCase() : undefined;
  return {
    nomeHash,
    nome,
    ...(telefone ? { telefone } : {}),
    ...(texto(o.nomeLimpo, 120) ? { nomeLimpo: texto(o.nomeLimpo, 120)! } : {}),
    tipo: o.tipo,
    ...(texto(o.cidade, 80) ? { cidade: texto(o.cidade, 80)! } : {}),
    ...(uf ? { uf } : {}),
    regioes: sanearUfs(o.regioes),
    ...(texto(o.notas, 2000) ? { notas: texto(o.notas, 2000)! } : {}),
    origem: o.origem === 'manual' ? 'manual' : 'nome',
    ...(texto(o.detectadoPor, 30) ? { detectadoPor: texto(o.detectadoPor, 30)! } : {}),
    ...(typeof o.editadoEm === 'number' && Number.isFinite(o.editadoEm) ? { editadoEm: o.editadoEm } : {}),
    atualizadoEm: typeof o.atualizadoEm === 'number' && Number.isFinite(o.atualizadoEm) ? o.atualizadoEm : 0,
  };
}

/** Lê o que está guardado (ou vem de backup antigo/estranho). Nunca lança. */
export function normalizarEstadoTransporte(bruto: unknown): EstadoTransporte {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const itens: Record<string, Transportador> = {};
  const lista = typeof o.itens === 'object' && o.itens !== null ? Object.values(o.itens as Record<string, unknown>) : [];
  for (const b of lista.slice(0, MAX_TRANSPORTADORES)) {
    const i = normalizarItem(b);
    if (i) itens[i.nomeHash] = i;
  }
  const fotos: Record<string, string> = {};
  if (typeof o.fotos === 'object' && o.fotos !== null) for (const [k, v] of Object.entries(o.fotos as Record<string, unknown>)) if (typeof v === 'string' && k in itens) fotos[k] = v;
  const retirados: Record<string, Transportador> = {};
  const listaRetirados = typeof o.retirados === 'object' && o.retirados !== null ? Object.values(o.retirados as Record<string, unknown>) : [];
  for (const b of listaRetirados.slice(0, MAX_RETIRADOS)) {
    const i = normalizarItem(b);
    if (i) retirados[i.nomeHash] = i;
  }
  return {
    versao: 1,
    usuarioId: typeof o.usuarioId === 'number' && Number.isFinite(o.usuarioId) ? o.usuarioId : null,
    palavras: o.palavras == null ? null : normalizarPalavras(o.palavras),
    itens,
    ...(Object.keys(retirados).length > 0 ? { retirados } : {}),
    excluidos: [...new Set((Array.isArray(o.excluidos) ? o.excluidos : []).filter((x): x is string => typeof x === 'string' && x !== ''))].slice(0, MAX_TRANSPORTADORES),
    fotos,
    enviadoEm: typeof o.enviadoEm === 'number' && Number.isFinite(o.enviadoEm) ? o.enviadoEm : null,
    tentouEm: typeof o.tentouEm === 'number' && Number.isFinite(o.tentouEm) ? o.tentouEm : null,
  };
}

// ── Detectar e guardar ──────────────────────────────────────────────────────

export interface FonteDeNome {
  nome: string;
  telefone?: string | null;
}

export interface ResumoAbsorver {
  novos: number;
  atualizados: number;
}

/** Os mesmos nomes de antes: nada mudou em quem já estava. */
const igual = (a: Transportador, b: Transportador): boolean => JSON.stringify({ ...a, atualizadoEm: 0 }) === JSON.stringify({ ...b, atualizadoEm: 0 });

/**
 * Passa os nomes que a extensão já conhece pela regra do nome e guarda os que são de transporte. Nunca apaga ninguém. Quem o atendente excluiu ("Não é
 * transporte") não volta; quem o atendente marcou à mão ou editou mantém o que ele escolheu (só o telefone novo é acrescentado).
 */
export function absorverNomes(e: EstadoTransporte, fontes: readonly FonteDeNome[], agora: number): { estado: EstadoTransporte; resumo: ResumoAbsorver } {
  const itens = { ...e.itens };
  const excluidos = new Set(e.excluidos);
  const palavras = e.palavras ?? undefined;
  const resumo: ResumoAbsorver = { novos: 0, atualizados: 0 };
  for (const f of fontes) {
    const nome = (f.nome ?? '').replace(/\s+/g, ' ').trim();
    if (nome === '') continue;
    const telefone = telefoneCanonico(f.telefone ?? null) ?? undefined;
    const nomeHash = hashDoNome(nome);
    if (excluidos.has(nomeHash)) continue;
    const existente = itens[nomeHash];
    if (existente && (existente.origem === 'manual' || existente.editadoEm != null)) {
      if (telefone && existente.telefone !== telefone) {
        itens[nomeHash] = { ...existente, telefone, atualizadoEm: agora };
        resumo.atualizados += 1;
      }
      continue;
    }
    const d = detectarTransporte(nome, { ...(palavras ? { palavras } : {}), telefone: telefone ?? existente?.telefone ?? null });
    if (!d) continue;
    if (!existente && Object.keys(itens).length >= MAX_TRANSPORTADORES) continue;
    const novo: Transportador = {
      nomeHash,
      nome,
      ...((telefone ?? existente?.telefone) ? { telefone: (telefone ?? existente?.telefone)! } : {}),
      ...(d.nomeLimpo !== '' ? { nomeLimpo: d.nomeLimpo } : {}),
      tipo: d.tipo,
      ...(d.cidade ? { cidade: d.cidade } : {}),
      ...(d.uf ? { uf: d.uf } : {}),
      // "regioes começa com a UF do contato": o atendente ajusta depois; uma regiao já escolhida nunca é refeita aqui (quem editou não chega a este ponto).
      regioes: existente && existente.regioes.length > 0 ? existente.regioes : d.uf ? [d.uf] : [],
      ...(existente?.notas ? { notas: existente.notas } : {}),
      origem: 'nome',
      ...(d.palavra ? { detectadoPor: d.palavra } : {}),
      atualizadoEm: agora,
    };
    if (existente && igual(existente, { ...novo, atualizadoEm: existente.atualizadoEm })) continue;
    itens[nomeHash] = novo;
    if (existente) resumo.atualizados += 1;
    else resumo.novos += 1;
  }
  return { estado: resumo.novos + resumo.atualizados === 0 ? e : { ...e, itens }, resumo };
}

export interface MarcaManual {
  tipo: TipoTransporte;
  /** UFs de interesse. */
  regioes?: readonly string[];
  uf?: string;
  cidade?: string;
}

/** "É transportadora/motorista": entra com origem 'manual', mesmo sem palavra no nome. Volta a valer se estava excluído. */
export function marcarComoTransporte(e: EstadoTransporte, ref: FonteDeNome, marca: MarcaManual, agora: number): EstadoTransporte {
  const nome = (ref.nome ?? '').replace(/\s+/g, ' ').trim();
  if (nome === '') return e;
  const nomeHash = hashDoNome(nome);
  const telefone = telefoneCanonico(ref.telefone ?? null) ?? undefined;
  const existente = e.itens[nomeHash];
  const d = detectarTransporte(nome, { ...(e.palavras ? { palavras: e.palavras } : {}), telefone: telefone ?? existente?.telefone ?? null });
  const uf = (marca.uf && UFS_BRASIL.has(marca.uf.toUpperCase()) ? marca.uf.toUpperCase() : undefined) ?? existente?.uf ?? d?.uf;
  const regioes = marca.regioes ? sanearUfs(marca.regioes) : (existente?.regioes ?? (uf ? [uf] : []));
  const cidade = texto(marca.cidade, 80) ?? existente?.cidade ?? d?.cidade;
  const nomeLimpo = existente?.nomeLimpo ?? (d && d.nomeLimpo !== '' ? d.nomeLimpo : undefined);
  const item: Transportador = {
    nomeHash,
    nome,
    ...((telefone ?? existente?.telefone) ? { telefone: (telefone ?? existente?.telefone)! } : {}),
    ...(nomeLimpo ? { nomeLimpo } : {}),
    tipo: marca.tipo,
    ...(cidade ? { cidade } : {}),
    ...(uf ? { uf } : {}),
    regioes,
    ...(existente?.notas ? { notas: existente.notas } : {}),
    origem: 'manual',
    editadoEm: agora,
    atualizadoEm: agora,
  };
  return { ...e, itens: { ...e.itens, [nomeHash]: item }, excluidos: e.excluidos.filter((h) => h !== nomeHash) };
}

/**
 * "Não é transporte" (popover do contato e botão "Retirar" da aba Transportes): sai da lista local e não volta sozinho. O que já está no CRM continua
 * lá (só staff remove). 0.7.91: o item fica guardado em `retirados` para a visão "Retirados" e o "Desfazer".
 */
export function marcarComoNaoTransporte(e: EstadoTransporte, ref: FonteDeNome): EstadoTransporte {
  const nome = (ref.nome ?? '').replace(/\s+/g, ' ').trim();
  if (nome === '') return e;
  const nomeHash = hashDoNome(nome);
  const { [nomeHash]: _fora, ...itens } = e.itens;
  const { [nomeHash]: _foto, ...fotos } = e.fotos;
  const retirados = _fora && (nomeHash in (e.retirados ?? {}) || Object.keys(e.retirados ?? {}).length < MAX_RETIRADOS) ? { ...(e.retirados ?? {}), [nomeHash]: _fora } : e.retirados;
  return { ...e, itens, fotos, ...(retirados ? { retirados } : {}), excluidos: e.excluidos.includes(nomeHash) ? e.excluidos : [...e.excluidos, nomeHash] };
}

/** 0.7.91: "Desfazer" do retirado: volta para a lista local (e para o próximo envio ao CRM) e deixa de ser excluído. Sem o registro guardado, só tira da exclusão. */
export function desfazerNaoTransporte(e: EstadoTransporte, nomeHash: string): EstadoTransporte {
  const { [nomeHash]: volta, ...retirados } = e.retirados ?? {};
  const itens = volta && !(nomeHash in e.itens) ? { ...e.itens, [nomeHash]: volta } : e.itens;
  return { ...e, itens, excluidos: e.excluidos.filter((h) => h !== nomeHash), ...(Object.keys(retirados).length > 0 ? { retirados } : { retirados: undefined }) };
}

export interface EdicaoTransporte {
  tipo?: TipoTransporte;
  cidade?: string | null;
  uf?: string | null;
  regioes?: readonly string[];
  notas?: string | null;
}

/** "Editar regiões" (e cidade, estado, tipo e notas): o que o atendente escolhe vale mais que a detecção pelo nome. */
export function editarTransportador(e: EstadoTransporte, nomeHash: string, edicao: EdicaoTransporte, agora: number): EstadoTransporte {
  const atual = e.itens[nomeHash];
  if (!atual) return e;
  const proximo: Transportador = { ...atual, editadoEm: agora, atualizadoEm: agora };
  if (edicao.tipo) proximo.tipo = edicao.tipo;
  if (edicao.regioes) proximo.regioes = sanearUfs(edicao.regioes);
  if ('cidade' in edicao) {
    const c = texto(edicao.cidade, 80);
    if (c) proximo.cidade = c;
    else delete proximo.cidade;
  }
  if ('uf' in edicao) {
    const uf = typeof edicao.uf === 'string' ? edicao.uf.trim().toUpperCase() : '';
    if (UFS_BRASIL.has(uf)) proximo.uf = uf;
    else delete proximo.uf;
  }
  if ('notas' in edicao) {
    const n = texto(edicao.notas, 2000);
    if (n) proximo.notas = n;
    else delete proximo.notas;
  }
  return { ...e, itens: { ...e.itens, [nomeHash]: proximo } };
}

export function definirPalavras(e: EstadoTransporte, palavras: PalavrasTransporte | null): EstadoTransporte {
  return { ...e, palavras: palavras ? normalizarPalavras(palavras) : null };
}

/** Outro usuário no computador: a base local fica, mas as "fotos" do que o CRM confirmou eram do anterior (tudo volta a ser candidato a envio). */
export function adotarUsuarioTransporte(e: EstadoTransporte, usuarioId: number): EstadoTransporte {
  if (e.usuarioId === usuarioId) return e;
  if (e.usuarioId == null) return { ...e, usuarioId };
  return { ...e, usuarioId, fotos: {}, enviadoEm: null };
}

/**
 * Restaura a base de um backup. Mesclar: o que já está aqui vence; entram os que faltam, e as exclusões somam (o que o atendente disse "Não é transporte" continua
 * excluído). Substituir: o backup troca a lista. As fotos do CRM são esquecidas (o próximo envio reenvia tudo; o servidor só atualiza, nunca duplica).
 */
export function mesclarTransporte(atual: EstadoTransporte, vindo: EstadoTransporte, modo: 'mesclar' | 'substituir'): EstadoTransporte {
  if (modo === 'substituir') return { ...vindo, usuarioId: atual.usuarioId ?? vindo.usuarioId, fotos: {}, enviadoEm: null, tentouEm: null };
  const excluidos = [...new Set([...atual.excluidos, ...vindo.excluidos])];
  const retirados = { ...(vindo.retirados ?? {}), ...(atual.retirados ?? {}) };
  const itens = { ...atual.itens };
  for (const [h, i] of Object.entries(vindo.itens)) if (!(h in itens) && !excluidos.includes(h) && Object.keys(itens).length < MAX_TRANSPORTADORES) itens[h] = i;
  return { ...atual, palavras: atual.palavras ?? vindo.palavras, itens, excluidos, ...(Object.keys(retirados).length > 0 ? { retirados } : {}), fotos: Object.fromEntries(Object.entries(atual.fotos).filter(([h]) => h in itens)) };
}

// ── O que vai ao CRM ────────────────────────────────────────────────────────

/** Um item no formato exato do contrato `zapTransporte.sincronizar` (campos fora do contrato não vão: o servidor é `.strict()`). */
export interface ItemTransporteNoFio {
  nomeHash: string;
  telefone?: string;
  nome: string;
  nomeLimpo?: string;
  tipo: TipoTransporte;
  cidade?: string;
  uf?: string;
  regioes: string[];
  notas?: string;
  origem: OrigemTransporte;
}

export function itemNoFio(t: Transportador): ItemTransporteNoFio {
  return {
    nomeHash: t.nomeHash.slice(0, 128),
    ...(t.telefone && /^\d{10,15}$/.test(t.telefone) ? { telefone: t.telefone } : {}),
    nome: t.nome.slice(0, 200),
    ...(t.nomeLimpo ? { nomeLimpo: t.nomeLimpo.slice(0, 120) } : {}),
    tipo: t.tipo,
    ...(t.cidade ? { cidade: t.cidade.slice(0, 80) } : {}),
    ...(t.uf ? { uf: t.uf } : {}),
    regioes: sanearUfs(t.regioes),
    ...(t.notas ? { notas: t.notas.slice(0, 2000) } : {}),
    origem: t.origem,
  };
}

export const assinaturaDoItem = (i: ItemTransporteNoFio): string => hashTexto(JSON.stringify(i));

export interface ItemPlanejado {
  nomeHash: string;
  item: ItemTransporteNoFio;
  assinatura: string;
}

/** Só o que mudou desde o último envio confirmado (sem foto = tudo). Em lotes de 200. */
export function planejarEnvioTransporte(e: EstadoTransporte): ItemPlanejado[][] {
  const pendentes: ItemPlanejado[] = [];
  for (const t of Object.values(e.itens)) {
    const item = itemNoFio(t);
    const assinatura = assinaturaDoItem(item);
    if (e.fotos[t.nomeHash] !== assinatura) pendentes.push({ nomeHash: t.nomeHash, item, assinatura });
  }
  const lotes: ItemPlanejado[][] = [];
  for (let i = 0; i < pendentes.length; i += LOTE_TRANSPORTE) lotes.push(pendentes.slice(i, i + LOTE_TRANSPORTE));
  return lotes;
}

/** O CRM aceitou o lote: vira a nova foto. Se o item mudou no meio do caminho, a foto é a do que foi enviado (a diferença continua pendente). */
export function confirmarEnvioTransporte(e: EstadoTransporte, lote: readonly ItemPlanejado[], agora: number): EstadoTransporte {
  const fotos = { ...e.fotos };
  for (const p of lote) if (p.nomeHash in e.itens) fotos[p.nomeHash] = p.assinatura;
  return { ...e, fotos, enviadoEm: agora };
}

export const contarPendentesTransporte = (e: EstadoTransporte): number => planejarEnvioTransporte(e).reduce((s, l) => s + l.length, 0);

// ── Filtros da aba Transportes (sobre a lista local) ────────────────────────

export interface FiltroTransporte {
  tipo?: TipoTransporte | null;
  /** UF do contato. */
  uf?: string | null;
  regiao?: SiglaRegiao | null;
  /** UF em que a pessoa ATENDE (está nas regiões de interesse). */
  interesse?: string | null;
  busca?: string;
}

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function filtrarTransportadores(itens: readonly Transportador[], f: FiltroTransporte): Transportador[] {
  const busca = semAcento((f.busca ?? '').trim());
  return itens
    .filter((t) => {
      if (f.tipo && t.tipo !== f.tipo) return false;
      if (f.uf && t.uf !== f.uf) return false;
      if (f.regiao && !(t.uf != null && (REGIOES_UF[f.regiao] as readonly string[]).includes(t.uf))) return false;
      if (f.interesse && !t.regioes.includes(f.interesse)) return false;
      if (busca !== '') {
        const alvo = semAcento(`${t.nome} ${t.nomeLimpo ?? ''} ${t.cidade ?? ''} ${t.telefone ?? ''}`);
        if (!alvo.includes(busca)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.nomeLimpo ?? a.nome).localeCompare(b.nomeLimpo ?? b.nome, 'pt-BR'));
}

/** Quantos há em cada UF (a do contato): para os chips de contagem. */
export function contagemPorUf(itens: readonly Transportador[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const t of itens) if (t.uf) c[t.uf] = (c[t.uf] ?? 0) + 1;
  return c;
}

/** "Motorista · SE" (ou "Transportadora · sem estado"): a linha do popover do contato. */
export function resumoDoTransportador(t: Pick<Transportador, 'tipo' | 'uf'>): string {
  return `${t.tipo === 'motorista' ? 'Motorista' : 'Transportadora'} · ${t.uf ?? 'sem estado'}`;
}

/** Siglas das regiões em que há UF de interesse (para mostrar "NE, SE"). */
export function regioesDasUfs(ufs: readonly string[]): SiglaRegiao[] {
  const r = new Set<SiglaRegiao>();
  for (const uf of ufs) {
    const g = regiaoDaUf(uf);
    if (g) r.add(g);
  }
  return SIGLAS_REGIAO.filter((s) => r.has(s));
}

export { ehSiglaRegiao };
