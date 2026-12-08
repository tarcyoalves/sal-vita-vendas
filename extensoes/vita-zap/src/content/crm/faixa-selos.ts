// Faixa dos selos da lista de conversas (0.7.78): onde ficam a fase, as etiquetas e o "+N" SEM cobrir a linha da prévia da mensagem.
//
// Problema (print do dono, 0.7.70/0.7.76): o selo era `position:absolute; right:8px; bottom:5px`, uma posição fixa que caía por cima da
// prévia ("Amanhã vou ver se consigo coisa boa"), do contador de não lidas e do alfinete. A linha do WhatsApp tem altura fixa (virtualizada):
// NÃO dá para crescê-la sem quebrar a rolagem, então o selo precisa caber no espaço que sobra ABAIXO do último texto da linha.
//
// Técnica: em vez de adivinhar a geometria do WhatsApp, MEDE. `medirLinha` lê, uma vez por selo criado, a caixa da linha e a do último
// texto (prévia ou contador). `calcularFaixa` (pura) escolhe o modo pelo espaço livre abaixo desse texto:
//   normal   livre >= 18 px: faixa de 16 px logo abaixo do texto (centrada na folga);
//   compacta 12 a 17 px: faixa de (livre - 2) px, fonte menor;
//   lateral  menos que isso, ou linha ainda sem medida (oculta, sem layout): NÃO desenha texto; só barras de cor de 4 px na borda esquerda
//            da linha (fase + etiquetas), com o nome inteiro no title. Nunca cobre texto.
// A faixa começa na coluna do texto (esquerda do nome) e reserva a direita (contador de não lidas e alfinete). Nunca é mais larga que isso.

import { encontrar } from '../selectors';

/** Medidas da linha em px, relativas ao canto superior esquerdo dela. `null` = sem medida (linha oculta ou sem layout). */
export interface MedidasLinha {
  altura: number;
  largura: number;
  /** Fim (borda de baixo) do último texto da linha: a prévia da mensagem ou o contador de não lidas. */
  textoBaixo: number | null;
  /** Início (borda da esquerda) da coluna de texto (o nome da conversa). */
  textoEsq: number | null;
}

export type ModoFaixa = 'normal' | 'compacta' | 'lateral';

export interface GeometriaFaixa {
  modo: ModoFaixa;
  /** Altura da faixa e distância dela até a borda de baixo da linha (px). Só nos modos normal e compacta. */
  alt: number;
  baixo: number;
  /** Margens esquerda e direita (px). */
  esq: number;
  dir: number;
}

export const ALTURA_NORMAL = 16;
export const ALTURA_COMPACTA_MIN = 10;
export const LIVRE_NORMAL = ALTURA_NORMAL + 2;
export const LIVRE_COMPACTA = ALTURA_COMPACTA_MIN + 2;
/** Coluna do texto no WhatsApp Web (avatar + folga) quando não dá para medir. */
export const ESQUERDA_PADRAO = 76;
/** Reserva à direita para o contador de não lidas e o alfinete. */
export const RESERVA_DIREITA = 56;

/** Pura. `interativo`: a linha tem "dispensar" ou a idade, que precisam de texto/botão: nunca vão para o modo lateral. */
export function calcularFaixa(m: MedidasLinha | null, interativo = false): GeometriaFaixa {
  const lateral: GeometriaFaixa = { modo: 'lateral', alt: 0, baixo: 0, esq: 0, dir: 0 };
  const semMedida = m == null || !(m.altura > 0) || !(m.largura > 0) || m.textoBaixo == null || !Number.isFinite(m.textoBaixo);
  if (semMedida) return interativo ? { modo: 'compacta', alt: ALTURA_COMPACTA_MIN, baixo: 1, esq: ESQUERDA_PADRAO, dir: RESERVA_DIREITA } : lateral;
  const livre = m.altura - (m.textoBaixo as number);
  const esqMedida = m.textoEsq != null && Number.isFinite(m.textoEsq) && m.textoEsq >= 0 && m.textoEsq < m.largura * 0.6 ? Math.round(m.textoEsq) : ESQUERDA_PADRAO;
  const dir = Math.min(RESERVA_DIREITA, Math.max(0, Math.floor(m.largura - esqMedida - 40)));
  if (livre >= LIVRE_NORMAL) return { modo: 'normal', alt: ALTURA_NORMAL, baixo: Math.max(1, Math.floor((livre - ALTURA_NORMAL) / 2)), esq: esqMedida, dir };
  if (livre >= LIVRE_COMPACTA) return { modo: 'compacta', alt: Math.floor(livre) - 2, baixo: 1, esq: esqMedida, dir };
  return interativo ? { modo: 'compacta', alt: ALTURA_COMPACTA_MIN, baixo: 1, esq: esqMedida, dir } : lateral;
}

/** O retângulo que a faixa ocupa (top/bottom em px a partir do topo da linha), para conferir que não toca o texto. */
export function retanguloDaFaixa(g: GeometriaFaixa, alturaLinha: number): { topo: number; fundo: number } | null {
  if (g.modo === 'lateral') return null;
  return { topo: alturaLinha - g.baixo - g.alt, fundo: alturaLinha - g.baixo };
}

/**
 * Lê no DOM as medidas da linha: a caixa dela e, entre os textos que NÃO são nossos, a borda de baixo mais baixa (prévia ou contador) e a
 * borda esquerda mais à esquerda (nome). Só leitura de layout, uma vez por selo criado; nada é escrito na página do WhatsApp.
 */
export function medirLinha(el: HTMLElement): MedidasLinha | null {
  const r = el.getBoundingClientRect();
  if (!(r.height > 0) || !(r.width > 0)) return null;
  let baixo = -Infinity;
  let esq = Infinity;
  const andador = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = andador.nextNode(); n; n = andador.nextNode()) {
    if (!(n.nodeValue ?? '').trim()) continue;
    const pai = n.parentElement;
    if (!pai || pai.closest('[data-vita-zap-linha]')) continue;
    const b = pai.getBoundingClientRect();
    if (!(b.height > 0) || !(b.width > 0)) continue;
    baixo = Math.max(baixo, b.bottom - r.top);
    esq = Math.min(esq, b.left - r.left);
  }
  // 0.7.90: a prévia do WhatsApp real nem sempre tem texto (só o "✓✓" e emojis em <img>, ou ainda nem foi desenhada): medir só pelos textos fazia a faixa
  // cair por cima dela. A borda de baixo da LINHA DA PRÉVIA ([data-testid="cell-frame-secondary"]) manda. Linha do WhatsApp real (tem o cartão) sem a prévia
  // desenhada ou sem layout: sem medida confiável (textoBaixo null = faixa lateral, que não cobre nada) até a próxima leitura.
  const previa = encontrar(el, 'previaDaLinha');
  if (previa && !previa.closest('[data-vita-zap-linha]')) {
    const b = previa.getBoundingClientRect();
    if (b.height > 0 && b.width > 0) baixo = Math.max(baixo, b.bottom - r.top);
    else baixo = -Infinity;
  } else if (encontrar(el, 'cartaoDaLinha')) baixo = -Infinity;
  return { altura: r.height, largura: r.width, textoBaixo: Number.isFinite(baixo) ? baixo : null, textoEsq: Number.isFinite(esq) ? esq : null };
}
