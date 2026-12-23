// Explicações curtas por padrão (0.8.0): cada texto de ajuda ocupa UMA linha e abre inteiro com um clique nele; o "?" do topo abre todos (fica
// guardado neste computador). O texto nunca sai da tela para o leitor de tela: só o corte visual muda (ver ".ajuda" em estilo.css).

import { useState, type SyntheticEvent } from 'react';
import { lerPreferencia, salvarPreferencia } from './preferencias';

export function useExplicacoes() {
  const [explicar, setExplicar] = useState(() => lerPreferencia('explicacoes', '0') === '1');
  function alternarExplicacoes() {
    salvarPreferencia('explicacoes', explicar ? '0' : '1');
    setExplicar(!explicar);
  }
  return { explicar, alternarExplicacoes };
}

/** Clique num texto de ajuda cortado: abre (ou fecha) só ele. */
export function abrirExplicacao(e: SyntheticEvent<HTMLElement>): void {
  const alvo = (e.target as HTMLElement).closest?.('p.ajuda, p.ajuda-curta, p.aviso');
  if (alvo && !window.getSelection()?.toString()) alvo.classList.toggle('aberta');
}
