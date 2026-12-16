// Inteligência de vendas do Hermes (F4, lógica pura, sem banco). Fonte: fat_orders (status 'faturado').
// Datas são TEXT no banco: só entram as que começam com YYYY-MM-DD. Agrupa por CNPJ/CPF só dígitos.
import { z } from 'zod';
import { TOTAL_TONELADAS_GRANDE, soDigitos } from './puro';

export const RECOMPRA_CRIAR_ENV = 'HERMES_RECOMPRA_CRIAR';
export const TAG_RECOMPRA = 'recompra';
export const TAG_REATIVACAO = 'reativacao';
export const FATOR_ATRASO = 1.5;
export const DIAS_PARADO = 90;
export const TOP_RELATORIO = 20;
export const LIMITE_GERAR_PADRAO = 20;
export const LIMITE_GERAR_MAX = 50;
const DIA_MS = 86_400_000;

export const simulacaoRecompra = (env: Record<string, string | undefined> = process.env): boolean => env[RECOMPRA_CRIAR_ENV] !== '1';

export const gerarTarefasBodySchema = z.object({
  limite: z.number().int().min(1).max(LIMITE_GERAR_MAX).optional(),
}).strict();

export interface PedidoFaturado { doc: string; data: string; toneladas: number; nome: string; cidade: string; uf: string }

/** 'YYYY-MM-DD...' → número do dia (UTC) ou null. */
export function diaDe(texto: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto ?? '');
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d);
  return Number.isNaN(ms) ? null : Math.floor(ms / DIA_MS);
}
export const diaDeHoje = (agora: Date): number => Math.floor(agora.getTime() / DIA_MS);

export interface PerfilCliente {
  doc: string; nome: string; cidade: string; uf: string;
  compras: number; dias_sem_comprar: number; ciclo_dias: number | null;
  toneladas_12m: number; toneladas_mes_media: number; maior_pedido_t: number;
  recompra_atrasada: boolean; parado: boolean; compra_muito: boolean;
}
const arred = (n: number, c = 1) => Math.round(n * 10 ** c) / 10 ** c;

/** Um perfil por cliente. Compras no mesmo dia contam como uma (intervalo zero distorceria o ciclo). */
export function analisarClientes(pedidos: readonly PedidoFaturado[], agora: Date): PerfilCliente[] {
  const hoje = diaDeHoje(agora);
  const por = new Map<string, { pedidos: { dia: number; t: number; p: PedidoFaturado }[] }>();
  for (const p of pedidos) {
    const doc = soDigitos(p.doc);
    const dia = diaDe(p.data);
    if ((doc.length !== 11 && doc.length !== 14) || dia === null || dia > hoje || !(p.toneladas >= 0)) continue;
    const g = por.get(doc) ?? { pedidos: [] };
    g.pedidos.push({ dia, t: p.toneladas, p });
    por.set(doc, g);
  }
  const out: PerfilCliente[] = [];
  for (const [doc, g] of por) {
    g.pedidos.sort((a, b) => a.dia - b.dia);
    const dias = [...new Set(g.pedidos.map((x) => x.dia))];
    const ultimo = g.pedidos[g.pedidos.length - 1]!;
    const intervalos = dias.slice(1).map((d, i) => d - dias[i]!);
    const ciclo = intervalos.length > 0 ? intervalos.reduce((a, b) => a + b, 0) / intervalos.length : null;
    const atraso = hoje - dias[dias.length - 1]!;
    const t12 = g.pedidos.filter((x) => hoje - x.dia <= 365).reduce((s, x) => s + x.t, 0);
    const meses = Math.min(12, Math.max(1, Math.ceil((hoje - dias[0]!) / 30)));
    const media = t12 / meses;
    const maior = Math.max(...g.pedidos.map((x) => x.t));
    out.push({
      doc, nome: ultimo.p.nome, cidade: ultimo.p.cidade, uf: ultimo.p.uf,
      compras: dias.length, dias_sem_comprar: atraso, ciclo_dias: ciclo === null ? null : arred(ciclo),
      toneladas_12m: arred(t12, 2), toneladas_mes_media: arred(media, 2), maior_pedido_t: arred(maior, 2),
      recompra_atrasada: ciclo !== null && atraso > FATOR_ATRASO * ciclo,
      parado: atraso > DIAS_PARADO,
      compra_muito: media >= TOTAL_TONELADAS_GRANDE || maior >= TOTAL_TONELADAS_GRANDE,
    });
  }
  return out;
}

const porToneladas = (a: PerfilCliente, b: PerfilCliente) => b.toneladas_12m - a.toneladas_12m || b.dias_sem_comprar - a.dias_sem_comprar;
/** Atrasada e ainda não parada (quem passou de 90 dias vai para a lista de parados, sem duplicar). */
export const recompraAtrasada = (cs: readonly PerfilCliente[], top = TOP_RELATORIO): PerfilCliente[] =>
  cs.filter((c) => c.recompra_atrasada && !c.parado).sort(porToneladas).slice(0, top);
export const parados = (cs: readonly PerfilCliente[], top = TOP_RELATORIO): PerfilCliente[] =>
  cs.filter((c) => c.parado).sort(porToneladas).slice(0, top);

/** Visão sem CNPJ/telefone/e-mail para o relatório. */
export function itemRelatorio(c: PerfilCliente) {
  return {
    nome: c.nome, cidade: c.cidade, uf: c.uf, toneladas_12m: c.toneladas_12m, toneladas_mes_media: c.toneladas_mes_media,
    dias_sem_comprar: c.dias_sem_comprar, ciclo_dias: c.ciclo_dias, compra_muito: c.compra_muito,
  };
}

export type TipoRecompra = 'recompra' | 'reativacao';
export interface CandidatoTarefa {
  doc: string; tipo: TipoRecompra; chave: string; titulo: string; grande: boolean; perfil: PerfilCliente;
}
export const mesDe = (agora: Date): string => agora.toISOString().slice(0, 7);
/** Idempotência por cnpj+tipo+mês. */
export const chaveRecompra = (doc: string, tipo: TipoRecompra, agora: Date): string => `vendas:${soDigitos(doc)}:${tipo}:${mesDe(agora)}`;

/** Candidatos: atrasados (recompra) e parados (reativação), por toneladas; cada cliente em UMA lista (parado vence). */
export function candidatosTarefa(cs: readonly PerfilCliente[], agora: Date, limite = LIMITE_GERAR_PADRAO): CandidatoTarefa[] {
  const todos: CandidatoTarefa[] = [];
  for (const c of cs) {
    if (c.toneladas_12m <= 0) continue;
    const tipo: TipoRecompra | null = c.parado ? 'reativacao' : c.recompra_atrasada ? 'recompra' : null;
    if (!tipo) continue;
    const rot = tipo === 'recompra' ? 'Recompra' : 'Reativação';
    const local = [c.cidade, c.uf].filter(Boolean).join('/');
    const titulo = `${c.compra_muito ? '[≥30 t] ' : ''}${rot} - ${c.nome || 'cliente'}${local ? ` (${local})` : ''} - ${c.toneladas_12m} t/12m, ${c.dias_sem_comprar} dias sem comprar`.slice(0, 200);
    todos.push({ doc: c.doc, tipo, chave: chaveRecompra(c.doc, tipo, agora), titulo, grande: c.compra_muito, perfil: c });
  }
  return todos.sort((a, b) => porToneladas(a.perfil, b.perfil)).slice(0, limite);
}
