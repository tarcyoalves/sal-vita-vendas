// @vitest-environment jsdom
//
// 0.7.78: os selos da lista (fase, etiquetas, "+N", idade, dispensar) ficam numa FAIXA PRÓPRIA que não cobre a prévia da mensagem.
// jsdom não tem layout: as caixas da linha e dos textos são simuladas (uma linha de 72 px, nome em cima, prévia embaixo, contador à direita).

import { beforeEach, describe, expect, it } from 'vitest';
import { ALTURA_NORMAL, calcularFaixa, ESQUERDA_PADRAO, medirLinha, RESERVA_DIREITA, retanguloDaFaixa } from '../src/content/crm/faixa-selos';
import { ESTILO } from '../src/content/crm/estilo';
import { anotarLinha } from '../src/content/crm/linha-extra';

type Caixa = { left: number; top: number; width: number; height: number };
const caixa = (c: Caixa): DOMRect => ({ ...c, right: c.left + c.width, bottom: c.top + c.height, x: c.left, y: c.top, toJSON: () => ({}) }) as DOMRect;
const medidaDe = (el: Element, c: Caixa) => {
  (el as HTMLElement).getBoundingClientRect = () => caixa(c);
};

/** Uma linha do WhatsApp simulada: 72 px de altura; nome no topo (y 12-28), prévia (y `previaTop` a `previaTop+18`) e contador de não lidas à direita. */
function linha(previaTop: number, altura = 72): { el: HTMLElement; previa: HTMLElement } {
  const el = document.createElement('div');
  el.setAttribute('role', 'listitem');
  const nome = Object.assign(document.createElement('span'), { textContent: 'Ana Cliente' });
  const previa = Object.assign(document.createElement('span'), { textContent: 'Amanhã vou ver se consigo coisa boa' });
  const naoLidas = Object.assign(document.createElement('span'), { textContent: '3' });
  el.append(nome, previa, naoLidas);
  document.body.append(el);
  medidaDe(el, { left: 0, top: 100, width: 380, height: altura });
  medidaDe(nome, { left: 76, top: 112, width: 120, height: 16 });
  medidaDe(previa, { left: 76, top: 100 + previaTop, width: 230, height: 18 });
  medidaDe(naoLidas, { left: 340, top: 100 + previaTop, width: 18, height: 18 });
  return { el, previa };
}

const faixaDe = (el: HTMLElement) => (el.querySelector('[data-vita-zap-linha]') as HTMLElement).shadowRoot?.querySelector('[data-faixa-selos]') as HTMLElement;
const SELO = { fase: 'negociando' as const, etiquetas: [{ nome: 'Cliente comprador de sal refinado', cor: '#0288d1' }, { nome: 'Sal Refinado B', cor: '#ea580c' }], maisEtiquetas: 3 };

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('a faixa é calculada pelo espaço livre ABAIXO do último texto da linha', () => {
  it('espaço de sobra: faixa normal (16 px) logo abaixo da prévia, dentro da coluna do texto e sem tocar o contador', () => {
    const g = calcularFaixa({ altura: 72, largura: 380, textoBaixo: 54, textoEsq: 76 });
    expect(g).toMatchObject({ modo: 'normal', alt: ALTURA_NORMAL, esq: 76, dir: RESERVA_DIREITA });
    const r = retanguloDaFaixa(g, 72);
    expect(r && r.topo >= 54).toBe(true); // nunca por cima do texto
    expect(r && r.fundo <= 72).toBe(true);
  });

  it('pouco espaço: faixa compacta que ainda cabe; sem espaço: lateral (sem texto, não cobre nada)', () => {
    const justo = calcularFaixa({ altura: 72, largura: 380, textoBaixo: 58, textoEsq: 76 });
    expect(justo.modo).toBe('compacta');
    const r = retanguloDaFaixa(justo, 72);
    expect(r && r.topo >= 58).toBe(true);
    expect(calcularFaixa({ altura: 72, largura: 380, textoBaixo: 66, textoEsq: 76 }).modo).toBe('lateral');
    expect(retanguloDaFaixa(calcularFaixa({ altura: 72, largura: 380, textoBaixo: 66, textoEsq: 76 }), 72)).toBeNull();
  });

  it('sem medida (linha oculta/sem layout): lateral; com idade ou "dispensar" (que precisam de texto) vira compacta no lugar padrão', () => {
    expect(calcularFaixa(null).modo).toBe('lateral');
    expect(calcularFaixa({ altura: 0, largura: 0, textoBaixo: null, textoEsq: null }).modo).toBe('lateral');
    expect(calcularFaixa(null, true)).toMatchObject({ modo: 'compacta', esq: ESQUERDA_PADRAO, dir: RESERVA_DIREITA });
  });

  it('em qualquer altura de linha, a faixa nunca invade o texto medido', () => {
    for (let altura = 40; altura <= 120; altura += 1) {
      for (let texto = 20; texto < altura; texto += 2) {
        const r = retanguloDaFaixa(calcularFaixa({ altura, largura: 380, textoBaixo: texto, textoEsq: 76 }), altura);
        if (r) expect(r.topo, `altura ${altura}, texto até ${texto}`).toBeGreaterThanOrEqual(texto);
      }
    }
  });
});

