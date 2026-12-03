// Última compra por telefone (0.7.78): UMA chamada ao CRM (zapCrm.ultimasCompras, só leitura), disparada pelo atendente ao gerar a prévia com o
// filtro "Última compra" ligado ou no botão "Atualizar compras". Nunca por timer, nunca a cada mudança de filtro. O resultado é guardado
// com a data pelo painel (cache de 30 min, sidepanel/compras-motor.ts). Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`.
// O servidor devolve só os leads e pedidos DO PRÓPRIO atendente (vale também para o admin).

import type { ErroCrm } from './crm-rede';
import { chaveDoCasamento, type MapaCompras } from './filtros-avancados';

type Chamada<T> = { ok: true; valor: T } | { ok: false; erro: ErroCrm };

export interface ApoioCompras {
  temLogin: () => Promise<boolean>;
  agora: () => number;
  consultar<T>(caminho: string, entrada?: unknown): Promise<T>;
  chamar<T>(fn: () => Promise<T>): Promise<Chamada<T>>;
}

/** O que o servidor mandou, já conferido. Datas em ISO. */
export interface ComprasDoCrm {
  /** Quando a consulta terminou (epoch ms). */
  em: number;
  /** O servidor cortou a lista (limite): pode faltar telefone. */
  truncado: boolean;
  itens: Array<{ telefone: string; ultimaCompraEm: string | null; totalPedidos: number; nomeCliente: string }>;
}

export type ResultadoCompras = { ok: true; valor: ComprasDoCrm } | { ok: false; situacao: 'sem-login' | 'falhou'; motivo: string };

export const MAX_ITENS_COMPRAS = 5000;

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const paraMs = (v: unknown): number => (v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN);

function motivoDoErro(e: ErroCrm): string {
  if (e.tipo === 'nao-encontrado') return 'o servidor do CRM ainda não tem a consulta de compras (o CRM precisa estar atualizado)';
  if (e.tipo === 'nao-autenticado' || e.tipo === 'credenciais' || e.tipo === 'ip') return 'a sessão do CRM caiu: entre de novo na aba Dados';
  return `CRM indisponível (${e.mensagem})`;
}

/** Lê a resposta de forma defensiva. Fora do contrato → null. Item sem telefone ou de formato errado é ignorado. */
export function comprasDoServidor(bruto: unknown, em: number): ComprasDoCrm | null {
  const o = obj(bruto);
  if (!Array.isArray(o.itens)) return null;
  const itens: ComprasDoCrm['itens'] = [];
  for (const x of o.itens) {
    const t = obj(x);
    if (typeof t.telefone !== 'string' || chaveDoCasamento(t.telefone) == null) continue;
    const ms = t.ultimaCompraEm == null ? null : paraMs(t.ultimaCompraEm);
    if (ms != null && !Number.isFinite(ms)) continue;
    itens.push({
      telefone: t.telefone.trim(),
      ultimaCompraEm: ms == null ? null : new Date(ms).toISOString(),
      totalPedidos: typeof t.totalPedidos === 'number' && Number.isFinite(t.totalPedidos) ? Math.max(0, Math.floor(t.totalPedidos)) : 0,
      nomeCliente: typeof t.nomeCliente === 'string' ? t.nomeCliente.slice(0, 40) : '',
    });
    if (itens.length >= MAX_ITENS_COMPRAS) break;
  }
  return { em, truncado: o.truncado === true, itens };
}

/** Telefone → compra. O mesmo telefone em duas linhas: fica a compra mais recente e a soma dos pedidos. */
export function mapaDeCompras(itens: ComprasDoCrm['itens']): MapaCompras {
  const mapa = new Map<string, { ultimaCompraEm: string | null; totalPedidos: number }>();
  for (const i of itens) {
    const k = chaveDoCasamento(i.telefone);
    if (!k) continue;
    const atual = mapa.get(k);
    if (!atual) mapa.set(k, { ultimaCompraEm: i.ultimaCompraEm, totalPedidos: i.totalPedidos });
    else {
      const maisRecente = atual.ultimaCompraEm && i.ultimaCompraEm ? (atual.ultimaCompraEm > i.ultimaCompraEm ? atual.ultimaCompraEm : i.ultimaCompraEm) : (atual.ultimaCompraEm ?? i.ultimaCompraEm);
      mapa.set(k, { ultimaCompraEm: maisRecente, totalPedidos: atual.totalPedidos + i.totalPedidos });
    }
  }
  return mapa;
}

/** UMA consulta ao CRM. Sem login: nenhuma chamada. */
export async function ultimasCompras(ap: ApoioCompras): Promise<ResultadoCompras> {
  if (!(await ap.temLogin())) return { ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapCrm.ultimasCompras'));
  if (!r.ok) return { ok: false, situacao: 'falhou', motivo: motivoDoErro(r.erro) };
  const v = comprasDoServidor(r.valor, ap.agora());
  if (v === null) return { ok: false, situacao: 'falhou', motivo: 'resposta inesperada do CRM' };
  return { ok: true, valor: v };
}
