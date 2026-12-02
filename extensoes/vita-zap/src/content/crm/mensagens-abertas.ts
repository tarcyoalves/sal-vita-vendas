// Últimas mensagens da conversa que JÁ está aberta na tela (0.7.73), só para as sugestões. SÓ LEITURA do que o WhatsApp já desenhou:
// não abre conversa, não rola a tela, não clica, não escreve. Mensagem sem sinal de ser minha conta como do cliente (o erro cai do lado
// de sugerir menos, nunca de agir).

import type { MensagemParaRegra } from '../../shared/sugestoes';
import { limparMarcas, textoComEmoji } from '../dom';
import { carimboDaMensagem, ehMensagemDoSistema, mensagemEhMinha } from '../execucao';
import { encontrar, encontrarTodos } from '../selectors';

const MAX_LIDAS = 15;

export function lerMensagensAbertas(max = MAX_LIDAS): MensagemParaRegra[] {
  const elementos = encontrarTodos(document, 'mensagem').filter((el) => !ehMensagemDoSistema(el));
  return elementos.slice(-max).map((el) => {
    const textoEl = encontrar(el, 'textoMensagem');
    const carimbo = carimboDaMensagem(el);
    const quando = carimbo ? new Date(carimbo).getTime() : NaN;
    return {
      de: mensagemEhMinha(el) ? ('eu' as const) : ('cliente' as const),
      texto: limparMarcas(textoEl ? textoComEmoji(textoEl) : ''),
      quando: Number.isFinite(quando) ? quando : null,
    };
  });
}
