// 0.7.87: "Depois da varredura, buscar os números que faltam (clientes e transportes)". Regras PURAS (sem DOM, sem chrome, sem rede): quem entra, o teto de
// conversas por varredura e o texto do resumo. Quem abre as conversas (só para LER o número) é o motor que já existe (sidepanel/buscar-telefones-motor.ts) e
// quem conduz a rodada é sidepanel/numeros-pos-varredura.ts.

import { alvosSemTelefone, type AlvoTelefone } from './buscar-telefones';
import type { DadosCrm } from './crm-tipos';
import { hashDoNome } from './equipe';
import type { EstadoTransporte } from './transporte-base';

/** Teto de conversas abertas por varredura (a rodada é lenta de propósito; o resto fica para a próxima varredura). */
export const TETO_NUMEROS_POS_VARREDURA = 25;
export const PREFIXO_ALVO_TRANSPORTE = 'transporte:';

export interface AlvoNumero extends AlvoTelefone {
  origem: 'carteira' | 'transporte';
}

export const ehAlvoDeTransporte = (contatoId: string): boolean => contatoId.startsWith(PREFIXO_ALVO_TRANSPORTE);
export const nomeHashDoAlvo = (contatoId: string): string => contatoId.slice(PREFIXO_ALVO_TRANSPORTE.length);

/**
 * Quem importa e ainda não tem número: contatos com etiqueta de cliente, fase ou lead vinculado (os mais recentes primeiro) e, depois deles, as
 * transportadoras e motoristas da base de Transportes sem telefone. Quem está nos dois lugares entra uma vez só (pelo nome).
 */
export function alvosPosVarredura(dados: Pick<DadosCrm, 'contatos' | 'etiquetas'> | null, vinculos: Record<string, number> | undefined, transporte: EstadoTransporte | null): AlvoNumero[] {
  const saida: AlvoNumero[] = [];
  const vistos = new Set<string>();
  if (dados) {
    for (const a of alvosSemTelefone(dados, vinculos)) {
      const h = hashDoNome(a.nome);
      if (vistos.has(h)) continue;
      vistos.add(h);
      saida.push({ ...a, origem: 'carteira' });
    }
  }
  if (transporte) {
    const lista = Object.values(transporte.itens)
      .filter((t) => !t.telefone && t.nome.trim() !== '' && !transporte.excluidos.includes(t.nomeHash))
      .sort((a, b) => b.atualizadoEm - a.atualizadoEm || a.nome.localeCompare(b.nome, 'pt-BR'));
    for (const t of lista) {
      const h = hashDoNome(t.nome);
      if (vistos.has(h)) continue;
      vistos.add(h);
      saida.push({ contatoId: `${PREFIXO_ALVO_TRANSPORTE}${t.nomeHash}`, nome: t.nome, porque: t.tipo === 'motorista' ? 'motorista da base de Transportes' : 'transportadora da base de Transportes', origem: 'transporte' });
    }
  }
  return saida;
}

export interface ResultadoNumerosPosVarredura {
  achados: number;
  /** Conversas que a rodada chegou a abrir. */
  tentados: number;
  /** Quem importa e ficou para a próxima varredura (passou do teto ou a rodada parou). */
  ficaram: number;
  parou: boolean;
  aviso: string | null;
  /** Sem conversa, número que a tela não mostrou, falhas. */
  naoAchados: number;
}

/** "Números: 8 achados, 3 ficaram para a próxima." Mais o motivo se a rodada parou. */
export function textoNumerosPosVarredura(r: ResultadoNumerosPosVarredura): string {
  const base = `Números: ${r.achados} ${r.achados === 1 ? 'achado' : 'achados'}, ${r.ficaram} ${r.ficaram === 1 ? 'ficou' : 'ficaram'} para a próxima`;
  const extra: string[] = [];
  if (r.naoAchados > 0) extra.push(`${r.naoAchados} sem número visível`);
  if (r.parou) extra.push(r.aviso ? `parei: ${r.aviso}` : 'parei a pedido seu');
  return `${base}${extra.length > 0 ? ` (${extra.join('; ')})` : ''}.`;
}
