// Ícones desenhados do painel (0.7.97): substituem os emojis da interface. Traço simples, na cor do texto.

import type { ReactNode } from 'react';
import { idDoIcone, type IdIcone } from '../shared/rotinas';

function Svg({ tamanho = 14, children }: { tamanho?: number; children: ReactNode }) {
  return (
    <svg className="icone" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const DESENHOS: Record<IdIcone, ReactNode> = {
  raio: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  ciclo: <path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5" />,
  ampulheta: <path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" />,
  caixa: <path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" />,
  conversa: <path d="M4 5h16v11H9l-5 4z" />,
  alvo: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  dinheiro: <path d="M12 2v20M17 6H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6" />,
  estrela: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />,
};

/** Ícone da rotina. Aceita o id novo ou o emoji salvo por versão antiga; vazio = nada. */
export function IconeRotina({ icone, tamanho }: { icone: string; tamanho?: number }) {
  const id = idDoIcone(icone);
  return id ? <Svg tamanho={tamanho}>{DESENHOS[id]}</Svg> : null;
}

export const IconeRaio = () => <Svg>{DESENHOS.raio}</Svg>;
export const IconeCadeado = ({ tamanho = 22 }: { tamanho?: number }) => (
  <Svg tamanho={tamanho}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </Svg>
);
export const IconeDisquete = () => (
  <Svg>
    <path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v6h8V3M7 21v-7h10v7" />
  </Svg>
);
export const IconePausa = () => (
  <Svg>
    <path d="M9 5v14M15 5v14" />
  </Svg>
);
export const IconeAlerta = () => (
  <Svg>
    <path d="M12 3L2 20h20zM12 10v5M12 18h.01" />
  </Svg>
);

// 0.8.0: navegação e ações de linha (mesmo traço dos demais).
const NAV: Record<'hoje' | 'lembretes' | 'clientes' | 'funil' | 'campanha' | 'automatico' | 'dados', ReactNode> = {
  hoje: <path d="M4 12a8 8 0 1 1 16 0 8 8 0 0 1-16 0zM12 8v4l3 2" />,
  lembretes: <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8zM10 20.5h4" />,
  clientes: <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />,
  funil: <path d="M3 5h18l-7 8.5V20l-4-2v-4.5z" />,
  campanha: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  automatico: <path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5" />,
  dados: <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 7m-2.5 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M8 17m-2.5 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0" />,
};
export const IconeNav = ({ id }: { id: keyof typeof NAV }) => <Svg tamanho={19}>{NAV[id]}</Svg>;
export const IconeCheck = () => <Svg tamanho={16}><path d="M4.5 12.5l5 5 10-11" /></Svg>;
export const IconeRelogio = () => <Svg tamanho={16}>{NAV.hoje}</Svg>;
export const IconeLixeira = () => <Svg tamanho={16}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></Svg>;
export const IconeBloquear = () => <Svg tamanho={16}><circle cx="12" cy="12" r="8.5" /><path d="M6 6l12 12" /></Svg>;
export const IconeSeta = () => <Svg tamanho={16}><path d="M9 6l6 6-6 6" /></Svg>;
