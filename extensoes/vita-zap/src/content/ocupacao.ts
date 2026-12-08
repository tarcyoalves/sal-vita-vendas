// Há alguma coisa do Vita Zap usando o WhatsApp (campanha enviando, varredura, leitura de conversas da conferência/triagem/follow-up)? O que é "só para ajudar"
// (como ler o telefone abrindo os Dados do contato) espera. Sinais: a operação longa que o content script está atendendo agora, uma que acabou há menos
// de 3 minutos (as campanhas têm pausas entre uma conversa e outra) e a trava que o PAINEL grava enquanto segura o WhatsApp (0.7.90: o painel renova a trava a
// cada minuto, então ela só vale por 10 min; no intervalo entre contatos a trava traz `livreAte` e a leitura é liberada). A decisão é de `decidirLeituraAutomatica`.

import { CHAVES_CRM } from '../shared/crm-remoto';
import { lerTravaPainel, type TravaPainelLida } from '../shared/telefone-auto';

let emAndamento = false;
let terminouEm = 0;
let lendoDados = false;
let esperandoLeitura: Array<() => void> = [];

export function marcarOcupado(ocupado: boolean, agora: number = Date.now()): void {
  emAndamento = ocupado;
  if (!ocupado) terminouEm = agora;
}

/** Só para os testes. */
export function esquecerOcupacao(): void {
  emAndamento = false;
  terminouEm = 0;
  marcarLendoDados(false);
}

export const operacaoEmAndamentoAgora = (): boolean => emAndamento;
export const terminouUltimaOperacaoEm = (): number => terminouEm;

/** 0.7.90: a leitura automática do painel "Dados do contato" está em curso. O pedido `abrirEColar` espera por ela (até um teto) antes de abrir o próximo contato. */
export function marcarLendoDados(lendo: boolean): void {
  lendoDados = lendo;
  if (!lendo) {
    const quem = esperandoLeitura;
    esperandoLeitura = [];
    for (const f of quem) f();
  }
}

export const lendoDadosAgora = (): boolean => lendoDados;

/** Espera a leitura em curso terminar (no máximo `tetoMs`). Sem leitura em curso, volta na hora. Devolve `true` se terminou, `false` se o teto venceu. */
export function esperarFimDaLeitura(tetoMs: number): Promise<boolean> {
  if (!lendoDados) return Promise.resolve(true);
  return new Promise((resolver) => {
    const t = setTimeout(() => {
      esperandoLeitura = esperandoLeitura.filter((f) => f !== fim);
      resolver(false);
    }, tetoMs);
    const fim = (): void => {
      clearTimeout(t);
      resolver(true);
    };
    esperandoLeitura.push(fim);
  });
}

export const operacaoLongaEmAndamento = (agora: number = Date.now()): boolean => emAndamento || (terminouEm > 0 && agora >= terminouEm && agora - terminouEm < 3 * 60_000);

/** A trava gravada pelo painel (ou null). `lerChave` é a do repositório (nada de chrome.storage aqui). A validade (10 min) é decidida em `decidirLeituraAutomatica`. */
export async function lerTravaDoPainel(lerChave: (chave: string) => Promise<unknown>): Promise<TravaPainelLida | null> {
  try {
    return lerTravaPainel(await lerChave(CHAVES_CRM.travaPainel));
  } catch {
    return null;
  }
}
