// Há alguma coisa do Vita Zap usando o WhatsApp (campanha enviando, varredura, leitura de conversas da conferência/triagem/follow-up)? O que é "só para ajudar"
// (como ler o telefone abrindo os Dados do contato) espera. Três sinais: a operação longa que o content script está atendendo agora, uma que acabou há menos
// de 3 minutos (as campanhas têm pausas entre uma conversa e outra) e a trava que o PAINEL grava enquanto segura o WhatsApp (vale 2 h: painel que fechou no meio).

import { CHAVES_CRM } from '../shared/crm-remoto';

const DEPOIS_DA_ULTIMA_MS = 3 * 60_000;
const VALIDADE_TRAVA_PAINEL_MS = 2 * 3_600_000;

let emAndamento = false;
let terminouEm = 0;

export function marcarOcupado(ocupado: boolean, agora: number = Date.now()): void {
  emAndamento = ocupado;
  if (!ocupado) terminouEm = agora;
}

/** Só para os testes. */
export function esquecerOcupacao(): void {
  emAndamento = false;
  terminouEm = 0;
}

export const operacaoLongaEmAndamento = (agora: number = Date.now()): boolean => emAndamento || (terminouEm > 0 && agora >= terminouEm && agora - terminouEm < DEPOIS_DA_ULTIMA_MS);

/** A trava gravada pelo painel está de pé? `lerChave` é a do repositório (nada de chrome.storage aqui). */
export async function painelSegurandoWhatsapp(lerChave: (chave: string) => Promise<unknown>, agora: number = Date.now()): Promise<boolean> {
  try {
    const t = (await lerChave(CHAVES_CRM.travaPainel)) as { dono?: unknown; em?: unknown } | null | undefined;
    return !!t && typeof t.dono === 'string' && typeof t.em === 'number' && agora - t.em < VALIDADE_TRAVA_PAINEL_MS;
  } catch {
    return false;
  }
}
