// @vitest-environment jsdom
//
// 0.7.90: a faixa dos selos é medida pela borda de baixo de [data-testid="cell-frame-secondary"] (a prévia real do WhatsApp, que pode ter só "✓✓" e emojis em <img>,
// sem nenhum texto) e medida de novo a cada ciclo. Sem certeza de espaço: faixa lateral (nunca cobre). Reproduz o print do dono (Milson Cliente Seropec).

import { beforeEach, describe, expect, it } from 'vitest';
import { medirLinha, retanguloDaFaixa, calcularFaixa } from '../src/content/crm/faixa-selos';
import { anotarLinha } from '../src/content/crm/linha-extra';

type Caixa = { left: number; top: number; width: number; height: number };
const caixa = (c: Caixa): DOMRect => ({ ...c, right: c.left + c.width, bottom: c.top + c.height, x: c.left, y: c.top, toJSON: () => ({}) }) as DOMRect;
const medidaDe = (el: Element, c: Caixa) => {
  (el as HTMLElement).getBoundingClientRect = () => caixa(c);
};
const faixaDe = (el: HTMLElement) => (el.querySelector('[data-vita-zap-linha]') as HTMLElement).shadowRoot?.querySelector('[data-faixa-selos]') as HTMLElement;
const SELO = { fase: 'negociando' as const, etiquetas: [{ nome: 'Sal moído Big Bag', cor: '#0288d1' }, { nome: 'Cliente de carga fechada', cor: '#ea580c' }] };

/** Linha real: cartão com o título (texto) e a prévia (cell-frame-secondary) com só o status e um <img>, sem nenhum nó de texto. 72 px; prévia de y 36 a 64 (desenhada). */
function linhaReal(opcoes: { previa: boolean; previaBaixo?: number } = { previa: true }): { el: HTMLElement; previa: HTMLElement | null } {
  const el = document.createElement('div');
  el.setAttribute('role', 'listitem');
  el.innerHTML = '<div data-testid="cell-frame-container"><div data-testid="cell-frame-title"><span dir="auto" title="Milson Cliente Seropec">Milson Cliente Seropec</span></div></div>';
  const cartao = el.firstElementChild as HTMLElement;
  let previa: HTMLElement | null = null;
  if (opcoes.previa) {
    previa = document.createElement('div');
    previa.setAttribute('data-testid', 'cell-frame-secondary');
    previa.innerHTML = '<span data-testid="last-msg-status"><svg><title>msg-dblcheck</title></svg></span><span dir="auto"><img alt="x"></span>';
    cartao.append(previa);
  }
  document.body.append(el);
  medidaDe(el, { left: 0, top: 100, width: 380, height: 72 });
  medidaDe(el.querySelector('span[title]')!, { left: 76, top: 112, width: 160, height: 16 });
  if (previa) medidaDe(previa, { left: 76, top: 136, width: 250, height: (opcoes.previaBaixo ?? 64) - 36 });
  return { el, previa };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('medida pela prévia real', () => {
  it('prévia só com status e imagem (sem texto): a borda de baixo dela manda, não a do nome', () => {
    const { el } = linhaReal({ previa: true, previaBaixo: 64 });
    const m = medirLinha(el);
    expect(m?.textoBaixo).toBe(64); // antes da 0.7.90 era 28 (só o nome tinha texto) e a faixa caía em cima da prévia
    const g = calcularFaixa(m);
    expect(g.modo).toBe('lateral'); // 72 - 64 = 8 px livres: não cabe texto
    expect(retanguloDaFaixa(g, 72)).toBeNull();
  });

  it('linha do WhatsApp real com a prévia ainda NÃO desenhada: sem medida confiável, faixa lateral (não normal logo abaixo do nome)', () => {
    const { el } = linhaReal({ previa: false });
    expect(medirLinha(el)?.textoBaixo).toBeNull();
    anotarLinha(el, SELO, 'milson|1');
    expect(faixaDe(el).getAttribute('data-modo')).toBe('lateral');
  });

  it('prévia desenhada DEPOIS do selo: no ciclo seguinte a faixa é medida de novo, sem recriar o selo, e nunca cobre a prévia', () => {
    const { el } = linhaReal({ previa: false });
    anotarLinha(el, SELO, 'milson|1');
    const host = el.querySelector('[data-vita-zap-linha]');
    const cartao = el.querySelector('[data-testid="cell-frame-container"]')!;
    const previa = document.createElement('div');
    previa.setAttribute('data-testid', 'cell-frame-secondary');
    previa.innerHTML = '<span data-testid="last-msg-status"></span><span dir="auto">Pode mandar o boleto</span>';
    cartao.append(previa);
    medidaDe(previa, { left: 76, top: 136, width: 250, height: 18 }); // y 36 a 54 de 72: sobram 18 px
    anotarLinha(el, SELO, 'milson|1');
    expect(el.querySelector('[data-vita-zap-linha]')).toBe(host);
    const f = faixaDe(el);
    expect(f.getAttribute('data-modo')).toBe('normal');
    const r = retanguloDaFaixa(calcularFaixa(medirLinha(el)), 72)!;
    expect(r.topo).toBeGreaterThanOrEqual(54);
  });

  it('linha reciclada com a prévia mais alta (mesma chave): remede e vira lateral', () => {
    const { el, previa } = linhaReal({ previa: true, previaBaixo: 54 });
    anotarLinha(el, SELO, 'milson|1');
    expect(faixaDe(el).getAttribute('data-modo')).toBe('normal');
    medidaDe(previa!, { left: 76, top: 136, width: 250, height: 30 }); // agora até y 66
    anotarLinha(el, SELO, 'milson|1');
    expect(faixaDe(el).getAttribute('data-modo')).toBe('lateral');
  });

  it('linha reciclada para OUTRA conversa (chave diferente): o selo é refeito com a medida nova', () => {
    const { el, previa } = linhaReal({ previa: true, previaBaixo: 54 });
    anotarLinha(el, SELO, 'milson|1');
    medidaDe(previa!, { left: 76, top: 136, width: 250, height: 30 });
    anotarLinha(el, SELO, 'thainara|2');
    expect(el.querySelectorAll('[data-vita-zap-linha]')).toHaveLength(1);
    expect(faixaDe(el).getAttribute('data-modo')).toBe('lateral');
  });

  it('linha de teste antiga (sem cartão do WhatsApp): continua medindo pelos textos', () => {
    const el = document.createElement('div');
    const prev = Object.assign(document.createElement('span'), { textContent: 'Oi' });
    el.append(prev);
    document.body.append(el);
    medidaDe(el, { left: 0, top: 0, width: 380, height: 72 });
    medidaDe(prev, { left: 76, top: 34, width: 40, height: 18 });
    expect(medirLinha(el)?.textoBaixo).toBe(52);
  });

  it('sem layout (linha oculta): não mexe na geometria que já havia', () => {
    const { el } = linhaReal({ previa: true, previaBaixo: 54 });
    anotarLinha(el, SELO, 'milson|1');
    const antes = faixaDe(el).getAttribute('data-geometria');
    medidaDe(el, { left: 0, top: 0, width: 0, height: 0 });
    anotarLinha(el, SELO, 'milson|1');
    expect(faixaDe(el).getAttribute('data-geometria')).toBe(antes);
  });
});
