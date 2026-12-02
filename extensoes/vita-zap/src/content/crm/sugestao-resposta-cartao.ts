// Cartão da sugestão de resposta com IA (0.7.74), logo abaixo do cartão de sugestões / da faixa do lead. Só desenha.
// Quem decide, pede à IA e grava é sugestao-resposta.ts. Nada aqui escreve na caixa nem fala com o WhatsApp ou com o CRM.

import { TEXTOS } from '../../shared/sugestao-resposta';
import { criarHost, h, isolarCliques, sincronizarTema } from './ui';

export type EstadoCartaoIa =
  | { tipo: 'botao' }
  | { tipo: 'carregando' }
  /** `perguntaCaixa` = posição da sugestão que espera o atendente decidir (a caixa já tinha texto). */
  | { tipo: 'sugestoes'; textos: string[]; perguntaCaixa: number | null }
  | { tipo: 'erro'; mensagem: string };

export interface AcoesCartaoIa {
  pedir: () => void;
  usar: (posicao: number) => void;
  decidirCaixa: (posicao: number, modo: 'substituir' | 'adicionar' | 'cancelar') => void;
  outra: () => void;
  fechar: () => void;
}

export class CartaoSugestaoIa {
  readonly h = criarHost('vita-zap-sugestao-ia');
  private chaveRender = '';

  constructor() {
    Object.assign(this.h.host.style, { display: 'block', flex: '0 0 auto', position: 'relative', zIndex: '5' });
    isolarCliques(this.h.host);
  }

  remover(): void {
    this.h.host.remove();
    this.chaveRender = '';
  }

  atualizar(ancora: HTMLElement | null, st: EstadoCartaoIa | null, acoes: AcoesCartaoIa): void {
    if (!ancora || !st) {
      this.remover();
      return;
    }
    if (this.h.host.previousElementSibling !== ancora) {
      ancora.insertAdjacentElement('afterend', this.h.host);
      this.chaveRender = '';
    }
    sincronizarTema(this.h.host);
    const chave = JSON.stringify(st);
    if (chave === this.chaveRender) return;
    this.chaveRender = chave;
    this.h.conteudo.replaceChildren(this.desenhar(st, acoes));
  }

  private desenhar(st: EstadoCartaoIa, a: AcoesCartaoIa): HTMLElement {
    const raiz = h('div', { class: 'faixa', style: 'gap:4px', 'data-sugestao-ia': st.tipo });
    if (st.tipo === 'botao') {
      raiz.append(h('div', { class: 'sug' }, h('button', { class: 'btn', type: 'button', 'data-acao': 'pedir', onclick: () => a.pedir() }, TEXTOS.botao)));
    } else if (st.tipo === 'carregando') {
      raiz.append(h('div', { class: 'sug' }, h('span', { class: 'sug-txt' }, TEXTOS.carregando), h('button', { class: 'btn', type: 'button', disabled: true }, TEXTOS.botao)));
    } else if (st.tipo === 'erro') {
      raiz.append(
        h('div', { class: 'sug', role: 'alert' }, h('span', { class: 'sug-txt' }, st.mensagem), h('button', { class: 'btn', type: 'button', 'data-acao': 'fechar', onclick: () => a.fechar() }, TEXTOS.fechar)),
      );
    } else {
      raiz.append(h('div', { class: 'sug-txt', style: 'font-size:11.5px;opacity:.85', 'data-aviso-ia': '' }, TEXTOS.aviso));
      st.textos.forEach((texto, i) => {
        if (st.perguntaCaixa === i) {
          raiz.append(
            h(
              'div',
              { class: 'sug', 'data-pergunta-caixa': '' },
              h('span', { class: 'sug-txt' }, TEXTOS.caixaTemTexto),
              h('button', { class: 'btn pri', type: 'button', 'data-acao': 'substituir', onclick: () => a.decidirCaixa(i, 'substituir') }, TEXTOS.substituir),
              h('button', { class: 'btn', type: 'button', 'data-acao': 'adicionar', onclick: () => a.decidirCaixa(i, 'adicionar') }, TEXTOS.adicionar),
              h('button', { class: 'btn', type: 'button', 'data-acao': 'cancelar', onclick: () => a.decidirCaixa(i, 'cancelar') }, TEXTOS.cancelar),
            ),
          );
          return;
        }
        raiz.append(
          h('div', { class: 'sug', 'data-texto-ia': String(i) }, h('span', { class: 'sug-txt' }, texto), h('button', { class: 'btn pri', type: 'button', 'data-acao': 'usar', onclick: () => a.usar(i) }, TEXTOS.usar)),
        );
      });
      raiz.append(
        h(
          'div',
          { class: 'sug' },
          h('button', { class: 'btn', type: 'button', 'data-acao': 'outra', onclick: () => a.outra() }, TEXTOS.outra),
          h('button', { class: 'btn', type: 'button', 'data-acao': 'fechar', onclick: () => a.fechar() }, TEXTOS.fechar),
        ),
      );
    }
    return raiz;
  }
}