describe('anotarLinha: a faixa no DOM', () => {
  it('mede a linha e posiciona a faixa abaixo da prévia, sem cobrir a prévia nem o contador de não lidas', () => {
    const { el, previa } = linha(34); // prévia de y 34 a 52 dentro de uma linha de 72
    anotarLinha(el, SELO, 'ana|1');
    const f = faixaDe(el);
    expect(f.getAttribute('data-modo')).toBe('normal');
    const px = (v: string) => Number.parseFloat(f.style.getPropertyValue(v));
    const topo = 72 - px('--vz-baixo') - px('--vz-alt');
    const previaFundo = previa.getBoundingClientRect().bottom - 100;
    expect(topo).toBeGreaterThanOrEqual(previaFundo);
    expect(px('--vz-esq')).toBe(76);
    const larguraFaixa = 380 - px('--vz-esq') - px('--vz-dir');
    expect(76 + larguraFaixa).toBeLessThanOrEqual(340); // termina antes do contador de não lidas (x 340)
  });

  it('no máximo fase + 2 etiquetas + "+N"; o nome inteiro fica no title (o CSS corta com reticências)', () => {
    const { el } = linha(34);
    anotarLinha(el, SELO, 'ana|1');
    const f = faixaDe(el);
    expect(f.querySelectorAll('.fase-linha')).toHaveLength(1);
    expect(f.querySelectorAll('.etiqueta-linha')).toHaveLength(2);
    expect(f.querySelector('.etiqueta-mais')?.textContent).toBe('+3');
    const longa = f.querySelector('.etiqueta-linha') as HTMLElement;
    expect(longa.textContent).toBe('Cliente comprador de sal refinado');
    expect(longa.getAttribute('title')).toBe('Etiqueta: Cliente comprador de sal refinado');
    expect(f.querySelector('.fase-linha')?.getAttribute('title')).toBe('Fase do funil: Negociando');
  });

  it('linha sem espaço (prévia colada na borda de baixo): faixa lateral, sem texto sobre a prévia', () => {
    const { el } = linha(52); // prévia até y 70 de 72
    anotarLinha(el, SELO, 'ana|1');
    expect(faixaDe(el).getAttribute('data-modo')).toBe('lateral');
    expect(faixaDe(el).style.getPropertyValue('--vz-baixo')).toBe('');
  });

  it('linha ainda sem layout: lateral e mede de novo no ciclo seguinte (mesma chave), sem recriar o selo', () => {
    const el = document.createElement('div');
    document.body.append(el);
    anotarLinha(el, SELO, 'ana|1');
    const host = el.querySelector('[data-vita-zap-linha]');
    expect(faixaDe(el).getAttribute('data-modo')).toBe('lateral');
    el.textContent = '';
    el.append(host as Node);
    const prev = Object.assign(document.createElement('span'), { textContent: 'Oi' });
    el.prepend(prev);
    medidaDe(el, { left: 0, top: 0, width: 380, height: 72 });
    medidaDe(prev, { left: 76, top: 34, width: 40, height: 18 });
    anotarLinha(el, SELO, 'ana|1');
    expect(el.querySelector('[data-vita-zap-linha]')).toBe(host); // não recriou
    expect(faixaDe(el).getAttribute('data-modo')).toBe('normal');
    const geometria = faixaDe(el).getAttribute('data-geometria');
    anotarLinha(el, SELO, 'ana|1'); // ciclo sem mudança: não recria nem reescreve nada
    expect(el.querySelector('[data-vita-zap-linha]')).toBe(host);
    expect(faixaDe(el).getAttribute('data-geometria')).toBe(geometria);
  });

  it('o botão dispensar e a idade continuam na faixa, à direita, e o clique não chega ao WhatsApp', () => {
    const { el } = linha(34);
    let dispensou = 0;
    let chegouAoWhatsApp = 0;
    el.addEventListener('click', () => (chegouAoWhatsApp += 1));
    anotarLinha(el, { idade: 'há 3 dias', aoDispensar: () => (dispensou += 1) }, 'ana|2');
    const f = faixaDe(el);
    expect(f.querySelector('.idade')?.textContent).toBe('há 3 dias');
    (f.querySelector('button') as HTMLButtonElement).click();
    expect(dispensou).toBe(1);
    expect(chegouAoWhatsApp).toBe(0);
    expect(f.getAttribute('data-modo')).not.toBe('lateral');
  });

  it('a medição só LÊ o layout: nada é escrito em elementos do WhatsApp (só o nosso host entra na linha)', () => {
    const { el, previa } = linha(34);
    const antes = el.innerHTML;
    medirLinha(el);
    expect(el.innerHTML).toBe(antes);
    anotarLinha(el, SELO, 'ana|1');
    expect(previa.getAttribute('style')).toBeNull();
    expect([...el.children].filter((c) => !c.hasAttribute('data-vita-zap-linha'))).toHaveLength(3);
  });
});

describe('o CSS (seletor: [data-vita-zap-linha] > shadow > .linha[data-faixa-selos])', () => {
  it('não usa mais a posição fixa que cobria a prévia (right: 8px; bottom: 5px) e usa as variáveis da faixa', () => {
    const bloco = ESTILO.slice(ESTILO.indexOf('/* Selo dentro de uma linha da lista'), ESTILO.indexOf('/* Botões do cabeçalho'));
    expect(bloco).not.toMatch(/right: 8px; bottom: 5px/);
    expect(bloco).toMatch(/\.linha \{[^}]*left: var\(--vz-esq[^}]*right: var\(--vz-dir[^}]*bottom: var\(--vz-baixo[^}]*height: var\(--vz-alt/);
    expect(bloco).toMatch(/\.linha \{[^}]*overflow: hidden/);
    expect(bloco).toMatch(/text-overflow: ellipsis/);
    expect(bloco).toMatch(/\.linha\.modo-lateral/);
  });
});
