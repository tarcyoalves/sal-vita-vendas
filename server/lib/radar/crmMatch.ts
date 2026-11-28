// Regras puras de casamento entre empresa do Radar e o CRM (tarefas, clientes, contato).
// A consulta ao banco fica em prospectingRadar.ts; aqui só a decisão, para testar sem banco.
import { type RadarPhone } from '../../../shared/radar';
import { telefoneCompartilhado } from './ranking';

/**
 * Telefones (só dígitos) que servem para casar a empresa com o CRM. Número compartilhado por
 * várias empresas da base (escritório de contabilidade) NÃO identifica ninguém: se uma delas virar
 * tarefa, as outras não podem aparecer como "Já no CRM" nem dar CONFLICT. O CNPJ casa sempre.
 */
export function telefonesProprios(phones: readonly RadarPhone[]): string[] {
  return phones.filter((p) => !telefoneCompartilhado(p)).map((p) => p.digits);
}

/** Mesma regra a partir de uma contagem {dígitos → nº de empresas}; número sem contagem conta como próprio. */
export function telefonesPropriosPorContagem(
  digitos: readonly string[],
  contagem: ReadonlyMap<string, number>,
  min: number,
): string[] {
  return digitos.filter((d) => (contagem.get(d) ?? 0) < min);
}

/** Tarefa cancelada não bloqueia o lead: quem cancelou pode voltar a trabalhá-lo pelo Radar. */
export const TASK_STATUS_NAO_BLOQUEIA = 'cancelled';

/**
 * Contato registrado pelo Radar que a tarefa nova pode herdar: só o do PRÓPRIO atendente que converte.
 * Contato de outro atendente continua na nota textual, mas não vira métrica de quem converte.
 */
export function contatoHerdavel(
  action: { contactedAt: Date | null; contactedByUserId: number | null } | null | undefined,
  userId: number,
): boolean {
  return !!action?.contactedAt && action.contactedByUserId === userId;
}

/** Janela em que um novo clique do mesmo atendente na mesma empresa não conta como novo contato. */
export const CONTATO_REPETIDO_JANELA_MS = 10 * 60 * 1000;

/**
 * O clique em WhatsApp/Ligar grava o contato na hora (não no envio). Reabrir o link para corrigir a
 * mensagem, ou alternar WhatsApp e telefone, não pode inflar o "×N": mesmo atendente + mesma empresa
 * dentro da janela é ignorado (nem soma, nem troca o canal, nem entra no histórico).
 */
export function contatoRepetido(
  action: { contactedAt: Date | null; contactedByUserId: number | null } | null | undefined,
  userId: number,
  now: Date,
  janelaMs: number = CONTATO_REPETIDO_JANELA_MS,
): boolean {
  if (!action?.contactedAt || action.contactedByUserId !== userId) return false;
  const delta = now.getTime() - action.contactedAt.getTime();
  return delta >= 0 && delta < janelaMs;
}

/** Teto de pedidos "Varrer agora" pendentes na fila do robô por atendente. */
export const ENRICH_NOW_MAX_PENDENTES_POR_USUARIO = 30;

export function filaEnrichNowCheia(pendentesDoUsuario: number, jaNaFila: boolean): boolean {
  return !jaNaFila && pendentesDoUsuario >= ENRICH_NOW_MAX_PENDENTES_POR_USUARIO;
}
