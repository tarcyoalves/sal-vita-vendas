// Pilha de avisos de lembrete vencido no WhatsApp Web (0.7.96).
//
// Antes cada lembrete era um "toast" no mesmo lugar da tela: vários ao mesmo tempo ficavam um por cima do outro,
// com os textos misturados. Agora: um cartão embaixo do outro, no máximo 3 visíveis + "e mais N lembretes",
// cada um com "Abrir conversa" e fechar. O mesmo lembrete nunca aparece duas vezes e, depois de fechado, não volta
// até o próximo disparo (outro `disparadoEm`).

import { nomeCurto } from '../../shared/nome-exibido';
import { h, icone } from './ui';
import { overlayDaPagina } from './popover';

export interface AvisoLembrete {
  id: string;
  nome: string;
  telefone?: string;
  rascunho?: string;
  /** Instante do disparo (ms). Disparo novo do mesmo lembrete = aviso novo. */
  disparadoEm?: number;
}

export interface OpcoesPilha {
  abrirConversa: (l: AvisoLembrete) => void;
  /** "e mais N lembretes": abre a lista (aba Lembretes do painel). */
  abrirLista: () => void;
  maxVisiveis?: number;
}

export interface PilhaLembretes {
  mostrar: (l: AvisoLembrete) => void;
  fechar: (id: string) => void;
  /** Quantos avisos estão na pilha (visíveis ou não). */
  total: () => number;
  remover: () => void;
}

export function textoDoAviso(l: AvisoLembrete): string {
  return `${nomeCurto(l.nome)}: hora de retomar a conversa.`;
}

const chaveDe = (l: AvisoLembrete): string => `${l.id}@${l.disparadoEm ?? 0}`;

export function criarPilhaLembretes(op: OpcoesPilha): PilhaLembretes {
  const max = op.maxVisiveis ?? 3;
  const ativos = new Map<string, AvisoLembrete>();
  /** id -> chave do disparo que o usuário fechou. */
  const fechados = new Map<string, string>();
  let el: HTMLElement | null = null;

  function recipiente(): HTMLElement {
    const o = overlayDaPagina();
    if (el && el.isConnected && o.conteudo.contains(el)) return el;
    el = h('div', { class: 'pilha-lembretes', role: 'region', 'aria-label': 'Lembretes vencidos' });
    o.conteudo.append(el);
    return el;
  }

  function fechar(id: string): void {
    const l = ativos.get(id);
    if (!l) return;
    fechados.set(id, chaveDe(l));
    ativos.delete(id);
    desenhar();
  }

  function cartao(l: AvisoLembrete): HTMLElement {
    const abrir = h('button', { class: 'al-abrir', type: 'button', onclick: () => {
      fechar(l.id);
      op.abrirConversa(l);
    } }, 'Abrir conversa');
    const x = h('button', { class: 'al-fechar', type: 'button', title: 'Fechar', 'aria-label': 'Fechar este lembrete', onclick: () => fechar(l.id) }, icone('fechar', 14));
    return h('div', { class: 'aviso-lembrete', role: 'status', title: l.nome, 'data-lembrete': l.id },
      h('span', { class: 'al-icone' }, icone('relogio', 18)),
      h('div', { class: 'al-corpo' }, h('div', { class: 'al-texto' }, textoDoAviso(l)), h('div', { class: 'al-acoes' }, abrir)),
      x,
    );
  }

  function desenhar(): void {
    if (ativos.size === 0) {
      el?.remove();
      el = null;
      return;
    }
    const c = recipiente();
    c.replaceChildren();
    const lista = [...ativos.values()];
    for (const l of lista.slice(0, max)) c.append(cartao(l));
    const resto = lista.length - max;
    if (resto > 0) {
      c.append(h('button', { class: 'mais-lembretes', type: 'button', onclick: () => op.abrirLista() }, `e mais ${resto} ${resto === 1 ? 'lembrete' : 'lembretes'}`));
    }
  }

  return {
    mostrar(l) {
      if (fechados.get(l.id) === chaveDe(l)) return; // já fechado e nenhum disparo novo
      fechados.delete(l.id);
      ativos.set(l.id, l); // mesmo id: atualiza no lugar, sem duplicar
      desenhar();
    },
    fechar,
    total: () => ativos.size,
    remover() {
      ativos.clear();
      el?.remove();
      el = null;
    },
  };
}
