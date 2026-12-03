// Última compra por telefone para o filtro "Última compra" da prévia do Vita Zap (0.7.78). Funções puras, sem banco.
//
// Mesma regra de pedidos da "Minha carteira" do Radar (prospectingRadar.carteira) para o atendente: só pedidos do PRÓPRIO
// vendedor (fat_orders.seller_id), e o telefone do cliente vem da tarefa (lead) dele com o mesmo CNPJ (a tabela de pedidos
// não guarda telefone). Aqui também vale o vínculo direto pedido.taskId. Compra de fato = pedido FATURADO; a data é
// faturadoEm, ou criadoEm quando faltar (igual ao Radar). Pedido "estimado" nunca vira compra.

import { phoneOfTask } from '../../shared/phone';

export const LIMITE_ULTIMAS_COMPRAS = 5000;
export const MAX_NOME_COMPRA = 40;

export interface TarefaParaCompra {
  id: number;
  title: string;
  phone: string | null;
  notes: string | null;
  cnpj: string | null;
}

export interface PedidoParaCompra {
  taskId: number | null;
  cnpj: string | null;
  status: string;
  faturadoEm: string | null;
  criadoEm: string | null;
}

export interface UltimaCompra {
  /** DDD + número, sem DDI 55 (a extensão normaliza igual para casar). */
  telefone: string;
  /** Data da última compra FATURADA; null = nunca comprou. */
  ultimaCompraEm: Date | null;
  /** Pedidos faturados deste telefone. */
  totalPedidos: number;
  /** Pedidos ainda não faturados (estimados). Não contam como compra. */
  pedidosEmAberto: number;
  /** Nome curto do cliente (até 40 caracteres). */
  nomeCliente: string;
}

const soDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

/** "NOME - CIDADE - UF" → "NOME" (igual ao Radar); sem esse padrão, o título inteiro. Até 40 caracteres. */
export function nomeCurto(titulo: string): string {
  const t = titulo.replace(/\s+/g, ' ').trim();
  const nome = t.includes(' - ') ? t.split(' - ').slice(0, -2).join(' - ').trim() || t : t;
  return nome.length > MAX_NOME_COMPRA ? `${nome.slice(0, MAX_NOME_COMPRA - 1).trimEnd()}…` : nome;
}

function dataValida(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Junta os leads do atendente (com telefone) e os pedidos dele. Um telefone vira UMA linha mesmo com várias tarefas.
 * Lead sem telefone válido não entra. Ordem: quem comprou mais recentemente primeiro, depois por nome (estável).
 * `truncado` = passou de `limite` telefones (os primeiros ficam).
 */
export function consolidarUltimasCompras(
  tarefas: TarefaParaCompra[],
  pedidos: PedidoParaCompra[],
  limite = LIMITE_ULTIMAS_COMPRAS,
): { itens: UltimaCompra[]; truncado: boolean } {
  const porTelefone = new Map<string, UltimaCompra>();
  const telPorTarefa = new Map<number, string>();
  const telPorCnpj = new Map<string, string>();

  for (const t of tarefas) {
    const tel = phoneOfTask(t);
    if (!tel) continue;
    telPorTarefa.set(t.id, tel);
    const cnpj = soDigitos(t.cnpj);
    if (cnpj.length === 14 && !telPorCnpj.has(cnpj)) telPorCnpj.set(cnpj, tel);
    if (!porTelefone.has(tel)) {
      porTelefone.set(tel, { telefone: tel, ultimaCompraEm: null, totalPedidos: 0, pedidosEmAberto: 0, nomeCliente: nomeCurto(t.title) });
    }
  }

  for (const p of pedidos) {
    const cnpj = soDigitos(p.cnpj);
    const tel = (p.taskId != null ? telPorTarefa.get(p.taskId) : undefined) ?? (cnpj.length === 14 ? telPorCnpj.get(cnpj) : undefined);
    if (!tel) continue;
    const linha = porTelefone.get(tel);
    if (!linha) continue;
    if (p.status !== 'faturado') {
      linha.pedidosEmAberto += 1;
      continue;
    }
    linha.totalPedidos += 1;
    const d = dataValida(p.faturadoEm) ?? dataValida(p.criadoEm);
    if (d && (!linha.ultimaCompraEm || d > linha.ultimaCompraEm)) linha.ultimaCompraEm = d;
  }

  const todos = [...porTelefone.values()].sort(
    (a, b) =>
      (b.ultimaCompraEm?.getTime() ?? -Infinity) - (a.ultimaCompraEm?.getTime() ?? -Infinity) ||
      a.nomeCliente.localeCompare(b.nomeCliente, 'pt-BR') ||
      a.telefone.localeCompare(b.telefone),
  );
  return { itens: todos.slice(0, limite), truncado: todos.length > limite };
}
