// Lista PRÓPRIA da extensão (0.7.79), sobreposta à lista de conversas do WhatsApp.
//
// Por quê: a lista do WhatsApp é virtualizada (só as conversas perto da janela de rolagem existem no HTML). Filtrar escondendo linhas dela
// (filtro-lista.ts) nunca mostra as conversas que o WhatsApp não renderizou. As abas que dependem de dados da extensão (fase, etiqueta,
// lead acompanhado) mostram então esta lista, feita dos dados guardados, com a mesma seleção do contador da aba.
//
// O host fica ao lado da lista nativa (mesmo contêiner), na mesma posição e tamanho, DENTRO da coluna do WhatsApp: gavetas e janelas do
// próprio WhatsApp continuam por cima. A lista nativa NÃO é tocada (nem escondida): a abertura da conversa usa a busca dela por baixo.
// Nada aqui envia mensagem; o clique só abre a conversa.

import { corDaFase, rotuloDaFase } from '../../shared/crm-tipos';
import type { ItemListaPropria, ResultadoListaPropria } from '../../shared/lista-propria';
import { limparPreviaDeIcones } from '../../shared/previa-icones';
import { criarHost, h, isolarCliques, sincronizarTema, type Host } from './ui';

/** Quantas linhas desenhar de cada vez (o resto vem em "Mostrar mais"): evita travar com milhares de conversas. */
export const LOTE_LINHAS = 200;

export interface EstadoListaPropria {
  resultado: ResultadoListaPropria;
  /** Aviso fixo no alto (ex.: "Não consegui abrir a conversa de X"). */
  aviso: string | null;
  /** Texto de apoio abaixo do título (como o chip "Etiquetas" está cortando a lista). */
  nota: string | null;
}

export interface AcoesListaPropria {
  abrir: (item: ItemListaPropria) => void;
  voltar: () => void;
}

export function iniciaisDoNome(nome: string): string {
  const p = nome.trim().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x));
  if (p.length === 0) return '?';
  return ((p.length >= 2 ? p[0][0] + p[1][0] : p[0].slice(0, 2)) || '?').toUpperCase();
}

