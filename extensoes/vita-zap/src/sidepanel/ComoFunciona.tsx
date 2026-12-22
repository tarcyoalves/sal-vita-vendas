// Explicação longa recolhida (0.7.97): a tela mostra uma linha curta e o texto completo abre em "Como funciona". Só TEXTO é recolhido:
// botões, campos e avisos ficam sempre à vista.

import type { ReactNode } from 'react';

export function ComoFunciona({ children, titulo = 'Como funciona' }: { children: ReactNode; titulo?: string }) {
  return (
    <details className="como-funciona">
      <summary>{titulo}</summary>
      <div className="como-funciona-corpo">{children}</div>
    </details>
  );
}
