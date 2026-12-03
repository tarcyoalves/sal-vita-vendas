// Compras do CRM para o filtro "Última compra" da Prévia (0.7.78), sem React.
//
// UMA consulta (zapCrm.ultimasCompras) quando o atendente gera a prévia com o filtro ligado, ou no botão "Atualizar compras". O resultado
// fica em memória do painel por 30 minutos: dentro desse prazo, gerar a prévia de novo, mexer nos filtros e o contador ao vivo só LEEM o
// cache (nenhuma chamada). Sem timer, sem polling. O cache vive só enquanto o painel está aberto (não vai para o IndexedDB nem para o backup).
// Sem login: nenhuma chamada, e o filtro fica desabilitado na tela.

import type { MapaCompras } from '../shared/filtros-avancados';
import type { LeadsCRM } from '../shared/leads';
import { mapaDeCompras } from '../shared/servico-compras';

export const VALIDADE_COMPRAS_MS = 30 * 60_000;

export interface CacheCompras {
  /** Quando a consulta terminou (epoch ms). */
  em: number;
  truncado: boolean;
  mapa: MapaCompras;
  /** Telefones devolvidos pelo servidor. */
  total: number;
}

export type ResultadoComprasPainel = { ok: true; cache: CacheCompras; doCache: boolean } | { ok: false; situacao: 'sem-login' | 'falhou'; motivo: string };

let guardado: CacheCompras | null = null;

/** O cache, se ainda vale (menos de 30 minutos). Só leitura. */
export function lerCacheCompras(agora: number): CacheCompras | null {
  return guardado && agora - guardado.em >= 0 && agora - guardado.em < VALIDADE_COMPRAS_MS ? guardado : null;
}

/** Só para testes e para "sair do CRM". */
export function limparCacheCompras(): void {
  guardado = null;
}

/**
 * As compras: do cache se valer (e `forcar` não for pedido); senão UMA consulta ao CRM. Falha ou sem login: não mexe no cache anterior
 * (que pode ter expirado: quem chama decide o que fazer sem dados).
 */
export async function obterCompras(servico: Pick<LeadsCRM, 'ultimasCompras'>, agora: () => number = Date.now, forcar = false): Promise<ResultadoComprasPainel> {
  const valido = forcar ? null : lerCacheCompras(agora());
  if (valido) return { ok: true, cache: valido, doCache: true };
  try {
    const r = await servico.ultimasCompras();
    if (!r.ok) return r;
    guardado = { em: r.valor.em, truncado: r.valor.truncado, mapa: mapaDeCompras(r.valor.itens), total: r.valor.itens.length };
    return { ok: true, cache: guardado, doCache: false };
  } catch (e) {
    return { ok: false, situacao: 'falhou', motivo: e instanceof Error ? e.message : String(e) };
  }
}