const AVATARES = ['#6a7175', '#00a884', '#5e47de', '#c2410c', '#0369a1', '#a21caf', '#4d7c0f'];
function corDoAvatar(chave: string): string {
  let n = 0;
  for (const c of chave) n = (n * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return AVATARES[n % AVATARES.length];
}

export class ListaPropria {
  readonly h: Host = criarHost('vita-zap-lista');
  private chaveRender = '';
  private visiveis = LOTE_LINHAS;
  private chaveDoConjunto = '';

  constructor() {
    Object.assign(this.h.host.style, { display: 'block', position: 'absolute', zIndex: '3', overflow: 'hidden' });
    this.h.host.setAttribute('data-vita-zap-lista', '');
    isolarCliques(this.h.host);
  }

  /** Põe a lista logo depois da lista nativa e do mesmo tamanho. Seguro de repetir (só escreve o que mudou). */
  garantirNoLugar(lista: HTMLElement): void {
    const pai = lista.parentElement;
    if (!pai) return;
    if (this.h.host.parentElement !== pai || this.h.host.previousElementSibling !== lista) {
      pai.insertBefore(this.h.host, lista.nextSibling);
      this.chaveRender = '';
    }
    sincronizarTema(this.h.host);
    const st = this.h.host.style;
    const medido = lista.offsetWidth > 0 && lista.offsetHeight > 0;
    const caixa = medido
      ? { top: `${lista.offsetTop}px`, left: `${lista.offsetLeft}px`, width: `${lista.offsetWidth}px`, height: `${lista.offsetHeight}px` }
      : { top: '0px', left: '0px', width: '100%', height: '100%' };
    for (const [k, v] of Object.entries(caixa)) if (st.getPropertyValue(k) !== v) st.setProperty(k, v);
  }

  remover(): void {
    if (!this.h.host.isConnected) return;
    this.h.host.remove();
    this.chaveRender = '';
    this.visiveis = LOTE_LINHAS;
    this.chaveDoConjunto = '';
  }

  /**
   * Durante a abertura de uma conversa a lista sai da frente (invisível e sem receber clique), para não cobrir a busca nem os
   * resultados do WhatsApp; depois volta, na mesma aba (0.7.81).
   */
  sairDaFrente(sair: boolean): void {
    const st = this.h.host.style;
    st.visibility = sair ? 'hidden' : '';
    st.pointerEvents = sair ? 'none' : '';
  }

  get ativa(): boolean {
    return this.h.host.isConnected;
  }

  render(e: EstadoListaPropria, a: AcoesListaPropria): void {
    sincronizarTema(this.h.host);
    const r = e.resultado;
    // Mudou a aba ou o conjunto de conversas: volta ao primeiro lote.
    const conjunto = `${r.titulo}|${r.itens.length}|${r.itens[0]?.chave ?? ''}`;
    if (conjunto !== this.chaveDoConjunto) {
      this.chaveDoConjunto = conjunto;
      this.visiveis = LOTE_LINHAS;
    }
    const chave = JSON.stringify([e, this.visiveis]);
    if (chave === this.chaveRender) return;
    this.chaveRender = chave;
    const rolagem = this.h.conteudo.querySelector<HTMLElement>('.lp-corpo')?.scrollTop ?? 0;

    const total = r.itens.length;
    const contagem = r.cortadoPeloChip ? `${total} de ${r.totalDaAba}` : String(total);
    const linhas = r.itens.slice(0, this.visiveis).map((it) => this.linha(it, a));
    const resto = total - this.visiveis;

    this.h.conteudo.replaceChildren(
      h(
        'div',
        { class: 'lp' },
        h(
          'div',
          { class: 'lp-topo' },
          h('div', { class: 'lp-titulo' }, h('strong', {}, r.titulo), h('span', { class: 'n' }, contagem)),
          h('button', { class: 'lp-voltar', type: 'button', onclick: () => a.voltar() }, 'Voltar para Todas'),
        ),
        e.nota ? h('div', { class: 'lp-nota' }, e.nota) : null,
        e.aviso ? h('div', { class: 'aviso lp-aviso', role: 'alert' }, e.aviso) : null,
        h(
          'div',
          { class: 'lp-corpo' },
          total === 0
            ? h('div', { class: 'lp-vazio' }, 'Nenhum contato nesta aba ainda.', h('br'), 'Marque a etiqueta ou a fase no painel do cliente e ele aparece aqui.')
            : linhas,
          resto > 0
            ? h('button', { class: 'lp-mais', type: 'button', onclick: () => { this.visiveis += LOTE_LINHAS; this.chaveRender = ''; this.render(e, a); } }, `Mostrar mais (${resto})`)
            : null,
        ),
      ),
    );
    const corpo = this.h.conteudo.querySelector<HTMLElement>('.lp-corpo');
    if (corpo && rolagem > 0) corpo.scrollTop = rolagem;
  }

  private linha(it: ItemListaPropria, a: AcoesListaPropria): HTMLElement {
    const selos = [
      it.fase ? h('span', { class: 'mini fase-linha', style: `background:${corDaFase(it.fase)}`, title: `Fase do funil: ${rotuloDaFase(it.fase)}` }, rotuloDaFase(it.fase)) : null,
      ...it.etiquetas.map((t) => h('span', { class: 'mini etiqueta-linha', style: `background:${t.cor}`, title: `Etiqueta: ${t.nome}` }, t.nome)),
    ];
    return h(
      'button',
      { class: 'lp-linha', type: 'button', 'data-chave': it.chave, title: `Abrir a conversa de ${it.nome}`, onclick: () => a.abrir(it) },
      h('span', { class: 'lp-avatar', style: `background:${corDoAvatar(it.chave)}` }, iniciaisDoNome(it.nome)),
      h(
        'span',
        { class: 'lp-texto' },
        h('span', { class: 'lp-l1' }, h('span', { class: 'lp-nome' }, it.nome), h('span', { class: 'lp-quando' }, it.quando)),
        h('span', { class: 'lp-l2' }, h('span', { class: 'lp-previa' }, limparPreviaDeIcones(it.previa) || (it.telefone ? `+${it.telefone}` : '')), it.naoLidas > 0 ? h('span', { class: 'lp-nl' }, String(it.naoLidas)) : null),
        selos.some(Boolean) ? h('span', { class: 'lp-selos' }, selos) : null,
      ),
    );
  }
}
