// Ponte painel → content script da aba do WhatsApp Web.

import type { MensagemLida, PedidoConteudo, RespostaConteudo } from '../shared/mensagens';

const URL_WHATSAPP = 'https://web.whatsapp.com/*';

export async function abaDoWhatsApp(): Promise<chrome.tabs.Tab | null> {
  const abas = await chrome.tabs.query({ url: URL_WHATSAPP });
  if (abas.length === 0) return null;
  const janela = await chrome.windows.getCurrent();
  return abas.find((a) => a.windowId === janela.id && a.active) ?? abas.find((a) => a.windowId === janela.id) ?? abas[0];
}

/** Aba aberta antes da instalação/atualização não tem o content script: injeta o MESMO content.js do manifesto. */
async function injetarConteudo(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}

/** O Chrome não achou ninguém ouvindo na aba: o pedido não foi entregue (é seguro injetar e tentar de novo). */
export function pedidoNaoEntregue(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /Receiving end does not exist|Could not establish connection/i.test(msg);
}

export interface ConversaLida {
  nome: string;
  /** Telefone da conversa (dígitos com DDI), se a leitura o trouxe. */
  telefone?: string;
  mensagens: MensagemLida[];
}
type OuvinteConversaLida = (c: ConversaLida) => void;
const ouvintesDeConversaLida = new Set<OuvinteConversaLida>();

/**
 * 0.7.82: avisa quando uma leitura de conversa (`lerConversa`, a que o follow-up, a Triagem, a reativação, o Pedir à IA, a conferência e a releitura antes
 * do envio já fazem) termina bem. Não abre nada: aproveita a leitura que já aconteceu, para guardar o telefone de quem ainda não tem e para achar pedidos
 * de retorno com prazo no texto. Devolve a função que cancela.
 */
export function aoLerConversa(fn: OuvinteConversaLida): () => void {
  ouvintesDeConversaLida.add(fn);
  return () => ouvintesDeConversaLida.delete(fn);
}

export async function pedir(pedido: PedidoConteudo, trazerParaFrente = false): Promise<RespostaConteudo> {
  const r = await pedirAoWhatsapp(pedido, trazerParaFrente);
  if (pedido.tipo === 'lerConversa' && r.ok && (r.telefone || (r.mensagens?.length ?? 0) > 0)) {
    for (const fn of ouvintesDeConversaLida) {
      try {
        fn({ nome: pedido.nome, ...(r.telefone ? { telefone: r.telefone } : {}), mensagens: r.mensagens ?? [] });
      } catch {
        /* guardar o que a leitura trouxe nunca atrapalha a leitura */
      }
    }
  }
  return r;
}

async function pedirAoWhatsapp(pedido: PedidoConteudo, trazerParaFrente: boolean): Promise<RespostaConteudo> {
  const aba = await abaDoWhatsApp().catch(() => null);
  if (!aba?.id) return { ok: false, codigo: 'nao_pronto', erro: 'Abra o WhatsApp Web (web.whatsapp.com) nesta janela do Chrome.' };
  const tabId = aba.id;
  const enviarPedido = () => chrome.tabs.sendMessage<PedidoConteudo, RespostaConteudo | undefined>(tabId, pedido);
  try {
    if (trazerParaFrente && !aba.active) await chrome.tabs.update(tabId, { active: true });
    let r: RespostaConteudo | undefined;
    try {
      r = await enviarPedido();
    } catch (e) {
      // Só repete quando o pedido NUNCA chegou (aba sem content script). Se chegou e a resposta se perdeu (página
      // recarregada, extensão atualizada no meio: "message port closed", "context invalidated"), o WhatsApp pode já
      // ter recebido a mensagem: repetir enviava DUAS VEZES (visto num atendente, 10/11/2026). Aí devolve 'interno'
      // e o executor confere a conversa antes de qualquer nova colagem.
      if (!pedidoNaoEntregue(e)) {
        return { ok: false, codigo: 'interno', erro: 'A resposta do WhatsApp Web se perdeu no meio do pedido (aba recarregada ou extensão atualizada). Nada foi repetido.' };
      }
      await injetarConteudo(tabId);
      r = await enviarPedido();
    }
    return r ?? { ok: false, codigo: 'interno', erro: 'O WhatsApp Web não respondeu.' };
  } catch {
    return {
      ok: false,
      codigo: 'nao_pronto',
      erro: 'Não consegui falar com a aba do WhatsApp Web. Recarregue a aba (F5) — isso é necessário depois de instalar ou atualizar a extensão.',
    };
  }
}
