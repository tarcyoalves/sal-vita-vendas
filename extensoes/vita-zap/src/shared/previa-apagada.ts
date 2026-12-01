// Prévia de MENSAGEM APAGADA na lista de conversas (0.7.67).
//
// A lista mostra "Mensagem apagada" (com um ícone de proibido, sem ✓ nem "Você:") quando a ÚLTIMA mensagem do chat foi apagada.
// Sem o texto "Você apagou…" não dá para saber QUEM apagou: pode ser o cliente. Antes da 0.7.67 isso virava "ultimaDeMim = false"
// (cliente falou por último) e o contato caía em "sem mensagem sua", embora a conversa tivesse várias mensagens do atendente.

import { normalizarTexto } from './nomes';

/** 'minha' = o texto diz que EU apaguei; 'ambigua' = apagada, sem dizer por quem; null = não é prévia de mensagem apagada. */
export type PreviaApagada = 'minha' | 'ambigua' | null;

const MINHA = [/^(voce )?apagou (esta |essa )?mensagem$/, /^you deleted (this )?message$/];

const AMBIGUA = [/^(esta |essa )?mensagem (foi )?(apagada|excluida)$/, /^mensagem (apagada|excluida)$/, /^(this )?message (was )?deleted$/];

/** Classifica o texto da prévia da linha. Só casa o texto INTEIRO (uma mensagem "apaguei o pedido" não é prévia de apagada). */
export function classificarPreviaApagada(texto: string): PreviaApagada {
  const t = normalizarTexto(texto).replace(/^[~\s]+/, '').replace(/[.!\s]+$/, '');
  if (t === '') return null;
  if (MINHA.some((r) => r.test(t))) return 'minha';
  if (AMBIGUA.some((r) => r.test(t))) return 'ambigua';
  return null;
}
