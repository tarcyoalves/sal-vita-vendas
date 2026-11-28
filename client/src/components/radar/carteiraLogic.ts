// Lógica pura da "Minha carteira" (sem React): telefone, recência da última compra, ordenação e
// a janela que evita contar duas vezes o mesmo clique de contato. Testada em tests/radar-carteira-ui.test.ts.
import { normalizeBrPhone } from '../../../../shared/phone';
import type { RadarCarteiraItem } from '../../../../shared/radar';

const DIA_MS = 86_400_000;

/** "(84) 3321-1234" (fixo) ou "(84) 99123-4567" (celular); aceita DDI 55. Fora disso devolve o texto como veio. */
export function fmtTel(raw: string): string {
  const d = normalizeBrPhone(raw);
  if (!d) return raw;
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
}

export type Recencia = 'todos' | 30 | 60 | 90;
export const RECENCIA_OPCOES: ReadonlyArray<{ id: Recencia; rotulo: string }> = [
  { id: 'todos', rotulo: 'Qualquer data' },
  { id: 30, rotulo: 'Sem comprar há 30+ dias' },
  { id: 60, rotulo: 'Sem comprar há 60+ dias' },
  { id: 90, rotulo: 'Sem comprar há 90+ dias' },
];

export type OrdemCarteira = 'distancia' | 'compra_antiga';

/** Dias inteiros desde a última compra; null se nunca comprou (ou data inválida). Data futura vale 0. */
export function diasSemComprar(item: Pick<RadarCarteiraItem, 'ultimaCompraEm'>, agora: Date): number | null {
  if (!item.ultimaCompraEm) return null;
  const t = new Date(item.ultimaCompraEm).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((agora.getTime() - t) / DIA_MS));
}

export interface CarteiraAgrupada {
  /** Já compraram (têm data de última compra), filtrados e ordenados. */
  compradores: RadarCarteiraItem[];
  /** Nunca compraram (sem data): grupo à parte, na ordem original. */
  nuncaCompraram: RadarCarteiraItem[];
}

/**
 * Separa quem tem data de compra de quem nunca comprou. O filtro de dias só vale para quem comprou;
 * quem nunca comprou não some: fica no grupo à parte. A ordenação "comprou há mais tempo" põe a
 * compra mais antiga primeiro (desempate pela ordem original, que é por distância).
 */
export function agruparCarteira(itens: RadarCarteiraItem[], recencia: Recencia, ordem: OrdemCarteira, agora: Date): CarteiraAgrupada {
  const comDias = itens.map((item, idx) => ({ item, idx, dias: diasSemComprar(item, agora) }));
  let compradores = comDias.filter((x) => x.dias !== null);
  if (recencia !== 'todos') compradores = compradores.filter((x) => (x.dias as number) >= recencia);
  if (ordem === 'compra_antiga') compradores.sort((a, b) => (b.dias as number) - (a.dias as number) || a.idx - b.idx);
  return {
    compradores: compradores.map((x) => x.item),
    nuncaCompraram: comDias.filter((x) => x.dias === null).map((x) => x.item),
  };
}

// ── Contato pela carteira: um clique repetido não conta de novo ──────────────
export const JANELA_CONTATO_MS = 10 * 60_000;

/** true = pode registrar. Só registra de novo depois da janela; chave = tarefa. */
export function podeRegistrarContato(ultimo: ReadonlyMap<number, number>, taskId: number, agoraMs: number, janelaMs = JANELA_CONTATO_MS): boolean {
  const t = ultimo.get(taskId);
  return t === undefined || agoraMs - t >= janelaMs;
}

/** Tarefa que recebe o contato: a primeira vinculada; sem tarefa, null (nada é criado). */
export function tarefaDoContato(item: Pick<RadarCarteiraItem, 'tarefas'>): number | null {
  return item.tarefas[0]?.id ?? null;
}
