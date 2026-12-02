// Cartão de sugestões logo abaixo da faixa do lead (0.7.73): até 2 linhas discretas, "Sugestão: ... [Aplicar] [Agora não]".
// Só desenha. Quem decide, avalia e grava é sugestoes-conversa.ts. Nada aqui escreve na caixa nem fala com o WhatsApp.

import { textoDaSugestao, type Sugestao } from '../../shared/sugestoes';
import { criarHost, h, isolarCliques, sincronizarTema } from './ui';

export interface AcoesCartaoSugestoes {
  aplicar: (s: Sugestao) => void;
  agoraNao: (s: Sugestao) => void;
  /** A caixa já tinha texto: o atendente escolheu o que fazer com a resposta rápida. */
  decidirCaixa: (s: Sugestao, modo: 'substituir' | 'adicionar' | 'cancelar') => void;
}

export class CartaoSugestoes {
  readonly h = criarHost('vita-zap-sugestao');
  private chaveRender = '';

  constructor() {
    Object.assign(this.h.host.style, { display: 'block', flex: '0 0 auto', position: 'relative', zIndex: '5' });
    isolarCliques(this.h.host);
  }

  remover(): void {
    this.h.host.remove();
    this.chaveRender = '';
  }

  /**
   * `ancora` = o que fica logo acima (a faixa do lead, ou o cabeçalho). Sem sugestão, o cartão some.
   * `perguntaCaixa` = regra cuja resposta rápida espera o atendente decidir porque a caixa já tem texto.
   */
  atualizar(ancora: HTMLElement | null, sugestoes: ReadonlyArray<Sugestao>, perguntaCaixa: string | null, acoes: AcoesCartaoSugestoes): void {
    if (!ancora || sugestoes.length === 0) {
      this.remover();
      return;
    }
    if (this.h.host.previousElementSibling !== ancora) {
      ancora.insertAdjacentElement('afterend', this.h.host);
      this.chaveRender = '';
    }
    sincronizarTema(this.h.host);
    const chave = JSON.stringify([sugestoes.map((s) => [s.regraId, s.acaoTexto, s.motivo, s.botao]), perguntaCaixa]);
    if (chave === this.chaveRender) return;
    this.chaveRender = chave;
    const raiz = h('div', { class: 'faixa', style: 'gap:4px' });
    for (const s of sugestoes) {
      if (perguntaCaixa === s.regraId && s.acao.tipo === 'resposta') {
        raiz.append(
          h(
            'div',
            { class: 'sug', 'data-sugestao': s.regraId },
            h('span', { class: 'sug-txt' }, `A caixa já tem texto. O que fazer com a resposta "${s.acao.resposta.titulo}"?`),
            h('button', { class: 'btn pri', type: 'button', onclick: () => acoes.decidirCaixa(s, 'substituir') }, 'Substituir'),
            h('button', { class: 'btn', type: 'button', onclick: () => acoes.decidirCaixa(s, 'adicionar') }, 'Adicionar'),
            h('button', { class: 'btn', type: 'button', onclick: () => acoes.decidirCaixa(s, 'cancelar') }, 'Cancelar'),
          ),
        );
        continue;
      }
      raiz.append(
        h(
          'div',
          { class: 'sug', 'data-sugestao': s.regraId },
          h('span', { class: 'sug-txt', title: s.regraNome }, textoDaSugestao(s)),
          h('button', { class: 'btn pri', type: 'button', onclick: () => acoes.aplicar(s) }, s.botao),
          h('button', { class: 'btn', type: 'button', title: 'Esconde esta sugestão para este contato por 24 horas', onclick: () => acoes.agoraNao(s) }, 'Agora não'),
        ),
      );
    }
    this.h.conteudo.replaceChildren(raiz);
  }
}
