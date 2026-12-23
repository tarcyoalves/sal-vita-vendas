// Fila "Agora" da aba Hoje (0.8.0): UMA lista só, na ordem em que vale a pena falar, montada do que a extensão já guarda (lembretes e triagem).
// Regras PURAS: não lê o WhatsApp, não consulta o CRM e não grava. Cada cliente aparece uma vez, pelo motivo mais forte.

import { chaveContato } from './nomes';
import type { Lembrete } from './crm-tipos';
import type { ItemTriagem } from './triagem';

export type MotivoDaFila = 'lembrete' | 'esperando' | 'parada';

export interface ItemDaFila {
  /** Estável enquanto o motivo for o mesmo (o "pular" da sessão usa este id). */
  id: string;
  motivo: MotivoDaFila;
  nome: string;
  telefone?: string;
  /** Uma linha: por que falar com este cliente. */
  texto: string;
  /** Lembrete guardado na extensão (dá para concluir e adiar). */
  lembrete?: Lembrete;
  /** Vindo da triagem (dá para criar lembrete). */
  triagem?: ItemTriagem;
}

/**
 * Ordem: lembrete vencido (o que você combinou; o mais antigo primeiro), cliente esperando resposta (quem espera há mais tempo primeiro) e
 * negociação parada (idem). Quem está em "Não enviar mais" ou já tem retorno agendado não entra pela triagem.
 */
export function montarFilaDoDia(lembretes: ReadonlyArray<Lembrete>, triagem: ReadonlyArray<ItemTriagem>, agora: Date): ItemDaFila[] {
  const fila: ItemDaFila[] = [];
  const vistos = new Set<string>();
  const incluir = (i: ItemDaFila): void => {
    const chave = chaveContato(i.nome);
    if (vistos.has(chave)) return;
    vistos.add(chave);
    fila.push(i);
  };
  const vencidos = lembretes.filter((l) => l.status !== 'concluido' && l.venceEm <= agora.getTime()).sort((a, b) => a.venceEm - b.venceEm);
  for (const l of vencidos) incluir({ id: `l:${l.id}:${l.venceEm}`, motivo: 'lembrete', nome: l.nome, ...(l.telefone ? { telefone: l.telefone } : {}), texto: 'Lembrete vencido', lembrete: l });

  const maisAntigo = (a: ItemTriagem, b: ItemTriagem): number => (b.diasSemConversa ?? -1) - (a.diasSemConversa ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR');
  const doGrupo = (g: ItemTriagem['grupo'], motivo: MotivoDaFila): void => {
    for (const t of triagem.filter((i) => i.grupo === g).sort(maisAntigo)) incluir({ id: `${g}:${t.chave}`, motivo, nome: t.nome, ...(t.telefone ? { telefone: t.telefone } : {}), texto: t.motivo, triagem: t });
  };
  doGrupo('vencido', 'lembrete');
  doGrupo('esperando', 'esperando');
  doGrupo('parada', 'parada');
  return fila;
}
