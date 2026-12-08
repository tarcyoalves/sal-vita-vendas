// Mensagens que o atendente MANDOU na conversa aberta (0.7.86), só para contar a atividade dele no dia. SÓ LEITURA do que o WhatsApp já desenhou: não abre
// conversa, não rola a tela, não clica, não escreve. A regra de quais mensagens contam (só as novas no fim, nunca as antigas que já estavam na tela nem as que
// aparecem ao rolar para cima) está em shared/atividade.ts (`novasSaidas`). Grupo não conta. Nenhum texto de mensagem é lido nem guardado.

import { novasSaidas, type MensagemVista, type RastroConversa } from '../../shared/atividade';
import { carimboDaMensagem, classificarConversa, ehMensagemDoSistema, mensagemEhMinha } from '../execucao';
import { encontrarTodos } from '../selectors';

export function lerMensagensVistas(): MensagemVista[] {
  const saida: MensagemVista[] = [];
  for (const el of encontrarTodos(document, 'mensagem')) {
    const id = el.getAttribute('data-id');
    if (!id || ehMensagemDoSistema(el)) continue;
    const carimbo = carimboDaMensagem(el);
    const t = carimbo ? new Date(carimbo).getTime() : NaN;
    saida.push({ id, minha: mensagemEhMinha(el), quandoMs: Number.isFinite(t) ? t : null });
  }
  return saida;
}

export class ObservadorDeSaidas {
  private rastro: RastroConversa | null = null;

  /** Quantas mensagens minhas SURGIRAM no fim desta conversa desde a última olhada. Conversa de grupo ou duvidosa: recomeça e não conta. */
  observar(chave: string, titulo: string, agora: number): number {
    const mensagens = lerMensagensVistas();
    if (classificarConversa(mensagens.map((m) => m.id), document, titulo) !== 'individual') {
      this.rastro = null;
      return 0;
    }
    const r = novasSaidas(this.rastro, chave, mensagens, agora);
    this.rastro = r.rastro;
    return r.novas.length;
  }

  esquecer(): void {
    this.rastro = null;
  }
}
